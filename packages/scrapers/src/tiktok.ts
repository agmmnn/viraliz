import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Asset, MusicTrack, Store } from "@viraliz/core";
import { downloadImageToLibrary } from "./pinterest.ts";
import { DESKTOP_UA, openBrowserSession } from "./profiles.ts";

export interface ScrapedTikTokPost {
  postId: string;
  handle: string;
  url: string;
  title: string;
  description: string;
  hashtags: string[];
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  followers: number | null;
  /** Epoch milliseconds when the TikTok post was created (if reported by TikTok JSON). */
  createTime: number | null;
  /** Virality multiplier = views / followers (e.g. 50.0 means 50x more views than followers). */
  viralityRatio: number | null;
  slideImageUrls: string[];
  music: MusicTrack | null;
}

export function buildTikTokMusicPageUrl(title: string, id: string): string {
  const slug =
    title
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^\p{L}\p{N}\s-]/gu, "")
      .trim()
      .replace(/\s+/g, "-") || "original-sound";
  return `https://www.tiktok.com/music/${encodeURIComponent(slug)}-${id}`;
}

/**
 * Pure parser for TikTok itemStruct JSON (from either `__UNIVERSAL_DATA_FOR_REHYDRATION__`
 * or `/api/item/detail/` network payloads). Exported for deterministic unit tests.
 */
