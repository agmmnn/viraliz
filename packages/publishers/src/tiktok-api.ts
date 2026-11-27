import { existsSync, statSync } from "node:fs";
import { open } from "node:fs/promises";
import type {
  Account,
  PrivacyLevel,
  PublishMode,
  ScheduledJob,
  Store,
} from "@viraliz/core";
import {
  exportSlideshowVideo,
  renderSlideshowToDisk,
} from "@viraliz/renderer";
import {
  cancelRemoteSchedule,
  createRemoteSchedule,
  deleteRelayKeys,
  relayJson,
  resolveRelayConfig,
  uploadFileToRelay,
} from "./relay-client.ts";

const TIKTOK_API = "https://open.tiktokapis.com/v2";
const ACTIVE_USER_CAP = "reached_active_user_cap";
const CHUNK_BYTES = 10 * 1024 * 1024; // 10 MB

export class TikTokApiError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly httpStatus: number,
  ) {
    super(message);
  }
}

export function describeTikTokError(code: string, fallback?: string): string {
  switch (code) {
    case ACTIVE_USER_CAP:
      return "TikTok daily direct-post user cap reached; automatically rerouting to TikTok Inbox Drafts.";
    case "unaudited_client_can_only_post_to_private_accounts":
      return "TikTok app is not audited yet; use postMode='draft' (Inbox) or a private account until approved.";
    case "url_ownership_unverified":
      return "TikTok rejected image URLs: verify your Cloudflare Relay domain in TikTok Developer Portal.";
    case "spam_risk_too_many_pending_share":
      return "TikTok drafts inbox is full (max 5 pending drafts/day). Clear or publish drafts in the TikTok app.";
    case "spam_risk_too_many_posts":
      return "Account hit TikTok's daily API posting limit. Try again tomorrow.";
    case "access_token_invalid":
    case "scope_not_authorized":
      return "TikTok access token is invalid or missing scope. Reconnect the account.";
    case "rate_limit_exceeded":
      return "TikTok rate limit exceeded. Wait a minute and retry.";
    default:
      return fallback || `TikTok API error (${code})`;
  }
}

/** TikTok FILE_UPLOAD chunking rules: <=20 MB single chunk, else 10 MB chunks with remainder in final chunk. */
export function planVideoChunks(sizeBytes: number): {
  size: number;
  chunkSize: number;
  chunks: number;
} {
  if (sizeBytes <= 2 * CHUNK_BYTES) {
    return { size: sizeBytes, chunkSize: sizeBytes, chunks: 1 };
  }
  return {
    size: sizeBytes,
    chunkSize: CHUNK_BYTES,
    chunks: Math.floor(sizeBytes / CHUNK_BYTES),
  };
}

export async function getFreshTikTokAccessToken(
  store: Store,
  account: Account,
): Promise<string> {
  const tokens = store.getAccountTokens(account.id);
  if (!tokens?.accessToken) {
    throw new Error(`No stored tokens for TikTok account ${account.id}. Reconnect it.`);
  }
  const now = Date.now();
  if (!account.expiresAt || account.expiresAt > now + 5 * 60_000) {
    return tokens.accessToken;
  }
  if (!tokens.refreshToken) {
    throw new Error("TikTok access token expired and no refresh token is stored.");
  }

  const cfg = resolveRelayConfig(store);
  const refreshed = await relayJson<{
    access_token: string;
    refresh_token?: string;
    expires_in: number;
    refresh_expires_in?: number;
  }>(cfg, "/api/tiktok/refresh", {
    json: { refreshToken: tokens.refreshToken },
  });

  store.upsertAccount({
    platform: "tiktok",
    externalId: account.externalId,
    expiresAt: now + refreshed.expires_in * 1000,
    refreshExpiresAt: refreshed.refresh_expires_in
      ? now + refreshed.refresh_expires_in * 1000
      : account.refreshExpiresAt,
    tokens: {
      accessToken: refreshed.access_token,
      refreshToken: refreshed.refresh_token ?? tokens.refreshToken,
    },
  });
  return refreshed.access_token;
}

