#!/usr/bin/env bun
import { randomBytes } from "node:crypto";
import { createReadStream, existsSync, statSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { extname, join, resolve } from "node:path";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import {
  detectLocalProviders,
  exploreAndLearnNiche,
  fillSlideshowImages,
  generateEditorialSpotlightSlideAsset,
  generateIosFolderSlideAsset,
  generateMicroLoopDraft,
  generateSlideshowDraft,
  onboardProductFromUrl,
  polishSlideshow,
} from "@viraliz/ai";
import {
  FONT_CATALOG,
  NICHE_CATALOG,
  type Slide,
  SlideSchema,
  Store,
  type StoreChangeEvent,
} from "@viraliz/core";
import { createMcpServer } from "@viraliz/mcp";
import {
  CONSUMER_APP_PLAYBOOKS,
  lintSlideshowCopy,
  VIRAL_HOOK_FORMULAS,
} from "@viraliz/prompts";
import { exportPublishPack, runSchedulerTick } from "@viraliz/publishers";
import {
  analyzeAudioBeats,
  BUNDLED_FONTS_DIR,
  buildSlideHtml,
  closeBrowser,
  exportSlideshowVideo,
  optimizeSlideshowPlacement,
  planBeatSyncedDurations,
  renderSlideshowToDisk,
} from "@viraliz/renderer";
import {
  checkAuthStatus,
  downloadImageToLibrary,
  searchPinterest,
  searchUnsplash,
} from "@viraliz/scrapers";
import { type BackgroundJob, JobQueue } from "./jobs.ts";

export * from "./jobs.ts";

function guessMime(filePath: string): string {
  switch (extname(filePath).toLowerCase()) {
    case ".html":
      return "text/html; charset=utf-8";
    case ".js":
    case ".mjs":
      return "application/javascript; charset=utf-8";
    case ".css":
      return "text/css; charset=utf-8";
    case ".svg":
      return "image/svg+xml";
    case ".otf":
      return "font/otf";
    case ".ttf":
      return "font/ttf";
    case ".woff2":
      return "font/woff2";
    case ".png":
      return "image/png";
    case ".webp":
      return "image/webp";
    case ".gif":
      return "image/gif";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".mp4":
      return "video/mp4";
    case ".mp3":
      return "audio/mpeg";
    case ".wav":
      return "audio/wav";
    case ".json":
      return "application/json; charset=utf-8";
    case ".woff2":
      return "font/woff2";
    case ".otf":
      return "font/otf";
    default:
      return "application/octet-stream";
  }
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(payload));
}

async function readJsonBody<T = Record<string, unknown>>(req: IncomingMessage): Promise<T> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {} as T;
  return JSON.parse(raw) as T;
}

function streamFileWithRanges(
  req: IncomingMessage,
  res: ServerResponse,
  filePath: string,
): void {
  if (!existsSync(filePath)) {
    sendJson(res, 404, { error: "File not found" });
    return;
  }
  const st = statSync(filePath);
  const mime = guessMime(filePath);
  const range = req.headers.range;

  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (match) {
      const start = match[1] ? Number.parseInt(match[1], 10) : 0;
      const end = match[2] ? Math.min(st.size - 1, Number.parseInt(match[2], 10)) : st.size - 1;
      if (start <= end && start < st.size) {
        res.writeHead(206, {
          "Content-Range": `bytes ${start}-${end}/${st.size}`,
          "Accept-Ranges": "bytes",
          "Content-Length": String(end - start + 1),
          "Content-Type": mime,
          "Cache-Control": "no-cache",
        });
        createReadStream(filePath, { start, end }).pipe(res);
        return;
      }
    }
  }

  res.writeHead(200, {
    "Content-Length": String(st.size),
    "Accept-Ranges": "bytes",
    "Content-Type": mime,
    "Cache-Control": "no-cache",
  });
  createReadStream(filePath).pipe(res);
}

export interface ViralizServerHandle {
  port: number;
  url: string;
  mcpUrl: string;
  token: string;
  store: Store;
  jobs: JobQueue;
  close: () => Promise<void>;
}

