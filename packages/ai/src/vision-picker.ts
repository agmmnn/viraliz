import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AiProviderId, Store } from "@viraliz/core";
import { DESKTOP_UA, type StockImageCandidate } from "@viraliz/scrapers";
import { extractJsonObject, runTextCompletion } from "./providers.ts";

export interface VisionPickResult {
  candidate: StockImageCandidate;
  chosenIndex: number;
  reason: string;
  usedVision: boolean;
}

/**
 * Download lightweight thumbnails of top candidate images and ask the configured
 * multimodal AI CLI to pick the cleanest real photograph matching the slide's
 * subject and aesthetic — automatically rejecting watermarked graphics,
 * illustrations, or text-cluttered pins.
 */
export async function pickBestCandidateWithVision(
  store: Store,
  candidates: StockImageCandidate[],
  options: {
    slideSubject: string;
    aesthetic?: string;
    wantRealPhoto?: boolean;
    maxCandidates?: number;
    provider?: AiProviderId;
  },
): Promise<VisionPickResult> {
  if (candidates.length === 0) {
    throw new Error("No candidates supplied to Vision picker");
  }
  if (candidates.length === 1) {
    return {
      candidate: candidates[0],
      chosenIndex: 0,
      reason: "Only one candidate available",
      usedVision: false,
    };
  }

  const pool = candidates.slice(0, Math.min(5, options.maxCandidates ?? 4));
  const dir = mkdtempSync(join(tmpdir(), "viraliz-vpick-"));

  try {
    const downloaded: Array<{ idx: number; path: string }> = [];
    await Promise.all(
      pool.map(async (c, idx) => {
        try {
          const res = await fetch(c.thumbUrl || c.imageUrl, {
            headers: { "User-Agent": DESKTOP_UA },
            signal: AbortSignal.timeout(10_000),
          });
          if (!res.ok) return;
          const bytes = Buffer.from(await res.arrayBuffer());
          if (bytes.length < 1024) return;
          const p = join(dir, `cand-${idx}.jpg`);
          writeFileSync(p, bytes);
          downloaded.push({ idx, path: p });
        } catch {}
      }),
    );

    downloaded.sort((a, b) => a.idx - b.idx);
    if (downloaded.length < 2) {
      return {
        candidate: pool[0],
        chosenIndex: 0,
        reason: "Fewer than 2 thumbnails downloadable; picked top candidate",
        usedVision: false,
      };
    }

    const settings = store.getSettings();
    const wantPhoto = options.wantRealPhoto !== false;

    const raw = await runTextCompletion({
      provider: options.provider ?? settings.aiProvider,
      model: settings.aiModel,
      localOpenAiUrl: settings.localOpenAiUrl,
      localOpenAiModel: settings.localOpenAiModel,
      images: downloaded.map((d) => d.path),
      system:
        "You are a ruthless visual editor selecting the best background photo for a vertical TikTok/Instagram slide. Return strictly JSON: {\"chosenImageNumber\": 1, \"reason\": \"short explanation\"}.",
      prompt: `There are ${downloaded.length} candidate images attached in order (Image 1 to Image ${downloaded.length}).

Target slide subject: "${options.slideSubject}"
Target aesthetic: "${options.aesthetic || "candid natural-light real smartphone photograph"}"

Selection rules (strict priority):
1. ${wantPhoto ? "MUST be a real photograph — immediately reject cartoon/anatomy illustrations, vector drawings, text memes, collages, or screenshots." : "Match the requested visual style cleanly."}
2. Reject any image with visible watermarks, stock logos, or big overlaid text.
3. Prefer vertical framing with calm negative space where white overlaid typography will remain legible.
4. Pick the single best candidate (1..${downloaded.length}) and explain why in one short sentence.`,
    });

    const parsed = extractJsonObject<{
      chosenImageNumber?: number;
      reason?: string;
    }>(raw);

    const oneBased = Number(parsed.chosenImageNumber);
    const chosenEntry =
      Number.isInteger(oneBased) && oneBased >= 1 && oneBased <= downloaded.length
        ? downloaded[oneBased - 1]
        : downloaded[0];

    return {
      candidate: pool[chosenEntry.idx],
      chosenIndex: chosenEntry.idx,
      reason: parsed.reason?.trim() || "Selected by Vision AI",
      usedVision: true,
    };
  } catch {
    return {
      candidate: pool[0],
      chosenIndex: 0,
      reason: "Vision picker unavailable; fell back to top ranked result",
      usedVision: false,
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
