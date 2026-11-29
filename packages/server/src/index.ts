#!/usr/bin/env bun
import { randomBytes } from "node:crypto";
import { createReadStream, existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, resolve } from "node:path";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import {
  buildCollageSlide,
  detectLocalProviders,
  exploreAndLearnNiche,
  extractJsonObject,
  fillSlideshowImages,
  generateBatchSlideshows,
  generateEditorialSpotlightSlideAsset,
  generateIosFolderSlideAsset,
  generateMicroLoopDraft,
  generateSlideImageToLibrary,
  generateSlideshowDraft,
  onboardProductFromUrl,
  polishSlideshow,
  reviewRenderedDeck,
  runTextCompletion,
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
import {
  claimTikTokAccountFromRelay,
  exportPublishPack,
  runSchedulerTick,
  scheduleViaCloudflareRelay,
  testRelayConnection,
} from "@viraliz/publishers";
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
  type AuthService,
  checkAuthStatus,
  downloadImageToLibrary,
  extractTikTokAudio,
  importAuthFromCdp,
  interactiveSignIn,
  searchPinterest,
  searchUnsplash,
} from "@viraliz/scrapers";
import { type BackgroundJob, JobQueue } from "./jobs.ts";
import { MobileShareManager } from "./mobile-share.ts";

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
  const mobileShare = new MobileShareManager();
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

  const serverFileMtime = (() => {
    try {
      return statSync(import.meta.filename).mtimeMs;
    } catch {
      return 0;
    }
  })();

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
        sendJson(res, 200, {
          ok: true,
          name: "viraliz",
          port,
          pid: process.pid,
          serverFileMtime,
          dataDir: store.paths.root,
        });
        return;
      }

      if (path === "/api/status" && method === "GET") {
        const settings = store.getSettings();
        const envRelayUrl = process.env.VIRALIZ_RELAY_URL?.trim() || null;
        const envRelaySecret = process.env.VIRALIZ_RELAY_SECRET?.trim() || null;
        const effectiveRelayUrl = (envRelayUrl ?? settings.relayUrl ?? "").trim().replace(/\/$/, "") || null;
        const effectiveHasSecret = Boolean((envRelaySecret ?? settings.relaySecret ?? "").trim());
        const [providers, auth] = await Promise.all([
          detectLocalProviders(settings.localOpenAiUrl),
          checkAuthStatus(store),
        ]);
        sendJson(res, 200, {
          dataDir: store.paths.root,
          exportRoot: store.paths.exports,
          mcpUrl: `http://127.0.0.1:${port}/mcp`,
          stdioEntryPath: resolve(import.meta.dir, "../../mcp/src/stdio.ts"),
          settings: {
            ...settings,
            relaySecret: null,
          },
          relay: {
            configured: Boolean(effectiveRelayUrl && effectiveHasSecret),
            url: effectiveRelayUrl,
            hasSecret: effectiveHasSecret,
            source: envRelayUrl ? "env" : settings.relayUrl ? "settings" : "none",
          },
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

      if (path === "/api/relay/test" && method === "POST") {
        const body = await readJsonBody<{ relayUrl?: string; relaySecret?: string }>(req);
        const settings = store.getSettings();
        const url = (body.relayUrl ?? process.env.VIRALIZ_RELAY_URL ?? settings.relayUrl ?? "").trim();
        const secret = (
          body.relaySecret ||
          process.env.VIRALIZ_RELAY_SECRET ||
          settings.relaySecret ||
          ""
        ).trim();
        const result = await testRelayConnection({ url, secret });
        sendJson(res, 200, result);
        return;
      }

      if (path === "/api/auth/import-cdp" && method === "POST") {
        const body = await readJsonBody<{ service?: AuthService; cdpUrl?: string }>(req);
        const service: AuthService = body.service === "pinterest" ? "pinterest" : "tiktok";
        const result = await importAuthFromCdp(store, service, {
          cdpUrl: body.cdpUrl?.trim() || undefined,
        });
        sendJson(res, 200, result);
        return;
      }

      if (path === "/api/auth/login-qr" && method === "POST") {
        const body = await readJsonBody<{ service?: AuthService }>(req);
        const service: AuthService = body.service === "pinterest" ? "pinterest" : "tiktok";
        const job = jobs.enqueue("auth.login-qr", `Sign in to ${service}`, async (report) => {
          report(20, `Opening ${service} sign-in window...`);
          return interactiveSignIn(store, service, 180_000);
        });
        sendJson(res, 202, job);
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
      if (path === "/api/sounds/import-url" && method === "POST") {
        const body = await readJsonBody<{ url?: string; niche?: string }>(req);
        const targetUrl = body.url?.trim();
        if (!targetUrl) return sendJson(res, 400, { error: "url is required" });
        const job = jobs.enqueue(
          "sound.import",
          `Importing TikTok sound`,
          async (report) => {
            report(25, "Extracting audio track from TikTok post...");
            const extracted = await extractTikTokAudio(store, targetUrl);
            let bpm: number | null = null;
            if (extracted.music.localPath) {
              report(70, "Analyzing musical beats & BPM via FFmpeg...");
              try {
                const beats = await analyzeAudioBeats(extracted.music.localPath);
                bpm = beats.estimatedBpm;
              } catch {}
            }
            const saved = store.saveSound({
              musicId: extracted.music.id,
              title: extracted.music.title,
              author: extracted.music.author,
              niche: body.niche?.trim() || "general",
              bpm,
              durationSec: extracted.music.durationSec,
              pageUrl: extracted.music.pageUrl,
              localPath: extracted.music.localPath,
              sourcePostUrl: targetUrl,
            });
            return { sound: saved };
          },
        );
        sendJson(res, 202, job);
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

      if (path === "/api/accounts/claim-tiktok" && method === "POST") {
        const body = await readJsonBody<{ state?: string; code?: string }>(req);
        const state = body.state?.trim() ?? "";
        const code = body.code?.trim() ?? "";
        if (!state || !code) {
          sendJson(res, 400, { error: "Both state and code are required." });
          return;
        }
        const account = await claimTikTokAccountFromRelay(store, state, code);
        store.emitChange("account.updated", account.id);
        sendJson(res, 200, account);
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
        const target = body.target ?? "publish-pack";
        const hasRelay = Boolean(
          (process.env.VIRALIZ_RELAY_URL ?? store.getSettings().relayUrl ?? "").trim(),
        );
        const created =
          target === "tiktok-api" && body.accountId && hasRelay
            ? await scheduleViaCloudflareRelay(store, body.slideshowId, {
                accountId: body.accountId,
                scheduledAt: body.scheduledAt,
                mediaFormat: body.mediaFormat ?? "photos",
                postMode: body.postMode ?? "draft",
              })
            : store.createScheduledJob({
                slideshowId: body.slideshowId,
                accountId: body.accountId ?? null,
                target,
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

      if (path === "/api/assets/upload" && method === "POST") {
        const body = await readJsonBody<{
          filename?: string;
          dataUrl?: string;
          folder?: string;
          alt?: string;
          productId?: string | null;
        }>(req);
        const rawDataUrl = body.dataUrl?.trim() ?? "";
        const match = /^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i.exec(rawDataUrl);
        if (!match) {
          sendJson(res, 400, { error: "Only PNG, JPEG, WebP, or GIF image uploads are supported." });
          return;
        }
        const buf = Buffer.from(match[2], "base64");
        if (buf.length < 16 || buf.length > 25 * 1024 * 1024) {
          sendJson(res, 400, { error: "Image file size must be between 16 bytes and 25 MB." });
          return;
        }
        // Validate magic bytes so spoofed uploads cannot slip through
        const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
        const isJpg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
        const isGif = buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46;
        const isWebp =
          buf.subarray(0, 4).toString("ascii") === "RIFF" &&
          buf.subarray(8, 12).toString("ascii") === "WEBP";
        if (!isPng && !isJpg && !isGif && !isWebp) {
          sendJson(res, 400, { error: "Invalid image header bytes." });
          return;
        }
        const ext = isPng ? ".png" : isWebp ? ".webp" : isGif ? ".gif" : ".jpg";
        const safeBase = (body.filename ?? "upload")
          .replace(/\.[^.]+$/, "")
          .replace(/[^a-zA-Z0-9_-]+/g, "-")
          .slice(0, 48) || "upload";
        const dir = mkdtempSync(join(tmpdir(), "viraliz-upload-"));
        const tmpFile = join(dir, `${safeBase}${ext}`);
        try {
          writeFileSync(tmpFile, buf);
          const asset = store.addAssetFromFile(tmpFile, {
            folder: body.folder ?? "uploads",
            origin: "upload",
            alt: body.alt ?? safeBase,
            tags: ["upload"],
            productId: body.productId ?? null,
          });
          store.emitChange("asset.updated", asset.id);
          sendJson(res, 201, asset);
        } finally {
          rmSync(dir, { recursive: true, force: true });
        }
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

      if (path === "/api/slideshows/batch" && method === "POST") {
        const body = await readJsonBody<{
          topic: string;
          count?: number;
          slideCount?: number;
          productId?: string;
          blueprintId?: string;
          platform?: "tiktok-9x16" | "instagram-4x5" | "square-1x1";
          language?: string;
          provider?: "claude-cli" | "codex-cli" | "gemini-cli" | "local-openai";
        }>(req);
        if (!body.topic?.trim()) {
          sendJson(res, 400, { error: "topic is required" });
          return;
        }
        const count = Math.min(8, Math.max(2, body.count ?? 3));
        const job = jobs.enqueue(
          "slideshow.batch",
          `Batch ${count} decks: "${body.topic.slice(0, 32)}"`,
          async (report) => {
            report(30, `Generating ${count} distinct viral angles with AI...`);
            const res = await generateBatchSlideshows(store, {
              ...body,
              count,
            });
            store.emitChange("deck.updated", res.created[0]?.slideshow.id);
            return {
              ...res,
              slideshow: res.created[0]?.slideshow ?? null,
            };
          },
        );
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

        if (action === "rewrite-slide" && method === "POST") {
          const shw = store.getSlideshow(id);
          if (!shw) return sendJson(res, 404, { error: "Slideshow not found" });
          const body = await readJsonBody<{
            slideIndex: number;
            text: string;
            mode?: "sharper" | "shorter" | "casual" | "hook" | "custom";
            instruction?: string;
            voiceProfile?: string;
            provider?: "claude-cli" | "codex-cli" | "gemini-cli" | "local-openai";
          }>(req);
          const settings = store.getSettings();
          const modeGuide: Record<string, string> = {
            sharper: "Make the hook sharper and more scroll-stopping while staying 100% natural human TikTok voice (no AI buzzwords, no em-dashes).",
            shorter: "Cut word count by ~35% so it reads in under 2 seconds on a phone screen. Keep every concrete detail.",
            casual: "Rewrite in relaxed lowercase Gen-Z / candid friend voice, zero corporate polish.",
            hook: "Turn this into an irresistible Slide 1 curiosity-gap hook that makes viewers swipe immediately.",
            custom: body.instruction?.trim() || "Improve clarity and punchiness.",
          };
          const guide = modeGuide[body.mode ?? "sharper"] ?? modeGuide.sharper;
          const deckContext = shw.slides
            .map((s, i) => `Slide ${i + 1}: ${s.texts.map((t) => t.text).join(" / ") || "(visual)"}`)
            .join("\n");
          const raw = await runTextCompletion({
            provider: body.provider ?? settings.aiProvider,
            model: settings.aiModel,
            localOpenAiUrl: settings.localOpenAiUrl,
            localOpenAiModel: settings.localOpenAiModel,
            system:
              'You rewrite a single TikTok slideshow text overlay. Output strict JSON only: {"text":"..."}. Never use em-dashes, "game-changer", "unlock", "elevate", or "secret". Keep natural human phrasing.',
            prompt: `Deck title: ${shw.title}\nVoice profile: ${body.voiceProfile ?? "genz-casual"}\nAll slides:\n${deckContext}\n\nTarget slide #${(body.slideIndex ?? 0) + 1} current copy:\n"""\n${body.text}\n"""\n\nGoal: ${guide}\nReturn JSON {"text":"..."} only.`,
          });
          const parsed = extractJsonObject<{ text?: string }>(raw);
          const rewritten = typeof parsed.text === "string" && parsed.text.trim() ? parsed.text.trim() : raw.trim();
          sendJson(res, 200, { text: rewritten });
          return;
        }

        if (action === "generate-image" && method === "POST") {
          const shw = store.getSlideshow(id);
          if (!shw) return sendJson(res, 404, { error: "Slideshow not found" });
          const body = await readJsonBody<{
            slideIndex: number;
            subject?: string;
            aesthetic?: string;
          }>(req);
          const idx = Math.max(0, Math.min(shw.slides.length - 1, body.slideIndex ?? 0));
          const targetSlide = shw.slides[idx];
          const subject =
            body.subject?.trim() ||
            targetSlide.imagePrompt?.trim() ||
            targetSlide.texts.map((t) => t.text).join(" ").trim() ||
            shw.title;
          const job = jobs.enqueue(
            "slide.generate-image",
            `AI Photo (Slide ${idx + 1})`,
            async (report) => {
              report(25, `Generating candid photo for Slide ${idx + 1}...`);
              const gen = await generateSlideImageToLibrary(store, {
                subject,
                aesthetic: body.aesthetic,
                platform: shw.platform,
                productId: shw.productId,
              });
              report(85, "Applying generated photo to slide...");
              const latest = store.getSlideshow(id);
              if (latest && latest.slides[idx]) {
                const nextSlides = latest.slides.map((s, i) =>
                  i === idx ? { ...s, imageAssetId: gen.asset.id, imagePath: gen.asset.filePath } : s,
                );
                const updated = store.updateSlideshow(id, { slides: nextSlides });
                store.emitChange("asset.updated", gen.asset.id);
                return { asset: gen.asset, backend: gen.backend, slideshow: updated };
              }
              store.emitChange("asset.updated", gen.asset.id);
              return { asset: gen.asset, backend: gen.backend };
            },
          );
          sendJson(res, 202, job);
          return;
        }

        if (action === "mobile-share" && method === "POST") {
          let shw = store.getSlideshow(id);
          if (!shw) return sendJson(res, 404, { error: "Slideshow not found" });
          if (
            shw.renderedFiles.length !== shw.slides.length ||
            !shw.renderedFiles.every((f) => existsSync(f))
          ) {
            shw = (await renderSlideshowToDisk(store, shw.id)).slideshow;
          }
          const share = await mobileShare.createShare(shw, {
            exportDir: store.paths.exportDir(shw.id),
          });
          sendJson(res, 200, share);
          return;
        }

        if (action === "review" && method === "POST") {
          const shw = store.getSlideshow(id);
          if (!shw) return sendJson(res, 404, { error: "Slideshow not found" });
          const body = await readJsonBody<{
            provider?: "claude-cli" | "codex-cli" | "gemini-cli" | "local-openai";
          }>(req);
          const report = await reviewRenderedDeck(store, id, {
            provider: body.provider,
          });
          sendJson(res, 200, report);
          return;
        }

        if (action === "hook-variants" && method === "POST") {
          const shw = store.getSlideshow(id);
          if (!shw) return sendJson(res, 404, { error: "Slideshow not found" });
          const body = await readJsonBody<{
            slideIndex?: number;
            currentText?: string;
            voiceProfile?: string;
            provider?: "claude-cli" | "codex-cli" | "gemini-cli" | "local-openai";
          }>(req);
          const idx = Math.max(0, Math.min(shw.slides.length - 1, body.slideIndex ?? 0));
          const current =
            body.currentText?.trim() ||
            shw.slides[idx]?.texts.map((t) => t.text).join(" ").trim() ||
            shw.title;
          const settings = store.getSettings();
          const formulas = VIRAL_HOOK_FORMULAS.slice(0, 6)
            .map((f) => `- ${f.name}: ${f.pattern} (e.g. "${f.example}")`)
            .join("\n");
          const raw = await runTextCompletion({
            provider: body.provider ?? settings.aiProvider,
            model: settings.aiModel,
            localOpenAiUrl: settings.localOpenAiUrl,
            localOpenAiModel: settings.localOpenAiModel,
            system:
              'You generate 3 distinct viral TikTok A/B hook variants in strict JSON: {"variants":[{"formula":"...","text":"...","why":"..."}]}. Sound 100% like a real human creator. Zero em-dashes, zero AI clichés ("unlock", "elevate", "game-changer", "secret"). Keep each hook under 14 words.',
            prompt: `Deck title: ${shw.title}\nVoice: ${body.voiceProfile ?? "genz-casual"}\nCurrent slide #${idx + 1} text: "${current}"\n\nProven viral hook patterns:\n${formulas}\n\nGenerate 3 genuinely different hook angles as strict JSON.`,
          });
          const parsed = extractJsonObject<{
            variants?: Array<{ formula?: string; text?: string; why?: string }>;
          }>(raw);
          const variants = (parsed.variants ?? [])
            .filter((v) => typeof v?.text === "string" && v.text.trim().length > 0)
            .slice(0, 4)
            .map((v, i) => ({
              formula: v.formula?.trim() || `Angle ${i + 1}`,
              text: v.text!.trim(),
              why: v.why?.trim() || "",
            }));
          sendJson(res, 200, { variants });
          return;
        }

        if (action === "collage" && method === "POST") {
          const shw = store.getSlideshow(id);
          if (!shw) return sendJson(res, 404, { error: "Slideshow not found" });
          const body = await readJsonBody<{
            topic: string;
            itemCount?: number;
            aesthetic?: string;
            insertAt?: number;
            provider?: "claude-cli" | "codex-cli" | "gemini-cli" | "local-openai";
          }>(req);
          if (!body.topic?.trim()) return sendJson(res, 400, { error: "topic is required" });
          const job = jobs.enqueue(
            "slide.collage",
            `Collage "${body.topic.slice(0, 32)}"`,
            async (report) => {
              report(25, "Planning flat-lay collage & fetching Pinterest pieces...");
              const built = await buildCollageSlide(store, {
                topic: body.topic.trim(),
                itemCount: body.itemCount ?? 4,
                aesthetic: body.aesthetic?.trim() || undefined,
                fetchPieces: true,
                provider: body.provider,
              });
              report(88, "Inserting editable collage slide into deck...");
              const latest = store.getSlideshow(id);
              if (latest) {
                const insertIdx =
                  typeof body.insertAt === "number"
                    ? Math.max(0, Math.min(latest.slides.length, body.insertAt))
                    : latest.slides.length;
                const nextSlides = [...latest.slides];
                nextSlides.splice(insertIdx, 0, built.slide);
                const updated = store.updateSlideshow(id, { slides: nextSlides });
                store.emitChange("asset.updated");
                return { slide: built.slide, slideshow: updated, slideIndex: insertIdx };
              }
              return { slide: built.slide };
            },
          );
          sendJson(res, 202, job);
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
    await mobileShare.close();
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
