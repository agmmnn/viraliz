import type { AiProviderId, Slide, Slideshow, Store } from "@viraliz/core";
import {
  downloadImageToLibrary,
  resolveUnsplashKey,
  searchPinterest,
  searchUnsplash,
  type StockImageCandidate,
} from "@viraliz/scrapers";
import { generateSlideImageToLibrary, type ImageGenBackend } from "./image-gen.ts";
import { extractJsonObject, runTextCompletion } from "./providers.ts";
import { pickBestCandidateWithVision } from "./vision-picker.ts";

export type ImageFillSource = "auto" | "pinterest" | "unsplash" | "ai";

export interface FilledSlideReport {
  slideIndex: number;
  source: string;
  query: string;
  assetId: string;
  filePath: string;
  visionReason?: string;
}

export interface FillSlideshowImagesResult {
  slideshow: Slideshow;
  filled: FilledSlideReport[];
  skipped: Array<{ slideIndex: number; reason: string }>;
}

/**
 * Convert slide imagePrompts (in any language, e.g. Turkish) into crisp 3-5 word
 * English visual search queries for Pinterest/Unsplash in a single fast LLM call.
 */
async function buildSearchQueriesForSlides(
  store: Store,
  slides: Array<{ index: number; slide: Slide }>,
  aesthetic: string,
  providerOverride?: AiProviderId,
): Promise<Map<number, string>> {
  const result = new Map<number, string>();

  // Fallback heuristic in case AI translation fails or is skipped
  const fallbackFor = (s: Slide): string => {
    const raw = (s.imagePrompt || s.texts.map((t) => t.text).join(" ")).trim();
    return raw
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .split(/\s+/)
      .slice(0, 5)
      .join(" ") || "minimal aesthetic photography";
  };

  try {
    const settings = store.getSettings();
    const listText = slides
      .map(
        ({ index, slide }) =>
          `${index}: prompt="${slide.imagePrompt ?? ""}" | text="${slide.texts.map((t) => t.text).join(" / ")}"`,
      )
      .join("\n");

    const raw = await runTextCompletion({
      provider: providerOverride ?? settings.aiProvider,
      model: settings.aiModel,
      localOpenAiUrl: settings.localOpenAiUrl,
      localOpenAiModel: settings.localOpenAiModel,
      system:
        "You turn slide descriptions in any language into short 3-5 word English photo search queries for Pinterest and Unsplash (concrete visual objects + lighting/mood, zero quotes, zero markdown). Return strictly JSON: {\"queries\": {\"0\": \"query\", ...}}.",
      prompt: `Overall visual aesthetic: ${aesthetic || "candid natural light smartphone photography"}\n\nSlides:\n${listText}`,
    });

    const parsed = extractJsonObject<{ queries?: Record<string, string> }>(raw);
    for (const { index, slide } of slides) {
      const q = parsed.queries?.[String(index)]?.trim();
      result.set(index, q || fallbackFor(slide));
    }
  } catch {
    for (const { index, slide } of slides) {
      result.set(index, fallbackFor(slide));
    }
  }

  return result;
}

