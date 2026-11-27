import { existsSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { Account, Store } from "@viraliz/core";
import {
  exportSlideshowVideo,
  renderSlideshowToDisk,
} from "@viraliz/renderer";
import {
  deleteRelayKeys,
  resolveRelayConfig,
  uploadFileToRelay,
} from "./relay-client.ts";

const DEFAULT_IG_GRAPH_BASE = "https://graph.instagram.com/v22.0";
const MAX_CAROUSEL_ITEMS = 10;

export function connectInstagramAccount(
  store: Store,
  input: {
    igUserId: string;
    accessToken: string;
    username?: string;
    displayName?: string;
  },
): Account {
  const handle = input.username?.replace(/^@/, "") ?? null;
  return store.upsertAccount({
    platform: "instagram",
    externalId: input.igUserId.trim(),
    username: handle,
    displayName: input.displayName ?? (handle ? `@${handle}` : "Instagram Account"),
    profileUrl: handle ? `https://www.instagram.com/${handle}/` : null,
    scopes: "instagram_basic,instagram_content_publish",
    tokens: {
      accessToken: input.accessToken.trim(),
      refreshToken: null,
    },
  });
}

export function buildInstagramCaption(
  caption: string,
  hashtags: string[],
): string {
  const tags = hashtags.map((h) => `#${h.replace(/^#/, "")}`).join(" ");
  return [caption.trim(), tags].filter(Boolean).join("\n\n").slice(0, 2200);
}

async function igGraphPost<T>(
  baseUrl: string,
  path: string,
  params: Record<string, string>,
): Promise<T> {
  const res = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params),
    signal: AbortSignal.timeout(45_000),
  });
  const data = (await res.json().catch(() => null)) as
    | (T & { error?: { message?: string; code?: number } })
    | null;
  if (!res.ok || !data || data.error) {
    throw new Error(
      data?.error?.message ?? `Instagram Graph API ${path} failed (${res.status})`,
    );
  }
  return data;
}

async function waitForIgContainer(
  baseUrl: string,
  containerId: string,
  accessToken: string,
  timeoutMs = 120_000,
): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const res = await fetch(
      `${baseUrl}/${encodeURIComponent(containerId)}?${new URLSearchParams({
        fields: "status_code,status",
        access_token: accessToken,
      })}`,
      { signal: AbortSignal.timeout(20_000) },
    );
    const data = (await res.json().catch(() => null)) as {
      status_code?: string;
      status?: string;
      error?: { message?: string };
    } | null;
    if (data?.error) throw new Error(data.error.message ?? "IG container status error");
    const status = data?.status_code ?? "IN_PROGRESS";
    if (status === "FINISHED" || status === "PUBLISHED") return;
    if (status === "ERROR" || status === "EXPIRED") {
      throw new Error(`Instagram media processing failed (${status}): ${data?.status ?? ""}`);
    }
    await new Promise((r) => setTimeout(r, 2500));
  }
  throw new Error(`Timed out waiting for Instagram container ${containerId}`);
}

/**
 * Publish a slideshow to Instagram as either a multi-image CAROUSEL (2-10 slides)
 * or a single REELS video via Instagram Graph API.
 * Uses the self-hosted Cloudflare R2 relay for public image/video URLs and deletes them after publish.
 */
