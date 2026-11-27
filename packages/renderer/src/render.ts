import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  PLATFORM_DIMENSIONS,
  type PlatformProfile,
  type Slide,
  type Slideshow,
  type Store,
} from "@viraliz/core";
import { getBrowser } from "./browser.ts";
import { buildSlideHtml } from "./template.ts";

export interface RenderSlideOptions {
  platform: PlatformProfile;
  store?: Store;
  autoContrast?: boolean;
  quality?: number;
  /** Scale factor for thumbnails (e.g. 0.4 renders ~432px wide previews for MCP vision). */
  scale?: number;
  loadWebFonts?: boolean;
  /** Overlay TikTok/Instagram safe-zone danger bands for visual QA. */
  showSafeZones?: boolean;
}

export async function renderSlidesToBuffers(
  slides: Slide[],
  options: RenderSlideOptions,
): Promise<Buffer[]> {
  const { width, height } = PLATFORM_DIMENSIONS[options.platform];
  const scale = options.scale ?? 1;
  const quality = options.quality ?? 92;

  const browser = await getBrowser();
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: scale,
  });

  const page = await context.newPage();
  const buffers: Buffer[] = [];

  try {
    for (const slide of slides) {
      const { html } = buildSlideHtml({
        slide,
        platform: options.platform,
        store: options.store,
        autoContrast: options.autoContrast,
        loadWebFonts: options.loadWebFonts,
        showSafeZones: options.showSafeZones,
      });

      await page.setContent(html, {
        waitUntil: "domcontentloaded",
        timeout: 10_000,
      });

      // Wait briefly for web fonts / images without hanging offline
      await page
        .evaluate(async () => {
          const imgs = Array.from(document.images);
          await Promise.all(
            imgs.map((img) =>
              img.complete
                ? Promise.resolve()
                : new Promise<void>((res) => {
                    img.onload = () => res();
                    img.onerror = () => res();
                  }),
            ),
          );
          if (document.fonts) {
            await Promise.race([
              document.fonts.ready,
              new Promise((res) => setTimeout(res, 2500)),
            ]);
          }
        })
        .catch(() => {});

      const buf = await page.screenshot({
        type: "jpeg",
        quality,
        fullPage: false,
      });
      buffers.push(Buffer.from(buf));
    }
  } finally {
    await context.close().catch(() => {});
  }

  return buffers;
}

/**
 * Render each slide's TikTok typography & overlays onto a transparent 1080x1920 RGBA PNG,
 * ready for FFmpeg compositing onto a real handheld vertical video clip (text stays 100% locked).
 */
export async function renderSlideOverlaysToPngBuffers(
  slides: Slide[],
  options: Omit<RenderSlideOptions, "quality">,
): Promise<Buffer[]> {
  const { width, height } = PLATFORM_DIMENSIONS[options.platform];
  const scale = options.scale ?? 1;

  const browser = await getBrowser();
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: scale,
  });

  const page = await context.newPage();
  const buffers: Buffer[] = [];

  try {
    for (const slide of slides) {
      const { html } = buildSlideHtml({
        slide,
        platform: options.platform,
        store: options.store,
        autoContrast: options.autoContrast,
        loadWebFonts: options.loadWebFonts,
        showSafeZones: options.showSafeZones,
        transparentBackground: true,
      });

      await page.setContent(html, {
        waitUntil: "domcontentloaded",
        timeout: 10_000,
      });

      await page
        .evaluate(async () => {
          if (document.fonts) {
            await Promise.race([
              document.fonts.ready,
              new Promise((res) => setTimeout(res, 2500)),
            ]);
          }
        })
        .catch(() => {});

      const buf = await page.screenshot({
        type: "png",
        omitBackground: true,
        fullPage: false,
      });
      buffers.push(Buffer.from(buf));
    }
  } finally {
    await context.close().catch(() => {});
  }

  return buffers;
}

export interface RenderSlideshowResult {
  slideshow: Slideshow;
  outputDir: string;
  files: string[];
}

export async function renderSlideshowToDisk(
  store: Store,
  slideshowId: string,
  options?: {
    outputDir?: string;
    quality?: number;
    loadWebFonts?: boolean;
    showSafeZones?: boolean;
  },
): Promise<RenderSlideshowResult> {
  const slideshow = store.getSlideshow(slideshowId);
  if (!slideshow) {
    throw new Error(`Slideshow not found: ${slideshowId}`);
  }

  const settings = store.getSettings();
  const outDir = options?.outputDir ?? store.paths.renderDir(slideshow.id);
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });

  const buffers = await renderSlidesToBuffers(slideshow.slides, {
    platform: slideshow.platform,
    store,
    autoContrast: settings.autoContrast,
    quality: options?.quality ?? 92,
    loadWebFonts: options?.loadWebFonts,
    showSafeZones: options?.showSafeZones,
  });

  const files: string[] = [];
  buffers.forEach((buf, idx) => {
    const filename = `slide-${String(idx + 1).padStart(2, "0")}.jpg`;
    const fullPath = join(outDir, filename);
    writeFileSync(fullPath, buf);
    files.push(fullPath);
  });

  const updated =
    store.updateSlideshow(slideshow.id, {
      renderedFiles: files,
      status: slideshow.status === "draft" ? "rendered" : slideshow.status,
      error: null,
    }) ?? slideshow;

  return { slideshow: updated, outputDir: outDir, files };
}