/** Exchange a one-time OAuth claim code returned by your Cloudflare Relay into a saved TikTok account. */
export async function claimTikTokAccountFromRelay(
  store: Store,
  state: string,
  code: string,
): Promise<Account> {
  const cfg = resolveRelayConfig(store);
  const res = await relayJson<{
    token: {
      open_id: string;
      access_token: string;
      refresh_token?: string;
      expires_in: number;
      refresh_expires_in?: number;
      scope?: string;
    };
    profile?: {
      username?: string;
      display_name?: string;
      profile_deep_link?: string;
    };
  }>(cfg, "/api/tiktok/claim", { json: { state, code } });

  const now = Date.now();
  return store.upsertAccount({
    platform: "tiktok",
    externalId: res.token.open_id,
    username: res.profile?.username ?? null,
    displayName: res.profile?.display_name ?? res.profile?.username ?? "TikTok Account",
    profileUrl:
      res.profile?.profile_deep_link ??
      (res.profile?.username ? `https://www.tiktok.com/@${res.profile.username}` : null),
    scopes: res.token.scope ?? "",
    expiresAt: now + res.token.expires_in * 1000,
    refreshExpiresAt: res.token.refresh_expires_in
      ? now + res.token.refresh_expires_in * 1000
      : null,
    tokens: {
      accessToken: res.token.access_token,
      refreshToken: res.token.refresh_token ?? null,
    },
  });
}

async function initPhotoPost(
  accessToken: string,
  input: {
    title: string;
    caption: string;
    photoUrls: string[];
    postMode: PublishMode;
    privacyLevel: PrivacyLevel;
    autoAddMusic: boolean;
  },
): Promise<string> {
  const direct = input.postMode === "direct";
  const res = await fetch(`${TIKTOK_API}/post/publish/content/init/`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json; charset=UTF-8",
    },
    body: JSON.stringify({
      media_type: "PHOTO",
      post_mode: direct ? "DIRECT_POST" : "MEDIA_UPLOAD",
      post_info: {
        title: input.title.slice(0, 90),
        ...(input.caption ? { description: input.caption.slice(0, 4000) } : {}),
        ...(direct
          ? {
              privacy_level: input.privacyLevel,
              auto_add_music: input.autoAddMusic,
              disable_comment: false,
            }
          : {}),
      },
      source_info: {
        source: "PULL_FROM_URL",
        photo_images: input.photoUrls,
        photo_cover_index: 0,
      },
    }),
    signal: AbortSignal.timeout(60_000),
  });

  const data = (await res.json().catch(() => null)) as {
    data?: { publish_id?: string };
    error?: { code?: string; message?: string };
  } | null;

  if (!data || (data.error?.code && data.error.code !== "ok")) {
    const code = data?.error?.code ?? `http_${res.status}`;
    throw new TikTokApiError(
      describeTikTokError(code, data?.error?.message),
      code,
      res.status,
    );
  }
  if (!data.data?.publish_id) {
    throw new Error("TikTok did not return a publish_id");
  }
  return data.data.publish_id;
}

async function pollPublishStatus(
  accessToken: string,
  publishId: string,
  timeoutMs = 180_000,
): Promise<{ status: string; postIds: string[]; failReason?: string }> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    await new Promise((r) => setTimeout(r, 2500));
    const res = await fetch(`${TIKTOK_API}/post/publish/status/fetch/`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json; charset=UTF-8",
      },
      body: JSON.stringify({ publish_id: publishId }),
      signal: AbortSignal.timeout(30_000),
    });
    const data = (await res.json().catch(() => null)) as {
      data?: {
        status?: string;
        fail_reason?: string;
        publicaly_available_post_id?: string[];
      };
      error?: { code?: string; message?: string };
    } | null;

    if (!data || (data.error?.code && data.error.code !== "ok")) continue;
    const status = data.data?.status ?? "UNKNOWN";
    if (status === "PUBLISH_COMPLETE" || status === "SEND_TO_USER_INBOX") {
      return {
        status,
        postIds: data.data?.publicaly_available_post_id ?? [],
      };
    }
    if (status === "FAILED") {
      const reason = data.data?.fail_reason ?? "unknown_failure";
      throw new TikTokApiError(describeTikTokError(reason), reason, 200);
    }
  }
  return { status: "TIMEOUT", postIds: [] };
}

