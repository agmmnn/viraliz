import type { Blueprint, Product } from "@viraliz/core";
import { VOICE_SYSTEM_PROMPT } from "./voice.ts";

export interface WinningHookEvidence {
  hook: string;
  views: number | null;
  handle?: string | null;
  slideCount?: number | null;
}

/**
 * Formats live-scraped niche hooks as high-priority empirical evidence so
 * copy generation anchors on patterns proven to stop the scroll in that niche.
 */
export function formatWinningHooksBlock(hooks: WinningHookEvidence[]): string {
  if (!hooks.length) return "";
  const lines = hooks.map((h, i) => {
    const views = h.views ? `${Math.round(h.views / 1000)}K views` : "high views";
    const meta = [views, h.handle ? `@${h.handle}` : null, h.slideCount ? `${h.slideCount} slides` : null]
      .filter(Boolean)
      .join(", ");
    return `${i + 1}. "${h.hook}" (${meta})`;
  });
  return `PROVEN WINNING HOOKS IN THIS NICHE (real TikTok evidence — where these patterns conflict with generic hook advice, match the cadence and specificity of these real winners):\n${lines.join("\n")}`;
}

export type RemakeMode = "close-copy" | "blueprint";

/**
 * Dedicated prompt builder supporting both remake strategies:
 * - `close-copy`: keeps the blueprint's exact subject & slide progression while rewriting every line fresh.
 * - `blueprint`: keeps only the structural rhythm, slide roles, and layout geometry while creating a brand-new subject for the product/topic.
 */
export function buildRemakePrompt(input: {
  mode: RemakeMode;
  blueprint: Blueprint;
  topic?: string;
  product?: Product | null;
  winningHooks?: WinningHookEvidence[];
  language?: string;
}): { system: string; prompt: string } {
  const lang = input.language ?? "English";
  const hooksBlock = formatWinningHooksBlock(input.winningHooks ?? []);

  const modeDirective =
    input.mode === "close-copy"
      ? `MODE: CLOSE COPY (Light Reword & Upgrade)
- Stay tightly anchored to the reference blueprint's topic, slide count (${input.blueprint.slides.length}), and beat-by-beat progression.
- Rewrite every single text block in fresh, sharper, zero-plagiarism phrasing — never copy sentences verbatim.
- Preserve each slide's exact text block positions (x, y, width), styles (outline/pill/plain), and fontScale.`
      : `MODE: JUST THE BLUEPRINT (Structural Reformat)
- Keep ONLY the blueprint's hook cadence, slide count (${input.blueprint.slides.length}), pacing, text-block geometry (x, y, width, style, fontScale), and visual aesthetic.
- Invent a fresh, original subject tailored specifically to the topic/product below. Do NOT reuse the blueprint's original topic.`;

  const mentionDirective = input.product
    ? input.product.mentionMode === "caption-only"
      ? `STRICT MENTION RULE (caption-only): NEVER write the product name "${input.product.name}" on ANY slide text. Every slide must be 100% pure organic audience value; mention "${input.product.name}" naturally ONLY in the caption if relevant.`
      : input.product.mentionMode === "subtle"
        ? `MENTION RULE (subtle): Keep early slides 100% pure value; you may mention "${input.product.name}" briefly and casually on one later slide as one real example you use.`
        : `MENTION RULE (direct): Deliver concrete audience value first, then feature "${input.product.name}" clearly on the closing slide and caption.`
    : "";

  const productBlock = input.product
    ? `Product: ${input.product.name} (niche: ${input.product.niche}, mentionMode: ${input.product.mentionMode})
Tagline: ${input.product.brief.tagline || "n/a"}
Audience: ${input.product.brief.audience || "n/a"}
Pain points: ${input.product.brief.painPoints.join("; ") || "n/a"}
${mentionDirective}`
    : "No specific product attached.";

  const blueprintSlides = input.blueprint.slides
    .map(
      (s) =>
        `Slide ${s.index + 1} (${s.role}, ${s.kind}): visual="${s.visualDescription}" | blocks=${JSON.stringify(
          s.texts.map((t) => ({
            text: t.text,
            x: t.x,
            y: t.y,
            width: t.width,
            style: t.style,
            fontScale: t.fontScale,
            color: t.color,
            fontFamily: t.fontFamily,
          })),
        )}`,
    )
    .join("\n");

  return {
    system: `${VOICE_SYSTEM_PROMPT}\n\nOutput language: ${lang}. Return ONLY strictly valid JSON with no markdown fences.`,
    prompt: `${modeDirective}

${input.topic ? `Requested topic/angle: "${input.topic}"` : ""}
${productBlock}
${hooksBlock ? `\n${hooksBlock}\n` : ""}
Reference Blueprint: "${input.blueprint.name}"
Hook pattern: ${input.blueprint.hookPattern}
Visual aesthetic: ${input.blueprint.look.description}
Slides:
${blueprintSlides}

Return strictly this JSON object:
{
  "title": "short title <= 90 chars",
  "caption": "one natural human sentence without hashtags",
  "hashtags": ["3-5 lowercase tags without #"],
  "slides": [
    {
      "kind": "photo" | "text-card",
      "imagePrompt": "candid real-world photo description matching the visual aesthetic (or null for text-card)",
      "backgroundColor": "#141418",
      "texts": [
        {
          "text": "rewritten on-screen copy",
          "x": 50,
          "y": 42,
          "width": 80,
          "align": "center",
          "fontFamily": "TikTok Sans",
          "color": "#ffffff",
          "fontScale": 1.0,
          "weight": 700,
          "style": "outline"
        }
      ]
    }
  ]
}`,
  };
}

