import type { Store } from "@viraliz/core";
import { openBrowserSession } from "./profiles.ts";
import { parseTikTokItemStruct, type ScrapedTikTokPost } from "./tiktok.ts";

export interface TikTokComment {
  id: string;
  user: string;
  nickname: string;
  text: string;
  likes: number;
  replyCount: number;
  createdAt: number | null;
}

export interface TikTokAccountSummary {
  handle: string;
  profileUrl: string;
  followers: number | null;
  topHashtags: Array<{ tag: string; count: number }>;
  posts: ScrapedTikTokPost[];
}

export type TikTokSortMode = "views" | "virality" | "recent";

/**
 * Pure extractor for TikTok search / hashtag / profile API JSON responses.
 * Handles multiple response envelope shapes returned by TikTok's web APIs.
 */
export function extractTikTokItemsFromPayload(
  payload: unknown,
): ScrapedTikTokPost[] {
  if (!payload || typeof payload !== "object") return [];
  const obj = payload as Record<string, unknown>;
  const rawItems: Array<Record<string, unknown>> = [];

  // /api/search/general/full/ -> data[].item
  if (Array.isArray(obj.data)) {
    for (const entry of obj.data) {
      if (entry && typeof entry === "object") {
        const rec = entry as Record<string, unknown>;
        if (rec.item && typeof rec.item === "object") {
          rawItems.push(rec.item as Record<string, unknown>);
        } else if (rec.id) {
          rawItems.push(rec);
        }
      }
    }
  }

  // /api/challenge/item_list/ and /api/post/item_list/ -> itemList[]
  if (Array.isArray(obj.itemList)) {
    for (const entry of obj.itemList) {
      if (entry && typeof entry === "object") {
        rawItems.push(entry as Record<string, unknown>);
      }
    }
  }

  // /api/search/item/full/ -> item_list[]
  if (Array.isArray(obj.item_list)) {
    for (const entry of obj.item_list) {
      if (entry && typeof entry === "object") {
        rawItems.push(entry as Record<string, unknown>);
      }
    }
  }

  const parsed: ScrapedTikTokPost[] = [];
  for (const item of rawItems) {
    const post = parseTikTokItemStruct(item);
    if (post) parsed.push(post);
  }
  return parsed;
}

/** Pure extractor for TikTok `/api/comment/list/` JSON responses. */
export function extractTikTokCommentsFromPayload(
  payload: unknown,
): TikTokComment[] {
  if (!payload || typeof payload !== "object") return [];
  const obj = payload as Record<string, unknown>;
  const list = Array.isArray(obj.comments) ? obj.comments : [];
  const out: TikTokComment[] = [];

  for (const entry of list) {
    if (!entry || typeof entry !== "object") continue;
    const c = entry as Record<string, unknown>;
    const text = String(c.text ?? "").trim();
    if (!text) continue;
    const user = (c.user as Record<string, unknown> | undefined) ?? {};
    out.push({
      id: String(c.cid ?? crypto.randomUUID()),
      user: String(user.unique_id ?? user.uniqueId ?? "unknown"),
      nickname: String(user.nickname ?? user.unique_id ?? "unknown"),
      text,
      likes: typeof c.digg_count === "number" ? c.digg_count : 0,
      replyCount:
        typeof c.reply_comment_total === "number" ? c.reply_comment_total : 0,
      createdAt:
        typeof c.create_time === "number" ? c.create_time * 1000 : null,
    });
  }
  return out;
}

function toTagSlug(query: string): string {
  return query
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}]/gu, "");
}

/**
 * Pure deduplication, freshness filter, and viral ranking helper.
 * Exported for deterministic unit tests.
 */
