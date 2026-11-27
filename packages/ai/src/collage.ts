import type { AiProviderId, ImageOverlay, Slide, Store, TextBlock } from "@viraliz/core";
import { buildCollageDecomposePrompt } from "@viraliz/prompts";
import { downloadImageToLibrary, searchPinterest } from "@viraliz/scrapers";
import { z } from "zod";
import { extractJsonObject, runTextCompletion } from "./providers.ts";

const CollagePlanSchema = z.object({
  backgroundColor: z.string().default("#f8f5ef"),
  heading: z.object({
    text: z.string(),
    x: z.number().default(50),
    y: z.number().default(14),
    width: z.number().default(84),
    fontFamily: z.string().default("Playfair Display"),
    color: z.string().default("#18181b"),
    fontScale: z.number().default(1.05),
    style: z.enum(["outline", "shadow", "plain", "pill"]).default("plain"),
  }),
  pieces: z
    .array(
      z.object({
        name: z.string(),
        searchQuery: z.string(),
        x: z.number().min(10).max(90),
        y: z.number().min(20).max(82),
        width: z.number().min(15).max(48).default(30),
        caption: z.string().default(""),
        captionY: z.number().min(22).max(88).optional(),
      }),
    )
    .min(2)
    .max(8),
});
export type CollagePlan = z.infer<typeof CollagePlanSchema>;

/**
 * Decomposes a flat-lay / multi-object collage slide into individual visual pieces
 * (`overlays[]`) + micro-labels (`texts[]`), optionally fetching each piece from Pinterest.
 */
export async function buildCollageSlide(
  store: Store,
  input: {
    topic: string;
    itemCount?: number;
    aesthetic?: string;
    referenceImagePath?: string;
    fetchPieces?: boolean;
    provider?: AiProviderId;
  },
): Promise<{ plan: CollagePlan; slide: Slide }> {
  const settings = store.getSettings();
  const { system, prompt } = buildCollageDecomposePrompt({
    topic: input.topic,
    itemCount: input.itemCount,
    aesthetic: input.aesthetic,
  });

  const raw = await runTextCompletion({
    provider: input.provider ?? settings.aiProvider,
    model: settings.aiModel,
    localOpenAiUrl: settings.localOpenAiUrl,
    localOpenAiModel: settings.localOpenAiModel,
    images: input.referenceImagePath ? [input.referenceImagePath] : undefined,
    system,
    prompt: input.referenceImagePath
      ? `${prompt}\n\nA reference collage image is attached — follow its composition and piece balance closely.`
      : prompt,
  });

  const plan = CollagePlanSchema.parse(extractJsonObject(raw));
  const overlays: ImageOverlay[] = [];
  const texts: TextBlock[] = [
    {
      id: crypto.randomUUID(),
      text: plan.heading.text,
      x: plan.heading.x,
      y: plan.heading.y,
      width: plan.heading.width,
      align: "center",
      fontFamily: plan.heading.fontFamily,
      color: plan.heading.color,
      fontScale: plan.heading.fontScale,
      weight: 700,
      italic: false,
      style: plan.heading.style,
      lineHeight: 1.2,
    },
  ];

  const usedUrls = new Set<string>();

  for (const piece of plan.pieces) {
    let assetId: string | null = null;
    if (input.fetchPieces !== false) {
      try {
        const pins = await searchPinterest(piece.searchQuery, {
          limit: 8,
          store,
          portraitOnly: false,
        });
        const pick = pins.find((p) => !usedUrls.has(p.imageUrl)) ?? pins[0];
        if (pick) {
          usedUrls.add(pick.imageUrl);
          const asset = await downloadImageToLibrary(store, pick.imageUrl, {
            folder: "collage-pieces",
            origin: "pinterest",
            alt: piece.name,
            tags: ["collage", piece.name],
          });
          assetId = asset.id;
        }
      } catch {}
    }

    overlays.push({
      id: crypto.randomUUID(),
      imageAssetId: assetId,
      imagePath: null,
      x: piece.x,
      y: piece.y,
      width: piece.width,
      borderRadius: 12,
      shadow: true,
      backgroundColor: "#ffffff",
    });

    if (piece.caption) {
      texts.push({
        id: crypto.randomUUID(),
        text: piece.caption,
        x: piece.x,
        y: piece.captionY ?? Math.min(86, piece.y + 13),
        width: Math.min(44, piece.width + 8),
        align: "center",
        fontFamily: "Inter",
        color: "#27272a",
        fontScale: 0.52,
        weight: 600,
        italic: false,
        style: "plain",
        lineHeight: 1.2,
      });
    }
  }

  const slide: Slide = {
    id: crypto.randomUUID(),
    kind: "graphic",
    imageAssetId: null,
    imagePath: null,
    backgroundColor: plan.backgroundColor,
    backgroundGradient: null,
    fit: "cover",
    scrimOpacity: 0,
    overlays,
    texts,
    imagePrompt: input.topic,
    notes: "collage slide",
  };

  return { plan, slide };
}