/**
 * Single-owner local Bun daemon combining:
 * 1. Streamable HTTP MCP (`POST /mcp` with Bearer auth + `~/.viraliz/mcp.json`)
 * 2. Real-time SSE live sync (`GET /api/events` — Store mutations + `PRAGMA data_version` external watcher + Job Queue progress)
 * 3. Studio REST API (`/api/*`) + safe media/video streaming with HTTP Range support
 * 4. Optional built Studio SPA hosting (`apps/studio/dist`)
 */
export async function startViralizServer(options?: {
  port?: number;
  dataDir?: string;
  staticDir?: string;
}): Promise<ViralizServerHandle> {
  const store = new Store(options?.dataDir);
  const jobs = new JobQueue();
  const token = process.env.VIRALIZ_MCP_TOKEN || randomBytes(24).toString("base64url");
  const port = options?.port ?? Number(process.env.VIRALIZ_PORT ?? process.env.VIRALIZ_MCP_PORT ?? 41742);

  const envStaticDir = process.env.VIRALIZ_STATIC_DIR ? resolve(process.env.VIRALIZ_STATIC_DIR) : null;
  const defaultStaticDir = resolve(import.meta.dir, "../../../apps/studio/dist");
  const staticDir =
    options?.staticDir ??
    (envStaticDir && existsSync(envStaticDir)
      ? envStaticDir
      : existsSync(defaultStaticDir)
        ? defaultStaticDir
        : null);

  // SSE clients registry
  const sseClients = new Set<ServerResponse>();
  const broadcastSse = (event: string, data: unknown) => {
    const frame = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const client of sseClients) {
      try {
        client.write(frame);
      } catch {
        sseClients.delete(client);
      }
    }
  };

  const unsubStore = store.onChange((ev: StoreChangeEvent) => {
    broadcastSse("store.change", ev);
  });
  const unsubJobs = jobs.onUpdate((job: BackgroundJob) => {
    broadcastSse("job.updated", job);
  });

  // External-process write watcher (`PRAGMA data_version`) catches writes from CLI or standalone processes
  let lastDataVersion = store.getDataVersion();
  const watcher = setInterval(() => {
    try {
      const current = store.getDataVersion();
      if (current !== lastDataVersion) {
        lastDataVersion = current;
        broadcastSse("store.change", { type: "external.sync", at: Date.now() });
      }
    } catch {}
  }, 600);

  const heartbeat = setInterval(() => {
    broadcastSse("ping", { at: Date.now() });
  }, 20_000);

  const httpServer = createServer(async (req, res) => {
    const reqUrl = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);
    const path = reqUrl.pathname;
    const method = (req.method ?? "GET").toUpperCase();

    // Local dev CORS (allow Vite on localhost/127.0.0.1)
    const origin = req.headers.origin;
    if (origin && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Access-Control-Allow-Methods", "GET,POST,PATCH,DELETE,OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type,Authorization");
    }
    if (method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    try {
      // ---- 1. Streamable HTTP MCP Endpoint (Bearer Protected) ----
      if (path === "/mcp") {
        if (req.headers.authorization !== `Bearer ${token}`) {
          sendJson(res, 401, { error: "Unauthorized" });
          return;
        }
        if (method !== "POST") {
          sendJson(res, 405, { error: "Method not allowed" });
          return;
        }
        let body: unknown;
        try {
          body = await readJsonBody(req);
        } catch {
          sendJson(res, 400, { error: "Invalid JSON body" });
          return;
        }
        const mcpServer = createMcpServer(store);
        const transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: undefined,
        });
        res.on("close", () => {
          void transport.close();
          void mcpServer.close();
        });
        await mcpServer.connect(transport);
        await transport.handleRequest(req, res, body);
        return;
      }

      // ---- 2. SSE Live Sync Stream ----
      if (path === "/api/events" && method === "GET") {
        res.writeHead(200, {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
        });
        res.write(`event: connected\ndata: ${JSON.stringify({ at: Date.now(), port })}\n\n`);
        sseClients.add(res);
        req.on("close", () => {
          sseClients.delete(res);
        });
        return;
      }

      // ---- 3. Health & Status ----
      if (path === "/api/health" && method === "GET") {
        sendJson(res, 200, { ok: true, name: "viraliz", port, dataDir: store.paths.root });
        return;
      }

      if (path === "/api/status" && method === "GET") {
        const [providers, auth] = await Promise.all([
          detectLocalProviders(store.getSettings().localOpenAiUrl),
          checkAuthStatus(store),
        ]);
        sendJson(res, 200, {
          dataDir: store.paths.root,
          mcpUrl: `http://127.0.0.1:${port}/mcp`,
          settings: store.getSettings(),
          providers,
          auth,
          counts: {
            products: store.listProducts().length,
            blueprints: store.listBlueprints({ limit: 500 }).length,
            assets: store.listAssets().length,
            slideshows: store.listSlideshows().length,
            personas: store.listPersonas().length,
            sounds: store.listSounds().length,
          },
        });
        return;
      }

      if (path === "/api/settings" && method === "PATCH") {
        const patch = await readJsonBody<Partial<ReturnType<Store["getSettings"]>>>(req);
        const updated = store.updateSettings(patch);
        store.emitChange("settings.updated");
        sendJson(res, 200, updated);
        return;
      }

      // ---- 4. Catalog & Metadata ----
      if (path === "/api/fonts" && method === "GET") {
        sendJson(res, 200, FONT_CATALOG);
        return;
      }
      // Bundled font files so the Studio UI can preview fonts in their own typeface.
      // Only files named in FONT_CATALOG are served (no path traversal).
      if (path.startsWith("/api/fonts/file/") && method === "GET") {
        const file = decodeURIComponent(path.slice("/api/fonts/file/".length));
        const known = FONT_CATALOG.some((f) => f.localFontFaces?.some((face) => face.file === file));
        if (!known) {
          sendJson(res, 404, { error: "Unknown font file" });
          return;
        }
        streamFileWithRanges(req, res, join(BUNDLED_FONTS_DIR, file));
        return;
      }
      if (path === "/api/hooks" && method === "GET") {
        sendJson(res, 200, VIRAL_HOOK_FORMULAS);
        return;
      }
      if (path === "/api/playbooks" && method === "GET") {
        sendJson(res, 200, CONSUMER_APP_PLAYBOOKS);
        return;
      }
      if (path === "/api/niches" && method === "GET") {
        sendJson(res, 200, NICHE_CATALOG);
        return;
      }

      // ---- 5. Products, Blueprints, Personas, Sounds, Accounts, Calendar, Assets ----
      if (path === "/api/products" && method === "GET") {
        sendJson(res, 200, store.listProducts());
        return;
      }
      if (path === "/api/products" && method === "POST") {
        const body = await readJsonBody<{
          name: string;
          url?: string;
          niche?: string;
          description?: string;
          mentionMode?: "caption-only" | "subtle" | "direct";
        }>(req);
        if (!body.name?.trim()) return sendJson(res, 400, { error: "name is required" });
        const created = store.createProduct({
          name: body.name.trim(),
          url: body.url?.trim() || null,
          niche: body.niche?.trim() || "general",
          brief: body.description?.trim() ? { tagline: body.description.trim() } : undefined,
          mentionMode: body.mentionMode ?? "subtle",
        });
        store.emitChange("product.updated", created.id);
        sendJson(res, 201, created);
        return;
      }
      const productIdMatch = /^\/api\/products\/([^/]+)$/.exec(path);
      if (productIdMatch && method === "DELETE") {
        const deleted = store.deleteProduct(decodeURIComponent(productIdMatch[1]));
        if (deleted) store.emitChange("product.updated");
        sendJson(res, deleted ? 200 : 404, { deleted });
        return;
      }
      if (path === "/api/products/onboard-url" && method === "POST") {
        const body = await readJsonBody<{ url: string; mentionMode?: "caption-only" | "subtle" | "direct" }>(req);
        if (!body.url) {
          sendJson(res, 400, { error: "url is required" });
          return;
        }
        const job = jobs.enqueue("product.onboard", `Onboarding ${body.url}`, async (report) => {
          report(30, "Fetching App Store / page metadata...");
          const res = await onboardProductFromUrl(store, {
            url: body.url,
            mentionMode: body.mentionMode ?? "subtle",
          });
          store.emitChange("product.updated", res.product.id);
          return res;
        });
        sendJson(res, 202, job);
        return;
      }

      if (path === "/api/blueprints" && method === "GET") {
        const q = reqUrl.searchParams.get("q") ?? undefined;
        const niche = reqUrl.searchParams.get("niche") ?? undefined;
        sendJson(res, 200, store.listBlueprints({ query: q, niche, limit: 100 }));
        return;
      }
      const bpRemakeMatch = /^\/api\/blueprints\/([^/]+)\/remake$/.exec(path);
      if (bpRemakeMatch && method === "POST") {
        const bpId = decodeURIComponent(bpRemakeMatch[1]);
        const bp = store.getBlueprint(bpId);
        if (!bp) return sendJson(res, 404, { error: "Blueprint not found" });
        const body = await readJsonBody<{
          topic?: string;
          productId?: string;
          provider?: "claude-cli" | "codex-cli" | "gemini-cli" | "local-openai";
        }>(req);
        const topic = body.topic?.trim() || bp.name;
        const job = jobs.enqueue("blueprint.remake", `Remaking "${bp.name.slice(0, 36)}"`, async (report) => {
          report(30, `Adapting viral blueprint "${bp.name}"...`);
          const res = await generateSlideshowDraft(store, {
            topic,
            blueprintId: bp.id,
            productId: body.productId,
            slideCount: bp.slides.length || 6,
            provider: body.provider,
          });
          return res;
        });
        sendJson(res, 202, job);
        return;
      }

      if (path === "/api/personas" && method === "GET") {
        sendJson(res, 200, store.listPersonas());
        return;
      }
      if (path === "/api/personas" && method === "POST") {
        const body = await readJsonBody<Parameters<Store["createPersona"]>[0]>(req);
        if (!body.name?.trim()) return sendJson(res, 400, { error: "name is required" });
        const created = store.createPersona(body);
        store.emitChange("persona.updated", created.id);
        sendJson(res, 201, created);
        return;
      }
      const personaIdMatch = /^\/api\/personas\/([^/]+)$/.exec(path);
      if (personaIdMatch && method === "DELETE") {
        const deleted = store.deletePersona(decodeURIComponent(personaIdMatch[1]));
        if (deleted) store.emitChange("persona.updated");
        sendJson(res, deleted ? 200 : 404, { deleted });
        return;
      }

      if (path === "/api/sounds" && method === "GET") {
        sendJson(res, 200, store.listSounds());
        return;
      }
      const soundBeatsMatch = /^\/api\/sounds\/([^/]+)\/beats$/.exec(path);
      if (soundBeatsMatch && method === "POST") {
        const sound = store.getSound(decodeURIComponent(soundBeatsMatch[1]));
        if (!sound || !sound.localPath) {
          return sendJson(res, 404, { error: "Local audio file not found for sound" });
        }
        const body = await readJsonBody<{ slideCount?: number; targetTotalSec?: number }>(req);
        const beats = await analyzeAudioBeats(sound.localPath);
        const slideCount = Math.max(1, body.slideCount ?? 5);
        const plan = planBeatSyncedDurations(beats, slideCount, {
          targetTotalSec: body.targetTotalSec,
        });
        sendJson(res, 200, { sound, beats, plan });
        return;
      }
      const soundIdMatch = /^\/api\/sounds\/([^/]+)$/.exec(path);
      if (soundIdMatch && method === "DELETE") {
        const deleted = store.deleteSound(decodeURIComponent(soundIdMatch[1]));
        if (deleted) store.emitChange("sound.updated");
        sendJson(res, deleted ? 200 : 404, { deleted });
        return;
      }

      if (path === "/api/accounts" && method === "GET") {
        sendJson(res, 200, store.listAccounts());
        return;
      }

      if (path === "/api/calendar" && method === "GET") {
        sendJson(res, 200, store.getCalendar());
        return;
      }
      if (path === "/api/calendar/schedule" && method === "POST") {
        const body = await readJsonBody<{
          slideshowId: string;
          accountId?: string | null;
          target?: "tiktok-api" | "tiktok-studio" | "instagram" | "youtube-shorts" | "publish-pack";
          postMode?: "draft" | "direct";
          mediaFormat?: "photos" | "video";
          scheduledAt: number;
        }>(req);
        if (!body.slideshowId || !body.scheduledAt) {
          return sendJson(res, 400, { error: "slideshowId and scheduledAt are required" });
        }
        const created = store.createScheduledJob({
          slideshowId: body.slideshowId,
          accountId: body.accountId ?? null,
          target: body.target ?? "publish-pack",
          postMode: body.postMode ?? "draft",
          mediaFormat: body.mediaFormat ?? "photos",
          scheduledAt: body.scheduledAt,
        });
        store.emitChange("calendar.updated", created.id);
        sendJson(res, 201, created);
        return;
      }
      const calCancelMatch = /^\/api\/calendar\/([^/]+)\/cancel$/.exec(path);
      if (calCancelMatch && method === "POST") {
        const updated = store.updateScheduledJob(decodeURIComponent(calCancelMatch[1]), {
          status: "cancelled",
        });
        if (!updated) return sendJson(res, 404, { error: "Scheduled job not found" });
        store.emitChange("calendar.updated", updated.id);
        sendJson(res, 200, updated);
        return;
      }
      if (path === "/api/calendar/tick" && method === "POST") {
        const report = await runSchedulerTick(store);
        store.emitChange("calendar.updated");
        sendJson(res, 200, report);
        return;
      }

      if (path === "/api/assets" && method === "GET") {
        const folder = reqUrl.searchParams.get("folder") ?? undefined;
        const productId = reqUrl.searchParams.get("productId") ?? undefined;
        sendJson(res, 200, store.listAssets({ folder, productId }).slice(0, 120));
        return;
      }

      const assetFileMatch = /^\/api\/assets\/([^/]+)\/file$/.exec(path);
      if (assetFileMatch && method === "GET") {
        const asset = store.getAsset(decodeURIComponent(assetFileMatch[1]));
        if (!asset) {
          sendJson(res, 404, { error: "Asset not found" });
          return;
        }
        streamFileWithRanges(req, res, asset.filePath);
        return;
      }

      // Safe local file streaming strictly inside ~/.viraliz/
      if (path === "/api/files" && method === "GET") {
        const rawTarget = reqUrl.searchParams.get("path");
        if (!rawTarget) {
          sendJson(res, 400, { error: "path query parameter required" });
          return;
        }
        const resolved = resolve(rawTarget);
        const rootPrefix = `${resolve(store.paths.root)}/`;
        if (!resolved.startsWith(rootPrefix)) {
          sendJson(res, 403, { error: "Forbidden path outside Viraliz data directory" });
          return;
        }
        streamFileWithRanges(req, res, resolved);
        return;
      }

      // ---- 6. Slideshows CRUD, Live Preview HTML, Lint, Optimize, Render & Video ----
      if (path === "/api/slideshows" && method === "GET") {
        const productId = reqUrl.searchParams.get("productId") ?? undefined;
        sendJson(res, 200, store.listSlideshows({ productId }));
        return;
      }

      if (path === "/api/slideshows" && method === "POST") {
        const body = await readJsonBody<Parameters<Store["createSlideshow"]>[0]>(req);
        const created = store.createSlideshow(body);
        sendJson(res, 201, created);
        return;
      }

      if (path === "/api/slideshows/generate" && method === "POST") {
        const body = await readJsonBody<{
          topic: string;
          productId?: string;
          blueprintId?: string;
          slideCount?: number;
          platform?: "tiktok-9x16" | "instagram-4x5" | "square-1x1";
          language?: string;
          provider?: "claude-cli" | "codex-cli" | "gemini-cli" | "local-openai";
        }>(req);
        const job = jobs.enqueue("slideshow.generate", `Drafting "${body.topic.slice(0, 42)}"`, async (report) => {
          report(35, "Writing organic slide copy with AI...");
          const res = await generateSlideshowDraft(store, body);
          return res;
        });
        sendJson(res, 202, job);
        return;
      }

      if (path === "/api/slideshows/micro-loop" && method === "POST") {
        const body = await readJsonBody<{
          topic: string;
          slideCount?: number;
          productId?: string;
          personaId?: string;
          soundId?: string;
          voiceProfile?: "observant-human" | "genz-casual" | "emotion-arc" | "coach-direct";
          hookFormulaId?: string;
          language?: string;
          autoFillImages?: boolean;
          provider?: "claude-cli" | "codex-cli" | "gemini-cli" | "local-openai";
        }>(req);
        const job = jobs.enqueue("slideshow.micro-loop", `Micro-loop "${body.topic.slice(0, 40)}"`, async (report) => {
          report(30, "Generating viral micro-loop copy...");
          const res = await generateMicroLoopDraft(store, body);
          if (body.autoFillImages !== false) {
            report(65, "Sourcing candid background photo...");
            await fillSlideshowImages(store, res.slideshow.id, { source: "pinterest" });
          }
          report(88, "Rendering slide preview...");
          await renderSlideshowToDisk(store, res.slideshow.id);
          return {
            ...res,
            slideshow: store.getSlideshow(res.slideshow.id) ?? res.slideshow,
          };
        });
        sendJson(res, 202, job);
        return;
      }

      const showMatch = /^\/api\/slideshows\/([^/]+)(?:\/([^/]+))?$/.exec(path);
      if (showMatch) {
        const id = decodeURIComponent(showMatch[1]);
        const action = showMatch[2];

        if (!action && method === "GET") {
          const shw = store.getSlideshow(id);
          if (!shw) return sendJson(res, 404, { error: "Slideshow not found" });
          sendJson(res, 200, shw);
          return;
        }

        if (!action && method === "PATCH") {
          const patch = await readJsonBody<Partial<Parameters<Store["updateSlideshow"]>[1]>>(req);
          const updated = store.updateSlideshow(id, patch ?? {});
          if (!updated) return sendJson(res, 404, { error: "Slideshow not found" });
          sendJson(res, 200, updated);
          return;
        }

        if (!action && method === "DELETE") {
          const deleted = store.deleteSlideshow(id);
          sendJson(res, deleted ? 200 : 404, { deleted });
          return;
        }

        if (action === "preview-html" && method === "POST") {
          const shw = store.getSlideshow(id);
          if (!shw) return sendJson(res, 404, { error: "Slideshow not found" });
          const body = await readJsonBody<{
            slideIndex?: number;
            slide?: Slide;
            showSafeZones?: boolean;
          }>(req);
          const slide = body.slide
            ? SlideSchema.parse(body.slide)
            : shw.slides[body.slideIndex ?? 0];
          if (!slide) return sendJson(res, 400, { error: "Invalid slideIndex" });
          const built = buildSlideHtml({
            slide,
            platform: shw.platform,
            store,
            autoContrast: store.getSettings().autoContrast,
            loadWebFonts: true,
            showSafeZones: Boolean(body.showSafeZones),
          });
          sendJson(res, 200, built);
          return;
        }

        if (action === "preview-all" && method === "POST") {
          const shw = store.getSlideshow(id);
          if (!shw) return sendJson(res, 404, { error: "Slideshow not found" });
          const body = await readJsonBody<{ slides?: Slide[] }>(req);
          const targetSlides = body.slides
            ? body.slides.map((s) => SlideSchema.parse(s))
            : shw.slides;
          const autoContrast = store.getSettings().autoContrast;
          const builtSlides = targetSlides.map((slide) => {
            const built = buildSlideHtml({
              slide,
              platform: shw.platform,
              store,
              autoContrast,
              loadWebFonts: true,
              showSafeZones: false,
            });
            return { id: slide.id, html: built.html, width: built.width, height: built.height };
          });
          sendJson(res, 200, {
            width: builtSlides[0]?.width ?? 1080,
            height: builtSlides[0]?.height ?? 1920,
            slides: builtSlides.map((s) => ({ id: s.id, html: s.html })),
          });
          return;
        }

        if (action === "lint" && method === "POST") {
          const shw = store.getSlideshow(id);
          if (!shw) return sendJson(res, 404, { error: "Slideshow not found" });
          const body = await readJsonBody<{
            title?: string;
            caption?: string;
            hashtags?: string[];
            slides?: Slide[];
            voiceProfile?: "observant-human" | "genz-casual" | "emotion-arc" | "coach-direct";
          }>(req);
          const report = lintSlideshowCopy({
            title: body.title ?? shw.title,
            caption: body.caption ?? shw.caption,
            hashtags: body.hashtags ?? shw.hashtags,
            slides: body.slides ?? shw.slides,
            voiceProfile: body.voiceProfile,
          });
          sendJson(res, 200, report);
          return;
        }

        if (action === "optimize-layout" && method === "POST") {
          const result = await optimizeSlideshowPlacement(store, id);
          const slideshow = store.getSlideshow(id);
          sendJson(res, 200, { ...result, slideshow });
          return;
        }

        if (action === "render" && method === "POST") {
          const body = await readJsonBody<{ showSafeZones?: boolean }>(req);
          const job = jobs.enqueue("slideshow.render", `Rendering ${id}`, async (report) => {
            report(35, "Rendering 1080×1920 slides via headless Chromium...");
            return renderSlideshowToDisk(store, id, {
              showSafeZones: Boolean(body.showSafeZones),
            });
          });
          sendJson(res, 202, job);
          return;
        }

        if (action === "video" && method === "POST") {
          const body = await readJsonBody<{
            format?: "standard" | "micro-loop";
            backgroundVideoPath?: string;
            beatSync?: boolean;
            soundId?: string;
            audioPath?: string;
            secondsPerSlide?: number;
            fadeSeconds?: number;
            targetTotalSec?: number;
            mute?: boolean;
          }>(req);
          const job = jobs.enqueue("slideshow.video", `Exporting MP4 for ${id}`, async (report) => {
            report(25, body.beatSync ? "Analyzing audio downbeats & encoding MP4..." : "Encoding MP4 via FFmpeg...");
            return exportSlideshowVideo(store, id, body);
          });
          sendJson(res, 202, job);
          return;
        }

        if (action === "fill-images" && method === "POST") {
          const body = await readJsonBody<{ source?: "auto" | "pinterest" | "unsplash" | "ai" }>(req);
          const job = jobs.enqueue("slideshow.fill-images", `Sourcing images for ${id}`, async (report) => {
            report(30, "Searching & filtering authentic photos...");
            return fillSlideshowImages(store, id, { source: body.source ?? "pinterest" });
          });
          sendJson(res, 202, job);
          return;
        }

        if (action === "polish" && method === "POST") {
          const job = jobs.enqueue("slideshow.polish", `Polishing ${id}`, async (report) => {
            report(25, "Optimizing layout, rendering JPEGs, and exporting Beat-Sync MP4...");
            return polishSlideshow(store, id, {
              beatSync: true,
              includeVideo: true,
              includePublishPack: true,
              runVisionReview: false,
            });
          });
          sendJson(res, 202, job);
          return;
        }

        if (action === "publish-pack" && method === "POST") {
          const pack = await exportPublishPack(store, id, { includeVideo: true });
          sendJson(res, 200, pack);
          return;
        }
      }

      // ---- 7. Images: Search, Download, iOS Folder & Editorial Card Generators ----
      if (path === "/api/images/search" && method === "POST") {
        const body = await readJsonBody<{ query: string; source?: "pinterest" | "unsplash"; limit?: number }>(req);
        if (!body.query?.trim()) {
          sendJson(res, 400, { error: "query is required" });
          return;
        }
        const results =
          body.source === "unsplash"
            ? await searchUnsplash(body.query, { limit: body.limit ?? 12, store })
            : await searchPinterest(body.query, { limit: body.limit ?? 12, store, portraitOnly: true });
        sendJson(res, 200, results);
        return;
      }

      if (path === "/api/images/download" && method === "POST") {
        const body = await readJsonBody<{ imageUrl: string; folder?: string; alt?: string; productId?: string }>(req);
        const asset = await downloadImageToLibrary(store, body.imageUrl, {
          folder: body.folder ?? "studio",
          origin: "pinterest",
          alt: body.alt,
          productId: body.productId ?? null,
        });
        store.emitChange("asset.updated", asset.id);
        sendJson(res, 201, asset);
        return;
      }

      if (path === "/api/images/ios-folder" && method === "POST") {
        const body = await readJsonBody<{
          folderTitle: string;
          apps: Array<{ name: string; isFavorite?: boolean; badge?: string }>;
          theme?: "mauve" | "cream" | "sage" | "slate" | "midnight";
          subtitle?: string;
          productId?: string;
        }>(req);
        const resAsset = await generateIosFolderSlideAsset(store, body);
        store.emitChange("asset.updated", resAsset.asset.id);
        sendJson(res, 201, resAsset);
        return;
      }

      if (path === "/api/images/editorial-card" && method === "POST") {
        const body = await readJsonBody<{
          appName: string;
          description: string;
          callouts: string[];
          screenshotUrl?: string;
          screenshotPath?: string;
          runningHeader?: string;
          handleTag?: string;
          theme?: "cream-blush" | "cream-sage" | "cream-lavender" | "cream-butter";
          productId?: string;
        }>(req);
        const resAsset = await generateEditorialSpotlightSlideAsset(store, body);
        store.emitChange("asset.updated", resAsset.asset.id);
        sendJson(res, 201, resAsset);
        return;
      }

      // ---- 8. Research Explore & Learn ----
      if (path === "/api/research/learn" && method === "POST") {
        const body = await readJsonBody<{
          query: string;
          productId?: string;
          limit?: number;
          sortBy?: "views" | "virality" | "recent";
          maxAgeDays?: number;
        }>(req);
        const job = jobs.enqueue("research.learn", `Exploring "${body.query}"`, async (report) => {
          report(30, "Scraping fresh viral TikTok slideshows...");
          return exploreAndLearnNiche(store, body);
        });
        sendJson(res, 202, job);
        return;
      }

      // ---- 9. Jobs Queue ----
      if (path === "/api/jobs" && method === "GET") {
        sendJson(res, 200, jobs.list());
        return;
      }
      const jobMatch = /^\/api\/jobs\/([^/]+)$/.exec(path);
      if (jobMatch && method === "GET") {
        const job = jobs.get(decodeURIComponent(jobMatch[1]));
        if (!job) return sendJson(res, 404, { error: "Job not found" });
        sendJson(res, 200, job);
        return;
      }

      // ---- 10. Built Studio SPA Static Hosting ----
      if (staticDir && method === "GET" && !path.startsWith("/api/")) {
        const candidate = resolve(staticDir, path === "/" ? "index.html" : path.replace(/^\/+/, ""));
        if (candidate.startsWith(resolve(staticDir)) && existsSync(candidate) && statSync(candidate).isFile()) {
          streamFileWithRanges(req, res, candidate);
          return;
        }
        const indexHtml = join(staticDir, "index.html");
        if (existsSync(indexHtml)) {
          streamFileWithRanges(req, res, indexHtml);
          return;
        }
      }

      sendJson(res, 404, { error: `Route not found: ${method} ${path}` });
    } catch (err) {
      sendJson(res, 500, {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  await new Promise<void>((resolveListen, rejectListen) => {
    httpServer.once("error", rejectListen);
    httpServer.listen(port, "127.0.0.1", () => resolveListen());
  });

  const addr = httpServer.address();
  const actualPort = typeof addr === "object" && addr ? addr.port : port;
  const baseUrl = `http://127.0.0.1:${actualPort}`;
  const mcpUrl = `${baseUrl}/mcp`;

  // Persist active daemon port + token so `viraliz mcp stdio` auto-proxies into this live daemon!
  writeFileSync(
    join(store.paths.root, "mcp.json"),
    JSON.stringify({ port: actualPort, token, url: mcpUrl, studioUrl: baseUrl }, null, 2),
    { mode: 0o600 },
  );

  const close = async () => {
    clearInterval(watcher);
    clearInterval(heartbeat);
    unsubStore();
    unsubJobs();
    for (const c of sseClients) {
      try {
        c.end();
      } catch {}
    }
    sseClients.clear();
    await new Promise<void>((resClose) => httpServer.close(() => resClose()));
    await closeBrowser();
    store.close();
  };

  return {
    port: actualPort,
    url: baseUrl,
    mcpUrl,
    token,
    store,
    jobs,
    close,
  };
}

if (import.meta.main) {
  startViralizServer()
    .then(({ url, mcpUrl, token }) => {
      console.error(`Viraliz Studio daemon listening at ${url}`);
      console.error(`Streamable HTTP MCP endpoint: ${mcpUrl}`);
      console.error(`Authorization: Bearer ${token}`);
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
