import type { Persona, Product, VoiceProfile } from "@viraliz/core";
import { VOICE_SYSTEM_PROMPT } from "./voice.ts";

export interface ViralHookFormula {
  id: string;
  name: string;
  pattern: string;
  bestVoice: VoiceProfile;
  bestFormat: "micro-loop" | "carousel";
  example: string;
  whyItWorks: string;
}

export const VOICE_PROFILE_GUIDES: Record<VoiceProfile, string> = {
  "observant-human": `VOICE PROFILE: OBSERVANT HUMAN (Organic Listicles & Real-Life Swaps)
- Calm, specific, grounded first-person voice ("dropped my screen time from 5h to 1h40").
- Concrete facts, numbers, and small trade-offs beat hype every time.
- Natural sentence case or lowercase. No filler, no corporate jargon.`,

  "genz-casual": `VOICE PROFILE: GEN-Z CASUAL (Native Consumer-App TikTok Text Overlays)
- Write in effortless, lowercase, slightly messy Gen-Z texting energy (natural abbreviations like "ik", "wdym", "bc", "ur", "alr", "idk", "rn" are welcome when they fit naturally — never force slang).
- Drop the app or habit casually as an everyday cultural noun, NEVER as a pitch or feature tour.
- Use relatable reactions ("when you...", "forget X, gimme Y", dialogue quotes like "'i can't hang out tonight sorry' but that means...").
- NEVER sound like a marketer, brand account, or AI copywriter. Still strictly ban em-dashes and AI clichés ("unlock", "game changer", "elevate", "stop scrolling").`,

  "emotion-arc": `VOICE PROFILE: EMOTION ARC (Feeling = Hook, Belonging/Relief = Payoff)
- Open with a quiet, unmistakable human feeling (loneliness, overwhelm, frustration, wasted effort, feeling behind).
- Never lecture or give generic motivational pep talks.
- Land on a warm, specific moment of belonging, clarity, or relief ("i finally found my people", "first month i didn't quit by week 2").`,

  "coach-direct": `VOICE PROFILE: COACH DIRECT (Actionable Form, Science & Checklists)
- Crisp, structured, high-signal cues with exact sets/reps, timing, anatomy, or concrete mechanics.
- Short punchy headers + concise functional callouts that reward pausing, zooming, and saving.`,
};

/**
 * 7 battle-tested consumer-app viral hook formulas proven across 1M–64M view
 * organic TikTok/Reels posts. Adaptable to any product or niche.
 */
