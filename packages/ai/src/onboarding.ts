import {
  type AiProviderId,
  type Blueprint,
  BrandBriefSchema,
  getNicheById,
  NICHE_CATALOG,
  type NicheDefinition,
  type Product,
  searchNiches,
  type Store,
  suggestNicheDeterministic,
} from "@viraliz/core";
import { buildBrandBriefPrompt } from "@viraliz/prompts";
import {
  downloadImageToLibrary,
  fetchProductMetadataFromUrl,
  type ScrapedProductMetadata,
  searchTikTokNiche,
} from "@viraliz/scrapers";
import { z } from "zod";
import { extractBlueprintFromTikTokUrl } from "./blueprint-extractor.ts";
import { extractJsonObject, runTextCompletion } from "./providers.ts";

export interface NicheCatalogEntry extends NicheDefinition {
  blueprintCount: number;
  previewBlueprints: Array<{
    id: string;
    name: string;
    sourceUrl: string | null;
    sourceHandle: string | null;
    views: number | null;
    coverAssetPath: string | null;
  }>;
}

/**
 * Returns the structured niche taxonomy enriched with live local SQLite blueprint counts
 * and cover preview paths (ready for CLI browsing, MCP, or future Web/Desktop UI).
 */
export function listNichesWithBlueprintCounts(
  store: Store,
  options?: { query?: string; category?: string; previewLimit?: number },
): NicheCatalogEntry[] {
  const niches = searchNiches(options?.query, options?.category);
  const allBlueprints = store.listBlueprints({ limit: 500 });
  const previewLimit = options?.previewLimit ?? 6;

  return niches.map((n) => {
    const matched = allBlueprints.filter(
      (bp) =>
        bp.niche.toLowerCase() === n.id ||
        bp.niche.toLowerCase() === n.name.toLowerCase() ||
        bp.tags.some((t) => t.toLowerCase() === n.id),
    );
    const previews = matched.slice(0, previewLimit).map((bp) => {
      // Find first cover image from library matching blueprint tag/folder or notes if available
      const firstSlide = bp.slides[0];
      let coverAssetPath: string | null = null;
      const slideQuery = firstSlide?.visualDescription ?? "";
      const assetMatch = slideQuery.match(/asset:(ast_[a-z0-9]+)/i);
      if (assetMatch) {
        coverAssetPath = store.getAsset(assetMatch[1])?.filePath ?? null;
      }
      return {
        id: bp.id,
        name: bp.name,
        sourceUrl: bp.sourceUrl,
        sourceHandle: bp.sourceHandle,
        views: bp.views,
        coverAssetPath,
      };
    });

    return {
      ...n,
      blueprintCount: matched.length,
      previewBlueprints: previews,
    };
  });
}

export interface SeedNicheBlueprintsResult {
  niche: NicheDefinition;
  searchedQueries: string[];
  candidatesFound: number;
  addedBlueprints: Blueprint[];
  skippedDuplicates: number;
  totalInNiche: number;
  errors: Array<{ url: string; error: string }>;
}

/**
 * Live-populates a niche with viral TikTok Photo Mode blueprints directly into local SQLite.
 * - `deepExtract: false` (default, fast): downloads each viral post's Slide 1 cover into the library
 *   and saves a browsable viral Blueprint record (`sourceUrl`, `views`, `sourceHandle`, hook/caption)
 *   so you can instantly browse & remake (or deep-extract only the ones you pick).
 * - `deepExtract: true`: runs full `extractBlueprintFromTikTokUrl` (all slides + Vision layout + TikTok MP3 audio).
 */
