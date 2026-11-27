import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import { tmpdir } from "node:os";
import type { Asset, PlatformProfile, Store } from "@viraliz/core";
import { PLATFORM_DIMENSIONS } from "@viraliz/core";
import { getBrowser } from "@viraliz/renderer";
import { lookupMediaArtwork } from "@viraliz/scrapers";

export type IosFolderTheme = "mauve" | "cream" | "sage" | "slate" | "midnight";

const FOLDER_THEMES: Record<
  IosFolderTheme,
  {
    bgGradient: string;
    cardBg: string;
    cardBorder: string;
    titleColor: string;
    labelColor: string;
    subtitleColor: string;
  }
> = {
  mauve: {
    bgGradient: "linear-gradient(160deg, #b8a8a9 0%, #c6b7b7 52%, #b09fa0 100%)",
    cardBg: "rgba(244, 236, 235, 0.72)",
    cardBorder: "rgba(255, 255, 255, 0.35)",
    titleColor: "#35292c",
    labelColor: "#35292c",
    subtitleColor: "rgba(53, 41, 44, 0.72)",
  },
  cream: {
    bgGradient: "linear-gradient(160deg, #e7dfd5 0%, #f2ece3 55%, #ded5c8 100%)",
    cardBg: "rgba(255, 253, 249, 0.78)",
    cardBorder: "rgba(255, 255, 255, 0.65)",
    titleColor: "#27231f",
    labelColor: "#27231f",
    subtitleColor: "rgba(39, 35, 31, 0.68)",
  },
  sage: {
    bgGradient: "linear-gradient(160deg, #a6b4a5 0%, #bcc9ba 55%, #96a795 100%)",
    cardBg: "rgba(242, 247, 241, 0.74)",
    cardBorder: "rgba(255, 255, 255, 0.4)",
    titleColor: "#1f2b20",
    labelColor: "#1f2b20",
    subtitleColor: "rgba(31, 43, 32, 0.7)",
  },
  slate: {
    bgGradient: "linear-gradient(160deg, #9faab8 0%, #b5c0ce 55%, #8d99a8 100%)",
    cardBg: "rgba(241, 245, 250, 0.75)",
    cardBorder: "rgba(255, 255, 255, 0.45)",
    titleColor: "#1c2430",
    labelColor: "#1c2430",
    subtitleColor: "rgba(28, 36, 48, 0.7)",
  },
  midnight: {
    bgGradient: "linear-gradient(160deg, #161822 0%, #232738 55%, #11131b 100%)",
    cardBg: "rgba(42, 47, 66, 0.72)",
    cardBorder: "rgba(255, 255, 255, 0.14)",
    titleColor: "#f4f4f6",
    labelColor: "#eceef2",
    subtitleColor: "rgba(236, 238, 242, 0.72)",
  },
};

export interface IosFolderAppInput {
  name: string;
  /** Optional explicit local icon path or HTTPS URL. If omitted, auto-fetched via Apple iTunes API. */
  iconUrl?: string;
  iconPath?: string;
  /** Highlight this app with an organic TikTok badge (e.g. "( my fav )"). */
  isFavorite?: boolean;
  /** Custom organic callout badge text (defaults to "( my fav )" when isFavorite is true). */
  badge?: string;
  /** Optional search override for App Store lookup if the displayed label is shortened. */
  lookupQuery?: string;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function fetchIconAsDataUrl(urlOrPath: string): Promise<string | null> {
  if (urlOrPath.startsWith("data:")) return urlOrPath;
  if (existsSync(urlOrPath)) {
    const ext = extname(urlOrPath).toLowerCase();
    const mime = ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg";
    return `data:${mime};base64,${readFileSync(urlOrPath).toString("base64")}`;
  }
  if (!urlOrPath.startsWith("http")) return null;
  try {
    const res = await fetch(urlOrPath, { signal: AbortSignal.timeout(12_000) });
    if (!res.ok) return null;
    const ct = res.headers.get("content-type") ?? "image/jpeg";
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 500) return null;
    return `data:${ct.split(";")[0]};base64,${buf.toString("base64")}`;
  } catch {
    return null;
  }
}

/**
 * Generates a pixel-accurate 6.2M-style frosted iOS Home Screen app folder slide
 * (inspired by `@.myrita`'s 504x virality Trojan-Horse App Folder format),
 * automatically fetching real 600x600 Apple App Store icons for peer apps + your target app
 * and placing a casual `( my fav )` callout directly over your target app.
 */