export function parseTikTokItemStruct(
  item: Record<string, unknown>,
  fallbackUrl = "",
): ScrapedTikTokPost | null {
  const id = String(item.id ?? "").trim();
  if (!id) return null;

  const author = (item.author as Record<string, unknown> | undefined) ?? {};
  const authorStats = (item.authorStats as Record<string, unknown> | undefined) ?? {};
  const stats = (item.stats as Record<string, unknown> | undefined) ?? {};
  const imagePost = item.imagePost as
    | {
        title?: string;
        images?: Array<{ imageURL?: { urlList?: string[] } }>;
      }
    | undefined;

  const handle = String(author.uniqueId ?? author.nickname ?? "unknown").replace(/^@/, "");
  const desc = String(item.desc ?? "").trim();
  const title = String(imagePost?.title ?? desc.split("\n")[0] ?? "").trim().slice(0, 90);

  const challenges = (item.challenges as Array<{ title?: string }> | undefined) ?? [];
  const textExtra = (item.textExtra as Array<{ hashtagName?: string }> | undefined) ?? [];
  const hashtags = Array.from(
    new Set(
      [
        ...challenges.map((c) => c.title),
        ...textExtra.map((t) => t.hashtagName),
        ...(desc.match(/#([\p{L}\p{N}_]+)/gu) ?? []).map((h) => h.slice(1)),
      ]
        .filter((h): h is string => Boolean(h?.trim()))
        .map((h) => h.trim().toLowerCase()),
    ),
  );

  const slideImageUrls: string[] = [];
  if (imagePost?.images?.length) {
    for (const img of imagePost.images) {
      const candidates = img.imageURL?.urlList ?? [];
      // Prefer JPEG/WebP direct CDN URL (skip HEIC when alternatives exist)
      const best =
        candidates.find((u) => !u.includes(".heic") && (u.includes(".jpeg") || u.includes(".jpg") || u.includes(".webp"))) ??
        candidates[0];
      if (best) slideImageUrls.push(best);
    }
  } else {
    const video = item.video as { cover?: string; originCover?: string } | undefined;
    const cover = video?.originCover ?? video?.cover;
    if (cover) slideImageUrls.push(cover);
  }

  const num = (v: unknown): number | null =>
    typeof v === "number" && Number.isFinite(v) ? v : null;

  const rawMusic = item.music as Record<string, unknown> | undefined;
  let music: MusicTrack | null = null;
  if (rawMusic && rawMusic.id) {
    const musicId = String(rawMusic.id).trim();
    const musicTitle = String(rawMusic.title ?? "original sound").trim() || "original sound";
    const playUrl =
      typeof rawMusic.playUrl === "string" && rawMusic.playUrl.startsWith("http")
        ? rawMusic.playUrl
        : null;
    music = {
      id: musicId,
      title: musicTitle,
      author: typeof rawMusic.authorName === "string" ? rawMusic.authorName : null,
      durationSec: num(rawMusic.duration),
      pageUrl: buildTikTokMusicPageUrl(musicTitle, musicId),
      playUrl,
      localPath: null,
    };
  }

  const views = num(stats.playCount);
  const followers = num(authorStats.followerCount);
  const rawCreateTime =
    typeof item.createTime === "number"
      ? item.createTime
      : typeof item.createTime === "string" && /^\d+$/.test(item.createTime)
        ? Number.parseInt(item.createTime, 10)
        : null;
  const createTime =
    rawCreateTime && rawCreateTime > 0
      ? rawCreateTime > 1e12
        ? rawCreateTime
        : rawCreateTime * 1000
      : null;
  const viralityRatio =
    views !== null && followers !== null && followers > 0
      ? Math.round((views / followers) * 100) / 100
      : null;

  return {
    postId: id,
    handle,
    url:
      fallbackUrl ||
      `https://www.tiktok.com/@${handle}/${imagePost?.images?.length ? "photo" : "video"}/${id}`,
    title,
    description: desc,
    hashtags,
    views,
    likes: num(stats.diggCount),
    comments: num(stats.commentCount),
    shares: num(stats.shareCount),
    followers,
    createTime,
    viralityRatio,
    slideImageUrls,
    music,
  };
}

/** Extract `itemStruct` from TikTok's SSR rehydration JSON object. */
export function extractItemFromRehydration(
  rehydration: Record<string, unknown>,
): Record<string, unknown> | null {
  const scope = rehydration["__DEFAULT_SCOPE__"] as Record<string, unknown> | undefined;
  if (!scope) return null;

  for (const key of [
    "webapp.video-detail",
    "webapp.photo-detail",
    "webapp.reflow.video.detail",
  ]) {
    const block = scope[key] as
      | { itemInfo?: { itemStruct?: Record<string, unknown> } }
      | undefined;
    if (block?.itemInfo?.itemStruct) {
      return block.itemInfo.itemStruct;
    }
  }
  return null;
}

export async function downloadTikTokAudio(
  store: Store,
  music: MusicTrack,
): Promise<MusicTrack> {
  if (!music.playUrl) return music;
  const dest = join(store.paths.audio, `tiktok-${music.id}.mp3`);
  if (existsSync(dest)) {
    return { ...music, localPath: dest };
  }
  try {
    const res = await fetch(music.playUrl, {
      headers: {
        "User-Agent": DESKTOP_UA,
        Referer: "https://www.tiktok.com/",
      },
      signal: AbortSignal.timeout(25_000),
    });
    if (!res.ok) return music;
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length < 2048) return music;
    writeFileSync(dest, bytes);
    return { ...music, localPath: dest };
  } catch {
    return music;
  }
}

/**
 * Load a TikTok photo slideshow or video URL (supports full and short vm.tiktok.com/t links)
 * via headless Playwright using the user's persistent TikTok profile, extract metadata,
 * slide image URLs, and music track (+ canonical https://www.tiktok.com/music/... URL),
 * and optionally download slide images and audio locally.
 */
export async function scrapeTikTokPost(
  store: Store,
  inputUrl: string,
  options?: { downloadSlides?: boolean; downloadAudio?: boolean; timeoutMs?: number },
): Promise<{ post: ScrapedTikTokPost; assets: Asset[] }> {
  const timeoutMs = options?.timeoutMs ?? 35_000;
  const session = await openBrowserSession(store, "tiktok", { headless: true });
  const page = session.page;

  let apiItemStruct: Record<string, unknown> | null = null;

  page.on("response", async (res) => {
    try {
      const url = res.url();
      if (!url.includes("/api/item/detail") && !url.includes("/api/post/")) return;
      const json = (await res.json().catch(() => null)) as
        | { itemInfo?: { itemStruct?: Record<string, unknown> } }
        | null;
      if (json?.itemInfo?.itemStruct) {
        apiItemStruct = json.itemInfo.itemStruct;
      }
    } catch {}
  });

  let finalUrl = inputUrl;
  let domRehydration: Record<string, unknown> | null = null;

  try {
    await page.goto(inputUrl, { waitUntil: "domcontentloaded", timeout: timeoutMs });
    await page.waitForTimeout(3000);
    finalUrl = page.url();

    domRehydration = await page
      .evaluate(() => {
        const el = document.getElementById("__UNIVERSAL_DATA_FOR_REHYDRATION__");
        if (!el?.textContent) return null;
        try {
          return JSON.parse(el.textContent) as Record<string, unknown>;
        } catch {
          return null;
        }
      })
      .catch(() => null);
  } finally {
    await session.close();
  }

  const itemStruct =
    apiItemStruct ?? (domRehydration ? extractItemFromRehydration(domRehydration) : null);

  if (!itemStruct) {
    throw new Error(
      `Could not extract TikTok post data from ${finalUrl}. If TikTok showed a login/captcha wall, sign in once with: viraliz auth tiktok`,
    );
  }

  const post = parseTikTokItemStruct(itemStruct, finalUrl);
  if (!post) {
    throw new Error(`Could not parse TikTok post at ${finalUrl}`);
  }

  if (post.music && options?.downloadAudio !== false) {
    post.music = await downloadTikTokAudio(store, post.music);
  }

  const assets: Asset[] = [];
  if (options?.downloadSlides !== false) {
    if (post.slideImageUrls.length === 0) {
      throw new Error(`No slide images found for TikTok post at ${finalUrl}`);
    }
    for (let i = 0; i < post.slideImageUrls.length; i++) {
      const asset = await downloadImageToLibrary(store, post.slideImageUrls[i], {
        folder: `tiktok/${post.postId}`,
        origin: "research",
        alt: `${post.handle} slide ${i + 1}`,
        tags: ["tiktok", post.handle, ...post.hashtags.slice(0, 5)],
        referer: "https://www.tiktok.com/",
      });
      assets.push(asset);
    }
  }

  return { post, assets };
}

/** Extract only the music track (canonical tiktok.com/music/... page URL + downloaded MP3) from any TikTok video or photo link. */
export async function extractTikTokAudio(
  store: Store,
  tiktokUrl: string,
): Promise<{ postId: string; handle: string; music: MusicTrack }> {
  const { post } = await scrapeTikTokPost(store, tiktokUrl, {
    downloadSlides: false,
    downloadAudio: true,
  });
  if (!post.music) {
    throw new Error(`No music metadata found on TikTok post ${post.postId}`);
  }
  return { postId: post.postId, handle: post.handle, music: post.music };
}