export const VIRAL_HOOK_FORMULAS: ViralHookFormula[] = [
  {
    id: "category-mashup",
    name: "Category Mashup (X + Y combined)",
    pattern: "ik i was born in the right generation bc wdym someone made an app that combines [familiar giant A] and [familiar giant B] for [niche payoff]",
    bestVoice: "genz-casual",
    bestFormat: "micro-loop",
    example: "ik i was born in the right generation bc wdym someone made an app that turns saved tiktok workouts into an actual gym log",
    whyItWorks: "Instant mental model in 1 sentence using platforms the viewer already knows.",
  },
  {
    id: "status-swap",
    name: "Status Swap (Forget X, give me Y)",
    pattern: "forget your [default mainstream app/habit], gimme your [product/profile] so i can see [identity trait]",
    bestVoice: "genz-casual",
    bestFormat: "micro-loop",
    example: "forget your notes app, show me your actual split",
    whyItWorks: "Ultra-short 6–10 word punch; drives immediate comment curiosity and replays.",
  },
  {
    id: "shared-moment",
    name: "Shared-Moment Reaction (When you...)",
    pattern: "when you [hyper-specific relatable moment involving the product/routine]",
    bestVoice: "genz-casual",
    bestFormat: "micro-loop",
    example: "when you walk into the gym and actually know the exact weight you hit last week",
    whyItWorks: "Triggers instant self-identification and shares to friends who relate.",
  },
  {
    id: "feeling-reframe",
    name: "Reframe the Feeling (You are not X, you just need Y)",
    pattern: "you are not [painful self-label], you just need [concrete specific shift]",
    bestVoice: "emotion-arc",
    bestFormat: "micro-loop",
    example: "you are not unmotivated, you just save 40 workouts and follow zero of them",
    whyItWorks: "Names a quiet insecurity and hands the viewer a gentle, shareable reframe.",
  },
  {
    id: "cancelled-plans",
    name: "Cancelled Plans / Cozy Payoff (Quote + Twist)",
    pattern: "\"[relatable cancelled plan or excuse]\" but that means i get to [cozy/obsessive payoff]",
    bestVoice: "genz-casual",
    bestFormat: "micro-loop",
    example: "\"gym partner bailed tonight sorry\" but that means headphones on and 45 min push day in peace",
    whyItWorks: "Dialogue quote creates an instant narrative scene over a single candid photo/clip.",
  },
  {
    id: "micro-betrayal",
    name: "Hyper-Specific Social Micro-Drama",
    pattern: "when your friend [tiny hyper-specific social action inside the niche/app] and u genuinely feel [dramatic relatable emotion]",
    bestVoice: "genz-casual",
    bestFormat: "micro-loop",
    example: "when your gym bro copies your whole split and then skips leg day",
    whyItWorks: "Sparks comment-section tagging and debates without feeling promotional.",
  },
  {
    id: "ache-to-payoff",
    name: "Loneliness/Chaos to Belonging/Clarity Arc",
    pattern: "Slide 1: honest feeling of being stuck/alone -> Slide 2-3: quiet shift -> Final slide: concrete belonging or relief payoff",
    bestVoice: "emotion-arc",
    bestFormat: "carousel",
    example: "Slide 1: 3 years of random workouts with nothing to show -> Slide 2: stopped saving 50 routines -> Slide 3: one tracked split for 8 weeks",
    whyItWorks: "The feeling is the hook; belonging or clarity is the emotional payoff.",
  },
];

export function getViralHookFormula(id?: string | null): ViralHookFormula | undefined {
  if (!id) return undefined;
  const clean = id.trim().toLowerCase();
  return VIRAL_HOOK_FORMULAS.find((f) => f.id === clean);
}

/**
 * Builds a "Text-Does-All-The-Work" micro-loop prompt (`1–3` slides, `6–12s` loopable MP4).
 * Never shows app UI screenshots: pairs a candid human moment with a narrow-wrapped
 * (`width: 58–66%`) TikTok Warm or Outlined center text stack.
 */
