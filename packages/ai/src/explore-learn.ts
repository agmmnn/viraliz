import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AiProviderId, Blueprint, SavedSound, Store } from "@viraliz/core";
import { VIRAL_HOOK_FORMULAS } from "@viraliz/prompts";
import {
  DESKTOP_UA,
  downloadImageToLibrary,
  downloadTikTokAudio,
  extractItemFromRehydration,
  extractTikTokItemsFromPayload,
  parseTikTokItemStruct,
  rankTikTokPosts,
  searchTikTokNiche,
  type ScrapedTikTokPost,
  type TikTokSortMode,
} from "@viraliz/scrapers";
import { analyzeAudioBeats } from "@viraliz/renderer";
import { extractJsonObject, runTextCompletion } from "./providers.ts";

export interface LearnedHookItem {
  handle: string;
  url: string;
  views: number | null;
  followers: number | null;
  viralityRatio: number | null;
  ageDays: number | null;
  slideCount: number;
  hookText: string;
  visualStyle: string;
  whyItWorks: string;
  soundTitle: string | null;
  soundPageUrl: string | null;
}

export interface ViralLearnReport {
  query: string;
  via: "search" | "hashtag";
  authMode: "cdp" | "persistent";
  sortBy: TikTokSortMode;
  maxAgeDays: number | null;
  analyzedCount: number;
  summary: string;
  dominantTextStyles: string[];
  visualVibes: string[];
  recommendedFormulas: string[];
  recommendedVoiceProfile: string;
  winningHooks: LearnedHookItem[];
  actionableAngles: Array<{
    title: string;
    formula: string;
    hookDraft: string;
    format: "slideshow" | "micro-loop";
    visualDirection: string;
  }>;
  savedSounds: SavedSound[];
  reportPath: string;
  createdAt: number;
}

/**
 * Explore current viral TikTok slideshows in a niche, transcribe & study their Slide 1 covers
 * with Vision AI, distill reusable viral patterns & product-tailored angles, optionally save
 * trending sounds into the local Sound Library, and persist the report to disk.
 */