export function rankTikTokPosts(
  posts: ScrapedTikTokPost[],
  options?: {
    photoOnly?: boolean;
    limit?: number;
    sortBy?: TikTokSortMode;
    maxAgeDays?: number;
    nowMs?: number;
  },
): ScrapedTikTokPost[] {
  const photoOnly = options?.photoOnly ?? true;
  const limit = options?.limit ?? 15;
  const sortBy: TikTokSortMode = options?.sortBy ?? "views";
  const nowMs = options?.nowMs ?? Date.now();
  const cutoffMs =
    options?.maxAgeDays && options.maxAgeDays > 0
      ? nowMs - options.maxAgeDays * 86_400_000
      : null;

  const byId = new Map<string, ScrapedTikTokPost>();
  for (const p of posts) {
    if (photoOnly && !p.url.includes("/photo/") && p.slideImageUrls.length < 2) {
      continue;
    }
    if (cutoffMs !== null && p.createTime !== null && p.createTime < cutoffMs) {
      continue;
    }
    const existing = byId.get(p.postId);
    if (!existing || (p.views ?? 0) > (existing.views ?? 0)) {
      byId.set(p.postId, p);
    }
  }

  const list = Array.from(byId.values());
  list.sort((a, b) => {
    if (sortBy === "recent") {
      const timeDiff = (b.createTime ?? 0) - (a.createTime ?? 0);
      if (timeDiff !== 0) return timeDiff;
      return (b.views ?? 0) - (a.views ?? 0);
    }
    if (sortBy === "virality") {
      // Combine views/followers outlier multiplier with a log-views tiebreaker
      // so micro-creator breakouts (e.g. 500K views on 1K followers) bubble to the top
      const score = (p: ScrapedTikTokPost) => {
        const views = p.views ?? 0;
        const ratio = p.viralityRatio ?? (views > 0 ? Math.log10(views + 1) : 0);
        return ratio * Math.log10(Math.max(10, views));
      };
      return score(b) - score(a);
    }
    return (b.views ?? 0) - (a.views ?? 0);
  });

  return list.slice(0, limit);
}

/**
 * Search TikTok for viral slideshows (or videos) in a niche.
 * Uses the user's live Chrome / Chrome Beta CDP session when configured, otherwise
 * falls back to the isolated local persistent TikTok profile (QR login / imported cookies).
 * Automatically falls back to the hashtag feed `/tag/<slug>` if general search is gated.
 */
export async function searchTikTokNiche(
  store: Store,
  query: string,
  options?: {
    limit?: number;
    photoOnly?: boolean;
    sortBy?: TikTokSortMode;
    maxAgeDays?: number;
    scrollPages?: number;
    timeoutMs?: number;
    cdpUrl?: string | null;
  },
): Promise<{
  query: string;
  via: "search" | "hashtag";
  authMode: "cdp" | "persistent";
  posts: ScrapedTikTokPost[];
}> {
  const limit = options?.limit ?? 15;
  const photoOnly = options?.photoOnly ?? true;
  const sortBy: TikTokSortMode = options?.sortBy ?? "views";
  const maxAgeDays = options?.maxAgeDays;
  const scrollPages = Math.min(5, Math.max(1, options?.scrollPages ?? 2));
  const timeoutMs = options?.timeoutMs ?? 30_000;

  const session = await openBrowserSession(store, "tiktok", {
    headless: true,
    cdpUrl: options?.cdpUrl,
  });
  const page = session.page;
  const collected: ScrapedTikTokPost[] = [];

  page.on("response", async (res) => {
    try {
      const url = res.url();
      if (
        !url.includes("/api/search/") &&
        !url.includes("/api/challenge/item_list")
      ) {
        return;
      }
      const json = await res.json().catch(() => null);
      if (json) collected.push(...extractTikTokItemsFromPayload(json));
    } catch {}
  });

  let via: "search" | "hashtag" = "search";

  try {
    const searchUrl = `https://www.tiktok.com/search?q=${encodeURIComponent(query)}`;
    await page.goto(searchUrl, { waitUntil: "domcontentloaded", timeout: timeoutMs });
    await page.waitForTimeout(3200);

    for (let s = 0; s < scrollPages; s++) {
      await page.evaluate(() => window.scrollBy(0, 1400)).catch(() => {});
      await page.waitForTimeout(1800);
    }

    // Fallback to hashtag feed when search is login-walled or sparse
    if (
      rankTikTokPosts(collected, { photoOnly, limit, sortBy, maxAgeDays }).length < 3
    ) {
      const slug = toTagSlug(query);
      if (slug) {
        via = "hashtag";
        await page.goto(`https://www.tiktok.com/tag/${encodeURIComponent(slug)}`, {
          waitUntil: "domcontentloaded",
          timeout: timeoutMs,
        });
        await page.waitForTimeout(3200);
        for (let s = 0; s < scrollPages; s++) {
          await page.evaluate(() => window.scrollBy(0, 1500)).catch(() => {});
          await page.waitForTimeout(1800);
        }
      }
    }
  } finally {
    await session.close();
  }

  return {
    query,
    via,
    authMode: session.via,
    posts: rankTikTokPosts(collected, { photoOnly, limit, sortBy, maxAgeDays }),
  };
}

