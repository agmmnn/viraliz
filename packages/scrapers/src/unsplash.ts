import type { PlatformProfile, Store } from "@viraliz/core";
import type { StockImageCandidate } from "./pinterest.ts";

export function resolveUnsplashKey(store?: Store): string | null {
  return (
    process.env.UNSPLASH_ACCESS_KEY?.trim() ||
    store?.getSettings().unsplashAccessKey?.trim() ||
    null
  );
}

export async function searchUnsplash(
  query: string,
  options?: {
    limit?: number;
    platform?: PlatformProfile;
    store?: Store;
    accessKey?: string;
  },
): Promise<StockImageCandidate[]> {
  const key = options?.accessKey ?? resolveUnsplashKey(options?.store);
  if (!key) {
    throw new Error(
      "Unsplash access key not configured. Set UNSPLASH_ACCESS_KEY or save it via settings.",
    );
  }

  const orientation =
    options?.platform === "square-1x1" ? "squarish" : "portrait";
  const perPage = Math.min(30, options?.limit ?? 15);
  const url = `https://api.unsplash.com/search/photos?${new URLSearchParams({
    query,
    per_page: String(perPage),
    orientation,
  })}`;

  const res = await fetch(url, {
    headers: {
      Authorization: `Client-ID ${key}`,
      "Accept-Version": "v1",
    },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    throw new Error(`Unsplash API failed (${res.status}): ${await res.text()}`);
  }

  const data = (await res.json()) as {
    results?: Array<{
      id: string;
      width?: number;
      height?: number;
      alt_description?: string | null;
      description?: string | null;
      urls?: { regular?: string; small?: string; full?: string };
      links?: { html?: string };
    }>;
  };

  return (data.results ?? [])
    .filter((r) => Boolean(r.urls?.regular))
    .map((r) => ({
      id: r.id,
      source: "unsplash" as const,
      imageUrl: r.urls!.regular!,
      thumbUrl: r.urls?.small ?? r.urls!.regular!,
      pageUrl: r.links?.html ?? `https://unsplash.com/photos/${r.id}`,
      width: r.width ?? null,
      height: r.height ?? null,
      alt: (r.alt_description ?? r.description ?? query).trim(),
    }));
}