export function buildMicroLoopPrompt(input: {
  topic: string;
  slideCount?: number;
  product?: Product | null;
  persona?: Persona | null;
  voiceProfile?: VoiceProfile;
  hookFormulaId?: string | null;
  language?: string;
}): { system: string; prompt: string } {
  const slideCount = Math.min(3, Math.max(1, input.slideCount ?? 1));
  const voice: VoiceProfile =
    input.voiceProfile ?? input.persona?.voiceProfile ?? "genz-casual";
  const formula = getViralHookFormula(input.hookFormulaId);
  const lang = input.language ?? "English";
  const textStyle = input.persona?.textStyle ?? (voice === "genz-casual" ? "tiktok-warm" : "outline");
  const widthPct = input.persona?.defaultWidthPct ?? 64;
  const mentionMode = input.persona?.mentionMode ?? input.product?.mentionMode ?? "subtle";

  const productBlock = input.product
    ? [
        `Product: ${input.product.name} (niche: ${input.product.niche}, mentionMode: ${mentionMode})`,
        input.product.brief.tagline ? `Tagline: ${input.product.brief.tagline}` : "",
        input.product.brief.painPoints.length
          ? `Audience pain points: ${input.product.brief.painPoints.join("; ")}`
          : "",
        mentionMode === "caption-only"
          ? `STRICT MENTION RULE (caption-only): NEVER write "${input.product.name}" on the slide overlay itself. Only mention it naturally in the caption.`
          : `MENTION RULE (${mentionMode}): NEVER show a screenshot or UI of "${input.product.name}" — the candid human moment + casual text overlay does ALL the work. Drop "${input.product.name}" casually as an everyday noun inside the relatable sentence.`,
      ]
        .filter(Boolean)
        .join("\n")
    : "No specific product attached.";

  const personaBlock = input.persona
    ? [
        `Persona: ${input.persona.name}`,
        input.persona.visualVibe ? `Visual vibe: ${input.persona.visualVibe}` : "",
        input.persona.captionTemplate
          ? `Signature caption template (adapt closely): "${input.persona.captionTemplate}"`
          : "",
      ]
        .filter(Boolean)
        .join("\n")
    : "";

  const formulaBlock = formula
    ? `HOOK FORMULA TO USE: ${formula.name}
Pattern: ${formula.pattern}
Example: "${formula.example}"
Why it works: ${formula.whyItWorks}`
    : `Choose whichever proven viral consumer-app hook structure fits best (category mashup, status swap, shared-moment "when you...", feeling reframe, cancelled-plans quote, or ache-to-payoff).`;

  return {
    system: `${VOICE_SYSTEM_PROMPT}\n\n${VOICE_PROFILE_GUIDES[voice]}\n\nOutput language: ${lang}. Return ONLY strictly valid JSON with no markdown fences.`,
    prompt: `Create a high-replay ${slideCount}-slide "text-does-all-the-work" TikTok micro-loop (designed for a 6-10 second loopable clip or 1-3 slide Photo Mode drop) for:
Topic / Angle: "${input.topic}"

${productBlock}
${personaBlock ? `\n${personaBlock}\n` : ""}
${formulaBlock}

Format craft rules (critical):
- NEVER show an app screenshot, mockup, or dashboard. Every visual must be a raw, candid everyday smartphone photo (bedroom mirror, headphones, gym floor, coffee table, late-night desk, rainy window, walking outside).
- Keep the overlay text tight, punchy, and stacked cleanly in a narrow center column (width: ${widthPct}, x: 50, y: 42-50, style: "${textStyle}", fontFamily: "TikTok Sans").
- Total overlay text should read in 3-5 seconds so viewers naturally loop the 6-10s video 1.5-2x.
- Keep hashtags out of the slide text (put 3-4 niche hashtags in the hashtags array only).

Return strictly this JSON object:
{
  "title": "short native title <= 70 chars",
  "caption": "ultra-short casual 3-10 word caption (no hashtags)",
  "hashtags": ["3-4 lowercase niche tags without #"],
  "slides": [
    {
      "kind": "photo",
      "imagePrompt": "2-4 word concrete English Pinterest photo query for a candid vertical smartphone moment (e.g. 'gym mirror selfie headphones')",
      "backgroundColor": "#141418",
      "texts": [
        {
          "text": "the punchy stacked overlay copy",
          "x": 50,
          "y": 46,
          "width": ${widthPct},
          "align": "center",
          "fontFamily": "TikTok Sans",
          "color": "${textStyle === "tiktok-warm" ? "#fef08a" : "#ffffff"}",
          "fontScale": 0.98,
          "weight": 700,
          "style": "${textStyle}"
        }
      ]
    }
  ]
}`,
  };
}

export interface ConsumerAppPlaybook {
  id: "trojan-folder" | "top-3-sandwich" | "editorial-spotlight";
  name: string;
  observedBenchmark: string;
  slideRange: string;
  mechanism: string;
  slideArchitecture: string[];
  closingTrigger: string;
  bestFor: string;
}

