import {
  type AiProviderId,
  type MusicTrack,
  type Persona,
  type SavedSound,
  SlideSchema,
  type Slideshow,
  type Store,
  type VoiceProfile,
} from "@viraliz/core";
import {
  buildMicroLoopPrompt,
  type CopyLintReport,
  getViralHookFormula,
  lintSlideshowCopy,
} from "@viraliz/prompts";
import { analyzeAudioBeats } from "@viraliz/renderer";
import { extractTikTokAudio } from "@viraliz/scrapers";
import { z } from "zod";
import { extractJsonObject, runTextCompletion } from "./providers.ts";

const MicroLoopDeckSchema = z.object({
  title: z.string().min(1).max(90),
  caption: z.string().max(2200).default(""),
  hashtags: z.array(z.string()).default([]),
  slides: z.array(SlideSchema).min(1).max(5),
});

export interface GenerateMicroLoopResult {
  slideshow: Slideshow;
  lint: CopyLintReport;
  voiceProfile: VoiceProfile;
  formulaUsed: string | null;
  personaUsed: Persona | null;
}

/**
 * Generates a high-replay 1-3 slide "text-does-all-the-work" micro-loop draft
 * (designed for 6-10s loopable TikTok/Reels videos or minimal Photo Mode drops).
 */
export async function generateMicroLoopDraft(
  store: Store,
  input: {
    topic: string;
    slideCount?: number;
    productId?: string | null;
    personaId?: string | null;
    soundId?: string | null;
    voiceProfile?: VoiceProfile;
    hookFormulaId?: string | null;
    language?: string;
    platform?: Slideshow["platform"];
    provider?: AiProviderId;
    model?: string;
  },
): Promise<GenerateMicroLoopResult> {
  const settings = store.getSettings();
  const persona = input.personaId ? store.getPersona(input.personaId) : null;
  const resolvedProductId = input.productId ?? persona?.productId ?? null;
  const product = resolvedProductId ? store.getProduct(resolvedProductId) : null;
  const savedSound = input.soundId ? store.getSound(input.soundId) : null;

  const voiceProfile: VoiceProfile =
    input.voiceProfile ?? persona?.voiceProfile ?? "genz-casual";
  const formula = getViralHookFormula(input.hookFormulaId);

  const { system, prompt } = buildMicroLoopPrompt({
    topic: input.topic,
    slideCount: input.slideCount ?? 1,
    product,
    persona,
    voiceProfile,
    hookFormulaId: formula?.id ?? null,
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

  const parsed = MicroLoopDeckSchema.parse(extractJsonObject(rawReply));
  const lint = lintSlideshowCopy({
    title: parsed.title,
    caption: parsed.caption,
    hashtags: parsed.hashtags,
    voiceProfile,
    slides: parsed.slides,
  });

  const music: MusicTrack | null = savedSound
    ? {
        id: savedSound.musicId,
        title: savedSound.title,
        author: savedSound.author,
        durationSec: savedSound.durationSec,
        pageUrl: savedSound.pageUrl,
        playUrl: null,
        localPath: savedSound.localPath,
      }
    : null;

  const slideshow = store.createSlideshow({
    productId: product?.id ?? null,
    blueprintId: null,
    title: parsed.title,
    caption: parsed.caption,
    hashtags: parsed.hashtags,
    platform: input.platform ?? settings.defaultPlatform,
    music,
    slides: parsed.slides,
  });

  return {
    slideshow,
    lint,
    voiceProfile,
    formulaUsed: formula?.id ?? null,
    personaUsed: persona,
  };
}

/**
 * Extracts audio + canonical TikTok Sound Page URL from any TikTok video or photo URL,
 * detects its BPM locally via FFmpeg PCM analysis, and stores it in the reusable Sound Library.
 */
export async function saveTikTokSoundToLibrary(
  store: Store,
  input: {
    url: string;
    niche?: string;
    tags?: string[];
    notes?: string;
    sourceViews?: number | null;
  },
): Promise<{
  sound: SavedSound;
  beatsDetected: number;
  estimatedBpm: number | null;
}> {
  const extracted = await extractTikTokAudio(store, input.url);
  let bpm: number | null = null;
  let beatsDetected = 0;

  if (extracted.music.localPath) {
    try {
      const beats = await analyzeAudioBeats(extracted.music.localPath);
      bpm = beats.estimatedBpm > 0 ? beats.estimatedBpm : null;
      beatsDetected = beats.timeMs.length;
    } catch {
      // Non-fatal if audio stream couldn't be analyzed
    }
  }

  const sound = store.saveSound({
    musicId: extracted.music.id,
    title: extracted.music.title,
    author: extracted.music.author,
    niche: input.niche ?? "general",
    bpm,
    durationSec: extracted.music.durationSec,
    pageUrl: extracted.music.pageUrl,
    localPath: extracted.music.localPath,
    sourcePostUrl: input.url,
    sourceViews: input.sourceViews ?? null,
    tags: input.tags ?? [],
    notes: input.notes ?? "",
  });

  return { sound, beatsDetected, estimatedBpm: bpm };
}
