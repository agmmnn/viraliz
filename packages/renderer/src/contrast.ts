import {
  PLATFORM_DIMENSIONS,
  type PlatformProfile,
  type Slide,
  type Store,
  type TextBlock,
} from "@viraliz/core";
import { getBrowser } from "./browser.ts";
import {
  buildSlideHtml,
  hexLuminance,
  PLATFORM_SAFE_ZONES,
} from "./template.ts";

export interface RegionLuminanceStats {
  /** Mean perceptual luminance in 0..1 */
  meanLuma: number;
  /** Standard deviation of luminance (busyness / texture clutter) in 0..0.5 */
  variance: number;
}

export interface PlacementAdjustment {
  slideIndex: number;
  blockId: string;
  oldY: number;
  newY: number;
  oldX?: number;
  newX?: number;
  oldWidth?: number;
  newWidth?: number;
  meanLuma: number;
  variance: number;
  scrimApplied?: number;
  exposureBoostApplied?: number;
  edgeGradientApplied?: string;
  reason: string;
}

/**
 * Pure math helper: computes mean luminance and standard deviation for a
 * rectangular percentage box on a sampled grayscale luminance grid (`cols x rows`).
 */
export function computePatchStats(
  grid: number[],
  cols: number,
  rows: number,
  box: { xPct: number; yPct: number; widthPct: number; heightPct: number },
): RegionLuminanceStats {
  const x0 = Math.max(0, Math.floor(((box.xPct - box.widthPct / 2) / 100) * cols));
  const x1 = Math.min(cols - 1, Math.ceil(((box.xPct + box.widthPct / 2) / 100) * cols));
  const y0 = Math.max(0, Math.floor(((box.yPct - box.heightPct / 2) / 100) * rows));
  const y1 = Math.min(rows - 1, Math.ceil(((box.yPct + box.heightPct / 2) / 100) * rows));

  let sum = 0;
  let sumSq = 0;
  let n = 0;
  for (let r = y0; r <= y1; r++) {
    for (let c = x0; c <= x1; c++) {
      const v = grid[r * cols + c] ?? 0.5;
      sum += v;
      sumSq += v * v;
      n++;
    }
  }
  if (n === 0) return { meanLuma: 0.5, variance: 0 };
  const mean = sum / n;
  const variance = Math.sqrt(Math.max(0, sumSq / n - mean * mean));
  return { meanLuma: Number(mean.toFixed(3)), variance: Number(variance.toFixed(3)) };
}

/**
 * Pure helper: clamps text block horizontal bounds (`x`, `width`) so text does not
 * spill into TikTok's right-hand Like/Comment/Save/Share rail (right 15%) or left edge (4%).
 * For centered blocks (`align === "center"` near `x = 50`), narrows `width` symmetrically
 * (e.g. `70%` spanning `15%..85%`) instead of pushing the center off-axis.
 */
export function clampHorizontalSafeZone(
  block: Pick<TextBlock, "x" | "width"> & { align?: TextBlock["align"] },
  platform: PlatformProfile = "tiktok-9x16",
): { x: number; width: number; changed: boolean } {
  const safe = PLATFORM_SAFE_ZONES[platform];
  const minLeft = safe.leftPct;
  const maxRight = 100 - safe.rightPct;

  // Preserve visual symmetry for centered headlines/hooks by narrowing width instead of shifting x left
  if (block.align === "center" && Math.abs(block.x - 50) <= 2) {
    const maxSymHalf = Math.min(50 - minLeft, maxRight - 50);
    const maxSymWidth = Math.max(15, Math.floor(maxSymHalf * 2));
    const width = Number(Math.min(block.width, maxSymWidth).toFixed(1));
    const x = 50;
    return { x, width, changed: x !== block.x || width !== block.width };
  }

  const maxSafeWidth = Math.max(15, maxRight - minLeft);
  let width = Math.min(block.width, maxSafeWidth);
  let x = block.x;

  const rightEdge = x + width / 2;
  if (rightEdge > maxRight) {
    x -= rightEdge - maxRight;
  }
  const leftEdge = x - width / 2;
  if (leftEdge < minLeft) {
    x += minLeft - leftEdge;
  }

  // Final guard if box still straddles both edges
  if (x + width / 2 > maxRight) {
    width = Math.max(15, Math.floor(maxRight - minLeft));
    x = Number(((minLeft + maxRight) / 2).toFixed(1));
  }

  x = Number(x.toFixed(1));
  width = Number(width.toFixed(1));
  return { x, width, changed: x !== block.x || width !== block.width };
}

/**
 * Pure helper modeled on TikTok's `PhotoDynamicBgColorComponent`: generates a smooth
 * slightly-deepened vertical gradient from top & bottom edge RGB samples for `contain` photos.
 */