/**
 * Empirically verified multi-slide consumer-app Photo Mode playbooks distilled from
 * real multi-million-view TikTok carousels (6.2M @.myrita, 4.3M / 660x @amelia.soulmate,
 * 120K 2026 @wloverae).
 */
export const CONSUMER_APP_PLAYBOOKS: ConsumerAppPlaybook[] = [
  {
    id: "trojan-folder",
    name: "Trojan-Horse iOS App Folder",
    observedBenchmark: "6.2M views · 749K likes · 504x virality (@.myrita)",
    slideRange: "5–8 slides",
    mechanism:
      "Borrows massive save-rate + peer-credibility halo by placing your app inside a curated pastel iOS Home Screen folder alongside 5 famous category peers, with a tiny organic '( my fav )' badge over your app.",
    slideArchitecture: [
      "Slide 1 (Hook): Cozy real-world desk/lifestyle photo + simple center outline headline ('Apps that actually saved my [GPA/routine/focus]')",
      "Slides 2–N (Value Folders): Frosted iOS app folder grids by sub-category (generated via `images_generate_ios_folder` with real 600x600 App Store icons) — your app gets a subtle '( my fav )' badge",
      "Final Slide (Warm Bookend): Reuses Slide 1 cozy photo with a short human sign-off ('I hope this helps!' / 'Save this for later')",
    ],
    closingTrigger: "Bookmark/save-bait + peer halo (zero ad fatigue)",
    bestFor: "Study apps, language apps, productivity, habits, fitness, finance",
  },
  {
    id: "top-3-sandwich",
    name: "Top 3 Sandwich Listicle + Tag-a-Friend CTA",
    observedBenchmark: "4.3M views · 8,381 comments · 660x virality (@amelia.soulmate)",
    slideRange: "5–7 slides",
    mechanism:
      "Sandwiches your app in Slot #2 between two recognizable peer apps so it reads as an unbiased top-3 recommendation, then finishes with a direct partner/friend tag CTA that multiplies comments and shares.",
    slideArchitecture: [
      "Slide 1 (Hook): Clean minimal cover + 'Top 3 best apps for [couples / finals / learning Spanish]'",
      "Slide 2: '1. [Famous Peer App]' + authentic 1-line reason + visual/screenshot",
      "Slide 3: '2. [Your Target App]' (the hero slot) + specific concrete benefit",
      "Slide 4: '3. [Second Peer App]' + quick reason",
      "Slide 5 (Comment Multiplier): 'Tag your [partner / study buddy / gym bro] to try together'",
    ],
    closingTrigger: "Friend/partner @tag comment loop (massive share + comment velocity)",
    bestFor: "Couple apps, social widgets, study buddies, language partners, games",
  },
  {
    id: "editorial-spotlight",
    name: "2026 Editorial Magazine Spotlight + Part 1 Hook",
    observedBenchmark: "120K views · high save-to-like ratio (@wloverae, 2026)",
    slideRange: "5–7 slides",
    mechanism:
      "High-taste warm off-white editorial cards ('apps that keep my sanity intact · part 1') with crisp lowercase serif headings, 2 floating callout pills per app, and a comment-bait question at the end.",
    slideArchitecture: [
      "Slide 1 (Hook): Editorial cover with 'apps that keep my [life/sanity/semester] intact' + tiny 'PART 1' badge to spark Part 2 demand",
      "Slides 2–5: One app per slide — big lowercase app name, 2-sentence honest personal reason, phone preview or mood photo + 2 short callout bullets",
      "Final Slide (Comment Bait): 'What's your favorite [niche] app?' to farm recommendations in comments",
    ],
    closingTrigger: "'Part 1' follow hook + open question comment bait",
    bestFor: "Aesthetic consumer apps, reading, AI companions, wellness, fashion/shopping",
  },
];

export function getConsumerAppPlaybook(id: string): ConsumerAppPlaybook | undefined {
  return CONSUMER_APP_PLAYBOOKS.find((p) => p.id === id);
}
