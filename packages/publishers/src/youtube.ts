import { existsSync, readFileSync, statSync } from "node:fs";
import type { Account, Slideshow, Store } from "@viraliz/core";
import { exportSlideshowVideo } from "@viraliz/renderer";

const YT_UPLOAD_URL =
  "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";

export type YouTubePrivacy = "public" | "unlisted" | "private";

export function connectYouTubeAccount(
  store: Store,
  input: {
    channelId: string;
    accessToken: string;
    refreshToken?: string | null;
    username?: string;
    displayName?: string;
    expiresInSec?: number;
  },
): Account {
  const handle = input.username?.replace(/^@/, "") ?? null;
  return store.upsertAccount({
    platform: "youtube",
    externalId: input.channelId.trim(),
    username: handle,
    displayName: input.displayName ?? (handle ? `@${handle}` : "YouTube Channel"),
    profileUrl: handle
      ? `https://www.youtube.com/@${handle}`
      : `https://www.youtube.com/channel/${input.channelId.trim()}`,
    scopes: "https://www.googleapis.com/auth/youtube.upload",
    expiresAt: input.expiresInSec ? Date.now() + input.expiresInSec * 1000 : null,
    tokens: {
      accessToken: input.accessToken.trim(),
      refreshToken: input.refreshToken?.trim() ?? null,
    },
  });
}

/**
 * Pure metadata builder for YouTube Shorts (<=100 char title, #Shorts tag,
 * and native `publishAt` offline scheduling). Exported for unit tests.
 */
export function buildYouTubeShortMetadata(
  slideshow: Pick<Slideshow, "title" | "caption" | "hashtags">,
  options?: {
    privacy?: YouTubePrivacy;
    publishAtIso?: string;
    categoryId?: string;
    madeForKids?: boolean;
  },
): {
  snippet: {
    title: string;
    description: string;
    tags: string[];
    categoryId: string;
  };
  status: {
    privacyStatus: YouTubePrivacy;
    selfDeclaredMadeForKids: boolean;
    publishAt?: string;
  };
} {
  const baseTags = slideshow.hashtags
    .map((h) => h.replace(/^#/, "").trim())
    .filter(Boolean);
  const tags = Array.from(new Set([...baseTags, "Shorts"]));

  const hasShortsTag = /#shorts\b/i.test(`${slideshow.title} ${slideshow.caption}`);
  const title = slideshow.title.trim().slice(0, 100);
  const hashLine = tags.map((t) => `#${t}`).join(" ");
  const description = [
    slideshow.caption.trim(),
    hasShortsTag ? hashLine : `${hashLine}`.trim(),
  ]
    .filter(Boolean)
    .join("\n\n")
    .slice(0, 5000);

  // YouTube requires privacyStatus="private" when publishAt is set
  const publishAt = options?.publishAtIso
    ? new Date(options.publishAtIso).toISOString()
    : undefined;
  const privacyStatus: YouTubePrivacy = publishAt
    ? "private"
    : (options?.privacy ?? "public");

  return {
    snippet: {
      title,
      description,
      tags,
      categoryId: options?.categoryId ?? "22", // People & Blogs
    },
    status: {
      privacyStatus,
      selfDeclaredMadeForKids: Boolean(options?.madeForKids),
      ...(publishAt ? { publishAt } : {}),
    },
  };
}

async function getFreshYouTubeAccessToken(
  store: Store,
  account: Account,
): Promise<string> {
  const tokens = store.getAccountTokens(account.id);
  if (!tokens?.accessToken) {
    throw new Error(`No access token stored for YouTube account ${account.id}`);
  }
  const now = Date.now();
  if (!account.expiresAt || account.expiresAt > now + 5 * 60_000) {
    return tokens.accessToken;
  }
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  if (!tokens.refreshToken || !clientId || !clientSecret) {
    return tokens.accessToken;
  }

  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: tokens.refreshToken,
      grant_type: "refresh_token",
    }),
    signal: AbortSignal.timeout(20_000),
  });
  const data = (await res.json().catch(() => null)) as {
    access_token?: string;
    expires_in?: number;
    error_description?: string;
  } | null;
  if (!res.ok || !data?.access_token) {
    throw new Error(data?.error_description ?? `Google OAuth refresh failed (${res.status})`);
  }

  store.upsertAccount({
    platform: "youtube",
    externalId: account.externalId,
    expiresAt: data.expires_in ? now + data.expires_in * 1000 : null,
    tokens: {
      accessToken: data.access_token,
      refreshToken: tokens.refreshToken,
    },
  });
  return data.access_token;
}