export async function seedNicheBlueprints(
  store: Store,
  input: {
    nicheId: string;
    count?: number;
    deepExtract?: boolean;
    customQueries?: string[];
    provider?: AiProviderId;
    model?: string;
  },
): Promise<SeedNicheBlueprintsResult> {
  const niche = getNicheById(input.nicheId);
  if (!niche) {
    throw new Error(
      `Unknown niche "${input.nicheId}". Run 'niches list' to view valid IDs.`,
    );
  }

  const targetCount = Math.min(15, Math.max(1, input.count ?? 6));
  const queries =
    input.customQueries && input.customQueries.length > 0
      ? input.customQueries
      : niche.tiktokQueries.slice(0, 3);

  const existing = store.listBlueprints({ limit: 1000 });
  const existingUrls = new Set(
    existing.map((b) => b.sourceUrl).filter((u): u is string => Boolean(u)),
  );

  // Gather candidate viral photo posts across the niche's queries
  const byUrl = new Map<
    string,
    {
      url: string;
      handle: string | null;
      views: number | null;
      followers: number | null;
      caption: string;
      coverUrl: string | null;
      slideCount: number;
      music: Blueprint["music"];
      query: string;
    }
  >();

  for (const q of queries) {
    try {
      const searchRes = await searchTikTokNiche(store, q, {
        limit: Math.max(8, targetCount * 2),
        photoOnly: true,
      });
      for (const item of searchRes.posts) {
        if (!item.url || byUrl.has(item.url)) continue;
        byUrl.set(item.url, {
          url: item.url,
          handle: item.handle || null,
          views: item.views,
          followers: item.followers,
          caption: item.title || item.description,
          coverUrl: item.slideImageUrls[0] ?? null,
          slideCount: item.slideImageUrls.length,
          music: item.music,
          query: q,
        });
      }
    } catch {
      // Continue with remaining queries if one query fails or rate-limits
    }
  }

  const ranked = Array.from(byUrl.values()).sort(
    (a, b) => (b.views ?? 0) - (a.views ?? 0),
  );

  const addedBlueprints: Blueprint[] = [];
  const errors: Array<{ url: string; error: string }> = [];
  let skippedDuplicates = 0;

  for (const cand of ranked) {
    if (addedBlueprints.length >= targetCount) break;
    if (existingUrls.has(cand.url)) {
      skippedDuplicates++;
      continue;
    }

    try {
      if (input.deepExtract) {
        const res = await extractBlueprintFromTikTokUrl(store, cand.url, {
          niche: niche.id,
          provider: input.provider,
          model: input.model,
        });
        addedBlueprints.push(res.blueprint);
        existingUrls.add(cand.url);
      } else {
        // Fast gallery seed: download Slide 1 cover + save lightweight viral blueprint
        let coverAssetId: string | null = null;
        if (cand.coverUrl) {
          try {
            const asset = await downloadImageToLibrary(store, cand.coverUrl, {
              folder: `blueprints/${niche.id}`,
              origin: "research",
              alt: cand.caption.slice(0, 120) || niche.name,
              tags: [niche.id, "tiktok-cover"],
            });
            coverAssetId = asset.id;
          } catch {
            // Keep seeding even if cover CDN URL expires
          }
        }

        const cleanTitle =
          cand.caption
            .replace(/#[a-zA-Z0-9_]+/g, "")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 64) || `${niche.name} (${cand.handle ? `@${cand.handle}` : "TikTok"})`;

        const bp = store.saveBlueprint({
          id: `bp_${crypto.randomUUID().slice(0, 8)}`,
          name: cleanTitle,
          niche: niche.id,
          platform: "tiktok-9x16",
          sourceUrl: cand.url,
          sourceHandle: cand.handle,
          views: cand.views,
          followers: cand.followers,
          hookPattern: cleanTitle,
          look: {
            description: `Viral ${niche.name} TikTok Photo Mode post discovered via "${cand.query}". Run blueprint extract-tiktok on sourceUrl for full slide-by-slide & audio extraction.`,
            paletteWords: "organic smartphone photo",
            lighting: "natural everyday lighting",
          },
          music: cand.music,
          slides: [
            {
              index: 0,
              role: "hook",
              kind: "photo",
              visualDescription: coverAssetId
                ? `Cover slide (asset:${coverAssetId}) — ${cand.slideCount || "multi"}-slide TikTok photo post`
                : `${cand.slideCount || "multi"}-slide TikTok photo post`,
              searchQueries: [cand.query],
              texts: [
                {
                  id: "s0-t0",
                  text: cleanTitle,
                  x: 50,
                  y: 35,
                  width: 82,
                  align: "center",
                  fontFamily: "TikTok Display",
                  color: "#ffffff",
                  fontScale: 1.08,
                  weight: 700,
                  italic: false,
                  style: "outline",
                  lineHeight: 1.122,
                },
              ],
            },
          ],
          tags: Array.from(new Set([niche.id, niche.category.toLowerCase(), "seeded"])),
          favourite: false,
          createdAt: Date.now(),
        });
        addedBlueprints.push(bp);
        existingUrls.add(cand.url);
      }
    } catch (err) {
      errors.push({
        url: cand.url,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const totalInNiche = store
    .listBlueprints({ limit: 1000 })
    .filter((b) => b.niche === niche.id).length;

  return {
    niche,
    searchedQueries: queries,
    candidatesFound: ranked.length,
    addedBlueprints,
    skippedDuplicates,
    totalInNiche,
    errors,
  };
}

const OnboardReplySchema = z.object({
  nicheId: z.string().optional(),
  brief: BrandBriefSchema,
});

export interface OnboardProductResult {
  product: Product;
  metadata: ScrapedProductMetadata;
  suggestedNiche: NicheDefinition;
  alternativeNiches: NicheDefinition[];
  existingBlueprintsInNiche: number;
  seeded: SeedNicheBlueprintsResult | null;
}

/**
 * Full 1-command onboarding from an App Store URL (`https://apps.apple.com/.../id...`),
 * Play Store URL, or website URL:
 * 1. Fetches official store metadata, 600px icon, and up to `maxScreenshots` screenshots
 * 2. Downloads icon & screenshots into the local asset library
 * 3. Builds a structured `BrandBrief` and maps the product to the best niche in `NICHE_CATALOG`
 * 4. Saves/updates the Product in SQLite
 * 5. Optionally seeds live viral TikTok blueprints for that niche (`seedCount > 0`)
 */
export async function onboardProductFromUrl(
  store: Store,
  input: {
    url: string;
    name?: string;
    nicheId?: string;
    mentionMode?: Product["mentionMode"];
    downloadAssets?: boolean;
    maxScreenshots?: number;
    skipAi?: boolean;
    seedBlueprintsCount?: number;
    deepExtractBlueprints?: boolean;
    provider?: AiProviderId;
    model?: string;
  },
): Promise<OnboardProductResult> {
  const metadata = await fetchProductMetadataFromUrl(input.url);
  const productName = input.name?.trim() || metadata.name;

  // Deterministic niche pre-match from store genres + description
  const deterministic = suggestNicheDeterministic(
    `${productName}\n${metadata.genres.join(" ")}\n${metadata.description}`,
  );

  // Build BrandBrief + AI-refined niche choice (unless skipAi=true)
  let chosenNiche: NicheDefinition =
    (input.nicheId ? getNicheById(input.nicheId) : undefined) ??
    deterministic.suggested;
  let brief = BrandBriefSchema.parse({
    tagline: metadata.tagline,
    audience: metadata.primaryGenre ? `${metadata.primaryGenre} users` : "",
    painPoints: [],
    contentAngles: [],
    toneOfVoice: "concrete, friendly, human first-person",
    competitors: [],
    searchQueries: chosenNiche.tiktokQueries,
    doNotSay: [],
  });

  if (!input.skipAi) {
    try {
      const settings = store.getSettings();
      const catalogList = NICHE_CATALOG.map(
        (n) => `- ${n.id} (${n.category}): ${n.name} — ${n.description}`,
      ).join("\n");
      const base = buildBrandBriefPrompt({
        name: productName,
        url: metadata.canonicalUrl,
        rawContext: metadata.rawContextText,
      });
      const prompt = `${base.prompt}

Additionally, choose the single best matching "nicheId" from this exact catalog:
${catalogList}

Include "nicheId": "<exact-id-from-list>" in the top-level JSON alongside "niche" and "brief".`;

      const rawReply = await runTextCompletion({
        provider: input.provider ?? settings.aiProvider,
        model: input.model ?? settings.aiModel,
        localOpenAiUrl: settings.localOpenAiUrl,
        localOpenAiModel: settings.localOpenAiModel,
        system: base.system,
        prompt,
      });
      const parsed = OnboardReplySchema.parse(extractJsonObject(rawReply));
      brief = parsed.brief;
      if (!input.nicheId && parsed.nicheId) {
        const aiNiche = getNicheById(parsed.nicheId);
        if (aiNiche) chosenNiche = aiNiche;
      }
    } catch {
      // Fall back gracefully to deterministic niche & store tagline if AI CLI is offline
    }
  }

  const alternativeNiches = [
    deterministic.suggested,
    ...deterministic.alternatives,
  ]
    .filter((n, idx, arr) => n.id !== chosenNiche.id && arr.findIndex((x) => x.id === n.id) === idx)
    .slice(0, 4);

  // Upsert product by URL or appStoreId
  const existingProd = store
    .listProducts()
    .find(
      (p) =>
        (metadata.appStoreId && p.appStoreId === metadata.appStoreId) ||
        (p.url && p.url === metadata.canonicalUrl) ||
        (p.url && p.url === input.url),
    );

  let product = existingProd
    ? store.updateProduct(existingProd.id, {
        name: productName,
        url: metadata.canonicalUrl,
        niche: chosenNiche.id,
        mentionMode: input.mentionMode ?? existingProd.mentionMode,
        brief,
        appStoreId: metadata.appStoreId,
        suggestedNicheIds: [chosenNiche.id, ...alternativeNiches.map((n) => n.id)],
      })!
    : store.createProduct({
        name: productName,
        url: metadata.canonicalUrl,
        niche: chosenNiche.id,
        mentionMode: input.mentionMode ?? "caption-only",
        brief,
        appStoreId: metadata.appStoreId,
        suggestedNicheIds: [chosenNiche.id, ...alternativeNiches.map((n) => n.id)],
      });

  // Download app icon & up to maxScreenshots into local asset library
  if (input.downloadAssets !== false) {
    const slug = productName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || product.id;
    let iconAssetId = product.iconAssetId ?? null;
    if (metadata.iconUrl && !iconAssetId) {
      try {
        const icon = await downloadImageToLibrary(store, metadata.iconUrl, {
          folder: `products/${slug}`,
          origin: "research",
          alt: `${productName} app icon`,
          tags: ["app-icon", chosenNiche.id],
          productId: product.id,
        });
        iconAssetId = icon.id;
      } catch {
        // Non-fatal
      }
    }

    const maxShots = Math.min(6, Math.max(0, input.maxScreenshots ?? 3));
    const screenshotAssetIds = [...(product.screenshotAssetIds ?? [])];
    if (screenshotAssetIds.length === 0 && maxShots > 0) {
      for (let i = 0; i < Math.min(maxShots, metadata.screenshotUrls.length); i++) {
        try {
          const shot = await downloadImageToLibrary(store, metadata.screenshotUrls[i], {
            folder: `products/${slug}/screenshots`,
            origin: "research",
            alt: `${productName} screenshot ${i + 1}`,
            tags: ["app-screenshot", chosenNiche.id],
            productId: product.id,
          });
          screenshotAssetIds.push(shot.id);
        } catch {
          // Non-fatal
        }
      }
    }

    product =
      store.updateProduct(product.id, {
        iconAssetId,
        screenshotAssetIds,
      }) ?? product;
  }

  let seeded: SeedNicheBlueprintsResult | null = null;
  if (input.seedBlueprintsCount && input.seedBlueprintsCount > 0) {
    seeded = await seedNicheBlueprints(store, {
      nicheId: chosenNiche.id,
      count: input.seedBlueprintsCount,
      deepExtract: input.deepExtractBlueprints,
      provider: input.provider,
      model: input.model,
    });
  }

  const existingBlueprintsInNiche = store
    .listBlueprints({ limit: 1000 })
    .filter((b) => b.niche === chosenNiche.id).length;

  return {
    product,
    metadata,
    suggestedNiche: chosenNiche,
    alternativeNiches,
    existingBlueprintsInNiche,
    seeded,
  };
}