export async function exploreAndLearnNiche(
  store: Store,
  input: {
    query: string;
    productId?: string;
    niche?: string;
    limit?: number;
    sortBy?: TikTokSortMode;
    maxAgeDays?: number;
    scrollPages?: number;
    photoOnly?: boolean;
    saveSounds?: boolean;
    provider?: AiProviderId;
    model?: string;
    cdpUrl?: string | null;
  },
): Promise<ViralLearnReport> {
  const limit = Math.min(8, Math.max(2, input.limit ?? 5));
  const sortBy: TikTokSortMode = input.sortBy ?? "virality";
  const product = input.productId ? store.getProduct(input.productId) : null;

  const found = await searchTikTokNiche(store, input.query, {
    limit: limit * 2,
    photoOnly: input.photoOnly ?? true,
    sortBy,
    maxAgeDays: input.maxAgeDays,
    scrollPages: input.scrollPages ?? 2,
    cdpUrl: input.cdpUrl,
  });

  const candidates = found.posts.filter((p) => p.slideImageUrls[0]).slice(0, limit);
  const now = Date.now();
  const savedSounds: SavedSound[] = [];

  if (input.saveSounds !== false) {
    const seenMusicIds = new Set<string>();
    for (const post of candidates) {
      if (!post.music || seenMusicIds.has(post.music.id)) continue;
      seenMusicIds.add(post.music.id);
      if (savedSounds.length >= 3) break;
      try {
        const downloaded = await downloadTikTokAudio(store, post.music);
        let bpm: number | null = null;
        if (downloaded.localPath) {
          const beats = await analyzeAudioBeats(downloaded.localPath).catch(() => null);
          bpm = beats && beats.estimatedBpm > 0 ? beats.estimatedBpm : null;
        }
        const saved = store.saveSound({
          musicId: downloaded.id,
          title: downloaded.title,
          author: downloaded.author,
          niche: input.niche ?? product?.niche ?? "general",
          bpm,
          durationSec: downloaded.durationSec,
          pageUrl: downloaded.pageUrl,
          localPath: downloaded.localPath,
          sourcePostUrl: post.url,
          sourceViews: post.views,
          tags: [input.query.toLowerCase(), "viral-explore"],
          notes: `Discovered via research learn "${input.query}" (${post.views ?? "?"} views)`,
        });
        savedSounds.push(saved);
      } catch {
        // Skip sound if CDN URL expired
      }
    }
  }

  const tmpDir = mkdtempSync(join(tmpdir(), "viraliz-learn-"));
  let analyzed: Array<{ post: ScrapedTikTokPost; coverPath: string }> = [];

  try {
    for (let i = 0; i < candidates.length; i++) {
      const post = candidates[i];
      try {
        const res = await fetch(post.slideImageUrls[0], {
          headers: { "User-Agent": DESKTOP_UA, Referer: "https://www.tiktok.com/" },
          signal: AbortSignal.timeout(12_000),
        });
        if (!res.ok) continue;
        const bytes = Buffer.from(await res.arrayBuffer());
        if (bytes.length < 1024) continue;
        const coverPath = join(tmpDir, `cover-${i}.jpg`);
        writeFileSync(coverPath, bytes);
        analyzed.push({ post, coverPath });
      } catch {}
    }

    const formulaIds = VIRAL_HOOK_FORMULAS.map((f) => f.id).join(", ");
    let aiParsed: {
      summary?: string;
      dominantTextStyles?: string[];
      visualVibes?: string[];
      recommendedFormulas?: string[];
      recommendedVoiceProfile?: string;
      posts?: Array<{
        index?: number;
        hookText?: string;
        visualStyle?: string;
        whyItWorks?: string;
      }>;
      actionableAngles?: Array<{
        title?: string;
        formula?: string;
        hookDraft?: string;
        format?: "slideshow" | "micro-loop";
        visualDirection?: string;
      }>;
    } = {};

    if (analyzed.length > 0) {
      const settings = store.getSettings();
      const postSummaryLines = analyzed.map(({ post }, idx) => {
        const ageDays = post.createTime
          ? Math.max(0, Math.round((now - post.createTime) / 86_400_000))
          : null;
        return [
          `#${idx + 1}: @${post.handle}`,
          `views=${post.views ?? "?"}`,
          `followers=${post.followers ?? "?"}`,
          `viralityRatio=${post.viralityRatio ?? "?"}x`,
          `slides=${post.slideImageUrls.length}`,
          `ageDays=${ageDays ?? "?"}`,
          `caption="${(post.title || post.description).slice(0, 120).replace(/"/g, "'")}"`,
        ].join(" | ");
      });

      const productBlock = product
        ? `\nTarget product to adapt angles for:\n- Name: ${product.name}\n- Niche: ${product.niche}\n- Mention mode: ${product.mentionMode}\n- Brief: ${product.brief.tagline || product.name} | Audience: ${product.brief.audience || "general"} | Pain points: ${product.brief.painPoints.join("; ")}`
        : "";

      const raw = await runTextCompletion({
        provider: input.provider ?? settings.aiProvider,
        model: input.model ?? settings.aiModel,
        localOpenAiUrl: settings.localOpenAiUrl,
        localOpenAiModel: settings.localOpenAiModel,
        images: analyzed.map((a) => a.coverPath),
        system: `You are a TikTok Photo Mode & viral UGC strategist. Study the attached Slide 1 cover screenshots in order and return STRICT JSON matching this exact schema:
{
  "summary": "2-3 sentence synthesis of what is winning right now in this niche",
  "dominantTextStyles": ["tiktok-outline" | "tiktok-warm" | "tiktok-pill" | "tiktok-white-pill" | "glass-pill"],
  "visualVibes": ["3-5 short concrete photography/lighting/composition cues observed across the winners"],
  "recommendedFormulas": ["pick 2-4 from: ${formulaIds}"],
  "recommendedVoiceProfile": "observant-human" | "genz-casual" | "emotion-arc" | "coach-direct",
  "posts": [
    {
      "index": 0,
      "hookText": "exact verbatim on-screen Slide 1 hook text",
      "visualStyle": "short description of photo + text placement/style",
      "whyItWorks": "one crisp sentence on the psychological trigger"
    }
  ],
  "actionableAngles": [
    {
      "title": "short idea title",
      "formula": "one of ${formulaIds}",
      "hookDraft": "ready-to-post natural TikTok Slide 1 hook (no AI cliches, no em-dashes)",
      "format": "slideshow" | "micro-loop",
      "visualDirection": "specific candid photo idea"
    }
  ]
}`,
        prompt: `Query: "${input.query}" (sorted by ${sortBy}${input.maxAgeDays ? `, max age ${input.maxAgeDays} days` : ""}).\nAttached are ${analyzed.length} Slide 1 covers in order:\n${postSummaryLines.join("\n")}${productBlock}\n\nExtract each Slide 1 hook verbatim, identify the shared visual + linguistic patterns, and produce 4 concrete actionableAngles to create next.`,
      });

      aiParsed = extractJsonObject(raw);
    }

    const winningHooks: LearnedHookItem[] = analyzed.map(({ post }, idx) => {
      const fromAi =
        aiParsed.posts?.find((p) => p.index === idx) ?? aiParsed.posts?.[idx];
      const ageDays = post.createTime
        ? Math.max(0, Math.round((now - post.createTime) / 86_400_000))
        : null;
      return {
        handle: post.handle,
        url: post.url,
        views: post.views,
        followers: post.followers,
        viralityRatio: post.viralityRatio,
        ageDays,
        slideCount: post.slideImageUrls.length,
        hookText: (fromAi?.hookText || post.title || post.description.slice(0, 90)).trim(),
        visualStyle: fromAi?.visualStyle?.trim() || "organic TikTok photo slide",
        whyItWorks: fromAi?.whyItWorks?.trim() || "high-curiosity niche hook",
        soundTitle: post.music?.title ?? null,
        soundPageUrl: post.music?.pageUrl ?? null,
      };
    });

    const reportsDir = join(store.paths.root, "research-reports");
    mkdirSync(reportsDir, { recursive: true });
    const slug =
      input.query
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 40) || "niche";
    const reportPath = join(reportsDir, `${slug}-${now}.json`);

    const report: ViralLearnReport = {
      query: input.query,
      via: found.via,
      authMode: found.authMode,
      sortBy,
      maxAgeDays: input.maxAgeDays ?? null,
      analyzedCount: winningHooks.length,
      summary:
        aiParsed.summary?.trim() ||
        (winningHooks.length > 0
          ? `Analyzed ${winningHooks.length} viral TikTok posts for "${input.query}".`
          : `No TikTok photo posts found for "${input.query}". Sign in with \`viraliz auth tiktok\` or \`viraliz auth import-cdp tiktok\` to unlock full search.`),
      dominantTextStyles: aiParsed.dominantTextStyles ?? [],
      visualVibes: aiParsed.visualVibes ?? [],
      recommendedFormulas: aiParsed.recommendedFormulas ?? [],
      recommendedVoiceProfile: aiParsed.recommendedVoiceProfile ?? "genz-casual",
      winningHooks,
      actionableAngles: (aiParsed.actionableAngles ?? []).map((a) => ({
        title: a.title ?? "Untitled angle",
        formula: a.formula ?? "category-mashup",
        hookDraft: a.hookDraft ?? "",
        format: a.format === "micro-loop" ? "micro-loop" : "slideshow",
        visualDirection: a.visualDirection ?? "",
      })),
      savedSounds,
      reportPath,
      createdAt: now,
    };

    writeFileSync(reportPath, JSON.stringify(report, null, 2), "utf8");
    return report;
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
}