export function buildEdgeGradientFromRgb(
  topRgb: [number, number, number],
  bottomRgb: [number, number, number],
): string {
  const darken = (rgb: [number, number, number]) =>
    rgb.map((v) => Math.max(0, Math.min(255, Math.round(v * 0.85)))) as [
      number,
      number,
      number,
    ];
  const [tr, tg, tb] = darken(topRgb);
  const [br, bg, bb] = darken(bottomRgb);
  return `linear-gradient(180deg, rgb(${tr}, ${tg}, ${tb}) 0%, rgb(${br}, ${bg}, ${bb}) 100%)`;
}

/**
 * Pure helper modeled on TikTok's `PhotoModeBrightnessConfig`
 * (`brightness_param=160/255`, `enhance_limit=1.2`, `enhance_pow=0.7`).
 * Only lifts genuinely underexposed/muddy photos (`meanLuma < 0.28`), leaving
 * normal moody dark scenes untouched (`1.0`).
 */
export function computeTikTokExposureBoost(meanLuma: number): number {
  if (meanLuma >= 0.28) return 1.0;
  const clamped = Math.max(0.1, meanLuma);
  const raw = Math.pow(0.35 / clamped, 0.7) * 0.85;
  const boost = Math.max(1.0, Math.min(1.2, raw));
  return Number(boost.toFixed(2));
}

/**
 * Pure math helper: scores candidate vertical positions inside platform safe zones
 * (TikTok 9:16: `y` in `15..70%`, strictly above the 28% bottom caption/indicator/control-shadow zone).
 * Forces blocks that start outside the safe zone back inside.
 */
export function findBestVerticalBand(input: {
  grid: number[];
  cols: number;
  rows: number;
  block: Pick<TextBlock, "x" | "y" | "width" | "color" | "style">;
  occupiedYs: number[];
  platform?: PlatformProfile;
}): { y: number; stats: RegionLuminanceStats; improved: boolean; forcedSafeZone: boolean } {
  const safe = PLATFORM_SAFE_ZONES[input.platform ?? "tiktok-9x16"];
  const textLuma = hexLuminance(input.block.color);
  const heightPct = 12;

  const scoreAt = (candidateY: number) => {
    const stats = computePatchStats(input.grid, input.cols, input.rows, {
      xPct: input.block.x,
      yPct: candidateY,
      widthPct: input.block.width,
      heightPct,
    });
    const contrast = Math.abs(textLuma - stats.meanLuma);
    const driftPenalty = Math.abs(candidateY - input.block.y) * 0.004;
    const busyPenalty = stats.variance * 1.1;
    const overlapPenalty = input.occupiedYs.some(
      (oy) => Math.abs(oy - candidateY) < 13,
    )
      ? 2.0
      : 0;
    const score = contrast - busyPenalty - driftPenalty - overlapPenalty;
    return { y: candidateY, stats, score };
  };

  const currentOutsideSafeZone =
    input.block.y < safe.minTextY || input.block.y > safe.maxTextY;
  const current = scoreAt(input.block.y);
  const isSelfBacked =
    input.block.style === "outline" ||
    input.block.style === "pill" ||
    input.block.style === "glass-pill";
  // Self-backed styles (outline/pill/glass-pill) already carry high-contrast borders/fills,
  // so cap vertical drift within +-15% when already inside the safe zone to preserve hook composition.
  const threshold = isSelfBacked ? 0.42 : 0.14;
  const searchMinY =
    !currentOutsideSafeZone && isSelfBacked
      ? Math.max(safe.minTextY, Math.round(input.block.y - 15))
      : safe.minTextY;
  const searchMaxY =
    !currentOutsideSafeZone && isSelfBacked
      ? Math.min(safe.maxTextY, Math.round(input.block.y + 15))
      : safe.maxTextY;

  let best: { y: number; stats: RegionLuminanceStats; score: number } | null = null;
  for (let y = searchMinY; y <= searchMaxY; y += 3) {
    const cand = scoreAt(y);
    if (!best || cand.score > best.score) best = cand;
  }
  // Also evaluate exact searchMaxY edge
  const edgeCand = scoreAt(searchMaxY);
  if (!best || edgeCand.score > best.score) best = edgeCand;

  if (currentOutsideSafeZone) {
    return {
      y: best.y,
      stats: best.stats,
      improved: best.y !== input.block.y,
      forcedSafeZone: true,
    };
  }

  if (best.score - current.score >= threshold) {
    return {
      y: best.y,
      stats: best.stats,
      improved: best.y !== input.block.y,
      forcedSafeZone: false,
    };
  }
  return { y: current.y, stats: current.stats, improved: false, forcedSafeZone: false };
}

interface SampledSlideGrid {
  grid: number[];
  wholeMeanLuma: number;
  topRgb: [number, number, number];
  bottomRgb: [number, number, number];
}