/**
 * Generates a weekly batch of 2-10 distinct, non-overlapping slideshow drafts
 * in a single AI pass — each with a different angle and hook structure.
 */
export function buildBatchGenerationPrompt(input: {
  count: number;
  topic: string;
  product?: Product | null;
  blueprint?: Blueprint | null;
  winningHooks?: WinningHookEvidence[];
  slideCount?: number;
  language?: string;
}): { system: string; prompt: string } {
  const batchCount = Math.min(10, Math.max(2, input.count));
  const slideCount = input.slideCount ?? input.blueprint?.slides.length ?? 6;
  const lang = input.language ?? "English";
  const hooksBlock = formatWinningHooksBlock(input.winningHooks ?? []);

  const productBlock = input.product
    ? `Product: ${input.product.name} (${input.product.niche}, mentionMode=${input.product.mentionMode})
Tagline: ${input.product.brief.tagline || "n/a"}
Content angles: ${input.product.brief.contentAngles.join(" | ") || "n/a"}`
    : "No specific product attached.";

  return {
    system: `${VOICE_SYSTEM_PROMPT}\n\nOutput language: ${lang}. Return ONLY strictly valid JSON with no markdown fences.`,
    prompt: `Generate a batch of ${batchCount} completely distinct, non-overlapping ${slideCount}-slide photo slideshows around: "${input.topic}".

Diversity rules:
- Every slideshow MUST attack a genuinely different angle, scenario, or pain point — zero recycled hooks or repeated tips across the batch.
- Vary hook shapes across the batch (e.g. concrete personal story, numbered breakdown, counterintuitive trade-off, quiet checklist).

${productBlock}
${hooksBlock ? `\n${hooksBlock}\n` : ""}
${input.blueprint ? `Preferred layout rhythm from blueprint "${input.blueprint.name}": ${input.blueprint.hookPattern} (${input.blueprint.look.description})` : ""}

Return strictly this JSON object:
{
  "decks": [
    {
      "angle": "short label of this deck's distinct angle",
      "title": "short title <= 90 chars",
      "caption": "one natural human sentence without hashtags",
      "hashtags": ["3-5 lowercase tags without #"],
      "slides": [
        {
          "kind": "photo" | "text-card",
          "imagePrompt": "concrete candid smartphone photo description",
          "backgroundColor": "#141418",
          "texts": [
            {
              "text": "on-screen copy",
              "x": 50,
              "y": 42,
              "width": 80,
              "align": "center",
              "fontFamily": "TikTok Sans",
              "color": "#ffffff",
              "fontScale": 1.05,
              "weight": 700,
              "style": "outline"
            }
          ]
        }
      ]
    }
  ]
}`,
  };
}

/**
 * Reference-guided image redraw prompt (`subtle` preserves composition & pose,
 * `varied` builds a new setting with the identical photographic aura).
 */
export function buildReferenceRedrawPrompt(input: {
  mode: "subtle" | "varied";
  subject: string;
  aesthetic?: string;
  aspectRatio?: "9:16" | "4:5" | "1:1";
}): string {
  const ratio = input.aspectRatio ?? "9:16";
  const look =
    input.aesthetic ??
    "candid handheld smartphone photo, authentic everyday lighting, natural texture, subtle grain";

  if (input.mode === "subtle") {
    return [
      `Recreate the attached reference photograph as a brand-new original real photograph (${ratio}).`,
      `Keep the exact camera angle, framing, lighting direction, subject placement, and visual mood (${look}), but replace the person/location details subtly so it is 100% original.`,
      `Subject details: ${input.subject}.`,
      "Remove all overlaid text, stickers, or UI chrome from the reference. Real photographic texture, no glossy AI smoothing, no watermarks.",
    ].join(" ");
  }

  return [
    `Create a brand-new real photograph (${ratio}) in the same visual aura as the reference, but in a fresh location and composition.`,
    `Subject: ${input.subject}.`,
    `Aesthetic: ${look}.`,
    "Natural handheld smartphone feel, realistic skin and surface detail, no overlaid text, no studio glamour lighting, no watermarks.",
  ].join(" ");
}

