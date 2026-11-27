export interface ParsedAppStoreUrl {
  appId: string;
  country: string;
  slug: string | null;
}

export interface ScrapedProductMetadata {
  source: "app-store" | "play-store" | "web";
  canonicalUrl: string;
  name: string;
  developer: string | null;
  tagline: string;
  description: string;
  primaryGenre: string | null;
  genres: string[];
  rating: number | null;
  ratingCount: number | null;
  price: string | null;
  appStoreId: string | null;
  iconUrl: string | null;
  screenshotUrls: string[];
  rawContextText: string;
}

/**
 * Parses Apple App Store URLs like:
 * - https://apps.apple.com/us/app/youcan/id1660982988?uo=4
 * - https://apps.apple.com/tr/app/id1660982988
 * - https://itunes.apple.com/app/youcan/id1660982988
 */
export function parseAppStoreUrl(rawUrl: string): ParsedAppStoreUrl | null {
  try {
    const u = new URL(rawUrl);
    if (!/(^|\.)(apps|itunes)\.apple\.com$/i.test(u.hostname)) return null;
    const idMatch = u.pathname.match(/\/id(\d{5,15})(?:\/|$)/i);
    if (!idMatch) return null;
    const parts = u.pathname.split("/").filter(Boolean);
    const country = parts[0] && /^[a-z]{2}$/i.test(parts[0]) ? parts[0].toLowerCase() : "us";
    const appIdx = parts.findIndex((p) => p.toLowerCase() === "app");
    const maybeSlug = appIdx >= 0 && parts[appIdx + 1] && !/^id\d+$/i.test(parts[appIdx + 1])
      ? decodeURIComponent(parts[appIdx + 1])
      : null;
    return { appId: idMatch[1], country, slug: maybeSlug };
  } catch {
    return null;
  }
}

export function parsePlayStoreUrl(rawUrl: string): { packageId: string } | null {
  try {
    const u = new URL(rawUrl);
    if (!/play\.google\.com$/i.test(u.hostname)) return null;
    const pkg = u.searchParams.get("id");
    if (!pkg || !/^[a-zA-Z0-9._-]+$/.test(pkg)) return null;
    return { packageId: pkg };
  } catch {
    return null;
  }
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .trim();
}

function extractMetaTag(html: string, nameOrProp: string): string | null {
  const escaped = nameOrProp.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const patterns = [
    new RegExp(`<meta[^>]+(?:name|property)=["']${escaped}["'][^>]+content=["']([^"']+)["']`, "i"),
    new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:name|property)=["']${escaped}["']`, "i"),
  ];
  for (const re of patterns) {
    const m = html.match(re);
    if (m?.[1]) return decodeHtmlEntities(m[1]);
  }
  return null;
}

/**
 * Zero-API-key Apple App Store metadata fetcher via Apple's public iTunes Lookup API.
 * Retrieves exact app name, full store description, categories, ratings, 600px icon, and screenshots.
 */
