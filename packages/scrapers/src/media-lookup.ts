import type { Asset, Store } from "@viraliz/core";
import { downloadImageToLibrary } from "./pinterest.ts";

export type MediaLookupKind = "app" | "book" | "movie" | "album" | "podcast";

export interface MediaLookupItem {
  id: string;
  kind: MediaLookupKind;
  title: string;
  subtitle: string;
  imageUrl: string;
  sourceUrl: string | null;
}

/**
 * Free, zero-API-key lookup for App Store app icons, movies, albums, and podcasts
 * via Apple's public iTunes Search API.
 */
export async function lookupItunesMedia(
  term: string,
  kind: Exclude<MediaLookupKind, "book"> = "app",
  options?: { country?: string; limit?: number },
): Promise<MediaLookupItem[]> {
  const entityMap: Record<Exclude<MediaLookupKind, "book">, string> = {
    app: "software",
    movie: "movie",
    album: "album",
    podcast: "podcast",
  };
  const country = options?.country ?? "us";
  const limit = Math.min(20, options?.limit ?? 8);

  const url = `https://itunes.apple.com/search?${new URLSearchParams({
    term,
    entity: entityMap[kind],
    country,
    limit: String(limit),
  })}`;

  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) {
    throw new Error(`iTunes lookup failed (${res.status})`);
  }

  const data = (await res.json()) as {
    results?: Array<Record<string, unknown>>;
  };

  const out: MediaLookupItem[] = [];
  for (const r of data.results ?? []) {
    const rawArt = String(
      r.artworkUrl512 ?? r.artworkUrl100 ?? r.artworkUrl60 ?? "",
    );
    if (!rawArt) continue;
    // Upgrade Apple CDN 100x100 thumbnail URLs to sharp 600x600 artwork
    const highRes = rawArt.replace(/\/\d+x\d+bb\./, "/600x600bb.");
    const title = String(
      r.trackName ?? r.collectionName ?? r.artistName ?? term,
    ).trim();
    const subtitle = String(
      r.sellerName ?? r.artistName ?? r.primaryGenreName ?? "",
    ).trim();
    out.push({
      id: String(r.trackId ?? r.collectionId ?? crypto.randomUUID()),
      kind,
      title,
      subtitle,
      imageUrl: highRes,
      sourceUrl:
        typeof r.trackViewUrl === "string"
          ? r.trackViewUrl
          : typeof r.collectionViewUrl === "string"
            ? r.collectionViewUrl
            : null,
    });
  }
  return out;
}

/**
 * Free, zero-API-key lookup for high-resolution book covers via Open Library.
 */
export async function lookupBookCovers(
  title: string,
  options?: { author?: string; limit?: number },
): Promise<MediaLookupItem[]> {
  const limit = Math.min(20, options?.limit ?? 8);
  const params = new URLSearchParams({
    title,
    limit: String(limit * 2),
    fields: "key,title,author_name,cover_i,first_publish_year",
  });
  if (options?.author) params.set("author", options.author);

  try {
    const res = await fetch(`https://openlibrary.org/search.json?${params}`, {
      headers: { "User-Agent": "viraliz/0.1 (contact@viraliz.local)" },
      signal: AbortSignal.timeout(10_000),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        docs?: Array<{
          key?: string;
          title?: string;
          author_name?: string[];
          cover_i?: number;
          first_publish_year?: number;
        }>;
      };
      const items = (data.docs ?? [])
        .filter((d) => typeof d.cover_i === "number")
        .slice(0, limit)
        .map((d) => ({
          id: String(d.cover_i),
          kind: "book" as const,
          title: d.title ?? title,
          subtitle: [d.author_name?.[0], d.first_publish_year]
            .filter(Boolean)
            .join(" · "),
          imageUrl: `https://covers.openlibrary.org/b/id/${d.cover_i}-L.jpg`,
          sourceUrl: d.key ? `https://openlibrary.org${d.key}` : null,
        }));
      if (items.length > 0) return items;
    }
  } catch {
    // Fall back to Apple Books (iTunes Search API) when Open Library resets or times out
  }

  const term = [title, options?.author].filter(Boolean).join(" ");
  const url = `https://itunes.apple.com/search?${new URLSearchParams({
    term,
    entity: "ebook",
    country: "us",
    limit: String(limit),
  })}`;
  const fallbackRes = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!fallbackRes.ok) {
    throw new Error(`Book cover lookup failed (${fallbackRes.status})`);
  }
  const fallbackData = (await fallbackRes.json()) as {
    results?: Array<Record<string, unknown>>;
  };
  return (fallbackData.results ?? [])
    .filter((r) => Boolean(r.artworkUrl100 || r.artworkUrl60))
    .map((r) => ({
      id: String(r.trackId ?? crypto.randomUUID()),
      kind: "book" as const,
      title: String(r.trackName ?? title),
      subtitle: String(r.artistName ?? ""),
      imageUrl: String(r.artworkUrl100 ?? r.artworkUrl60).replace(
        /\/\d+x\d+bb\./,
        "/600x600bb.",
      ),
      sourceUrl: typeof r.trackViewUrl === "string" ? r.trackViewUrl : null,
    }));
}

export async function lookupMediaArtwork(
  query: string,
  kind: MediaLookupKind,
  options?: { author?: string; country?: string; limit?: number },
): Promise<MediaLookupItem[]> {
  if (kind === "book") {
    return lookupBookCovers(query, {
      author: options?.author,
      limit: options?.limit,
    });
  }
  return lookupItunesMedia(query, kind, {
    country: options?.country,
    limit: options?.limit,
  });
}

export async function downloadMediaArtworkToLibrary(
  store: Store,
  item: MediaLookupItem,
  options?: { productId?: string | null },
): Promise<Asset> {
  return downloadImageToLibrary(store, item.imageUrl, {
    folder: `media/${item.kind}`,
    origin: "research",
    alt: `${item.title}${item.subtitle ? ` — ${item.subtitle}` : ""}`,
    tags: [item.kind, item.title.toLowerCase()],
    productId: options?.productId ?? null,
  });
}
