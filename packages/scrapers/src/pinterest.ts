import { existsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Asset, Store } from "@viraliz/core";
import { DESKTOP_UA, isServiceSignedIn, openPersistentContext } from "./profiles.ts";

export interface StockImageCandidate {
  id: string;
  source: "pinterest" | "unsplash";
  imageUrl: string;
  thumbUrl: string;
  pageUrl: string;
  width: number | null;
  height: number | null;
  alt: string;
}

const PINTEREST_ORIGIN = "https://www.pinterest.com";

interface PinterestAuth {
  cookie: string;
  csrf: string;
  signedIn: boolean;
  expiresAt: number;
}

const SIGNED_IN_AUTH_TTL_MS = 15 * 60_000;
const NEGATIVE_AUTH_TTL_MS = 60_000;

interface PinterestAuthCacheEntry {
  auth: PinterestAuth | null;
  expiresAt: number;
}

const signedInAuthCache = new Map<string, PinterestAuthCacheEntry>();
const inFlightAuthLookups = new Map<string, Promise<PinterestAuth | null>>();

export function invalidatePinterestAuthCache(profileDir?: string): void {
  if (profileDir) {
    signedInAuthCache.delete(profileDir);
    inFlightAuthLookups.delete(profileDir);
    return;
  }
  signedInAuthCache.clear();
  inFlightAuthLookups.clear();
}

async function getSignedInPinterestAuth(store?: Store): Promise<PinterestAuth | null> {
  if (!store) return null;
  const profileDir = store.paths.profileDir("pinterest");
  const now = Date.now();
  const cached = signedInAuthCache.get(profileDir);
  if (cached && cached.expiresAt > now) {
    return cached.auth;
  }
  if (cached) {
    signedInAuthCache.delete(profileDir);
  }

  const inFlight = inFlightAuthLookups.get(profileDir);
  if (inFlight) {
    return inFlight;
  }

  if (!existsSync(profileDir)) {
    signedInAuthCache.set(profileDir, {
      auth: null,
      expiresAt: now + NEGATIVE_AUTH_TTL_MS,
    });
    return null;
  }

  let lookupPromise: Promise<PinterestAuth | null> | undefined;
  lookupPromise = (async (): Promise<PinterestAuth | null> => {
    try {
      const ctx = await openPersistentContext(store, "pinterest", true);
      try {
        const cookies = await ctx.cookies(PINTEREST_ORIGIN);
        const isSigned = isServiceSignedIn("pinterest", cookies);
        const csrf = cookies.find((c) => c.name === "csrftoken")?.value;
        if (!isSigned || !csrf) {
          if (inFlightAuthLookups.get(profileDir) === lookupPromise) {
            signedInAuthCache.set(profileDir, {
              auth: null,
              expiresAt: Date.now() + NEGATIVE_AUTH_TTL_MS,
            });
          }
          return null;
        }
        const auth: PinterestAuth = {
          cookie: cookies.map((c) => `${c.name}=${c.value}`).join("; "),
          csrf,
          signedIn: true,
          expiresAt: Date.now() + SIGNED_IN_AUTH_TTL_MS,
        };
        if (inFlightAuthLookups.get(profileDir) === lookupPromise) {
          signedInAuthCache.set(profileDir, {
            auth,
            expiresAt: auth.expiresAt,
          });
        }
        return auth;
      } finally {
        await ctx.close().catch(() => {});
      }
    } catch {
      return null;
    } finally {
      if (inFlightAuthLookups.get(profileDir) === lookupPromise) {
        inFlightAuthLookups.delete(profileDir);
      }
    }
  })();

  inFlightAuthLookups.set(profileDir, lookupPromise);
  return lookupPromise;
}