export async function publishToInstagram(
  store: Store,
  slideshowId: string,
  options: {
    accountId: string;
    format?: "carousel" | "reels";
    /** Re-render 9:16 decks at native Instagram 4:5 (1080x1350) without overwriting TikTok renders (default true). */
    reRenderAs4x5?: boolean;
    graphBaseUrl?: string;
  },
): Promise<{
  ok: boolean;
  format: "carousel" | "reels";
  mediaId: string;
  slideCount: number;
}> {
  let shw = store.getSlideshow(slideshowId);
  if (!shw) throw new Error(`Slideshow not found: ${slideshowId}`);
  const account = store.getAccount(options.accountId);
  if (!account || account.platform !== "instagram") {
    throw new Error(`Instagram account not found: ${options.accountId}`);
  }
  const tokens = store.getAccountTokens(account.id);
  if (!tokens?.accessToken) {
    throw new Error(`No access token stored for Instagram account ${account.id}`);
  }

  const baseUrl = (options.graphBaseUrl ?? DEFAULT_IG_GRAPH_BASE).replace(/\/$/, "");
  const format = options.format ?? "carousel";
  const cfg = resolveRelayConfig(store);
  const caption = buildInstagramCaption(shw.caption, shw.hashtags);
  const uploadedKeys: string[] = [];
  let tempDirToClean: string | null = null;

  try {
    if (format === "reels") {
      if (!shw.videoPath || !existsSync(shw.videoPath)) {
        const exported = await exportSlideshowVideo(store, shw.id);
        shw = store.getSlideshow(shw.id) ?? shw;
        shw.videoPath = exported.videoPath;
      }
      const up = await uploadFileToRelay(cfg, shw.videoPath, {
        prefix: "now",
        contentType: "video/mp4",
        ext: "mp4",
      });
      uploadedKeys.push(up.key);

      const container = await igGraphPost<{ id: string }>(
        baseUrl,
        `/${encodeURIComponent(account.externalId)}/media`,
        {
          media_type: "REELS",
          video_url: up.publicUrl,
          caption,
          access_token: tokens.accessToken,
        },
      );
      await waitForIgContainer(baseUrl, container.id, tokens.accessToken, 180_000);
      const published = await igGraphPost<{ id: string }>(
        baseUrl,
        `/${encodeURIComponent(account.externalId)}/media_publish`,
        {
          creation_id: container.id,
          access_token: tokens.accessToken,
        },
      );
      store.updateSlideshow(shw.id, { status: "posted", postedAt: Date.now(), error: null });
      return { ok: true, format: "reels", mediaId: published.id, slideCount: shw.slides.length };
    }

    // Carousel mode (2..10 images; single image uses standard photo publish)
    let filesToUpload = shw.renderedFiles;
    const shouldRender4x5 =
      options.reRenderAs4x5 !== false && shw.platform === "tiktok-9x16";

    if (shouldRender4x5) {
      const igDir = join(store.paths.exportDir(shw.id), "ig-4x5-tmp");
      mkdirSync(igDir, { recursive: true });
      tempDirToClean = igDir;
      const prevPlatform = shw.platform;
      const prevRenders = shw.renderedFiles;
      store.updateSlideshow(shw.id, { platform: "instagram-4x5" });
      try {
        const res = await renderSlideshowToDisk(store, shw.id, { outputDir: igDir });
        filesToUpload = res.files;
      } finally {
        // Restore original TikTok platform & renderedFiles pointers
        store.updateSlideshow(shw.id, {
          platform: prevPlatform,
          renderedFiles: prevRenders,
        });
      }
    } else if (
      filesToUpload.length !== shw.slides.length ||
      !filesToUpload.every((f) => existsSync(f))
    ) {
      filesToUpload = (await renderSlideshowToDisk(store, shw.id)).files;
    }

    const capped = filesToUpload.slice(0, MAX_CAROUSEL_ITEMS);
    const uploads = await Promise.all(
      capped.map((f) =>
        uploadFileToRelay(cfg, f, {
          prefix: "now",
          contentType: "image/jpeg",
          ext: "jpg",
        }),
      ),
    );
    uploadedKeys.push(...uploads.map((u) => u.key));

    let creationId: string;
    if (uploads.length === 1) {
      const single = await igGraphPost<{ id: string }>(
        baseUrl,
        `/${encodeURIComponent(account.externalId)}/media`,
        {
          image_url: uploads[0].publicUrl,
          caption,
          access_token: tokens.accessToken,
        },
      );
      creationId = single.id;
    } else {
      const childIds: string[] = [];
      for (const up of uploads) {
        const child = await igGraphPost<{ id: string }>(
          baseUrl,
          `/${encodeURIComponent(account.externalId)}/media`,
          {
            image_url: up.publicUrl,
            is_carousel_item: "true",
            access_token: tokens.accessToken,
          },
        );
        childIds.push(child.id);
      }

      const carousel = await igGraphPost<{ id: string }>(
        baseUrl,
        `/${encodeURIComponent(account.externalId)}/media`,
        {
          media_type: "CAROUSEL",
          children: childIds.join(","),
          caption,
          access_token: tokens.accessToken,
        },
      );
      creationId = carousel.id;
    }

    await waitForIgContainer(baseUrl, creationId, tokens.accessToken);
    const published = await igGraphPost<{ id: string }>(
      baseUrl,
      `/${encodeURIComponent(account.externalId)}/media_publish`,
      {
        creation_id: creationId,
        access_token: tokens.accessToken,
      },
    );

    store.updateSlideshow(shw.id, { status: "posted", postedAt: Date.now(), error: null });
    return {
      ok: true,
      format: "carousel",
      mediaId: published.id,
      slideCount: uploads.length,
    };
  } finally {
    await deleteRelayKeys(cfg, uploadedKeys);
    if (tempDirToClean) {
      rmSync(tempDirToClean, { recursive: true, force: true });
    }
  }
}
