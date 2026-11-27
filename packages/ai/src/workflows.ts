import {
  type AiProviderId,
  BrandBriefSchema,
  type Product,
  SlideSchema,
  type Slideshow,
  type Store,
} from "@viraliz/core";
import {
  buildBatchGenerationPrompt,
  buildBrandBriefPrompt,
  buildRemakePrompt,
  buildSlideshowGenerationPrompt,
  type CopyLintReport,
  formatWinningHooksBlock,
  lintSlideshowCopy,
  type RemakeMode,
  type WinningHookEvidence,
} from "@viraliz/prompts";
import { z } from "zod";
import { extractJsonObject, runTextCompletion } from "./providers.ts";
import { gatherWinningHooks } from "./winning-hooks.ts";

async function fetchPagePlainText(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: { "User-Agent": "viraliz/0.1" },
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`Failed to fetch ${url} (${res.status})`);
  const html = await res.text();
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, "\n")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 12_000);
}

const BrandBriefReplySchema = z.object({
  niche: z.string().default("general"),
  brief: BrandBriefSchema,
});

export async function generateProductBrief(
  store: Store,
  productId: string,
  extraContext?: string,
  overrides?: { provider?: AiProviderId; model?: string },
): Promise<Product> {
  const product = store.getProduct(productId);
  if (!product) throw new Error(`Product not found: ${productId}`);

  let rawContext = extraContext ?? "";
  if (product.url) {
    try {
      const pageText = await fetchPagePlainText(product.url);
      rawContext = `${rawContext}\n\n${pageText}`.trim();
    } catch {
      // Keep proceeding with name + extraContext if site fetch fails
    }
  }
  if (!rawContext) {
    rawContext = `Product name: ${product.name}, niche: ${product.niche}`;
  }

  const settings = store.getSettings();
  const { system, prompt } = buildBrandBriefPrompt({
    name: product.name,
    url: product.url,
    rawContext,
  });

  const rawReply = await runTextCompletion({
    provider: overrides?.provider ?? settings.aiProvider,
    model: overrides?.model ?? settings.aiModel,
    localOpenAiUrl: settings.localOpenAiUrl,
    localOpenAiModel: settings.localOpenAiModel,
    system,
    prompt,
  });

  const parsed = BrandBriefReplySchema.parse(extractJsonObject(rawReply));
  const updated = store.updateProduct(product.id, {
    niche: parsed.niche || product.niche,
    brief: parsed.brief,
  });
  if (!updated) throw new Error(`Product disappeared: ${productId}`);
  return updated;
}

const GeneratedDeckSchema = z.object({
  title: z.string().min(1).max(90),
  caption: z.string().max(2200).default(""),
  hashtags: z.array(z.string()).default([]),
  slides: z.array(SlideSchema).min(1).max(35),
});

