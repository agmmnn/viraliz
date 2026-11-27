import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AiProviderId, Store } from "@viraliz/core";
import { buildDeckLastLookPrompt } from "@viraliz/prompts";
import { renderSlidesToBuffers } from "@viraliz/renderer";
import { z } from "zod";
import { extractJsonObject, runTextCompletion } from "./providers.ts";

export const DeckReviewSchema = z.object({
  cohesionScore: z.number().min(0).max(100),
  passed: z.boolean(),
  weakestSlideIndex: z.number().int().nonnegative().nullable().default(null),
  summary: z.string(),
  slideFindings: z.array(
    z.object({
      slideIndex: z.number().int().nonnegative(),
      score: z.number().min(0).max(100),
      issues: z.array(z.string()).default([]),
      recommendedAction: z
        .enum(["none", "repick-photo", "adjust-placement", "increase-scrim", "rewrite-copy"])
        .default("none"),
    }),
  ),
});
export type DeckReviewReport = z.infer<typeof DeckReviewSchema>;

/**
 * Whole-deck "lastLook" Vision QA: renders lightweight thumbnails of every slide
 * in the deck and inspects all of them together in one multimodal AI pass to flag
 * aesthetic mismatches, accidental illustrations/watermarks, and legibility defects.
 */
export async function reviewRenderedDeck(
  store: Store,
  slideshowId: string,
  options?: { provider?: AiProviderId; model?: string },
): Promise<DeckReviewReport> {
  const shw = store.getSlideshow(slideshowId);
  if (!shw) throw new Error(`Slideshow not found: ${slideshowId}`);

  const blueprint = shw.blueprintId ? store.getBlueprint(shw.blueprintId) : null;
  const settings = store.getSettings();

  const buffers = await renderSlidesToBuffers(shw.slides, {
    platform: shw.platform,
    store,
    autoContrast: settings.autoContrast,
    scale: 0.42,
    quality: 82,
  });

  const dir = mkdtempSync(join(tmpdir(), "viraliz-review-"));
  try {
    const paths: string[] = [];
    buffers.forEach((buf, idx) => {
      const p = join(dir, `slide-${String(idx + 1).padStart(2, "0")}.jpg`);
      writeFileSync(p, buf);
      paths.push(p);
    });

    const { system, prompt } = buildDeckLastLookPrompt({
      slideCount: paths.length,
      title: shw.title,
      aesthetic: blueprint?.look.description,
    });

    const raw = await runTextCompletion({
      provider: options?.provider ?? settings.aiProvider,
      model: options?.model ?? settings.aiModel,
      localOpenAiUrl: settings.localOpenAiUrl,
      localOpenAiModel: settings.localOpenAiModel,
      images: paths,
      system,
      prompt,
    });

    return DeckReviewSchema.parse(extractJsonObject(raw));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