function formatFullCaption(caption: string, hashtags: string[]): string {
  const tags = hashtags.map((h) => `#${h.replace(/^#/, "")}`).join(" ");
  return [caption.trim(), tags].filter(Boolean).join(" ").trim();
}

/**
 * Publish a rendered photo slideshow via the official TikTok Content Posting API v2.
 * Uses your self-hosted Cloudflare R2 relay for TikTok's required PULL_FROM_URL hosting,
 * automatically falls back to TikTok Inbox Drafts if `reached_active_user_cap` is hit,
 * and cleans up temporary R2 objects after TikTok finishes pulling them.
 */
export async function publishPhotoSlideshowViaTikTokApi(
  store: Store,
  slideshowId: string,
  options: {
    accountId: string;
    postMode?: PublishMode;
    privacyLevel?: PrivacyLevel;
    autoAddMusic?: boolean;
  },
): Promise<{
  ok: boolean;
  publishId: string;
  status: string;
  reroutedToDraft: boolean;
  postIds: string[];
  soundPageUrl: string | null;
}> {
  let shw = store.getSlideshow(slideshowId);
  if (!shw) throw new Error(`Slideshow not found: ${slideshowId}`);
  const account = store.getAccount(options.accountId);
  if (!account) throw new Error(`TikTok account not found: ${options.accountId}`);

  if (
    shw.renderedFiles.length !== shw.slides.length ||
    !shw.renderedFiles.every((f) => existsSync(f))
  ) {
    shw = (await renderSlideshowToDisk(store, shw.id)).slideshow;
  }

  const cfg = resolveRelayConfig(store);
  const accessToken = await getFreshTikTokAccessToken(store, account);

  const uploaded = await Promise.all(
    shw.renderedFiles.map((f) =>
      uploadFileToRelay(cfg, f, {
        prefix: "now",
        contentType: "image/jpeg",
        ext: "jpg",
      }),
    ),
  );
  const keys = uploaded.map((u) => u.key);
  const photoUrls = uploaded.map((u) => u.publicUrl);
  const fullCaption = formatFullCaption(shw.caption, shw.hashtags);
  const requestedMode: PublishMode = options.postMode ?? "draft";
  const privacyLevel: PrivacyLevel = options.privacyLevel ?? "PUBLIC_TO_EVERYONE";

  let reroutedToDraft = false;
  try {
    const attempt = (mode: PublishMode) =>
      initPhotoPost(accessToken, {
        title: shw!.title,
        caption: fullCaption,
        photoUrls,
        postMode: mode,
        privacyLevel,
        autoAddMusic: options.autoAddMusic ?? false,
      });

    let publishId: string;
    try {
      publishId = await attempt(requestedMode);
    } catch (e) {
      if (
        requestedMode === "direct" &&
        e instanceof TikTokApiError &&
        e.code === ACTIVE_USER_CAP
      ) {
        reroutedToDraft = true;
        publishId = await attempt("draft");
      } else {
        throw e;
      }
    }

    let result;
    try {
      result = await pollPublishStatus(accessToken, publishId);
    } catch (e) {
      if (
        !reroutedToDraft &&
        requestedMode === "direct" &&
        e instanceof TikTokApiError &&
        e.code === ACTIVE_USER_CAP
      ) {
        reroutedToDraft = true;
        publishId = await attempt("draft");
        result = await pollPublishStatus(accessToken, publishId);
      } else {
        throw e;
      }
    }

    store.updateSlideshow(shw.id, {
      status: "posted",
      postedAt: Date.now(),
      error: null,
    });

    if (result.status !== "TIMEOUT") {
      await deleteRelayKeys(cfg, keys);
    }

    return {
      ok: true,
      publishId,
      status: result.status,
      reroutedToDraft,
      postIds: result.postIds,
      soundPageUrl: shw.music?.pageUrl ?? null,
    };
  } catch (e) {
    await deleteRelayKeys(cfg, keys);
    store.updateSlideshow(shw.id, {
      status: "failed",
      error: e instanceof Error ? e.message : String(e),
    });
    throw e;
  }
}

