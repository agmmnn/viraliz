import type { VoiceProfile } from "@viraliz/core";

export interface LintIssue {
  severity: "error" | "warning";
  location: string;
  rule: string;
  match: string;
  suggestion: string;
}

export interface CopyMetrics {
  slideCount: number;
  perSlideWords: number[];
  /** Estimated reading time per slide in seconds (`words / 3.5 + 1.0`, matching TikTok `each_card_stay_time`). */
  perSlideReadSec: number[];
  estimatedDeckReadSec: number;
  /** Word count in caption excluding hashtags (`PhotoModeIngressEtData.remainingWordCountWithoutHashTag`). */
  captionWordsWithoutHashtags: number;
  hashtagCount: number;
}

export interface CopyLintReport {
  score: number;
  passed: boolean;
  errorCount: number;
  warningCount: number;
  issues: LintIssue[];
  metrics: CopyMetrics;
}

const BANNED_PHRASES: string[] = [
  "unlock",
  "game changer",
  "game-changer",
  "level up",
  "elevate",
  "cheat code",
  "hack",
  "plot twist",
  "spoiler",
  "hot take",
  "unpopular opinion",
  "let that sink in",
  "read that again",
  "stop scrolling",
  "this is your sign",
  "nobody talks about",
  "nobody tells you",
  "here's the thing",
  "heres the thing",
  "the truth about",
  "what they don't want you to know",
  "you need to hear this",
  "trust me",
  "main character",
  "rent free",
  "it's giving",
  "no because",
  "you've got this",
  "that changes everything",
  "simple as that",
  "full stop",
];

const WEAK_INTENSIFIERS: string[] = [
  "secretly",
  "quietly",
  "silently",
  "subtly",
  "genuinely",
  "truly",
];