export async function fetchAppStoreMetadata(
  appId: string,
  country = "us",
): Promise<ScrapedProductMetadata> {
  const lookup = async (cc: string) => {
    const url = `https://itunes.apple.com/lookup?${new URLSearchParams({
      id: appId,
      country: cc,
      entity: "software",
    })}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`iTunes lookup failed (${res.status})`);
    const data = (await res.json()) as { results?: Array<Record<string, unknown>> };
    return data.results?.[0] ?? null;
  };

  let r = await lookup(country);
  if (!r && country !== "us") {
    r = await lookup("us");
  }
  if (!r) {
    throw new Error(`App Store app not found for id${appId}`);
  }

  const name = String(r.trackName ?? r.trackCensoredName ?? `App ${appId}`).trim();
  const developer = typeof r.artistName === "string" ? r.artistName.trim() : null;
  const description = String(r.description ?? "").trim();
  const primaryGenre = typeof r.primaryGenreName === "string" ? r.primaryGenreName : null;
  const genres = Array.isArray(r.genres) ? r.genres.map(String) : primaryGenre ? [primaryGenre] : [];
  const rawIcon = String(r.artworkUrl512 ?? r.artworkUrl100 ?? r.artworkUrl60 ?? "");
  const iconUrl = rawIcon ? rawIcon.replace(/\/\d+x\d+bb\./, "/600x600bb.") : null;
  const screenshotUrls = Array.isArray(r.screenshotUrls)
    ? r.screenshotUrls.map(String).slice(0, 8)
    : [];
  const rating = typeof r.averageUserRating === "number" ? Number(r.averageUserRating.toFixed(2)) : null;
  const ratingCount = typeof r.userRatingCount === "number" ? r.userRatingCount : null;
  const price = typeof r.formattedPrice === "string" ? r.formattedPrice : null;
  const canonicalUrl =
    typeof r.trackViewUrl === "string"
      ? r.trackViewUrl
      : `https://apps.apple.com/${country}/app/id${appId}`;

  const firstLine = description.split(/\n+/).map((l) => l.trim()).find(Boolean) ?? "";
  const tagline = firstLine.slice(0, 140);

  const rawContextText = [
    `App Store Name: ${name}`,
    developer ? `Developer: ${developer}` : "",
    genres.length ? `App Store Genres: ${genres.join(", ")}` : "",
    rating !== null ? `Rating: ${rating}/5 (${ratingCount ?? 0} reviews)` : "",
    price ? `Price: ${price}` : "",
    "",
    "App Store Description:",
    description.slice(0, 8000),
  ]
    .filter(Boolean)
    .join("\n");

  return {
    source: "app-store",
    canonicalUrl,
    name,
    developer,
    tagline,
    description,
    primaryGenre,
    genres,
    rating,
    ratingCount,
    price,
    appStoreId: appId,
    iconUrl,
    screenshotUrls,
    rawContextText,
  };
}

/**
 * Fetches rich product metadata from any App Store URL, Google Play Store URL,
 * or ordinary product website URL.
 */
export async function fetchProductMetadataFromUrl(
  rawUrl: string,
): Promise<ScrapedProductMetadata> {
  const appStore = parseAppStoreUrl(rawUrl);
  if (appStore) {
    return fetchAppStoreMetadata(appStore.appId, appStore.country);
  }

  const playStore = parsePlayStoreUrl(rawUrl);
  const res = await fetch(rawUrl, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      Accept: "text/html,application/xhtml+xml",
    },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch product URL ${rawUrl} (${res.status})`);
  }
  const html = await res.text();
  const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  const ogTitle = extractMetaTag(html, "og:title");
  const ogDesc =
    extractMetaTag(html, "og:description") ??
    extractMetaTag(html, "description") ??
    "";
  const ogImage = extractMetaTag(html, "og:image");
  const name = (ogTitle ?? (titleMatch?.[1] ? decodeHtmlEntities(titleMatch[1]) : new URL(rawUrl).hostname))
    .replace(/\s*[-–|·]\s*(Apps on Google Play|App Store)$/i, "")
    .trim();

  const bodyPlain = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, "\n")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 8000);

  return {
    source: playStore ? "play-store" : "web",
    canonicalUrl: rawUrl,
    name,
    developer: null,
    tagline: ogDesc.slice(0, 140),
    description: ogDesc || bodyPlain.slice(0, 1200),
    primaryGenre: null,
    genres: [],
    rating: null,
    ratingCount: null,
    price: null,
    appStoreId: null,
    iconUrl: ogImage,
    screenshotUrls: [],
    rawContextText: [
      `Name: ${name}`,
      `URL: ${rawUrl}`,
      ogDesc ? `Summary: ${ogDesc}` : "",
      "",
      bodyPlain,
    ]
      .filter(Boolean)
      .join("\n"),
  };
}