/**
 * Publish an exported MP4 slideshow video directly via TikTok FILE_UPLOAD (no R2 relay needed!).
 */
export async function publishVideoViaTikTokApi(
  store: Store,
  slideshowId: string,
  options: {
    accountId: string;
    postMode?: PublishMode;
    privacyLevel?: PrivacyLevel;
  },
): Promise<{
  ok: boolean;
  publishId: string;
  status: string;
  postIds: string[];
}> {
  let shw = store.getSlideshow(slideshowId);
  if (!shw) throw new Error(`Slideshow not found: ${slideshowId}`);
  const account = store.getAccount(options.accountId);
  if (!account) throw new Error(`TikTok account not found: ${options.accountId}`);

  if (!shw.videoPath || !existsSync(shw.videoPath)) {
    const exported = await exportSlideshowVideo(store, shw.id);
    shw = store.getSlideshow(shw.id) ?? shw;
    shw.videoPath = exported.videoPath;
  }

  const size = statSync(shw.videoPath).size;
  const plan = planVideoChunks(size);
  const accessToken = await getFreshTikTokAccessToken(store, account);
  const direct = (options.postMode ?? "draft") === "direct";
  const fullCaption = formatFullCaption(shw.caption, shw.hashtags);

  const initRes = await fetch(
    `${TIKTOK_API}/post/publish/${direct ? "" : "inbox/"}video/init/`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json; charset=UTF-8",
      },
      body: JSON.stringify({
        ...(direct
          ? {
              post_info: {
                title: fullCaption.slice(0, 2200),
                privacy_level: options.privacyLevel ?? "PUBLIC_TO_EVERYONE",
                disable_comment: false,
              },
            }
          : {}),
        source_info: {
          source: "FILE_UPLOAD",
          video_size: plan.size,
          chunk_size: plan.chunkSize,
          total_chunk_count: plan.chunks,
        },
      }),
      signal: AbortSignal.timeout(60_000),
    },
  );

  const initData = (await initRes.json().catch(() => null)) as {
    data?: { publish_id?: string; upload_url?: string };
    error?: { code?: string; message?: string };
  } | null;

  if (!initData || (initData.error?.code && initData.error.code !== "ok")) {
    const code = initData?.error?.code ?? `http_${initRes.status}`;
    throw new TikTokApiError(
      describeTikTokError(code, initData?.error?.message),
      code,
      initRes.status,
    );
  }

  const publishId = initData.data?.publish_id;
  const uploadUrl = initData.data?.upload_url;
  if (!publishId || !uploadUrl) {
    throw new Error("TikTok did not return upload_url/publish_id for video.");
  }

  const handle = await open(shw.videoPath, "r");
  try {
    for (let i = 0; i < plan.chunks; i++) {
      const start = i * plan.chunkSize;
      const end = i === plan.chunks - 1 ? plan.size - 1 : start + plan.chunkSize - 1;
      const buf = Buffer.allocUnsafe(end - start + 1);
      await handle.read(buf, 0, buf.length, start);
      const putRes = await fetch(uploadUrl, {
        method: "PUT",
        headers: {
          "Content-Type": "video/mp4",
          "Content-Range": `bytes ${start}-${end}/${plan.size}`,
        },
        body: new Uint8Array(buf),
      });
      if (![200, 201, 206].includes(putRes.status)) {
        throw new Error(`TikTok video chunk ${i + 1} rejected (${putRes.status})`);
      }
    }
  } finally {
    await handle.close();
  }

  const result = await pollPublishStatus(accessToken, publishId, 300_000);
  store.updateSlideshow(shw.id, {
    status: "posted",
    postedAt: Date.now(),
    error: null,
  });

  return {
    ok: true,
    publishId,
    status: result.status,
    postIds: result.postIds,
  };
}

