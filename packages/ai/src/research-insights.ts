import type { AiProviderId, Store } from "@viraliz/core";
import { VOICE_SYSTEM_PROMPT } from "@viraliz/prompts";
import {
  scrapeTikTokComments,
  type TikTokComment,
} from "@viraliz/scrapers";
import { z } from "zod";
import { extractJsonObject, runTextCompletion } from "./providers.ts";

export const CommentInsightsSchema = z.object({
  summary: z.string(),
  topQuestions: z.array(
    z.object({
      question: z.string(),
      evidenceCount: z.number().int().nonnegative().default(1),
      sampleComment: z.string().default(""),
    }),
  ),
  unmetDemand: z.array(z.string()),
  productCuriosity: z.array(z.string()).default([]),
  nextSlideshowHooks: z.array(
    z.object({
      hook: z.string(),
      angle: z.string(),
      slideCount: z.number().int().min(3).max(12).default(6),
    }),
  ),
});
export type CommentInsights = z.infer<typeof CommentInsightsSchema>;

/**
 * Mine viewer comments from a viral TikTok post to surface recurring questions,
 * unmet "Part 2" demand, and ready-to-generate anti-slop slideshow hooks.
 */
export async function mineTikTokComments(
  store: Store,
  input: {
    url?: string;
    comments?: TikTokComment[];
    topic?: string;
    productId?: string | null;
    language?: string;
    provider?: AiProviderId;
    limit?: number;
  },
): Promise<{
  commentCount: number;
  comments: TikTokComment[];
  insights: CommentInsights;
}> {
  let comments = input.comments ?? [];
  if (comments.length === 0 && input.url) {
    const scraped = await scrapeTikTokComments(store, input.url, {
      limit: input.limit ?? 50,
    });
    comments = scraped.comments;
  }
  if (comments.length === 0) {
    throw new Error(
      "No comments available to analyze. If TikTok hides comments when signed out, sign in once via: viraliz auth tiktok",
    );
  }

  const product = input.productId ? store.getProduct(input.productId) : null;
  const settings = store.getSettings();
  const formatted = comments
    .slice(0, 60)
    .map((c, i) => `${i + 1}. (${c.likes} likes) @${c.user}: ${c.text}`)
    .join("\n");

  const raw = await runTextCompletion({
    provider: input.provider ?? settings.aiProvider,
    model: settings.aiModel,
    localOpenAiUrl: settings.localOpenAiUrl,
    localOpenAiModel: settings.localOpenAiModel,
    system: `You analyze real TikTok comment sections to find high-signal content opportunities and Part 2 ideas. Write hooks following these voice rules:\n${VOICE_SYSTEM_PROMPT}\n\nOutput language: ${input.language ?? "English"}. Return strictly valid JSON with no markdown fences.`,
    prompt: `Topic / post context: ${input.topic ?? input.url ?? "viral TikTok post"}
${product ? `Target product: ${product.name} (${product.brief.tagline || product.niche})` : ""}

Top comments:
${formatted}

Return strictly this JSON object:
{
  "summary": "2-sentence plain summary of what viewers cared about most",
  "topQuestions": [
    { "question": "recurring viewer question", "evidenceCount": 3, "sampleComment": "exact quote" }
  ],
  "unmetDemand": ["concrete things people asked for that the post did not cover"],
  "productCuriosity": ["comments asking what app/tool/product/recipe was used"],
  "nextSlideshowHooks": [
    { "hook": "crisp 5-14 word anti-slop Slide 1 hook", "angle": "what slides 2..N should deliver", "slideCount": 6 }
  ]
}`,
  });

  const insights = CommentInsightsSchema.parse(extractJsonObject(raw));
  return { commentCount: comments.length, comments, insights };
}
