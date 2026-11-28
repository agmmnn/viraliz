import { existsSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";
import {
  type ImageOverlay,
  type LocalFontFace,
  PLATFORM_DIMENSIONS,
  type PlatformProfile,
  resolveFont,
  type Slide,
  type Store,
  type TextBlock,
} from "@viraliz/core";

export interface PlatformSafeZone {
  /** Top overlay danger zone (% of height): status bar + Following/For You tabs. */
  topPct: number;
  /** Bottom overlay danger zone (% of height): dot indicator + 12dp control shadow + title/caption/sound bar. */
  bottomPct: number;
  /** Right action rail danger zone (% of width): avatar, like, comment, save, share, sound disc. */
  rightPct: number;
  /** Left margin padding (% of width). */
  leftPct: number;
  /** Recommended minimum text center Y (%). */
  minTextY: number;
  /** Recommended maximum text center Y (%). */
  maxTextY: number;
}

/**
 * Calibrated from TikTok 48.0.3 APK static analysis (PhotoModePanelControlShadowAssem,
 * StoryStickerSafeAreaComponent, and Photo Mode feed dot indicator + caption chrome).
 */
export const PLATFORM_SAFE_ZONES: Record<PlatformProfile, PlatformSafeZone> = {
  "tiktok-9x16": {
    topPct: 14,
    bottomPct: 28,
    rightPct: 15,
    leftPct: 4,
    minTextY: 15,
    maxTextY: 70,
  },
  "instagram-4x5": {
    topPct: 6,
    bottomPct: 10,
    rightPct: 6,
    leftPct: 6,
    minTextY: 10,
    maxTextY: 88,
  },
  "square-1x1": {
    topPct: 6,
    bottomPct: 8,
    rightPct: 6,
    leftPct: 6,
    minTextY: 10,
    maxTextY: 88,
  },
};

export const BUNDLED_FONTS_DIR = process.env.VIRALIZ_FONTS_DIR
  ? process.env.VIRALIZ_FONTS_DIR
  : join(import.meta.dir, "..", "assets", "fonts");
const localFontDataUrlCache = new Map<string, string | null>();

function loadBundledFontDataUrl(filename: string): string | null {
  if (localFontDataUrlCache.has(filename)) {
    return localFontDataUrlCache.get(filename) ?? null;
  }
  const fullPath = join(BUNDLED_FONTS_DIR, filename);
  if (!existsSync(fullPath)) {
    localFontDataUrlCache.set(filename, null);
    return null;
  }
  const ext = extname(filename).toLowerCase();
  const mime = ext === ".woff2" ? "font/woff2" : ext === ".ttf" ? "font/ttf" : "font/otf";
  const b64 = readFileSync(fullPath).toString("base64");
  const url = `data:${mime};base64,${b64}`;
  localFontDataUrlCache.set(filename, url);
  return url;
}

function buildLocalFontFacesCss(faces: LocalFontFace[]): string {
  const seen = new Set<string>();
  const rules: string[] = [];
  for (const face of faces) {
    const key = `${face.family}|${face.file}|${face.weight}|${face.style ?? "normal"}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const dataUrl = loadBundledFontDataUrl(face.file);
    if (!dataUrl) continue;
    const ext = extname(face.file).toLowerCase();
    const fmt = ext === ".woff2" ? "woff2" : ext === ".ttf" ? "truetype" : "opentype";
    rules.push(
      `@font-face { font-family: '${face.family}'; src: url("${dataUrl}") format("${fmt}"); font-weight: ${face.weight}; font-style: ${face.style ?? "normal"}; font-display: block; }`,
    );
  }
  return rules.join("\n  ");
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Simple perceptual luminance (0..1) from hex color. */
export function hexLuminance(hex: string): number {
  const clean = hex.replace("#", "").trim();
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return 1;
  const r = Number.parseInt(full.slice(0, 2), 16) / 255;
  const g = Number.parseInt(full.slice(2, 4), 16) / 255;
  const b = Number.parseInt(full.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastingOutlineColor(textColor: string): string {
  return hexLuminance(textColor) > 0.45 ? "#09090b" : "#ffffff";
}

function fileToDataUrl(filePath: string): string | null {
  if (!existsSync(filePath)) return null;
  const ext = extname(filePath).toLowerCase();
  const mime =
    ext === ".png"
      ? "image/png"
      : ext === ".webp"
        ? "image/webp"
        : ext === ".gif"
          ? "image/gif"
          : "image/jpeg";
  const b64 = readFileSync(filePath).toString("base64");
  return `data:${mime};base64,${b64}`;
}

function resolveAssetOrPathSrc(
  imageAssetId: string | null | undefined,
  imagePath: string | null | undefined,
  store?: Store,
): string | null {
  if (imageAssetId && store) {
    const asset = store.getAsset(imageAssetId);
    if (asset && existsSync(asset.filePath)) {
      return fileToDataUrl(asset.filePath);
    }
  }
  if (imagePath) {
    if (
      imagePath.startsWith("data:") ||
      imagePath.startsWith("http://") ||
      imagePath.startsWith("https://")
    ) {
      return imagePath;
    }
    return fileToDataUrl(imagePath);
  }
  return null;
}

function renderOverlayHtml(
  overlay: ImageOverlay,
  canvasWidth: number,
  store?: Store,
): string {
  const src = resolveAssetOrPathSrc(overlay.imageAssetId, overlay.imagePath, store);
  if (!src) return "";
  const radius = Math.round(overlay.borderRadius * (canvasWidth / 1080));
  const shadowCss = overlay.shadow ? "box-shadow: 0 10px 28px rgba(0,0,0,0.42);" : "";
  const bgCss = overlay.backgroundColor ? `background: ${overlay.backgroundColor};` : "";
  return `<div class="img-overlay" data-overlay-id="${escapeHtml(overlay.id)}" style="
    left: ${overlay.x}%;
    top: ${overlay.y}%;
    width: ${overlay.width}%;
    border-radius: ${radius}px;
    ${bgCss}
    ${shadowCss}
  "><img src="${src}" /></div>`;
}

function renderTextBlockHtml(block: TextBlock, canvasWidth: number): string {
  const font = resolveFont(block.fontFamily);
  const fontSizePx = Math.round(54 * block.fontScale * (canvasWidth / 1080));
  const strokePx = Math.max(4, Math.round(fontSizePx * 0.135));
  const outlineColor = block.outlineColor ?? contrastingOutlineColor(block.color);
  // Apply measured native TikTok line-height (1.122/1.15) when block keeps schema default (1.2)
  const effectiveLineHeight =
    block.lineHeight === 1.2 && font.defaultLineHeight
      ? font.defaultLineHeight
      : block.lineHeight;

  const lines = escapeHtml(block.text).replace(/\n/g, "<br/>");

  let styleCss = "";
  let innerHtml = lines;
  let effectiveColor = block.color;

  if (block.style === "outline") {
    // Matches TikTok TextStyleStroke + TextStyleShadow: outer stroke behind fill without thinning glyphs
    styleCss = [
      `-webkit-text-stroke: ${strokePx}px ${outlineColor};`,
      `paint-order: stroke fill;`,
      `stroke-linejoin: round;`,
      `text-shadow: 0 ${Math.round(fontSizePx * 0.05)}px ${Math.round(fontSizePx * 0.16)}px rgba(0,0,0,0.42);`,
    ].join(" ");
  } else if (block.style === "tiktok-warm") {
    // Classic viral TikTok cream-yellow text with soft shadow (no heavy black stroke)
    if (effectiveColor.toLowerCase() === "#ffffff" || effectiveColor.toLowerCase() === "#fff") {
      effectiveColor = "#fef08a";
    }
    styleCss = `text-shadow: 0 3px 12px rgba(0,0,0,0.82), 0 1px 4px rgba(0,0,0,0.92);`;
  } else if (block.style === "shadow") {
    styleCss = `text-shadow: 0 3px 14px rgba(0,0,0,0.78), 0 1px 4px rgba(0,0,0,0.85);`;
  } else if (block.style === "pill") {
    // Matches TikTok TextStyleBackground (bgMode=2 solid wrapped rounded pill)
    const pillBg =
      block.backgroundColor ??
      (hexLuminance(block.color) > 0.5 ? "rgba(12,12,15,0.92)" : "#ffffff");
    const padY = Math.round(fontSizePx * 0.14);
    const padX = Math.round(fontSizePx * 0.30);
    const radius = Math.round(fontSizePx * 0.22);
    const lineH = Math.max(effectiveLineHeight, 1.32);
    styleCss = `line-height: ${lineH};`;
    innerHtml = `<span style="background:${pillBg}; padding:${padY}px ${padX}px; border-radius:${radius}px; -webkit-box-decoration-break:clone; box-decoration-break:clone; box-shadow: 0 4px 14px rgba(0,0,0,0.22);">${lines}</span>`;
  } else if (block.style === "glass-pill") {
    // Matches TikTok bgMode=3 translucent frosted pill + enableMaskBlurLightColor
    const isLightText = hexLuminance(block.color) > 0.5;
    const glassBg =
      block.backgroundColor ??
      (isLightText ? "rgba(15,15,20,0.56)" : "rgba(255,255,255,0.74)");
    const borderCol = isLightText ? "rgba(255,255,255,0.16)" : "rgba(15,15,20,0.12)";
    const padY = Math.round(fontSizePx * 0.15);
    const padX = Math.round(fontSizePx * 0.32);
    const radius = Math.round(fontSizePx * 0.24);
    const lineH = Math.max(effectiveLineHeight, 1.34);
    styleCss = `line-height: ${lineH};`;
    innerHtml = `<span style="background:${glassBg}; backdrop-filter:blur(10px); -webkit-backdrop-filter:blur(10px); border:1px solid ${borderCol}; padding:${padY}px ${padX}px; border-radius:${radius}px; -webkit-box-decoration-break:clone; box-decoration-break:clone; box-shadow: 0 6px 20px rgba(0,0,0,0.22);">${lines}</span>`;
  }

  return `<div class="text-block" data-block-id="${escapeHtml(block.id)}" style="
    left: ${block.x}%;
    top: ${block.y}%;
    width: ${block.width}%;
    text-align: ${block.align};
    font-family: ${font.cssFamily};
    font-size: ${fontSizePx}px;
    font-weight: ${block.weight};
    font-style: ${block.italic ? "italic" : "normal"};
    line-height: ${effectiveLineHeight};
    letter-spacing: ${font.trackingEm}em;
    color: ${effectiveColor};
    ${styleCss}
  ">${innerHtml}</div>`;
}

function renderSafeZoneDebugOverlay(platform: PlatformProfile): string {
  const z = PLATFORM_SAFE_ZONES[platform];
  return `
    <div class="safe-zone-debug" style="position:absolute;inset:0;pointer-events:none;z-index:999;font-family:system-ui,sans-serif;font-size:20px;font-weight:700;color:#fff;">
      <div style="position:absolute;top:0;left:0;right:0;height:${z.topPct}%;background:rgba(239,68,68,0.28);border-bottom:2px dashed rgba(239,68,68,0.9);display:flex;align-items:flex-end;justify-content:center;padding-bottom:8px;">TOP UI ZONE (${z.topPct}%)</div>
      <div style="position:absolute;bottom:0;left:0;right:0;height:${z.bottomPct}%;background:rgba(239,68,68,0.28);border-top:2px dashed rgba(239,68,68,0.9);display:flex;align-items:flex-start;justify-content:center;padding-top:8px;">BOTTOM INDICATOR + CAPTION + SOUND (${z.bottomPct}%)</div>
      <div style="position:absolute;top:${z.topPct}%;bottom:${z.bottomPct}%;right:0;width:${z.rightPct}%;background:rgba(245,158,11,0.26);border-left:2px dashed rgba(245,158,11,0.9);display:flex;align-items:center;justify-content:center;writing-mode:vertical-rl;">RIGHT RAIL (${z.rightPct}%)</div>
      <div style="position:absolute;top:${z.topPct}%;bottom:${z.bottomPct}%;left:${z.leftPct}%;right:${z.rightPct}%;border:3px dashed rgba(34,197,94,0.9);"></div>
    </div>`;
}

export function buildSlideHtml(options: {
  slide: Slide;
  platform: PlatformProfile;
  store?: Store;
  autoContrast?: boolean;
  loadWebFonts?: boolean;
  showSafeZones?: boolean;
  /** Render only text blocks + overlays on a transparent background (for compositing onto a real video clip). */
  transparentBackground?: boolean;
}): { html: string; width: number; height: number } {
  const { width, height } = PLATFORM_DIMENSIONS[options.platform];
  const transparentBg = Boolean(options.transparentBackground);
  const imgSrc = transparentBg
    ? null
    : resolveAssetOrPathSrc(
        options.slide.imageAssetId,
        options.slide.imagePath,
        options.store,
      );

  const resolvedFonts = options.slide.texts.map((t) => resolveFont(t.fontFamily));
  const localFaces = resolvedFonts.flatMap((f) => f.localFontFaces ?? []);
  const localFontFacesCss = buildLocalFontFacesCss(localFaces);

  // Only request Google Fonts for families that don't have bundled local font files
  const googleFamilies = Array.from(
    new Set(
      resolvedFonts
        .filter((f) => !f.localFontFaces || f.localFontFaces.length === 0)
        .map((f) => f.googleFamily)
        .filter((f): f is string => Boolean(f)),
    ),
  );

  const fontLink =
    options.loadWebFonts !== false && googleFamilies.length > 0
      ? `<link rel="preconnect" href="https://fonts.googleapis.com"/>
         <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin/>
         <link rel="stylesheet" href="https://fonts.googleapis.com/css2?${googleFamilies.map((f) => `family=${f}`).join("&")}&display=swap"/>`
      : "";

  const bgCss = transparentBg
    ? "background: transparent;"
    : options.slide.backgroundGradient
      ? `background: ${options.slide.backgroundGradient};`
      : `background-color: ${
          options.slide.kind === "text-card" && options.slide.backgroundColor === "#111114"
            ? "#faf8f4"
            : options.slide.backgroundColor
        };`;

  // Automatic subtle readability scrim when plain text sits on top of a photo
  const hasPlainOnPhoto =
    Boolean(imgSrc) && options.slide.texts.some((t) => t.style === "plain");
  const effectiveScrim =
    options.slide.scrimOpacity > 0
      ? options.slide.scrimOpacity
      : options.autoContrast !== false && hasPlainOnPhoto
        ? 0.28
        : 0;

  const exposureBoost = options.slide.exposureBoost ?? 1.0;
  const filterCss =
    exposureBoost !== 1.0 ? ` filter:brightness(${exposureBoost.toFixed(2)});` : "";

  const imageHtml = imgSrc
    ? `<img class="bg-img" src="${imgSrc}" style="object-fit:${options.slide.fit};${filterCss}" />`
    : "";

  const scrimHtml =
    effectiveScrim > 0
      ? `<div class="scrim" style="background: rgba(0,0,0,${effectiveScrim});"></div>`
      : "";

  const overlaysHtml = (options.slide.overlays ?? [])
    .map((ov) => renderOverlayHtml(ov, width, options.store))
    .join("\n");

  const blocksHtml = options.slide.texts
    .map((b) => renderTextBlockHtml(b, width))
    .join("\n");

  const safeZoneHtml = options.showSafeZones
    ? renderSafeZoneDebugOverlay(options.platform)
    : "";

  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8"/>
${fontLink}
<style>
  ${localFontFacesCss}
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: ${width}px;
    height: ${height}px;
    overflow: hidden;
    ${transparentBg ? "background: transparent;" : ""}
    -webkit-font-smoothing: antialiased;
    text-rendering: geometricPrecision;
  }
  .canvas {
    position: relative;
    width: ${width}px;
    height: ${height}px;
    overflow: hidden;
    ${bgCss}
  }
  .bg-img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    display: block;
  }
  .scrim {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }
  .img-overlay {
    position: absolute;
    transform: translate(-50%, -50%);
    overflow: hidden;
  }
  .img-overlay img {
    display: block;
    width: 100%;
    height: auto;
  }
  .text-block {
    position: absolute;
    transform: translate(-50%, -50%);
    word-wrap: break-word;
    overflow-wrap: break-word;
    white-space: normal;
  }
</style>
</head>
<body>
  <div class="canvas">
    ${imageHtml}
    ${scrimHtml}
    ${overlaysHtml}
    ${blocksHtml}
    ${safeZoneHtml}
  </div>
</body>
</html>`;

  return { html, width, height };
}
