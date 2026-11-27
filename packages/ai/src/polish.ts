import type { AiProviderId, Store } from "@viraliz/core";
import { type CopyLintReport, lintSlideshowCopy } from "@viraliz/prompts";
import { exportPublishPack, type PublishPackResult } from "@viraliz/publishers";
import {
  exportSlideshowVideo,
  optimizeSlideshowPlacement,
  type PlacementAdjustment,
  renderSlideshowToDisk,
  type VideoExportResult,
} from "@viraliz/renderer";
import { type DeckReviewReport, reviewRenderedDeck } from "./deck-review.ts";

export interface PolishSlideshowOptions {
  /** Apply TikTok PhotoModeBrightnessConfig exposure lift for underexposed frames. */
  autoExposure?: boolean;
  /** Skip pixel-luma/safe-zone layout optimization step. */
  skipOptimizeLayout?: boolean;
  /** Overlay safe-zone debug guides during render (normally false for final export). */
  showSafeZones?: boolean;
  /** Skip loading external Google Web Fonts (bundled TikTok fonts still render offline). */
  offline?: boolean;
  /** Run whole-deck `lastLook` Vision QA after rendering (requires AI CLI provider). */
  runVisionReview?: boolean;
  provider?: AiProviderId;
  /** Export MP4 video (default true). */
  includeVideo?: boolean;
  /** Snap MP4 cuts to audio downbeats when audio is attached (default true). */
  beatSync?: boolean;
  /** Bundle final publish-pack folder with CAPTION.txt, SOUND_LINK.txt, and push-to-android.sh (default true). */
  includePublishPack?: boolean;
}

export interface PolishSlideshowResult {
  slideshowId: string;
  readyToPublish: boolean;
  lint: CopyLintReport;
  layoutAdjustments: PlacementAdjustment[];
  renderedFiles: string[];
  visionReview: DeckReviewReport | null;
  video: VideoExportResult | null;
  publishPack: PublishPackResult | null;
}

/**
 * Phase 5 one-command finishing pipeline:
 * 1. Copy + TikTok Photo Mode telemetry signal lint (`lintSlideshowCopy`)
 * 2. Safe-zone + pixel-luma + dynamic edge gradient + optional exposure lift (`optimizeSlideshowPlacement`)
 * 3. Full-res JPEG render with bundled offline TikTok fonts (`renderSlideshowToDisk`)
 * 4. Optional whole-deck `lastLook` Vision QA (`reviewRenderedDeck`)
 * 5. Beat-synced H.264 MP4 export (`exportSlideshowVideo`)
 * 6. Ready-to-post `publish-pack` + `push-to-android.sh` (`exportPublishPack`)
 */
export async function polishSlideshow(
  store: Store,
  slideshowId: string,
  options?: PolishSlideshowOptions,
): Promise<PolishSlideshowResult> {
  const shw = store.getSlideshow(slideshowId);
  if (!shw) throw new Error(`Slideshow not found: ${slideshowId}`);

  // 1. Copy & Photo Mode signal lint
  const lint = lintSlideshowCopy(shw);

  // 2. Safe-zone + pixel-luma + contain edge gradient + optional autoExposure
  let layoutAdjustments: PlacementAdjustment[] = [];
  if (!options?.skipOptimizeLayout) {
    const opt = await optimizeSlideshowPlacement(store, shw.id, {
      autoExposure: options?.autoExposure,
    });
    layoutAdjustments = opt.adjustments;
  }

  // 3. Full-res JPEG render (bundled offline TikTok Display/Text/Sans fonts)
  const rendered = await renderSlideshowToDisk(store, shw.id, {
    loadWebFonts: !options?.offline,
    showSafeZones: options?.showSafeZones,
  });

  // 4. Optional whole-deck `lastLook` Vision QA
  let visionReview: DeckReviewReport | null = null;
  if (options?.runVisionReview) {
    visionReview = await reviewRenderedDeck(store, shw.id, {
      provider: options.provider,
    });
  }

  // 5. Optional beat-synced MP4 video export
  let video: VideoExportResult | null = null;
  const includeVideo = options?.includeVideo !== false;
  if (includeVideo) {
    video = await exportSlideshowVideo(store, shw.id, {
      beatSync: options?.beatSync !== false,
    });
  }

  // 6. Optional publish-pack with Android push-to-android.sh
  let publishPack: PublishPackResult | null = null;
  if (options?.includePublishPack !== false) {
    publishPack = await exportPublishPack(store, shw.id, {
      includeVideo,
    });
  }

  const readyToPublish =
    lint.passed && (visionReview ? visionReview.passed : true);

  return {
    slideshowId: shw.id,
    readyToPublish,
    lint,
    layoutAdjustments,
    renderedFiles: rendered.files,
    visionReview,
    video,
    publishPack,
  };
}