export interface IngestTikTokPayloadResult {
  extractedCount: number;
  posts: ScrapedTikTokPost[];
  savedBlueprints: Blueprint[];
  savedSounds: SavedSound[];
}

/**
 * Bridge for AI agents using `chrome-devtools` MCP alongside `viraliz` MCP:
 * ingests raw TikTok JSON captured via `get_network_request` (`/api/search/`, `/api/post/item_list`,
 * `/api/challenge/item_list`, `/api/item/detail`) or `evaluate_script` (`__UNIVERSAL_DATA_FOR_REHYDRATION__`),
 * ranks posts by views/virality/recency, and optionally saves Blueprints and trending Sounds to SQLite.
 */
export async function ingestTikTokResearchPayload(
  store: Store,
  input: {
    payload: unknown;
    niche?: string;
    limit?: number;
    photoOnly?: boolean;
    sortBy?: TikTokSortMode;
    maxAgeDays?: number;
    saveBlueprints?: boolean;
    downloadCovers?: boolean;
    saveSounds?: boolean;
  },
): Promise<IngestTikTokPayloadResult> {
  const parsed: unknown =
    typeof input.payload === "string" ? JSON.parse(input.payload) : input.payload;

  const rawPosts: ScrapedTikTokPost[] = [];
  if (parsed && typeof parsed === "object") {
    rawPosts.push(...extractTikTokItemsFromPayload(parsed));

    const rec = parsed as Record<string, unknown>;
    const fromRehydration = extractItemFromRehydration(rec);
    if (fromRehydration) {
      const p = parseTikTokItemStruct(fromRehydration);
      if (p) rawPosts.push(p);
    }
    const itemInfo = rec.itemInfo as { itemStruct?: Record<string, unknown> } | undefined;
    if (itemInfo?.itemStruct) {
      const p = parseTikTokItemStruct(itemInfo.itemStruct);
      if (p) rawPosts.push(p);
    }
    if (rawPosts.length === 0 && typeof rec.id === "string") {
      const p = parseTikTokItemStruct(rec);
      if (p) rawPosts.push(p);
    }
  }

  const posts = rankTikTokPosts(rawPosts, {
    photoOnly: input.photoOnly ?? true,
    limit: input.limit ?? 10,
    sortBy: input.sortBy ?? "virality",
    maxAgeDays: input.maxAgeDays,
  });

  const niche = input.niche ?? "general";
  const savedBlueprints: Blueprint[] = [];
  const savedSounds: SavedSound[] = [];

  if (input.saveBlueprints) {
    const existingUrls = new Set(
      store
        .listBlueprints({ limit: 1000 })
        .map((b) => b.sourceUrl)
        .filter((u): u is string => Boolean(u)),
    );

    for (const post of posts) {
      if (existingUrls.has(post.url)) continue;
      let coverAssetId: string | null = null;
      if (input.downloadCovers !== false && post.slideImageUrls[0]) {
        try {
          const asset = await downloadImageToLibrary(store, post.slideImageUrls[0], {
            folder: `blueprints/${niche}`,
            origin: "research",
            alt: (post.title || post.description).slice(0, 120) || niche,
            tags: [niche, "chrome-devtools-ingest"],
            referer: "https://www.tiktok.com/",
          });
          coverAssetId = asset.id;
        } catch {
          // Non-fatal if CDN image cannot be fetched
        }
      }

      const cleanTitle =
        (post.title || post.description)
          .replace(/#[a-zA-Z0-9_]+/g, "")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 64) || `${niche} (@${post.handle})`;

      const bp = store.saveBlueprint({
        id: `bp_${crypto.randomUUID().slice(0, 8)}`,
        name: cleanTitle,
        niche,
        platform: "tiktok-9x16",
        sourceUrl: post.url,
        sourceHandle: post.handle,
        views: post.views,
        followers: post.followers,
        hookPattern: cleanTitle,
        look: {
          description: `Ingested from live TikTok browser session (virality ${post.viralityRatio ?? "?"}x, ${post.slideImageUrls.length} slides).`,
          paletteWords: "organic smartphone photo",
          lighting: "natural everyday lighting",
        },
        music: post.music,
        slides: [
          {
            index: 0,
            role: "hook",
            kind: "photo",
            visualDescription: coverAssetId
              ? `Cover slide (asset:${coverAssetId}) — ${post.slideImageUrls.length}-slide TikTok photo post`
              : `${post.slideImageUrls.length}-slide TikTok photo post`,
            searchQueries: [niche],
            texts: [
              {
                id: "s0-t0",
                text: cleanTitle,
                x: 50,
                y: 38,
                width: 78,
                align: "center",
                fontFamily: "TikTok Display",
                color: "#ffffff",
                fontScale: 1.05,
                weight: 700,
                italic: false,
                style: "outline",
                lineHeight: 1.15,
              },
            ],
          },
        ],
        tags: [niche, "ingested", ...post.hashtags.slice(0, 4)],
        favourite: false,
      });
      savedBlueprints.push(bp);
      existingUrls.add(post.url);
    }
  }

  if (input.saveSounds) {
    const seenMusicIds = new Set<string>();
    for (const post of posts) {
      if (!post.music || seenMusicIds.has(post.music.id)) continue;
      seenMusicIds.add(post.music.id);
      const saved = store.saveSound({
        musicId: post.music.id,
        title: post.music.title,
        author: post.music.author,
        niche,
        bpm: null,
        durationSec: post.music.durationSec,
        pageUrl: post.music.pageUrl,
        localPath: post.music.localPath,
        sourcePostUrl: post.url,
        sourceViews: post.views,
        tags: [niche, "chrome-devtools-ingest"],
        notes: `Ingested from browser capture (@${post.handle}, ${post.views ?? "?"} views)`,
      });
      savedSounds.push(saved);
    }
  }

  return {
    extractedCount: posts.length,
    posts,
    savedBlueprints,
    savedSounds,
  };
}