export async function generateIosFolderSlideAsset(
  store: Store,
  input: {
    folderTitle: string;
    apps: IosFolderAppInput[];
    theme?: IosFolderTheme;
    subtitle?: string;
    platform?: PlatformProfile;
    country?: string;
    productId?: string;
    folder?: string;
  },
): Promise<{
  asset: Asset;
  resolvedApps: Array<{ name: string; matchedTitle: string | null; hasIcon: boolean; badge: string | null }>;
}> {
  if (input.apps.length === 0 || input.apps.length > 9) {
    throw new Error("iOS folder slide supports 1 to 9 apps.");
  }

  const platform: PlatformProfile = input.platform ?? "tiktok-9x16";
  const dims = PLATFORM_DIMENSIONS[platform];
  const theme = FOLDER_THEMES[input.theme ?? "mauve"];
  const country = input.country ?? "us";

  const resolved: Array<{
    name: string;
    matchedTitle: string | null;
    iconDataUrl: string | null;
    badge: string | null;
  }> = [];

  for (const app of input.apps) {
    let iconDataUrl: string | null = null;
    let matchedTitle: string | null = null;

    if (app.iconPath) {
      iconDataUrl = await fetchIconAsDataUrl(app.iconPath);
    } else if (app.iconUrl) {
      iconDataUrl = await fetchIconAsDataUrl(app.iconUrl);
    }

    if (!iconDataUrl) {
      try {
        const hits = await lookupMediaArtwork(app.lookupQuery ?? app.name, "app", {
          country,
          limit: 3,
        });
        const best =
          hits.find((h) => h.title.toLowerCase().includes(app.name.toLowerCase())) ?? hits[0];
        if (best?.imageUrl) {
          matchedTitle = best.title;
          iconDataUrl = await fetchIconAsDataUrl(best.imageUrl);
        }
      } catch {
        // Fall back to clean monogram icon tile
      }
    }

    const badge = app.badge?.trim() || (app.isFavorite ? "( my fav )" : null);
    resolved.push({
      name: app.name,
      matchedTitle,
      iconDataUrl,
      badge,
    });
  }

  const cellsHtml = resolved
    .map((app) => {
      const iconInner = app.iconDataUrl
        ? `<img src="${app.iconDataUrl}" alt="${escapeHtml(app.name)}" />`
        : `<div class="monogram">${escapeHtml(app.name.slice(0, 2).toUpperCase())}</div>`;
      const badgeHtml = app.badge
        ? `<div class="fav-badge">${escapeHtml(app.badge)}</div>`
        : "";
      return `
        <div class="app-cell">
          ${badgeHtml}
          <div class="app-icon">${iconInner}</div>
          <div class="app-label">${escapeHtml(app.name)}</div>
        </div>
      `;
    })
    .join("");

  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: ${dims.width}px;
    height: ${dims.height}px;
    overflow: hidden;
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Helvetica Neue", sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  .canvas {
    position: relative;
    width: ${dims.width}px;
    height: ${dims.height}px;
    background: ${theme.bgGradient};
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: flex-start;
    padding-top: ${Math.round(dims.height * 0.145)}px;
  }
  .folder-title {
    font-size: 74px;
    font-weight: 500;
    letter-spacing: -0.02em;
    color: ${theme.titleColor};
    margin-bottom: 58px;
    text-align: center;
  }
  .folder-panel {
    width: ${Math.round(dims.width * 0.78)}px;
    min-height: ${Math.round(dims.width * 0.78)}px;
    border-radius: 92px;
    background: ${theme.cardBg};
    border: 2px solid ${theme.cardBorder};
    box-shadow: 0 28px 80px rgba(0, 0, 0, 0.08);
    padding: 72px 62px 64px 62px;
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 54px 36px;
    align-content: start;
  }
  .app-cell {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
  }
  .fav-badge {
    position: absolute;
    top: -48px;
    left: 50%;
    transform: translateX(-50%);
    white-space: nowrap;
    font-size: 30px;
    font-weight: 800;
    color: #ffffff;
    paint-order: stroke fill;
    -webkit-text-stroke: 6px #09090b;
    text-shadow: 0 3px 8px rgba(0,0,0,0.28);
    letter-spacing: -0.01em;
    z-index: 4;
  }
  .app-icon {
    width: 176px;
    height: 176px;
    border-radius: 40px;
    overflow: hidden;
    background: #ffffff;
    box-shadow: 0 10px 26px rgba(0, 0, 0, 0.12);
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .app-icon img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
  .monogram {
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    background: linear-gradient(135deg, #27272a, #09090b);
    color: #ffffff;
    font-size: 62px;
    font-weight: 700;
  }
  .app-label {
    margin-top: 16px;
    font-size: 27px;
    font-weight: 500;
    color: ${theme.labelColor};
    text-align: center;
    max-width: 235px;
    line-height: 1.15;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .folder-subtitle {
    margin-top: 48px;
    font-size: 32px;
    font-weight: 500;
    color: ${theme.subtitleColor};
    text-align: center;
    max-width: 78%;
    line-height: 1.3;
  }
</style>
</head>
<body>
  <div class="canvas">
    <div class="folder-title">${escapeHtml(input.folderTitle)}</div>
    <div class="folder-panel">
      ${cellsHtml}
    </div>
    ${input.subtitle ? `<div class="folder-subtitle">${escapeHtml(input.subtitle)}</div>` : ""}
  </div>
</body>
</html>`;

  const browser = await getBrowser();
  const page = await browser.newPage({
    viewport: { width: dims.width, height: dims.height },
    deviceScaleFactor: 1,
  });

  const tmpFile = join(tmpdir(), `ios-folder-${crypto.randomUUID().slice(0, 8)}.jpg`);
  try {
    await page.setContent(html, { waitUntil: "load" });
    await page.waitForTimeout(150);
    const jpeg = await page.screenshot({ type: "jpeg", quality: 94 });
    writeFileSync(tmpFile, jpeg);
  } finally {
    await page.close().catch(() => {});
  }

  const asset = store.addAssetFromFile(tmpFile, {
    folder: input.folder ?? "ios-folders",
    origin: "generated",
    alt: `iOS app folder: ${input.folderTitle} (${input.apps.map((a) => a.name).join(", ")})`,
    tags: ["ios-folder", "trojan-folder", ...input.apps.map((a) => a.name.toLowerCase())],
    productId: input.productId ?? null,
  });
  try {
    unlinkSync(tmpFile);
  } catch {}

  return {
    asset,
    resolvedApps: resolved.map((r) => ({
      name: r.name,
      matchedTitle: r.matchedTitle,
      hasIcon: Boolean(r.iconDataUrl),
      badge: r.badge,
    })),
  };
}
