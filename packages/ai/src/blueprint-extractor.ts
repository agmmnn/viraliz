import {
  type AiProviderId,
  type Blueprint,
  BlueprintLookSchema,
  BlueprintSlideSchema,
  type MusicTrack,
  type PlatformProfile,
  type Store,
} from "@viraliz/core";
import { buildBlueprintExtractionPrompt } from "@viraliz/prompts";
import { scrapeTikTokPost, type ScrapedTikTokPost } from "@viraliz/scrapers";
import { z } from "zod";
import { extractJsonObject, runTextCompletion } from "./providers.ts";

const ExtractedBlueprintSchema = z.object({
  name: z.string().min(1),
  niche: z.string().default("general"),
  hookPattern: z.string().default(""),
  look: BlueprintLookSchema.prefault({}),
  slides: z.array(BlueprintSlideSchema).min(1),
});

const VALID_TEXT_STYLES = new Set([
  "outline",
  "shadow",
  "plain",
  "pill",
  "glass-pill",
  "tiktok-warm",
]);
const VALID_ROLES = new Set(["hook", "body", "proof", "list-item", "cta", "plug"]);
const VALID_KINDS = new Set(["photo", "text-card", "graphic", "collage"]);
const VALID_ALIGNS = new Set(["left", "center", "right"]);

function coerceTextStyle(raw: unknown): string {
  const s = String(raw ?? "").toLowerCase().trim();
  if (VALID_TEXT_STYLES.has(s)) return s;
  if (s.includes("glass") || s.includes("frost")) return "glass-pill";
  if (s.includes("warm") || s.includes("yellow") || s.includes("cream")) return "tiktok-warm";
  if (s.includes("pill") || s.includes("box") || s.includes("badge") || s.includes("tag") || s.includes("highlight") || s.includes("card")) return "pill";
  if (s.includes("outline") || s.includes("stroke") || s.includes("border")) return "outline";
  if (s.includes("shadow") || s.includes("drop")) return "shadow";
  return "plain";
}

/**
 * Sanitize minor Vision LLM enum hallucinations (e.g. style: "regular" or "uppercase")
 * before strict Zod validation so creative TikTok decks never fail extraction.
 */
export function normalizeExtractedBlueprintRaw(raw: unknown): unknown {
  if (!raw || typeof raw !== "object") return raw;
  const obj = structuredClone(raw) as Record<string, unknown>;
  if (Array.isArray(obj.slides)) {
    obj.slides = obj.slides.map((slide, idx) => {
      if (!slide || typeof slide !== "object") return slide;
      const s = slide as Record<string, unknown>;
      s.index = typeof s.index === "number" ? s.index : idx;
      if (!VALID_ROLES.has(String(s.role ?? ""))) {
        s.role = idx === 0 ? "hook" : "body";
      }
      if (!VALID_KINDS.has(String(s.kind ?? ""))) {
        s.kind = "photo";
      }
      if (Array.isArray(s.texts)) {
        s.texts = s.texts.map((tb) => {
          if (!tb || typeof tb !== "object") return tb;
          const t = tb as Record<string, unknown>;
          t.style = coerceTextStyle(t.style);
          if (!VALID_ALIGNS.has(String(t.align ?? ""))) {
            t.align = "center";
          }
          return t;
        });
      }
      return s;
    });
  }
  return obj;
}

export async function extractBlueprintFromImages(
  store: Store,
  imagePaths: string[],
  options?: {
    name?: string;
    niche?: string;
    platform?: PlatformProfile;
    sourceUrl?: string | null;
    sourceHandle?: string | null;
    views?: number | null;
    followers?: number | null;
    music?: MusicTrack | null;
    tags?: string[];
    provider?: AiProviderId;
    model?: string;
  },
): Promise<Blueprint> {
  if (imagePaths.length === 0) {
    throw new Error("At least one slide image path is required to extract a blueprint.");
  }

  const settings = store.getSettings();
  const prompt = `${buildBlueprintExtractionPrompt()}\n\nThere are ${imagePaths.length} slide images attached in order (Slide 1 to Slide ${imagePaths.length}). Extract every slide accurately.`;

  const rawReply = await runTextCompletion({
    provider: options?.provider ?? settings.aiProvider,
    model: options?.model ?? settings.aiModel,
    localOpenAiUrl: settings.localOpenAiUrl,
    localOpenAiModel: settings.localOpenAiModel,
    system:
      "You are an expert visual layout analyst for viral social carousels. Return strictly valid JSON with no markdown fences or commentary.",
    prompt,
    images: imagePaths,
  });

  const extracted = ExtractedBlueprintSchema.parse(
    normalizeExtractedBlueprintRaw(extractJsonObject(rawReply)),
  );

  return store.saveBlueprint({
    name: options?.name ?? extracted.name,
    niche: options?.niche ?? extracted.niche,
    platform: options?.platform ?? settings.defaultPlatform,
    sourceUrl: options?.sourceUrl ?? null,
    sourceHandle: options?.sourceHandle ?? null,
    views: options?.views ?? null,
    followers: options?.followers ?? null,
    hookPattern: extracted.hookPattern,
    look: extracted.look,
    music: options?.music ?? null,
    slides: extracted.slides,
    tags: options?.tags ?? [extracted.niche, "extracted"],
    favourite: false,
  });
}

export async function extractBlueprintFromTikTokUrl(
  store: Store,
  tiktokUrl: string,
  options?: {
    name?: string;
    niche?: string;
    provider?: AiProviderId;
    model?: string;
  },
): Promise<{
  blueprint: Blueprint;
  post: ScrapedTikTokPost;
  downloadedAssetIds: string[];
}> {
  const { post, assets } = await scrapeTikTokPost(store, tiktokUrl, {
    downloadSlides: true,
    downloadAudio: true,
  });

  // Cap at 10 slides per vision pass to stay sharp & fast
  const selectedAssets = assets.slice(0, 10);
  const blueprint = await extractBlueprintFromImages(
    store,
    selectedAssets.map((a) => a.filePath),
    {
      name: options?.name ?? (post.title || `TikTok @${post.handle}`),
      niche: options?.niche,
      platform: "tiktok-9x16",
      sourceUrl: post.url,
      sourceHandle: post.handle,
      views: post.views,
      followers: post.followers,
      music: post.music,
      tags: Array.from(new Set(["tiktok", ...post.hashtags.slice(0, 6)])),
      provider: options?.provider,
      model: options?.model,
    },
  );

  return {
    blueprint,
    post,
    downloadedAssetIds: assets.map((a) => a.id),
  };
}