export async function generateSlideshowDraft(
  store: Store,
  input: {
    topic: string;
    productId?: string | null;
    blueprintId?: string | null;
    slideCount?: number;
    language?: string;
    platform?: Slideshow["platform"];
    useWinningHooks?: boolean;
    provider?: AiProviderId;
    model?: string;
  },
): Promise<{
  slideshow: Slideshow;
  lint: CopyLintReport;
  winningHooksUsed: WinningHookEvidence[];
}> {
  const settings = store.getSettings();
  const product = input.productId ? store.getProduct(input.productId) : null;
  const blueprint = input.blueprintId
    ? store.getBlueprint(input.blueprintId)
    : null;

  let winningHooksUsed: WinningHookEvidence[] = [];
  if (input.useWinningHooks) {
    const query =
      product?.brief.searchQueries?.[0] || product?.niche || input.topic;
    try {
      const gathered = await gatherWinningHooks(store, query, {
        limit: 4,
        provider: input.provider,
      });
      winningHooksUsed = gathered.hooks;
    } catch {}
  }

  const base = buildSlideshowGenerationPrompt({
    topic: input.topic,
    product,
    blueprint,
    slideCount: input.slideCount,
    language: input.language,
  });
  const hooksBlock = formatWinningHooksBlock(winningHooksUsed);
  const prompt = hooksBlock ? `${hooksBlock}\n\n${base.prompt}` : base.prompt;

  const rawReply = await runTextCompletion({
    provider: input.provider ?? settings.aiProvider,
    model: input.model ?? settings.aiModel,
    localOpenAiUrl: settings.localOpenAiUrl,
    localOpenAiModel: settings.localOpenAiModel,
    system: base.system,
    prompt,
  });

  const generated = GeneratedDeckSchema.parse(extractJsonObject(rawReply));

  const slideshow = store.createSlideshow({
    title: generated.title,
    caption: generated.caption,
    hashtags: generated.hashtags.map((h) => h.replace(/^#/, "").trim()).filter(Boolean),
    productId: product?.id ?? null,
    blueprintId: blueprint?.id ?? null,
    platform: input.platform ?? blueprint?.platform ?? settings.defaultPlatform,
    slides: generated.slides,
  });

  const lint = lintSlideshowCopy(slideshow);
  return { slideshow, lint, winningHooksUsed };
}

/**
 * Remake an existing Blueprint using either `close-copy` (same topic/rhythm, fresh copy)
 * or `blueprint` ("Just the blueprint": same skeleton/layout, brand-new topic for your product).
 */
export async function remakeFromBlueprint(
  store: Store,
  input: {
    blueprintId: string;
    mode: RemakeMode;
    topic?: string;
    productId?: string | null;
    useWinningHooks?: boolean;
    language?: string;
    provider?: AiProviderId;
    model?: string;
  },
): Promise<{
  slideshow: Slideshow;
  lint: CopyLintReport;
  mode: RemakeMode;
  winningHooksUsed: WinningHookEvidence[];
}> {
  const blueprint = store.getBlueprint(input.blueprintId);
  if (!blueprint) throw new Error(`Blueprint not found: ${input.blueprintId}`);
  const product = input.productId ? store.getProduct(input.productId) : null;
  const settings = store.getSettings();

  let winningHooksUsed: WinningHookEvidence[] = [];
  if (input.useWinningHooks) {
    const query =
      product?.brief.searchQueries?.[0] || input.topic || blueprint.niche;
    try {
      winningHooksUsed = (
        await gatherWinningHooks(store, query, { limit: 4, provider: input.provider })
      ).hooks;
    } catch {}
  }

  const { system, prompt } = buildRemakePrompt({
    mode: input.mode,
    blueprint,
    topic: input.topic,
    product,
    winningHooks: winningHooksUsed,
    language: input.language,
  });

  const rawReply = await runTextCompletion({
    provider: input.provider ?? settings.aiProvider,
    model: input.model ?? settings.aiModel,
    localOpenAiUrl: settings.localOpenAiUrl,
    localOpenAiModel: settings.localOpenAiModel,
    system,
    prompt,
  });

  const generated = GeneratedDeckSchema.parse(extractJsonObject(rawReply));
  const slideshow = store.createSlideshow({
    title: generated.title,
    caption: generated.caption,
    hashtags: generated.hashtags.map((h) => h.replace(/^#/, "").trim()).filter(Boolean),
    productId: product?.id ?? null,
    blueprintId: blueprint.id,
    platform: blueprint.platform,
    slides: generated.slides,
  });

  return {
    slideshow,
    lint: lintSlideshowCopy(slideshow),
    mode: input.mode,
    winningHooksUsed,
  };
}

const BatchReplySchema = z.object({
  decks: z
    .array(
      GeneratedDeckSchema.extend({
        angle: z.string().optional(),
      }),
    )
    .min(1),
});

/**
 * Generate a weekly batch of 2-10 distinct, non-overlapping slideshow drafts
 * in one AI call, lint every single deck, and save them all to SQLite.
 */
export async function generateBatchSlideshows(
  store: Store,
  input: {
    count: number;
    topic: string;
    productId?: string | null;
    blueprintId?: string | null;
    slideCount?: number;
    useWinningHooks?: boolean;
    language?: string;
    platform?: Slideshow["platform"];
    provider?: AiProviderId;
    model?: string;
  },
): Promise<{
  created: Array<{ angle: string; slideshow: Slideshow; lint: CopyLintReport }>;
  winningHooksUsed: WinningHookEvidence[];
}> {
  const settings = store.getSettings();
  const product = input.productId ? store.getProduct(input.productId) : null;
  const blueprint = input.blueprintId
    ? store.getBlueprint(input.blueprintId)
    : null;

  let winningHooksUsed: WinningHookEvidence[] = [];
  if (input.useWinningHooks) {
    const query =
      product?.brief.searchQueries?.[0] || product?.niche || input.topic;
    try {
      winningHooksUsed = (
        await gatherWinningHooks(store, query, { limit: 4, provider: input.provider })
      ).hooks;
    } catch {}
  }

  const { system, prompt } = buildBatchGenerationPrompt({
    count: input.count,
    topic: input.topic,
    product,
    blueprint,
    winningHooks: winningHooksUsed,
    slideCount: input.slideCount,
    language: input.language,
  });

  const rawReply = await runTextCompletion({
    provider: input.provider ?? settings.aiProvider,
    model: input.model ?? settings.aiModel,
    localOpenAiUrl: settings.localOpenAiUrl,
    localOpenAiModel: settings.localOpenAiModel,
    system,
    prompt,
  });

  const parsed = BatchReplySchema.parse(extractJsonObject(rawReply));
  const created = parsed.decks.map((deck, idx) => {
    const slideshow = store.createSlideshow({
      title: deck.title,
      caption: deck.caption,
      hashtags: deck.hashtags.map((h) => h.replace(/^#/, "").trim()).filter(Boolean),
      productId: product?.id ?? null,
      blueprintId: blueprint?.id ?? null,
      platform: input.platform ?? blueprint?.platform ?? settings.defaultPlatform,
      slides: deck.slides,
    });
    return {
      angle: deck.angle ?? `Angle ${idx + 1}`,
      slideshow,
      lint: lintSlideshowCopy(slideshow),
    };
  });

  return { created, winningHooksUsed };
}