/**
 * Upload an exported 9:16 MP4 slideshow directly to YouTube Shorts via Data API v3
 * Resumable Upload. Zero cloud relay needed — supports native YouTube `publishAt`
 * offline scheduling.
 */
export async function publishToYouTubeShorts(
  store: Store,
  slideshowId: string,
  options: {
    accountId: string;
    privacy?: YouTubePrivacy;
    publishAtIso?: string;
    categoryId?: string;
  },
): Promise<{
  ok: boolean;
  videoId: string;
  url: string;
  privacyStatus: YouTubePrivacy;
  publishAt: string | null;
}> {
  let shw = store.getSlideshow(slideshowId);
  if (!shw) throw new Error(`Slideshow not found: ${slideshowId}`);
  const account = store.getAccount(options.accountId);
  if (!account || account.platform !== "youtube") {
    throw new Error(`YouTube account not found: ${options.accountId}`);
  }

  if (!shw.videoPath || !existsSync(shw.videoPath)) {
    const exported = await exportSlideshowVideo(store, shw.id);
    shw = store.getSlideshow(shw.id) ?? shw;
    shw.videoPath = exported.videoPath;
  }

  const accessToken = await getFreshYouTubeAccessToken(store, account);
  const metadata = buildYouTubeShortMetadata(shw, {
    privacy: options.privacy,
    publishAtIso: options.publishAtIso,
    categoryId: options.categoryId,
  });
  const fileSize = statSync(shw.videoPath).size;

  // Step 1: Initiate resumable upload session
  const initRes = await fetch(YT_UPLOAD_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json; charset=UTF-8",
      "X-Upload-Content-Length": String(fileSize),
      "X-Upload-Content-Type": "video/mp4",
    },
    body: JSON.stringify(metadata),
    signal: AbortSignal.timeout(30_000),
  });

  if (!initRes.ok) {
    throw new Error(
      `YouTube upload init failed (${initRes.status}): ${await initRes.text()}`,
    );
  }
  const uploadUrl = initRes.headers.get("location");
  if (!uploadUrl) {
    throw new Error("YouTube did not return a resumable upload Location header.");
  }

  // Step 2: Upload MP4 bytes
  const bytes = readFileSync(shw.videoPath);
  const putRes = await fetch(uploadUrl, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "video/mp4",
      "Content-Length": String(fileSize),
    },
    body: new Uint8Array(bytes),
    signal: AbortSignal.timeout(300_000),
  });

  const result = (await putRes.json().catch(() => null)) as {
    id?: string;
    error?: { message?: string };
  } | null;
  if (!putRes.ok || !result?.id) {
    throw new Error(
      result?.error?.message ?? `YouTube video upload failed (${putRes.status})`,
    );
  }

  store.updateSlideshow(shw.id, {
    status: metadata.status.publishAt ? "scheduled" : "posted",
    scheduledAt: metadata.status.publishAt ? Date.parse(metadata.status.publishAt) : null,
    postedAt: metadata.status.publishAt ? null : Date.now(),
    error: null,
  });

  return {
    ok: true,
    videoId: result.id,
    url: `https://youtube.com/shorts/${result.id}`,
    privacyStatus: metadata.status.privacyStatus,
    publishAt: metadata.status.publishAt ?? null,
  };
}