/**
 * Prompt for redrawing text-heavy cards (recipes, iPhone Notes, journal pages, checklists)
 * with brand-new copy baked naturally into the page surface.
 */
export function buildTextCardRedrawPrompt(input: {
  cardStyle: "iphone-notes" | "recipe-card" | "paper-journal" | "minimal-poster";
  heading: string;
  bodyLines: string[];
  aspectRatio?: "9:16" | "4:5" | "1:1";
}): string {
  const ratio = input.aspectRatio ?? "9:16";
  const styleDesc: Record<typeof input.cardStyle, string> = {
    "iphone-notes":
      "clean Apple iOS Notes app screen aesthetic with crisp dark charcoal SF-style text on warm off-white paper texture and generous margins",
    "recipe-card":
      "minimalist printed kitchen recipe card photographed flat from above on a warm wood table in soft daylight",
    "paper-journal":
      "open cream notebook page with clean neat handwriting and subtle morning window shadows",
    "minimal-poster":
      "editorial cream card with refined dark serif headline and clean sans-serif bullet layout",
  };
  return [
    `Design a clean ${ratio} vertical visual card in a ${styleDesc[input.cardStyle]}.`,
    `Render this exact heading cleanly at the top: "${input.heading}"`,
    `Render these exact body lines below with generous spacing and zero typos:\n${input.bodyLines.map((l) => `- ${l}`).join("\n")}`,
    "No extra decorative text, no watermarks, crisp legible typography.",
  ].join("\n\n");
}

/**
 * Whole-deck "lastLook" Vision QA prompt: inspects every rendered slide together
 * to verify aesthetic cohesion, legibility, safe zones, and flag the weakest slide.
 */
export function buildDeckLastLookPrompt(input: {
  slideCount: number;
  title: string;
  aesthetic?: string;
}): { system: string; prompt: string } {
  return {
    system:
      "You are a senior creative director performing a final pre-publish visual QA on a rendered TikTok/Instagram slideshow deck. Be strict, specific, and practical. Return strictly valid JSON with no markdown fences.",
    prompt: `Inspect all ${input.slideCount} rendered slide images attached in order (Slide 1 to Slide ${input.slideCount}) for the deck "${input.title}".
${input.aesthetic ? `Target visual aesthetic: ${input.aesthetic}` : ""}

Check every slide for:
1. Visual cohesion across the whole deck (lighting, color temperature, real photo vs accidental cartoon/illustration/stock watermark).
2. Text readability & contrast against the background photo (no text lost over bright/busy areas).
3. Safe-zone clearance (TikTok 9:16 Photo Mode overlays cover the top ~14% status/tab bar, bottom ~28% carousel dot indicator + 12dp control shadow + title/caption/sound bar, and right ~15% action rail; keep primary text inside y: 15%..70% and x + width/2 <= 85%).
4. Text accuracy vs what the photo actually shows (no mismatch between exercise/object named and photo shown).

Return strictly this JSON object:
{
  "cohesionScore": 0-100,
  "passed": true | false,
  "weakestSlideIndex": 0-based index or null if all strong,
  "summary": "2-sentence plain verdict",
  "slideFindings": [
    {
      "slideIndex": 0,
      "score": 0-100,
      "issues": ["specific visual or readability defect, empty if clean"],
      "recommendedAction": "none" | "repick-photo" | "adjust-placement" | "increase-scrim" | "rewrite-copy"
    }
  ]
}`,
  };
}

/**
 * Decomposes a collage / flat-lay slide ("what's in my bag", "morning staples",
 * "plate breakdown") into individual overlay items ready for `Slide.overlays[]`.
 */
export function buildCollageDecomposePrompt(input: {
  topic: string;
  itemCount?: number;
  aesthetic?: string;
}): { system: string; prompt: string } {
  const count = input.itemCount ?? 5;
  return {
    system:
      "You design viral flat-lay and cut-out collage slides for TikTok and Instagram carousels. Return strictly valid JSON with no markdown fences.",
    prompt: `Design a clean collage slide for: "${input.topic}" with ${count} distinct visual cut-out pieces laid out harmoniously on a calm plain page (no overlapping pieces, generous edge margins).
${input.aesthetic ? `Aesthetic: ${input.aesthetic}` : "Aesthetic: soft warm cream background (#f8f5ef) with clean editorial product/object cutouts."}

Return strictly this JSON object:
{
  "backgroundColor": "#f8f5ef",
  "heading": {
    "text": "short slide heading",
    "x": 50,
    "y": 14,
    "width": 84,
    "fontFamily": "Playfair Display",
    "color": "#18181b",
    "fontScale": 1.05,
    "style": "plain"
  },
  "pieces": [
    {
      "name": "short object label",
      "searchQuery": "2-4 word English Pinterest/product query (e.g. 'iced matcha glass cutout')",
      "x": 28,
      "y": 38,
      "width": 32,
      "caption": "2-5 word micro-label underneath piece",
      "captionY": 52
    }
  ]
}`,
  };
}