export async function fillSlideshowImages(
  store: Store,
  slideshowId: string,
  options?: {
    source?: ImageFillSource;
    aiBackend?: ImageGenBackend;
    provider?: AiProviderId;
    force?: boolean;
    translateQueries?: boolean;
    /** Use Vision AI to pick the cleanest real photo from top candidates (default true). */
    visionPick?: boolean;
  },
): Promise<FillSlideshowImagesResult> {
  const slideshow = store.getSlideshow(slideshowId);
  if (!slideshow) throw new Error(`Slideshow not found: ${slideshowId}`);

  const source: ImageFillSource =
    options?.source ?? store.getSettings().imageProvider ?? "auto";
  const blueprint = slideshow.blueprintId
    ? store.getBlueprint(slideshow.blueprintId)
    : null;
  const aesthetic = blueprint?.look.description ?? "";

  const targets: Array<{ index: number; slide: Slide }> = [];
  const skipped: Array<{ slideIndex: number; reason: string }> = [];

  slideshow.slides.forEach((slide, index) => {
    if (slide.kind === "text-card") {
      skipped.push({ slideIndex: index, reason: "text-card slide does not need a background photo" });
      return;
    }
    if (!options?.force && (slide.imageAssetId || slide.imagePath)) {
      skipped.push({ slideIndex: index, reason: "slide already has an image (pass force=true to replace)" });
      return;
    }
    targets.push({ index, slide });
  });

  if (targets.length === 0) {
    return { slideshow, filled: [], skipped };
  }

  // Only invoke LLM query translation for stock search if needed
  const needsSearchQueries = source !== "ai" && options?.translateQueries !== false;
  const queryMap = needsSearchQueries
    ? await buildSearchQueriesForSlides(store, targets, aesthetic, options?.provider)
    : new Map<number, string>(
        targets.map(({ index, slide }) => [
          index,
          slide.imagePrompt || slide.texts.map((t) => t.text).join(" "),
        ]),
      );

  const usedUrls = new Set<string>();
  const nextSlides = [...slideshow.slides];
  const filled: FilledSlideReport[] = [];
  const portraitOnly = slideshow.platform !== "square-1x1";

  for (const { index, slide } of targets) {
    const query = queryMap.get(index) || "minimal aesthetic daylight";

    if (source === "ai") {
      const gen = await generateSlideImageToLibrary(store, {
        subject: slide.imagePrompt || query,
        aesthetic: aesthetic || undefined,
        platform: slideshow.platform,
        backend: options?.aiBackend ?? "auto",
        folder: `slideshow/${slideshow.id}`,
        productId: slideshow.productId,
      });
      nextSlides[index] = {
        ...slide,
        imageAssetId: gen.asset.id,
        imagePath: null,
      };
      filled.push({
        slideIndex: index,
        source: `ai:${gen.backend}`,
        query: slide.imagePrompt || query,
        assetId: gen.asset.id,
        filePath: gen.asset.filePath,
      });
      continue;
    }

    let picked: StockImageCandidate | null = null;
    let visionReason: string | undefined;
    const useVision = options?.visionPick !== false;
    const tryOrder: Array<"pinterest" | "unsplash"> =
      source === "pinterest"
        ? ["pinterest"]
        : source === "unsplash"
          ? ["unsplash"]
          : resolveUnsplashKey(store)
            ? ["pinterest", "unsplash"]
            : ["pinterest"];

    for (const engine of tryOrder) {
      try {
        const candidates =
          engine === "pinterest"
            ? await searchPinterest(query, { limit: 15, store, portraitOnly })
            : await searchUnsplash(query, {
                limit: 12,
                platform: slideshow.platform,
                store,
              });
        const unused = candidates.filter((c) => !usedUrls.has(c.imageUrl));
        if (unused.length === 0) continue;

        if (useVision && unused.length > 1) {
          const v = await pickBestCandidateWithVision(store, unused, {
            slideSubject: slide.imagePrompt || query,
            aesthetic: aesthetic || undefined,
            wantRealPhoto: slide.kind === "photo",
            maxCandidates: 4,
            provider: options?.provider,
          });
          picked = v.candidate;
          visionReason = v.reason;
        } else {
          picked = unused[0];
        }
        break;
      } catch {
        // Try next engine in fallback chain
      }
    }

    if (picked) {
      usedUrls.add(picked.imageUrl);
      const asset = await downloadImageToLibrary(store, picked.imageUrl, {
        folder: `slideshow/${slideshow.id}`,
        origin: picked.source,
        alt: picked.alt || query,
        tags: [picked.source, query],
        productId: slideshow.productId,
      });
      nextSlides[index] = {
        ...slide,
        imageAssetId: asset.id,
        imagePath: null,
      };
      filled.push({
        slideIndex: index,
        source: picked.source,
        query,
        assetId: asset.id,
        filePath: asset.filePath,
        ...(visionReason ? { visionReason } : {}),
      });
    } else if (source === "auto") {
      // Final fallback in auto mode: AI generation
      const gen = await generateSlideImageToLibrary(store, {
        subject: slide.imagePrompt || query,
        aesthetic: aesthetic || undefined,
        platform: slideshow.platform,
        backend: options?.aiBackend ?? "auto",
        folder: `slideshow/${slideshow.id}`,
        productId: slideshow.productId,
      });
      nextSlides[index] = {
        ...slide,
        imageAssetId: gen.asset.id,
        imagePath: null,
      };
      filled.push({
        slideIndex: index,
        source: `ai:${gen.backend}`,
        query,
        assetId: gen.asset.id,
        filePath: gen.asset.filePath,
      });
    } else {
      skipped.push({
        slideIndex: index,
        reason: `No matching image found via ${source} for "${query}"`,
      });
    }
  }

  const updated =
    store.updateSlideshow(slideshow.id, { slides: nextSlides }) ?? slideshow;

  return { slideshow: updated, filled, skipped };
}