function parsePinItem(item: Record<string, unknown>): StockImageCandidate | null {
  const images = item.images as Record<string, { url?: string; width?: number; height?: number }> | undefined;
  const orig = images?.orig ?? images?.["736x"] ?? images?.["564x"];
  const thumb = images?.["474x"] ?? images?.["236x"] ?? orig;
  if (!orig?.url) return null;
  const id = String(item.id ?? crypto.randomUUID());
  const alt = String(
    item.auto_alt_text ?? item.grid_title ?? item.description ?? "",
  )
    .replace(/\s+/g, " ")
    .trim();

  return {
    id,
    source: "pinterest",
    imageUrl: orig.url,
    thumbUrl: thumb?.url ?? orig.url,
    pageUrl: `${PINTEREST_ORIGIN}/pin/${id}/`,
    width: typeof orig.width === "number" ? orig.width : null,
    height: typeof orig.height === "number" ? orig.height : null,
    alt,
  };
}

async function searchPinterestViaBrowser(
  query: string,
  options?: { limit?: number; store?: Store; portraitOnly?: boolean; useSignedInProfile?: boolean },
): Promise<StockImageCandidate[]> {
  const limit = options?.limit ?? 20;
  const searchUrl = `${PINTEREST_ORIGIN}/search/pins/?q=${encodeURIComponent(query)}`;

  // Use persistent profile only when explicitly signed in; guest searches stay clean & fast in ephemeral context
  const ctx =
    options?.useSignedInProfile && options?.store
      ? await openPersistentContext(options.store, "pinterest", true)
      : await (await import("@viraliz/renderer")).getBrowser().then((b) =>
          b.newContext({
            userAgent: DESKTOP_UA,
            viewport: { width: 1280, height: 900 },
          }),
        );

  const page = ctx.pages()[0] ?? (await ctx.newPage());
  const apiCandidates: StockImageCandidate[] = [];

  page.on("response", async (res) => {
    try {
      if (!res.url().includes("BaseSearchResource")) return;
      const json = (await res.json().catch(() => null)) as
        | { resource_response?: { data?: { results?: Array<Record<string, unknown>> } } }
        | null;
      const items = json?.resource_response?.data?.results ?? [];
      for (const item of items) {
        const parsed = parsePinItem(item);
        if (parsed) apiCandidates.push(parsed);
      }
    } catch {}
  });

  let domCandidates: StockImageCandidate[] = [];
  try {
    await page.goto(searchUrl, { waitUntil: "domcontentloaded", timeout: 25_000 });
    await page.waitForSelector('img[src*="pinimg.com"]', { timeout: 10_000 }).catch(() => {});
    await page.waitForTimeout(1200);

    domCandidates = await page.evaluate(() => {
      const seen = new Set<string>();
      const out: Array<{
        id: string;
        source: "pinterest";
        imageUrl: string;
        thumbUrl: string;
        pageUrl: string;
        width: number | null;
        height: number | null;
        alt: string;
      }> = [];
      for (const img of Array.from(document.querySelectorAll<HTMLImageElement>('img[src*="i.pinimg.com"]'))) {
        const src = img.currentSrc || img.src;
        if (!src || src.includes("/75x75_") || src.includes("/avatars/")) continue;
        // Upgrade 236x / 474x thumbnails to 736x high-res Pinterest image URL
        const highRes = src.replace(/\/(236x|474x|564x)\//, "/736x/");
        if (seen.has(highRes)) continue;
        seen.add(highRes);
        const anchor = img.closest("a[href*='/pin/']") as HTMLAnchorElement | null;
        const pinMatch = anchor?.getAttribute("href")?.match(/\/pin\/([^/?#]+)/);
        const id = pinMatch?.[1] ?? highRes.split("/").pop()?.replace(/\.[^.]+$/, "") ?? String(out.length);
        out.push({
          id,
          source: "pinterest",
          imageUrl: highRes,
          thumbUrl: src,
          pageUrl: pinMatch ? `https://www.pinterest.com/pin/${pinMatch[1]}/` : "https://www.pinterest.com/",
          width: img.naturalWidth || null,
          height: img.naturalHeight || null,
          alt: (img.alt || "").trim(),
        });
      }
      return out;
    });
  } finally {
    await ctx.close().catch(() => {});
  }

  let merged = apiCandidates.length > 0 ? apiCandidates : domCandidates;
  if (options?.portraitOnly) {
    const portrait = merged.filter(
      (c) => !c.width || !c.height || c.height / c.width >= 0.85,
    );
    if (portrait.length > 0) merged = portrait;
  }
  return merged.slice(0, limit);
}

export async function searchPinterest(
  query: string,
  options?: { limit?: number; store?: Store; portraitOnly?: boolean },
): Promise<StockImageCandidate[]> {
  const limit = options?.limit ?? 20;

  // Fast path: direct API call when signed-in cookies are available
  const profileDir = options?.store?.paths.profileDir("pinterest");
  const sourceUrl = `/search/pins/?q=${encodeURIComponent(query)}`;
  const payload = {
    options: {
      query,
      scope: "pins",
      page_size: Math.min(50, Math.max(20, limit * 2)),
      appliedProductFilters: "---",
      auto_correction_disabled: false,
    },
    context: {},
  };
  const url = `${PINTEREST_ORIGIN}/resource/BaseSearchResource/get/?${new URLSearchParams({
    source_url: sourceUrl,
    data: JSON.stringify(payload),
  })}`;

  let signedAuth = await getSignedInPinterestAuth(options?.store);
  for (let attempt = 0; attempt < 2 && signedAuth; attempt++) {
    try {
      const res = await fetch(url, {
        headers: {
          Accept: "application/json, text/javascript, */*; q=0.01",
          "User-Agent": DESKTOP_UA,
          "X-Requested-With": "XMLHttpRequest",
          "X-CSRFToken": signedAuth.csrf,
          "X-Pinterest-AppState": "active",
          "X-Pinterest-Source-Url": sourceUrl,
          Referer: `${PINTEREST_ORIGIN}${sourceUrl}`,
          Cookie: signedAuth.cookie,
        },
        signal: AbortSignal.timeout(15_000),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          resource_response?: { data?: { results?: Array<Record<string, unknown>> } };
        };
        const results = data.resource_response?.data?.results ?? [];
        let candidates = results
          .map(parsePinItem)
          .filter((c): c is StockImageCandidate => Boolean(c));
        if (options?.portraitOnly) {
          const portrait = candidates.filter(
            (c) => c.width && c.height && c.height / c.width >= 0.85,
          );
          if (portrait.length > 0) candidates = portrait;
        }
        if (candidates.length > 0) return candidates.slice(0, limit);
        break;
      }
      if ((res.status === 401 || res.status === 403) && attempt === 0) {
        invalidatePinterestAuthCache(profileDir);
        signedAuth = await getSignedInPinterestAuth(options?.store);
        continue;
      }
      break;
    } catch {
      // Fall through to real browser search
      break;
    }
  }

  return searchPinterestViaBrowser(query, options);
}

export async function downloadImageToLibrary(
  store: Store,
  imageUrl: string,
  options?: {
    folder?: string;
    origin?: Asset["origin"];
    alt?: string;
    tags?: string[];
    productId?: string | null;
    referer?: string;
  },
): Promise<Asset> {
  const res = await fetch(imageUrl, {
    headers: {
      "User-Agent": DESKTOP_UA,
      ...(options?.referer ? { Referer: options.referer } : {}),
    },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    throw new Error(`Image download failed (${res.status}): ${imageUrl}`);
  }
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length < 1024) {
    throw new Error(`Downloaded image looks empty (${bytes.length} bytes)`);
  }

  // Validate real raster image magic bytes so HTML/error pages or unsupported formats never become broken <img> tiles
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isPng =
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  const isGif =
    bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38;
  const isWebp =
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50;

  if (!isJpeg && !isPng && !isWebp && !isGif) {
    throw new Error(
      `Downloaded payload is not a supported raster image (JPEG/PNG/WebP/GIF): ${imageUrl}`,
    );
  }

  const ext = isPng ? ".png" : isWebp ? ".webp" : isGif ? ".gif" : ".jpg";

  const tmpPath = join(tmpdir(), `viraliz-dl-${crypto.randomUUID()}${ext}`);
  writeFileSync(tmpPath, bytes);
  try {
    return store.addAssetFromFile(tmpPath, {
      folder: options?.folder ?? "downloads",
      origin: options?.origin ?? "pinterest",
      alt: options?.alt,
      tags: options?.tags,
      productId: options?.productId ?? null,
    });
  } finally {
    try {
      await Bun.file(tmpPath).delete();
    } catch {}
  }
}