const MAX_CONTRAST_SAMPLING_PAGES = 4;

/**
 * Samples the actual background image of each photo slide in headless Chromium
 * on a 24x40 grid, enforces TikTok/Instagram safe zones (vertical + right rail),
 * shifts low-contrast/busy text into calmer bands, generates dynamic edge gradients
 * for `contain` slides (`PhotoDynamicBgColorComponent`), and optionally applies
 * TikTok's `PhotoModeBrightnessConfig` exposure lift for underexposed images.
 */
export async function optimizeSlideshowPlacement(
  store: Store,
  slideshowId: string,
  options?: { autoExposure?: boolean },
): Promise<{
  slideshowId: string;
  adjustments: PlacementAdjustment[];
}> {
  const shw = store.getSlideshow(slideshowId);
  if (!shw) throw new Error(`Slideshow not found: ${slideshowId}`);

  const photoIndices: number[] = [];
  for (let sIdx = 0; sIdx < shw.slides.length; sIdx++) {
    const slide = shw.slides[sIdx];
    if (slide.kind !== "text-card" && (slide.imageAssetId || slide.imagePath)) {
      photoIndices.push(sIdx);
    }
  }

  if (photoIndices.length === 0) {
    return { slideshowId: shw.id, adjustments: [] };
  }

  const platform = shw.platform as PlatformProfile;
  const { width, height } = PLATFORM_DIMENSIONS[platform];
  const cols = 24;
  const rows = 40;
  const browser = await getBrowser();
  const ctx = await browser.newContext({ viewport: { width, height } });
  const concurrency = Math.min(MAX_CONTRAST_SAMPLING_PAGES, photoIndices.length);
  const sampledByIndex: Array<SampledSlideGrid | null> = new Array(shw.slides.length).fill(null);

  try {
    const pages = await Promise.all(
      Array.from({ length: concurrency }, () => ctx.newPage()),
    );
    let nextJob = 0;

    await Promise.all(
      pages.map(async (page) => {
        while (true) {
          const jobIdx = nextJob++;
          if (jobIdx >= photoIndices.length) return;
          const sIdx = photoIndices[jobIdx];
          const slide = shw.slides[sIdx];

          // Render background photo only (no texts/overlays) to measure raw pixels
          const { html } = buildSlideHtml({
            slide: { ...slide, texts: [], overlays: [] },
            platform,
            store,
            autoContrast: false,
            loadWebFonts: false,
          });

          await page.setContent(html, { waitUntil: "domcontentloaded", timeout: 10_000 });

          sampledByIndex[sIdx] = await page.evaluate(
            async ({ c, r }) => {
              const img = document.querySelector<HTMLImageElement>("img.bg-img");
              if (!img) return null;
              if (!img.complete) {
                await new Promise<void>((res) => {
                  img.onload = () => res();
                  img.onerror = () => res();
                });
              }
              await img.decode().catch(() => {});
              if (img.naturalWidth === 0) return null;

              const canvas = document.createElement("canvas");
              canvas.width = c;
              canvas.height = r;
              const g = canvas.getContext("2d");
              if (!g) return null;
              g.drawImage(img, 0, 0, c, r);
              const pixels = g.getImageData(0, 0, c, r).data;
              const grid: number[] = [];
              let totalLuma = 0;
              const edgeRows = Math.max(1, Math.floor(r * 0.1));
              let topR = 0, topG = 0, topB = 0, topN = 0;
              let botR = 0, botG = 0, botB = 0, botN = 0;

              for (let row = 0; row < r; row++) {
                for (let col = 0; col < c; col++) {
                  const i = (row * c + col) * 4;
                  const pr = pixels[i];
                  const pg = pixels[i + 1];
                  const pb = pixels[i + 2];
                  const luma = (0.2126 * pr + 0.7152 * pg + 0.0722 * pb) / 255;
                  grid.push(luma);
                  totalLuma += luma;
                  if (row < edgeRows) {
                    topR += pr; topG += pg; topB += pb; topN++;
                  } else if (row >= r - edgeRows) {
                    botR += pr; botG += pg; botB += pb; botN++;
                  }
                }
              }
              return {
                grid,
                wholeMeanLuma: totalLuma / Math.max(1, grid.length),
                topRgb: [
                  Math.round(topR / Math.max(1, topN)),
                  Math.round(topG / Math.max(1, topN)),
                  Math.round(topB / Math.max(1, topN)),
                ] as [number, number, number],
                bottomRgb: [
                  Math.round(botR / Math.max(1, botN)),
                  Math.round(botG / Math.max(1, botN)),
                  Math.round(botB / Math.max(1, botN)),
                ] as [number, number, number],
              };
            },
            { c: cols, r: rows },
          );
        }
      }),
    );
  } finally {
    await ctx.close().catch(() => {});
  }

  const adjustments: PlacementAdjustment[] = [];
  const nextSlides: Slide[] = [...shw.slides];

  for (const sIdx of photoIndices) {
    const sampled = sampledByIndex[sIdx];
    if (!sampled) continue;
    const slide = shw.slides[sIdx];

    const occupiedYs: number[] = (slide.overlays ?? []).map((o) => o.y);
    let needsExtraScrim = false;

    const nextTexts = slide.texts.map((block) => {
      const horiz = clampHorizontalSafeZone(block, platform);
      const workingBlock = horiz.changed
        ? { ...block, x: horiz.x, width: horiz.width }
        : block;

      const res = findBestVerticalBand({
        grid: sampled.grid,
        cols,
        rows,
        block: workingBlock,
        occupiedYs,
        platform,
      });
      occupiedYs.push(res.y);

      const textLuma = hexLuminance(workingBlock.color);
      const contrast = Math.abs(textLuma - res.stats.meanLuma);
      if (
        textLuma > 0.7 &&
        contrast < 0.35 &&
        (workingBlock.style === "plain" || workingBlock.style === "shadow")
      ) {
        needsExtraScrim = true;
      }

      if (res.improved || horiz.changed) {
        const reasons: string[] = [];
        if (res.forcedSafeZone) {
          reasons.push(`pulled inside ${platform} safe vertical band`);
        } else if (res.improved) {
          reasons.push(
            `moved to calmer higher-contrast band (luma=${res.stats.meanLuma}, busyness=${res.stats.variance})`,
          );
        }
        if (horiz.changed) {
          reasons.push(`clamped clear of ${platform} right action rail`);
        }
        adjustments.push({
          slideIndex: sIdx,
          blockId: block.id,
          oldY: block.y,
          newY: res.y,
          oldX: horiz.changed ? block.x : undefined,
          newX: horiz.changed ? horiz.x : undefined,
          oldWidth: horiz.changed ? block.width : undefined,
          newWidth: horiz.changed ? horiz.width : undefined,
          meanLuma: res.stats.meanLuma,
          variance: res.stats.variance,
          reason: reasons.join("; "),
        });
        return { ...workingBlock, y: res.y };
      }
      return workingBlock;
    });

    const nextScrim =
      needsExtraScrim && slide.scrimOpacity < 0.3 ? 0.3 : slide.scrimOpacity;

    if (nextScrim !== slide.scrimOpacity) {
      adjustments.push({
        slideIndex: sIdx,
        blockId: "slide-scrim",
        oldY: 0,
        newY: 0,
        meanLuma: Number(sampled.wholeMeanLuma.toFixed(3)),
        variance: 0,
        scrimApplied: nextScrim,
        reason: `Raised scrimOpacity from ${slide.scrimOpacity} to ${nextScrim} for light-text legibility`,
      });
    }

    // Dynamic edge gradient for `contain` slides (TikTok PhotoDynamicBgColorComponent)
    let nextGradient = slide.backgroundGradient;
    if (slide.fit === "contain" && !slide.backgroundGradient) {
      nextGradient = buildEdgeGradientFromRgb(sampled.topRgb, sampled.bottomRgb);
      adjustments.push({
        slideIndex: sIdx,
        blockId: "slide-bg-gradient",
        oldY: 0,
        newY: 0,
        meanLuma: Number(sampled.wholeMeanLuma.toFixed(3)),
        variance: 0,
        edgeGradientApplied: nextGradient,
        reason: "Generated dynamic edge gradient for contain-fitted photo",
      });
    }

    // Optional exposure lift (TikTok PhotoModeBrightnessConfig)
    let nextExposure = slide.exposureBoost ?? 1.0;
    if (options?.autoExposure) {
      const computed = computeTikTokExposureBoost(sampled.wholeMeanLuma);
      if (computed !== nextExposure) {
        nextExposure = computed;
        adjustments.push({
          slideIndex: sIdx,
          blockId: "slide-exposure",
          oldY: 0,
          newY: 0,
          meanLuma: Number(sampled.wholeMeanLuma.toFixed(3)),
          variance: 0,
          exposureBoostApplied: nextExposure,
          reason: `Applied TikTok exposure lift ${nextExposure}x for underexposed photo (meanLuma=${sampled.wholeMeanLuma.toFixed(2)})`,
        });
      }
    }

    nextSlides[sIdx] = {
      ...slide,
      scrimOpacity: nextScrim,
      backgroundGradient: nextGradient,
      exposureBoost: nextExposure,
      texts: nextTexts,
    };
  }

  if (adjustments.length > 0) {
    store.updateSlideshow(shw.id, { slides: nextSlides });
  }

  return { slideshowId: shw.id, adjustments };
}