/**
 * Schedule a slideshow on the self-hosted Cloudflare Workers + R2 relay so it
 * publishes automatically at `scheduledAt` even when your Mac is asleep/off.
 */
export async function scheduleViaCloudflareRelay(
  store: Store,
  slideshowId: string,
  options: {
    accountId: string;
    scheduledAt: number;
    postMode?: PublishMode;
    privacyLevel?: PrivacyLevel;
    mediaFormat?: "photos" | "video";
    autoAddMusic?: boolean;
  },
): Promise<ScheduledJob> {
  let shw = store.getSlideshow(slideshowId);
  if (!shw) throw new Error(`Slideshow not found: ${slideshowId}`);
  const account = store.getAccount(options.accountId);
  if (!account) throw new Error(`TikTok account not found: ${options.accountId}`);

  const cfg = resolveRelayConfig(store);
  const accessToken = await getFreshTikTokAccessToken(store, account);
  const storedTokens = store.getAccountTokens(account.id);
  const mediaFormat = options.mediaFormat ?? "photos";
  const postMode = options.postMode ?? "draft";
  const privacyLevel = options.privacyLevel ?? "PUBLIC_TO_EVERYONE";

  let imageKeys: string[] | undefined;
  let videoKey: string | undefined;

  if (mediaFormat === "video") {
    if (!shw.videoPath || !existsSync(shw.videoPath)) {
      const exported = await exportSlideshowVideo(store, shw.id);
      shw = store.getSlideshow(shw.id) ?? shw;
      shw.videoPath = exported.videoPath;
    }
    const up = await uploadFileToRelay(cfg, shw.videoPath, {
      prefix: "scheduled",
      contentType: "video/mp4",
      ext: "mp4",
    });
    videoKey = up.key;
  } else {
    if (
      shw.renderedFiles.length !== shw.slides.length ||
      !shw.renderedFiles.every((f) => existsSync(f))
    ) {
      shw = (await renderSlideshowToDisk(store, shw.id)).slideshow;
    }
    const ups = await Promise.all(
      shw.renderedFiles.map((f) =>
        uploadFileToRelay(cfg, f, {
          prefix: "scheduled",
          contentType: "image/jpeg",
          ext: "jpg",
        }),
      ),
    );
    imageKeys = ups.map((u) => u.key);
  }

  const remote = await createRemoteSchedule(cfg, {
    id: shw.id,
    title: shw.title,
    caption: formatFullCaption(shw.caption, shw.hashtags),
    imageKeys,
    videoKey,
    postMode,
    privacyLevel,
    autoAddMusic: options.autoAddMusic ?? false,
    scheduledAt: options.scheduledAt,
    tokens: {
      accessToken,
      refreshToken: storedTokens?.refreshToken ?? null,
      expiresAt: account.expiresAt,
    },
  });

  return store.createScheduledJob({
    slideshowId: shw.id,
    accountId: account.id,
    target: "tiktok-api",
    postMode,
    privacyLevel,
    mediaFormat,
    scheduledAt: remote.job.scheduledAt,
    remoteJobId: remote.job.id,
  });
}

export async function cancelScheduledJob(
  store: Store,
  jobId: string,
): Promise<ScheduledJob> {
  const job = store.getScheduledJob(jobId);
  if (!job) throw new Error(`Scheduled job not found: ${jobId}`);

  if (job.remoteJobId) {
    try {
      const cfg = resolveRelayConfig(store);
      await cancelRemoteSchedule(cfg, job.remoteJobId);
    } catch {
      // Allow local cancellation even if relay is unreachable
    }
  }

  const updated =
    store.updateScheduledJob(job.id, { status: "cancelled" }) ?? job;
  store.updateSlideshow(job.slideshowId, {
    status: "rendered",
    scheduledAt: null,
  });
  return updated;
}