/**
 * Inspect a TikTok creator account: clicks the "Popular" tab when available
 * to return their highest-viewed slideshows/posts and top recurring hashtags.
 */
export async function scrapeTikTokAccount(
  store: Store,
  rawHandle: string,
  options?: { limit?: number; photoOnly?: boolean; timeoutMs?: number; cdpUrl?: string | null },
): Promise<TikTokAccountSummary> {
  const handle = rawHandle.replace(/^@/, "").trim();
  const limit = options?.limit ?? 15;
  const photoOnly = options?.photoOnly ?? false;
  const timeoutMs = options?.timeoutMs ?? 30_000;
  const profileUrl = `https://www.tiktok.com/@${encodeURIComponent(handle)}`;

  const session = await openBrowserSession(store, "tiktok", {
    headless: true,
    cdpUrl: options?.cdpUrl,
  });
  const page = session.page;
  const collected: ScrapedTikTokPost[] = [];

  page.on("response", async (res) => {
    try {
      if (!res.url().includes("/api/post/item_list")) return;
      const json = await res.json().catch(() => null);
      if (json) collected.push(...extractTikTokItemsFromPayload(json));
    } catch {}
  });

  try {
    await page.goto(profileUrl, { waitUntil: "domcontentloaded", timeout: timeoutMs });
    await page.waitForTimeout(3000);

    // Click "Popular" sort tab if present
    await page
      .evaluate(() => {
        const btn = Array.from(document.querySelectorAll("button")).find((b) =>
          /popular/i.test(b.textContent ?? ""),
        );
        if (btn) btn.click();
      })
      .catch(() => {});
    await page.waitForTimeout(2500);
    await page.evaluate(() => window.scrollBy(0, 1200)).catch(() => {});
    await page.waitForTimeout(1500);
  } finally {
    await session.close();
  }

  const posts = rankTikTokPosts(collected, { photoOnly, limit, sortBy: "views" });
  const tagCounts = new Map<string, number>();
  for (const p of posts) {
    for (const t of p.hashtags) {
      tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
    }
  }
  const topHashtags = Array.from(tagCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([tag, count]) => ({ tag, count }));

  return {
    handle,
    profileUrl,
    followers: posts.find((p) => p.followers !== null)?.followers ?? null,
    topHashtags,
    posts,
  };
}

/**
 * Scrape top comments on a TikTok photo slideshow or video URL.
 * Works best via Chrome CDP or after signing in once via `viraliz auth tiktok`.
 */
export async function scrapeTikTokComments(
  store: Store,
  tiktokUrl: string,
  options?: { limit?: number; timeoutMs?: number; cdpUrl?: string | null },
): Promise<{ url: string; comments: TikTokComment[] }> {
  const limit = options?.limit ?? 40;
  const timeoutMs = options?.timeoutMs ?? 30_000;

  const session = await openBrowserSession(store, "tiktok", {
    headless: true,
    cdpUrl: options?.cdpUrl,
  });
  const page = session.page;
  const byId = new Map<string, TikTokComment>();

  page.on("response", async (res) => {
    try {
      if (!res.url().includes("/api/comment/list")) return;
      const json = await res.json().catch(() => null);
      if (!json) return;
      for (const c of extractTikTokCommentsFromPayload(json)) {
        byId.set(c.id, c);
      }
    } catch {}
  });

  try {
    await page.goto(tiktokUrl, { waitUntil: "domcontentloaded", timeout: timeoutMs });
    await page.waitForTimeout(3500);

    // Click comments icon if collapsed and scroll to trigger comment list loading
    await page
      .evaluate(() => {
        const icon = document.querySelector<HTMLElement>(
          '[data-e2e="comment-icon"], [data-e2e="browse-comment-icon"]',
        );
        if (icon) icon.click();
        window.scrollBy(0, 600);
      })
      .catch(() => {});
    await page.waitForTimeout(2500);
  } finally {
    await session.close();
  }

  const comments = Array.from(byId.values())
    .sort((a, b) => b.likes - a.likes)
    .slice(0, limit);

  return { url: tiktokUrl, comments };
}
