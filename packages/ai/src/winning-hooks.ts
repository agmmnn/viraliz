import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AiProviderId, Store } from "@viraliz/core";
import type { WinningHookEvidence } from "@viraliz/prompts";
import { DESKTOP_UA, searchTikTokNiche } from "@viraliz/scrapers";
import { extractJsonObject, runTextCompletion } from "./providers.ts";

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

interface HooksCacheEntry {
  fetchedAt: number;
  hooks: WinningHookEvidence[];
}

function readHooksCache(store: Store, key: string): WinningHookEvidence[] | null {
  const file = join(store.paths.root, "winning-hooks-cache.json");
  if (!existsSync(file)) return null;
  try {
    const map = JSON.parse(readFileSync(file, "utf8")) as Record<string, HooksCacheEntry>;
    const entry = map[key];
    if (entry && Date.now() - entry.fetchedAt < CACHE_TTL_MS && entry.hooks.length > 0) {
      return entry.hooks;
    }
  } catch {}
  return null;
}

function writeHooksCache(store: Store, key: string, hooks: WinningHookEvidence[]): void {
  const file = join(store.paths.root, "winning-hooks-cache.json");
  let map: Record<string, HooksCacheEntry> = {};
  if (existsSync(file)) {
    try {
      map = JSON.parse(readFileSync(file, "utf8")) as Record<string, HooksCacheEntry>;
    } catch {}
  }
  map[key] = { fetchedAt: Date.now(), hooks };
  writeFileSync(file, JSON.stringify(map, null, 2), "utf8");
}

/**
 * Finds the most-viewed TikTok photo slideshows in a niche, downloads their
 * Slide 1 cover images, and reads the exact on-screen hook text via Vision AI.
 * Cached locally for 24 hours per query.
 */
export async function gatherWinningHooks(
  store: Store,
  query: string,
  options?: { limit?: number; forceRefresh?: boolean; provider?: AiProviderId },
): Promise<{ query: string; cached: boolean; hooks: WinningHookEvidence[] }> {
  const cacheKey = query.trim().toLowerCase();
  if (!options?.forceRefresh) {
    const cached = readHooksCache(store, cacheKey);
    if (cached) return { query, cached: true, hooks: cached };
  }

  const limit = Math.min(6, options?.limit ?? 4);
  const found = await searchTikTokNiche(store, query, { limit: limit * 2, photoOnly: true });
  const topPosts = found.posts.filter((p) => p.slideImageUrls[0]).slice(0, limit);

  if (topPosts.length === 0) {
    return { query, cached: false, hooks: [] };
  }

  const dir = mkdtempSync(join(tmpdir(), "viraliz-hooks-"));
  try {
    const downloaded: Array<{ post: (typeof topPosts)[number]; path: string }> = [];
    for (let i = 0; i < topPosts.length; i++) {
      const post = topPosts[i];
      try {
        const res = await fetch(post.slideImageUrls[0], {
          headers: { "User-Agent": DESKTOP_UA, Referer: "https://www.tiktok.com/" },
          signal: AbortSignal.timeout(12_000),
        });
        if (!res.ok) continue;
        const bytes = Buffer.from(await res.arrayBuffer());
        if (bytes.length < 1024) continue;
        const p = join(dir, `hook-${i}.jpg`);
        writeFileSync(p, bytes);
        downloaded.push({ post, path: p });
      } catch {}
    }

    if (downloaded.length === 0) {
      return { query, cached: false, hooks: [] };
    }

    const settings = store.getSettings();
    const raw = await runTextCompletion({
      provider: options?.provider ?? settings.aiProvider,
      model: settings.aiModel,
      localOpenAiUrl: settings.localOpenAiUrl,
      localOpenAiModel: settings.localOpenAiModel,
      images: downloaded.map((d) => d.path),
      system:
        'Transcribe the exact main hook text shown on each Slide 1 image. Return strictly JSON: {"hooks": ["text for image 1", "text for image 2", ...]}.',
      prompt: `There are ${downloaded.length} TikTok Slide 1 cover images attached in order. Extract each slide's main on-screen hook line verbatim (plain string, no commentary).`,
    });

    const parsed = extractJsonObject<{ hooks?: string[] }>(raw);
    const hooks: WinningHookEvidence[] = downloaded
      .map((d, idx) => {
        const text = (parsed.hooks?.[idx] || d.post.title || "").trim();
        return {
          hook: text,
          views: d.post.views,
          handle: d.post.handle,
          slideCount: d.post.slideImageUrls.length,
        };
      })
      .filter((h) => Boolean(h.hook));

    if (hooks.length > 0) writeHooksCache(store, cacheKey, hooks);
    return { query, cached: false, hooks };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
