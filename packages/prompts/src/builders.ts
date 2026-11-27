import type { Blueprint, Product } from "@viraliz/core";
import { VOICE_SYSTEM_PROMPT } from "./voice.ts";

export function buildBrandBriefPrompt(input: {
  name: string;
  url?: string | null;
  rawContext: string;
}): { system: string; prompt: string } {
  return {
    system:
      "You are a sharp consumer growth strategist. Extract concrete, non-generic product positioning for organic short-form carousels. Return strictly valid JSON with no markdown fences.",
    prompt: `Analyze the product below and return a JSON object matching this exact shape:
{
  "niche": "short lowercase slug, e.g. habit-trackers, mental-health, fitness, developer-tools, cooking",
  "brief": {
    "tagline": "one plain sentence explaining what the product actually does",
    "audience": "specific people who feel the problem daily",
    "painPoints": ["4-6 concrete daily frustrations in their own words"],
    "contentAngles": ["5-7 organic slideshow angles that give genuine value before mentioning the product"],
    "toneOfVoice": "plain description of how their ideal creator talks",
    "competitors": ["3-6 real alternatives or substitutes"],
    "searchQueries": ["6-10 short TikTok/Pinterest queries to find viral slideshows in this niche"],
    "doNotSay": ["3-5 overused tropes or cringey ad phrases to avoid for this product"]
  }
}

Product name: ${input.name}
URL: ${input.url ?? "none"}
Source context:
${input.rawContext.slice(0, 12000)}`,
  };
}

export function buildSlideshowGenerationPrompt(input: {
  topic: string;
  product?: Product | null;
  blueprint?: Blueprint | null;
  slideCount?: number;
  language?: string;
}): { system: string; prompt: string } {
  const count = input.slideCount ?? input.blueprint?.slides.length ?? 6;
  const lang = input.language ?? "English";

  const productBlock = input.product
    ? `Product: ${input.product.name} (niche: ${input.product.niche}, mentionMode: ${input.product.mentionMode})
Tagline: ${input.product.brief.tagline || "n/a"}
Audience: ${input.product.brief.audience || "n/a"}
Pain points: ${input.product.brief.painPoints.join("; ") || "n/a"}
Mention rule: ${
        input.product.mentionMode === "caption-only"
          ? "Do NOT mention the product on any slide. Only mention it briefly in the caption if natural."
          : input.product.mentionMode === "subtle"
            ? "Keep slides value-first; mention the product naturally once alongside real context."
            : "Deliver real value on slides 1..N-1 and include a crisp closing slide showing the product."
      }`
    : "No specific product attached; write pure organic value content.";

  const blueprintBlock = input.blueprint
    ? `Blueprint format to follow: "${input.blueprint.name}"
Hook pattern: ${input.blueprint.hookPattern}
Visual look: ${input.blueprint.look.description}
Slide structure:
${input.blueprint.slides
  .map(
    (s) =>
      `- Slide ${s.index + 1} (${s.role}, ${s.kind}): ${s.texts.length} text block(s), sample layout: ${s.texts.map((t) => `[y=${t.y}%, style=${t.style}, scale=${t.fontScale}] "${t.text.slice(0, 60)}"`).join(" | ")}`,
  )
  .join("\n")}`
    : `Create a clean ${count}-slide deck: Slide 1 = sharp hook, Slides 2..${count} = concrete, specific payoff points.`;

  return {
    system: `${VOICE_SYSTEM_PROMPT}\n\nOutput language: ${lang}. Return ONLY valid JSON with no markdown code fences or prose.`,
    prompt: `Write a ${count}-slide photo slideshow about: "${input.topic}"

${productBlock}

${blueprintBlock}

Return strictly this JSON structure:
{
  "title": "short title <= 90 chars",
  "caption": "one natural human sentence for the post caption (no hashtags here)",
  "hashtags": ["3-5 lowercase tags without #"],
  "slides": [
    {
      "kind": "photo" | "text-card",
      "imagePrompt": "candid real-world photo description for this slide (or null for text-card)",
      "backgroundColor": "#141418",
      "texts": [
        {
          "text": "actual on-screen copy",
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
}`,
  };
}

export function buildBlueprintExtractionPrompt(): string {
  return `Inspect the provided slideshow frames and reverse-engineer the reusable format into strictly valid JSON (no markdown fences):
{
  "name": "short descriptive name of the format",
  "niche": "lowercase niche slug",
  "hookPattern": "why slide 1 stops the scroll in one plain phrase",
  "look": {
    "description": "lighting, camera feel, color grading, subject framing across the deck",
    "paletteWords": "2-4 mood/palette words",
    "lighting": "lighting type"
  },
  "slides": [
    {
      "index": 0,
      "role": "hook" | "body" | "proof" | "list-item" | "cta" | "plug",
      "kind": "photo" | "graphic" | "text-card",
      "visualDescription": "what is shown in the photo without the text",
      "searchQueries": ["2-4 short photo search queries to find similar stock/Pinterest photos"],
      "texts": [
        {
          "text": "exact text shown",
          "x": 50,
          "y": 45,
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
}`;
}

export function buildPhotoPrompt(input: {
  subject: string;
  aesthetic?: string;
  aspectRatio?: "9:16" | "4:5" | "1:1";
  avoidText?: boolean;
}): string {
  const ratio = input.aspectRatio ?? "9:16";
  const look =
    input.aesthetic ??
    "candid handheld smartphone photograph, natural ambient window light, authentic skin and surface texture, subtle film grain, unposed everyday composition";
  return [
    `A real, unretouched photograph (${ratio} framing): ${input.subject}.`,
    `Visual look: ${look}.`,
    "Natural depth of field, authentic everyday imperfections, no glossy CGI sheen, no heavy HDR, no cinematic teal-orange grading, no studio glamour lighting.",
    input.avoidText !== false
      ? "No overlaid text, no captions, no watermarks, no UI chrome."
      : "",
    "Leave calm visual breathing room in the upper-middle area for clean typography placement.",
  ]
    .filter(Boolean)
    .join(" ");
}