const CONTRAST_CLICHE_PATTERNS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /\bit'?s not\b[^.!?\n]{1,60},\s*it'?s\b/i, label: "It's not X, it's Y" },
  { pattern: /\bthis isn'?t about\b/i, label: "This isn't about X" },
  { pattern: /\bisn'?t the problem\b/i, label: "X isn't the problem" },
  { pattern: /\bnot because\b[^.!?\n]{1,60}\.\s*because\b/i, label: "Not because X. Because Y" },
];

const EMOJI_RE = /\p{Extended_Pictographic}/gu;

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function checkTextField(
  text: string,
  location: string,
  isSlide: boolean,
  issues: LintIssue[],
  voiceProfile: VoiceProfile = "observant-human",
): void {
  if (!text.trim()) return;
  const casualVoice = voiceProfile === "genz-casual" || voiceProfile === "emotion-arc";

  // 1. Em-dash / En-dash
  if (/[—–]/.test(text)) {
    issues.push({
      severity: "error",
      location,
      rule: "no-em-dash",
      match: text.includes("—") ? "—" : "–",
      suggestion: "Replace em/en-dash with a comma, period, or line break.",
    });
  }

  // 2. Banned AI cliché phrases
  for (const phrase of BANNED_PHRASES) {
    const re = new RegExp(`\\b${escapeRegExp(phrase)}\\b`, "i");
    const m = text.match(re);
    if (m) {
      issues.push({
        severity: "error",
        location,
        rule: "banned-phrase",
        match: m[0],
        suggestion: `Remove "${m[0]}" and state the concrete fact or detail directly.`,
      });
    }
  }

  // 3. Contrastive cliché templates
  for (const { pattern, label } of CONTRAST_CLICHE_PATTERNS) {
    const m = text.match(pattern);
    if (m) {
      issues.push({
        severity: "error",
        location,
        rule: "contrast-cliche",
        match: m[0],
        suggestion: `Rewrite without the "${label}" formula; state what actually happens.`,
      });
    }
  }

  // 4. Intensifier crutches (in genz-casual/emotion-arc, "genuinely" is natural native TikTok speech)
  for (const word of WEAK_INTENSIFIERS) {
    if (casualVoice && word === "genuinely") continue;
    const re = new RegExp(`\\b${escapeRegExp(word)}\\b`, "i");
    const m = text.match(re);
    if (m) {
      issues.push({
        severity: "warning",
        location,
        rule: "weak-intensifier",
        match: m[0],
        suggestion: `Drop filler intensifier "${m[0]}".`,
      });
    }
  }

  // 5. Slide-specific rules
  if (isSlide) {
    if (/#[a-zA-Z0-9_]+/.test(text)) {
      issues.push({
        severity: "error",
        location,
        rule: "no-slide-hashtags",
        match: text.match(/#[a-zA-Z0-9_]+/)?.[0] ?? "#",
        suggestion: "Move hashtags out of slide text and into the caption.",
      });
    }

    if (!casualVoice && /!/.test(text)) {
      issues.push({
        severity: "warning",
        location,
        rule: "no-exclamation",
        match: "!",
        suggestion: "Replace exclamation mark with a period or drop punctuation.",
      });
    }

    const emojis = text.match(EMOJI_RE);
    if (emojis && emojis.length > 0) {
      issues.push({
        severity: "warning",
        location,
        rule: "avoid-slide-emoji",
        match: emojis.join(""),
        suggestion: "Avoid decorative emojis on rendered slide text.",
      });
    }

    const shouting = text.match(/\b[A-Z]{3,}(?:\s+[A-Z]{3,}){2,}\b/);
    if (shouting) {
      issues.push({
        severity: "warning",
        location,
        rule: "no-all-caps",
        match: shouting[0],
        suggestion: "Use natural sentence case or lowercase instead of ALL CAPS.",
      });
    }

    if (text.length > 600) {
      issues.push({
        severity: "error",
        location,
        rule: "slide-too-long",
        match: `${text.length} chars`,
        suggestion: "Trim slide text under 600 characters (ideally under 180).",
      });
    }
  }
}

export function lintSlideshowCopy(input: {
  title?: string;
  caption?: string;
  hashtags?: string[];
  voiceProfile?: VoiceProfile;
  slides: Array<{ kind?: string; texts: Array<{ text: string }> }>;
}): CopyLintReport {
  const issues: LintIssue[] = [];
  const voiceProfile: VoiceProfile = input.voiceProfile ?? "observant-human";

  if (input.title) {
    if (input.title.length > 90) {
      issues.push({
        severity: "error",
        location: "title",
        rule: "title-too-long",
        match: `${input.title.length} chars`,
        suggestion: "Keep title at or under 90 characters.",
      });
    }
    checkTextField(input.title, "title", true, issues, voiceProfile);
  }

  const captionRaw = input.caption ?? "";
  const captionHashtags = captionRaw.match(/#[a-zA-Z0-9_]+/g) ?? [];
  const totalHashtags = new Set([
    ...captionHashtags.map((h) => h.replace(/^#/, "").toLowerCase()),
    ...(input.hashtags ?? []).map((h) => h.replace(/^#/, "").toLowerCase()),
  ]).size;
  const captionNoTags = captionRaw.replace(/#[a-zA-Z0-9_]+/g, " ").trim();
  const captionWordsWithoutHashtags = captionNoTags
    ? captionNoTags.split(/\s+/).filter(Boolean).length
    : 0;

  if (input.caption) {
    if (input.caption.length > 2200) {
      issues.push({
        severity: "error",
        location: "caption",
        rule: "caption-too-long",
        match: `${input.caption.length} chars`,
        suggestion: "Keep caption at or under 2200 characters.",
      });
    }
    checkTextField(input.caption, "caption", false, issues, voiceProfile);

    // PhotoModePostContentModel has distinct title & description fields
    if (
      input.title &&
      captionNoTags &&
      input.title.trim().toLowerCase() === captionNoTags.toLowerCase()
    ) {
      issues.push({
        severity: "warning",
        location: "caption",
        rule: "title-caption-duplicate",
        match: input.title.trim(),
        suggestion:
          "Use a distinct short Photo Mode title and add an extra human detail or question in the caption.",
      });
    }

    // PhotoModeIngressEtData.remainingWordCountWithoutHashTag: avoid hashtag-only captions
    if (captionHashtags.length > 0 && captionWordsWithoutHashtags === 0) {
      issues.push({
        severity: "warning",
        location: "caption",
        rule: "caption-only-hashtags",
        match: captionHashtags.join(" "),
        suggestion:
          "Add one natural human sentence before the hashtags to improve description_stay_time.",
      });
    }
  }

  if (totalHashtags > 7) {
    issues.push({
      severity: "warning",
      location: "hashtags",
      rule: "too-many-hashtags",
      match: `${totalHashtags} hashtags`,
      suggestion: "Keep hashtags focused at 3-5 niche-relevant tags.",
    });
  }

  // isVideoPlayFinishReported: overly long organic decks suffer completion drop-off
  if (input.slides.length > 12) {
    issues.push({
      severity: "warning",
      location: "slides",
      rule: "deck-too-long",
      match: `${input.slides.length} slides`,
      suggestion: "Trim organic Photo Mode decks to 5-10 slides for stronger completion rates.",
    });
  }

  const perSlideWords: number[] = [];
  const perSlideReadSec: number[] = [];

  input.slides.forEach((slide, sIdx) => {
    const combined = slide.texts.map((t) => t.text).join("\n").trim();
    const words = combined ? combined.split(/\s+/).filter(Boolean).length : 0;
    perSlideWords.push(words);
    perSlideReadSec.push(Number((words / 3.5 + (words > 0 ? 1.0 : 0.8)).toFixed(2)));

    if (sIdx === 0 && combined) {
      // Single-slide micro-loops (6-10s text-does-all-the-work) carry the full hook + payoff on Slide 1 (up to ~32 words)
      const maxHookWords = input.slides.length === 1 ? 32 : 18;
      if (words > maxHookWords) {
        issues.push({
          severity: "warning",
          location: "slide[0]",
          rule: "hook-word-count",
          match: `${words} words`,
          suggestion:
            input.slides.length === 1
              ? "Tighten 1-slide micro-loop copy to <= 32 words so it reads comfortably inside 6-10s."
              : "Tighten Slide 1 hook to 5-14 words so it reads in one glance.",
        });
      }
    } else if (sIdx > 0 && combined && slide.kind !== "text-card") {
      // each_card_stay_time sweet spot: avoid single-word stubs or 38+ word walls on photo slides
      if (words > 38) {
        issues.push({
          severity: "warning",
          location: `slide[${sIdx}]`,
          rule: "slide-reading-pace",
          match: `${words} words`,
          suggestion:
            "Keep photo-slide copy under 35 words (~2.5-4.5s read time) or switch to a text-card slide.",
        });
      }
    }
    slide.texts.forEach((block, tIdx) => {
      checkTextField(block.text, `slide[${sIdx}].text[${tIdx}]`, true, issues, voiceProfile);
    });
  });

  const errorCount = issues.filter((i) => i.severity === "error").length;
  const warningCount = issues.filter((i) => i.severity === "warning").length;
  const score = Math.max(0, 100 - errorCount * 15 - warningCount * 5);
  const estimatedDeckReadSec = Number(
    perSlideReadSec.reduce((a, b) => a + b, 0).toFixed(1),
  );

  return {
    score,
    passed: errorCount === 0,
    errorCount,
    warningCount,
    issues,
    metrics: {
      slideCount: input.slides.length,
      perSlideWords,
      perSlideReadSec,
      estimatedDeckReadSec,
      captionWordsWithoutHashtags,
      hashtagCount: totalHashtags,
    },
  };
}
