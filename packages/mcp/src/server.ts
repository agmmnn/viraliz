import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  buildCollageSlide,
  detectLocalProviders,
  exploreAndLearnNiche,
  extractBlueprintFromImages,
  extractBlueprintFromTikTokUrl,
  fillSlideshowImages,
  gatherWinningHooks,
  generateBatchSlideshows,
  generateEditorialSpotlightSlideAsset,
  generateIosFolderSlideAsset,
  generateMicroLoopDraft,
  generateProductBrief,
  generateSlideImageToLibrary,
  generateSlideshowDraft,
  ingestTikTokResearchPayload,
  listNichesWithBlueprintCounts,
  mineTikTokComments,
  onboardProductFromUrl,
  polishSlideshow,
  remakeFromBlueprint,
  reviewRenderedDeck,
  saveTikTokSoundToLibrary,
  seedNicheBlueprints,
} from "@viraliz/ai";
import {
  AiProviderIdSchema,
  BlueprintSlideSchema,
  MentionModeSchema,
  PlatformProfileSchema,
  PrivacyLevelSchema,
  PublishModeSchema,
  PublishTargetSchema,
  SlideSchema,
  type Store,
  TextStyleSchema,
  VoiceProfileSchema,
} from "@viraliz/core";
import {
  CONSUMER_APP_PLAYBOOKS,
  lintSlideshowCopy,
  VIRAL_HOOK_FORMULAS,
  WRITING_GUIDE,
} from "@viraliz/prompts";
import {
  cancelScheduledJob,
  connectInstagramAccount,
  connectYouTubeAccount,
  exportPublishPack,
  handoffSlideshowToAndroid,
  publishPhotoSlideshowViaTikTokApi,
  publishToInstagram,
  publishToYouTubeShorts,
  publishViaTikTokStudio,
  publishVideoViaTikTokApi,
  runSchedulerTick,
  scheduleViaCloudflareRelay,
} from "@viraliz/publishers";
import {
  exportSlideshowVideo,
  optimizeSlideshowPlacement,
  renderSlideshowToDisk,
  renderSlidesToBuffers,
} from "@viraliz/renderer";
import {
  checkAuthStatus,
  downloadImageToLibrary,
  downloadMediaArtworkToLibrary,
  extractTikTokAudio,
  importAuthFromCdp,
  interactiveSignIn,
  lookupMediaArtwork,
  scrapeTikTokAccount,
  scrapeTikTokComments,
  searchPinterest,
  searchTikTokNiche,
  searchUnsplash,
} from "@viraliz/scrapers";
import { z } from "zod";

export const MCP_INSTRUCTIONS = `viraliz is a local-first open-source engine for designing, linting, previewing, and rendering organic photo slideshows (TikTok 9:16, Instagram 4:5, Square 1:1) and MP4 slideshow videos.

Recommended loop:
1. Call \`status\` first to inspect available AI CLIs, products, blueprints, and drafts.
2. Call \`writing_guide\` before writing slide copy yourself.
3. Inspect \`products_list\` / \`blueprints_list\` to align tone, mentionMode, and slide layout.
4. Create a draft with \`slideshows_create\` (or \`slideshows_generate\` via local AI CLI). Check the returned anti-slop lint report and fix all errors.
5. Call \`slideshows_render\` to generate full-res JPEGs and \`slideshows_preview\` to inspect rendered slide thumbnails visually.
6. Call \`slideshows_export_video\` when an MP4 video carousel is needed.

Rules:
- Never guess IDs; read them from list tools.
- Respect product \`mentionMode\` (\`caption-only\` means zero product pitches on slide images).
- Ask confirmation before destructive delete calls.
- Chrome DevTools MCP co-pilot: if \`chrome-devtools\` MCP is also available in your host (Claude, Codex, ChatGPT, Cursor, Antigravity), you can browse the user's already-signed-in Chrome / Chrome Beta session directly and pass any discovered TikTok URL to \`blueprints_extract_tiktok\` / \`sounds_add_tiktok\`, or pass raw TikTok API JSON captured via \`get_network_request\` directly into \`research_ingest_payload\`. You can also import their Chrome session once via \`auth_import_cdp\` (auto-discovers Chrome's \`DevToolsActivePort\`, matching \`chrome-devtools-mcp --autoConnect\`).`;

function jsonText(data: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
  };
}

export function createMcpServer(store: Store): McpServer {
  const server = new McpServer(
    { name: "viraliz", version: "0.1.0" },
    { instructions: MCP_INSTRUCTIONS },
  );

  server.tool(
    "status",
    "Inspect workspace paths, configured AI provider, detected local AI CLIs, and counts of products, blueprints, assets, and slideshows.",
    {},
    async () => {
      const settings = store.getSettings();
      const providers = await detectLocalProviders(settings.localOpenAiUrl);
      return jsonText({
        dataDir: store.paths.root,
        settings,
        providers,
        counts: {
          products: store.listProducts().length,
          blueprints: store.listBlueprints({ limit: 1000 }).length,
          assets: store.listAssets().length,
          slideshows: store.listSlideshows().length,
        },
      });
    },
  );

  server.tool(
    "writing_guide",
    "Return the complete anti-slop voice rules, platform character limits, and typography safe-zone guide. Read before drafting copy.",
    {},
    async () => ({
      content: [{ type: "text" as const, text: WRITING_GUIDE }],
    }),
  );

  server.tool(
    "lint_copy",
    "Run the deterministic anti-slop copy linter on a draft title, caption, and slides (supports voiceProfile; returns 0-100 score and exact issues).",
    {
      title: z.string().optional(),
      caption: z.string().optional(),
      voiceProfile: VoiceProfileSchema.optional(),
      slides: z.array(
        z.object({
          texts: z.array(z.object({ text: z.string() })),
        }),
      ),
    },
    async (args) => jsonText(lintSlideshowCopy(args)),
  );

  server.tool(
    "playbooks_list",
    "List empirically verified multi-slide consumer-app viral playbooks (6.2M Trojan-Horse iOS Folder, 4.3M Top-3 Sandwich + Tag CTA, 2026 Editorial Magazine Spotlight).",
    {},
    async () => jsonText(CONSUMER_APP_PLAYBOOKS),
  );

  server.tool(
    "images_generate_ios_folder",
    "Render a 6.2M-style frosted iOS Home Screen app folder slide with real Apple App Store icons and an organic '( my fav )' badge over your target app, saved straight to the local asset library.",
    {
      folderTitle: z.string().min(1),
      apps: z
        .array(
          z.object({
            name: z.string().min(1),
            isFavorite: z.boolean().optional(),
            badge: z.string().optional(),
            iconUrl: z.string().optional(),
            iconPath: z.string().optional(),
            lookupQuery: z.string().optional(),
          }),
        )
        .min(1)
        .max(9),
      theme: z.enum(["mauve", "cream", "sage", "slate", "midnight"]).default("mauve"),
      subtitle: z.string().optional(),
      productId: z.string().optional(),
      platform: PlatformProfileSchema.default("tiktok-9x16"),
    },
    async (args) => jsonText(await generateIosFolderSlideAsset(store, args)),
  );

  server.tool(
    "images_generate_editorial_card",
    "Render a 2026 Editorial Magazine App Spotlight slide (warm off-white editorial canvas, lowercase serif app title, iPhone screenshot frame, and 2 floating pastel callout boxes) straight to the local asset library.",
    {
      appName: z.string().min(1),
      description: z.string().min(4),
      callouts: z.array(z.string().min(2)).min(1).max(2),
      screenshotPath: z.string().optional(),
      screenshotUrl: z.string().optional(),
      runningHeader: z.string().optional(),
      handleTag: z.string().optional(),
      theme: z.enum(["cream-blush", "cream-sage", "cream-lavender", "cream-butter"]).default("cream-blush"),
      productId: z.string().optional(),
      platform: PlatformProfileSchema.default("tiktok-9x16"),
    },
    async (args) => jsonText(await generateEditorialSpotlightSlideAsset(store, args)),
  );

  server.tool(
    "settings_update",
    "Update local viraliz settings (AI provider, model, default platform, autoContrast, Unsplash key, default image source, Chrome CDP URL).",
    {
      aiProvider: AiProviderIdSchema.optional(),
      aiModel: z.string().nullable().optional(),
      localOpenAiUrl: z.string().optional(),
      localOpenAiModel: z.string().optional(),
      defaultPlatform: PlatformProfileSchema.optional(),
      autoContrast: z.boolean().optional(),
      unsplashAccessKey: z.string().nullable().optional(),
      imageProvider: z.enum(["auto", "pinterest", "unsplash", "ai"]).optional(),
      relayUrl: z.string().nullable().optional(),
      relaySecret: z.string().nullable().optional(),
      chromeCdpUrl: z.string().nullable().optional(),
    },
    async (patch) => jsonText(store.updateSettings(patch)),
  );

  // ---- Products ----

  server.tool("products_list", "List all saved products and their niches.", {}, async () =>
    jsonText(store.listProducts()),
  );

  server.tool(
    "products_get",
    "Get a single product with its full brand brief.",
    { id: z.string() },
    async ({ id }) => {
      const p = store.getProduct(id);
      if (!p) throw new Error(`Product not found: ${id}`);
      return jsonText(p);
    },
  );

  server.tool(
    "products_create",
    "Add a new product (app, SaaS, brand) to create slideshows for.",
    {
      name: z.string().min(1),
      url: z.string().url().optional(),
      niche: z.string().optional(),
      mentionMode: MentionModeSchema.optional(),
    },
    async (args) => jsonText(store.createProduct(args)),
  );

  server.tool(
    "products_build_brief",
    "Use the configured local AI CLI to analyze a product's landing page/context and populate its brand brief.",
    {
      id: z.string(),
      extraContext: z.string().optional(),
    },
    async ({ id, extraContext }) =>
      jsonText(await generateProductBrief(store, id, extraContext)),
  );

  server.tool(
    "products_onboard_url",
    "One-step product onboarding from an Apple App Store URL (apps.apple.com/.../id...), Google Play URL, or website: fetches official metadata, 600px icon, screenshots, builds BrandBrief, suggests the best niche from the 32-niche catalog, and optionally seeds live viral TikTok blueprints for that niche.",
    {
      url: z.string().url(),
      name: z.string().optional(),
      nicheId: z.string().optional(),
      mentionMode: MentionModeSchema.optional(),
      downloadAssets: z.boolean().default(true),
      maxScreenshots: z.number().int().min(0).max(6).default(3),
      skipAi: z.boolean().default(false),
      seedBlueprintsCount: z.number().int().min(0).max(15).default(0),
      deepExtractBlueprints: z.boolean().default(false),
      provider: AiProviderIdSchema.optional(),
    },
    async (args) => jsonText(await onboardProductFromUrl(store, args)),
  );

  server.tool(
    "niches_list",
    "List the 32 curated product niches (Health & body, Food & drink, Productivity, Finance, Beauty, Learning, Tech) enriched with local blueprint counts and cover previews.",
    {
      query: z.string().optional(),
      category: z.string().optional(),
      previewLimit: z.number().int().min(0).max(12).default(6),
    },
    async (args) => jsonText(listNichesWithBlueprintCounts(store, args)),
  );

  server.tool(
    "niches_seed_blueprints",
    "Live-populate a niche with viral TikTok Photo Mode blueprints (cover thumbnails + metadata, or full slide+audio deep extraction) directly into local SQLite.",
    {
      nicheId: z.string(),
      count: z.number().int().min(1).max(15).default(6),
      deepExtract: z.boolean().default(false),
      customQueries: z.array(z.string()).optional(),
      provider: AiProviderIdSchema.optional(),
    },
    async (args) => jsonText(await seedNicheBlueprints(store, args)),
  );

  server.tool(
    "products_delete",
    "Delete a product by ID.",
    { id: z.string() },
    async ({ id }) => jsonText({ deleted: store.deleteProduct(id) }),
  );

  // ---- Library ----

  server.tool(
    "library_list",
    "List saved image assets in the local library.",
    {
      folder: z.string().optional(),
      productId: z.string().optional(),
    },
    async (filter) => jsonText(store.listAssets(filter)),
  );

  server.tool(
    "library_add",
    "Import a local image file (jpg, png, webp, gif) into the library.",
    {
      sourcePath: z.string(),
      folder: z.string().optional(),
      alt: z.string().optional(),
      tags: z.array(z.string()).optional(),
      productId: z.string().optional(),
    },
    async ({ sourcePath, ...opts }) =>
      jsonText(store.addAssetFromFile(sourcePath, opts)),
  );

  server.tool(
    "library_delete",
    "Delete an image asset from the library.",
    { id: z.string() },
    async ({ id }) => jsonText({ deleted: store.deleteAsset(id) }),
  );

  // ---- Blueprints ----

  server.tool(
    "blueprints_list",
    "Search and list reusable viral slideshow blueprints (supports full-text search via query and niche filter).",
    {
      niche: z.string().optional(),
      query: z.string().optional(),
      limit: z.number().int().min(1).max(100).optional(),
    },
    async (filter) => jsonText(store.listBlueprints(filter)),
  );

  server.tool(
    "blueprints_get",
    "Get a blueprint's full slide-by-slide layout, visual aesthetic, and text coordinates.",
    { id: z.string() },
    async ({ id }) => {
      const bp = store.getBlueprint(id);
      if (!bp) throw new Error(`Blueprint not found: ${id}`);
      return jsonText(bp);
    },
  );

  server.tool(
    "blueprints_save",
    "Save a reusable slideshow blueprint into the local FTS5-indexed registry.",
    {
      name: z.string().min(1),
      niche: z.string().default("general"),
      platform: PlatformProfileSchema.default("tiktok-9x16"),
      sourceUrl: z.string().nullable().default(null),
      sourceHandle: z.string().nullable().default(null),
      views: z.number().int().nonnegative().nullable().default(null),
      followers: z.number().int().nonnegative().nullable().default(null),
      hookPattern: z.string().default(""),
      look: z
        .object({
          description: z.string().default(""),
          paletteWords: z.string().default(""),
          lighting: z.string().default(""),
        })
        .default({}),
      slides: z.array(BlueprintSlideSchema).min(1),
      tags: z.array(z.string()).default([]),
      favourite: z.boolean().default(false),
    },
    async (args) => jsonText(store.saveBlueprint(args)),
  );

  server.tool(
    "blueprints_delete",
    "Delete a blueprint by ID.",
    { id: z.string() },
    async ({ id }) => jsonText({ deleted: store.deleteBlueprint(id) }),
  );

  // ---- Slideshows ----

  server.tool(
    "slideshows_list",
    "List slideshows (draft, rendered, scheduled, posted).",
    {
      productId: z.string().optional(),
    },
    async (filter) => jsonText(store.listSlideshows(filter)),
  );

  server.tool(
    "slideshows_get",
    "Get a slideshow with all slides, rendered file paths, and an up-to-date anti-slop lint report.",
    { id: z.string() },
    async ({ id }) => {
      const shw = store.getSlideshow(id);
      if (!shw) throw new Error(`Slideshow not found: ${id}`);
      return jsonText({ slideshow: shw, lint: lintSlideshowCopy(shw) });
    },
  );

  server.tool(
    "slideshows_create",
    "Create a new draft slideshow from slides you authored. Returns the created slideshow and its anti-slop lint report.",
    {
      title: z.string().min(1).max(90),
      caption: z.string().max(2200).optional(),
      hashtags: z.array(z.string()).optional(),
      productId: z.string().nullable().optional(),
      blueprintId: z.string().nullable().optional(),
      platform: PlatformProfileSchema.optional(),
      slides: z.array(SlideSchema).min(1).max(35),
    },
    async (args) => {
      const slideshow = store.createSlideshow(args);
      return jsonText({ slideshow, lint: lintSlideshowCopy(slideshow) });
    },
  );

  server.tool(
    "slideshows_update",
    "Update an existing slideshow's title, caption, hashtags, platform, or slides.",
    {
      id: z.string(),
      title: z.string().max(90).optional(),
      caption: z.string().max(2200).optional(),
      hashtags: z.array(z.string()).optional(),
      platform: PlatformProfileSchema.optional(),
      slides: z.array(SlideSchema).min(1).max(35).optional(),
    },
    async ({ id, ...patch }) => {
      const updated = store.updateSlideshow(id, patch);
      if (!updated) throw new Error(`Slideshow not found: ${id}`);
      return jsonText({ slideshow: updated, lint: lintSlideshowCopy(updated) });
    },
  );

  server.tool(
    "slideshows_generate",
    "Use the configured local AI CLI (Claude/Codex/Gemini/Ollama) to generate a complete draft slideshow for a topic, optionally grounded in a product, blueprint, and live-scraped winning TikTok hooks.",
    {
      topic: z.string().min(3),
      productId: z.string().optional(),
      blueprintId: z.string().optional(),
      slideCount: z.number().int().min(2).max(20).optional(),
      language: z.string().optional(),
      platform: PlatformProfileSchema.optional(),
      useWinningHooks: z.boolean().optional(),
    },
    async (args) => jsonText(await generateSlideshowDraft(store, args)),
  );

  server.tool(
    "slideshows_remake",
    "Remake a saved Blueprint in either 'close-copy' mode (same topic & progression, fresh copy) or 'blueprint' mode (same skeleton & layout, brand-new topic for your product).",
    {
      blueprintId: z.string(),
      mode: z.enum(["close-copy", "blueprint"]).default("blueprint"),
      topic: z.string().optional(),
      productId: z.string().optional(),
      useWinningHooks: z.boolean().optional(),
      language: z.string().optional(),
      provider: AiProviderIdSchema.optional(),
    },
    async (args) => jsonText(await remakeFromBlueprint(store, args)),
  );

  server.tool(
    "slideshows_generate_batch",
    "Generate a weekly batch of 2-10 distinct, non-overlapping slideshow drafts in one AI pass (optionally grounded in live winning niche hooks).",
    {
      count: z.number().int().min(2).max(10).default(5),
      topic: z.string().min(3),
      productId: z.string().optional(),
      blueprintId: z.string().optional(),
      slideCount: z.number().int().min(2).max(15).optional(),
      useWinningHooks: z.boolean().optional(),
      language: z.string().optional(),
      platform: PlatformProfileSchema.optional(),
      provider: AiProviderIdSchema.optional(),
    },
    async (args) => jsonText(await generateBatchSlideshows(store, args)),
  );

  server.tool(
    "slideshows_review",
    "Whole-deck 'lastLook' Vision QA: renders all slides together and inspects aesthetic cohesion, readability, safe zones, and flags the weakest slide.",
    {
      id: z.string(),
      provider: AiProviderIdSchema.optional(),
    },
    async ({ id, provider }) => jsonText(await reviewRenderedDeck(store, id, { provider })),
  );

  server.tool(
    "slideshows_optimize_placement",
    "Measure background photo luminance & visual clutter on a 24x40 pixel grid, enforce TikTok/Instagram safe zones (vertical + right rail), generate dynamic edge gradients for contain-fit photos, and shift low-contrast/busy text blocks into calmer bands.",
    {
      id: z.string(),
      autoExposure: z.boolean().optional(),
    },
    async ({ id, autoExposure }) =>
      jsonText(await optimizeSlideshowPlacement(store, id, { autoExposure })),
  );

  server.tool(
    "slideshows_plan_collage",
    "Decompose a flat-lay / cut-out collage slide into individual visual pieces (overlays[]) + captions and optionally fetch pieces from Pinterest.",
    {
      topic: z.string().min(3),
      itemCount: z.number().int().min(2).max(8).default(5),
      aesthetic: z.string().optional(),
      referenceImagePath: z.string().optional(),
      fetchPieces: z.boolean().default(true),
      provider: AiProviderIdSchema.optional(),
    },
    async (args) => jsonText(await buildCollageSlide(store, args)),
  );

  server.tool(
    "slideshows_render",
    "Render all slides of a slideshow to full-resolution JPEGs on disk via headless Playwright (bundled TikTok Sans/Display/Text fonts render offline).",
    {
      id: z.string(),
      quality: z.number().int().min(50).max(100).optional(),
      loadWebFonts: z.boolean().optional(),
      showSafeZones: z.boolean().optional(),
    },
    async ({ id, quality, loadWebFonts, showSafeZones }) => {
      const res = await renderSlideshowToDisk(store, id, {
        quality,
        loadWebFonts,
        showSafeZones,
      });
      return jsonText({
        id: res.slideshow.id,
        status: res.slideshow.status,
        outputDir: res.outputDir,
        files: res.files,
      });
    },
  );

  server.tool(
    "slideshows_preview",
    "Render lightweight JPEG thumbnails of a slideshow and return them inline as images so you can visually inspect layout, typography, and readability.",
    {
      id: z.string(),
      slideIndices: z.array(z.number().int().nonnegative()).optional(),
      showSafeZones: z.boolean().optional(),
    },
    async ({ id, slideIndices, showSafeZones }) => {
      const shw = store.getSlideshow(id);
      if (!shw) throw new Error(`Slideshow not found: ${id}`);
      const selected = slideIndices?.length
        ? slideIndices
            .map((idx) => ({ idx, slide: shw.slides[idx] }))
            .filter((x) => Boolean(x.slide))
        : shw.slides.map((slide, idx) => ({ idx, slide }));

      const buffers = await renderSlidesToBuffers(
        selected.map((s) => s.slide),
        {
          platform: shw.platform,
          store,
          autoContrast: store.getSettings().autoContrast,
          scale: 0.4,
          quality: 80,
          showSafeZones,
        },
      );

      const content: Array<
        | { type: "text"; text: string }
        | { type: "image"; data: string; mimeType: string }
      > = [
        {
          type: "text",
          text: `Rendered ${buffers.length} preview slide(s) for "${shw.title}" (${shw.platform}).`,
        },
      ];

      buffers.forEach((buf, i) => {
        content.push({
          type: "text",
          text: `Slide ${selected[i].idx + 1}`,
        });
        content.push({
          type: "image",
          data: buf.toString("base64"),
          mimeType: "image/jpeg",
        });
      });

      return { content };
    },
  );

  server.tool(
    "slideshows_export_video",
    "Export a slideshow as an H.264 MP4 video using FFmpeg (supports format='micro-loop' for 6-10s Ken Burns clips, beatSync=true, and soundId from the Sound Library).",
    {
      id: z.string(),
      format: z.enum(["standard", "micro-loop"]).optional(),
      secondsPerSlide: z.number().min(0.8).max(10).optional(),
      fadeSeconds: z.number().min(0).max(2).optional(),
      motion: z.enum(["none", "subtle-zoom"]).default("none"),
      backgroundVideoPath: z.string().optional(),
      beatSync: z.boolean().optional(),
      safeZoneSec: z.number().min(0.8).max(5).optional(),
      snapMaxDeltaSec: z.number().min(0.1).max(3).optional(),
      targetTotalSec: z.number().min(3).max(120).optional(),
      slideDurationsSec: z.array(z.number().min(0.8).max(15)).optional(),
      soundId: z.string().optional(),
      audioPath: z.string().optional(),
      mute: z.boolean().optional(),
      outputPath: z.string().optional(),
    },
    async ({ id, ...opts }) => jsonText(await exportSlideshowVideo(store, id, opts)),
  );

  server.tool(
    "slideshows_generate_micro_loop",
    "Generate a 1-3 slide 'text-does-all-the-work' viral micro-loop (6-10s format, never shows app UI) using a Persona, Voice Profile (genz-casual / emotion-arc / observant-human / coach-direct), and proven Viral Hook Formula.",
    {
      topic: z.string().min(3),
      slideCount: z.number().int().min(1).max(3).default(1),
      productId: z.string().optional(),
      personaId: z.string().optional(),
      soundId: z.string().optional(),
      voiceProfile: VoiceProfileSchema.optional(),
      hookFormulaId: z.string().optional(),
      language: z.string().optional(),
      platform: PlatformProfileSchema.optional(),
      provider: AiProviderIdSchema.optional(),
    },
    async (args) => jsonText(await generateMicroLoopDraft(store, args)),
  );

  server.tool(
    "hooks_list",
    "List the 7 battle-tested consumer-app viral hook formulas (category-mashup, status-swap, shared-moment, feeling-reframe, cancelled-plans, micro-betrayal, ache-to-payoff).",
    {},
    async () => jsonText(VIRAL_HOOK_FORMULAS),
  );

  server.tool(
    "personas_list",
    "List creator voice personas (voiceProfile, visualVibe, textStyle, defaultWidthPct, captionTemplate, bioTemplate) linked to products or connected accounts.",
    {
      productId: z.string().optional(),
      accountId: z.string().optional(),
      niche: z.string().optional(),
    },
    async (filter) => jsonText(store.listPersonas(filter)),
  );

  server.tool(
    "personas_create",
    "Create a creator voice persona for consistent multi-channel content style and recurring caption/bio templates.",
    {
      name: z.string().min(1),
      productId: z.string().optional(),
      accountId: z.string().optional(),
      niche: z.string().optional(),
      voiceProfile: VoiceProfileSchema.default("genz-casual"),
      mentionMode: MentionModeSchema.default("subtle"),
      textStyle: TextStyleSchema.default("tiktok-warm"),
      defaultWidthPct: z.number().min(45).max(84).default(64),
      captionTemplate: z.string().optional(),
      bioTemplate: z.string().optional(),
      visualVibe: z.string().optional(),
    },
    async (args) => jsonText(store.createPersona(args)),
  );

  server.tool(
    "sounds_list",
    "List saved trending TikTok sounds in the local Sound Library (MP3 path, canonical tiktok.com/music URL, BPM, niche, views).",
    {
      niche: z.string().optional(),
      query: z.string().optional(),
    },
    async (filter) => jsonText(store.listSounds(filter)),
  );

  server.tool(
    "sounds_add_tiktok",
    "Extract audio + detect BPM via FFmpeg + save a trending TikTok sound into the reusable Sound Library.",
    {
      url: z.string().url(),
      niche: z.string().optional(),
      tags: z.array(z.string()).optional(),
      notes: z.string().optional(),
      sourceViews: z.number().int().nonnegative().optional(),
    },
    async (args) => jsonText(await saveTikTokSoundToLibrary(store, args)),
  );

  server.tool(
    "slideshows_polish",
    "One-command finishing pipeline: lint copy + TikTok telemetry signals -> safe-zone & pixel-luma layout optimization -> full-res offline TikTok-font render -> optional Vision QA review -> beat-synced MP4 -> publish-pack with push-to-android.sh.",
    {
      id: z.string(),
      runVisionReview: z.boolean().optional(),
      autoExposure: z.boolean().optional(),
      skipOptimizeLayout: z.boolean().optional(),
      beatSync: z.boolean().optional(),
      includeVideo: z.boolean().optional(),
      includePublishPack: z.boolean().optional(),
      offline: z.boolean().optional(),
      showSafeZones: z.boolean().optional(),
      provider: AiProviderIdSchema.optional(),
    },
    async ({ id, ...opts }) => jsonText(await polishSlideshow(store, id, opts)),
  );

  server.tool(
    "slideshows_delete",
    "Delete a slideshow and its rendered files.",
    { id: z.string() },
    async ({ id }) => jsonText({ deleted: store.deleteSlideshow(id) }),
  );

  // ---- Phase 2: Visual Sourcing & Auto-Fill ----

  server.tool(
    "images_search",
    "Search Pinterest (zero-key) or Unsplash for background photos matching a visual query.",
    {
      query: z.string().min(2),
      source: z.enum(["pinterest", "unsplash"]).default("pinterest"),
      limit: z.number().int().min(1).max(30).default(12),
      portraitOnly: z.boolean().default(true),
    },
    async ({ query, source, limit, portraitOnly }) => {
      const results =
        source === "unsplash"
          ? await searchUnsplash(query, { limit, store })
          : await searchPinterest(query, { limit, store, portraitOnly });
      return jsonText(results);
    },
  );

  server.tool(
    "images_download",
    "Download an image URL into the local library and return its asset ID.",
    {
      imageUrl: z.string().url(),
      folder: z.string().optional(),
      alt: z.string().optional(),
      productId: z.string().optional(),
    },
    async ({ imageUrl, folder, alt, productId }) =>
      jsonText(
        await downloadImageToLibrary(store, imageUrl, {
          folder,
          alt,
          productId,
        }),
      ),
  );

  server.tool(
    "images_generate",
    "Generate or redraw an image into the local library using OpenAI Images API, Gemini Imagen, or Codex CLI imagegen. Supports modes: scene, subtle (reference redraw), varied (same aura new scene), or text-card (recipe/notes card).",
    {
      subject: z.string().min(3),
      aesthetic: z.string().optional(),
      platform: PlatformProfileSchema.optional(),
      backend: z.enum(["auto", "openai-api", "gemini-api", "codex-cli"]).default("auto"),
      mode: z.enum(["scene", "subtle", "varied", "text-card"]).default("scene"),
      referenceImagePath: z.string().optional(),
      cardStyle: z.enum(["iphone-notes", "recipe-card", "paper-journal", "minimal-poster"]).optional(),
      bodyLines: z.array(z.string()).optional(),
      folder: z.string().optional(),
      productId: z.string().optional(),
    },
    async (args) => jsonText(await generateSlideImageToLibrary(store, args)),
  );

  server.tool(
    "slideshows_fill_images",
    "Automatically find or generate background photos for every photo slide in a slideshow and link them to the deck. Uses Vision AI by default (visionPick=true) to reject watermarks and illustrations.",
    {
      id: z.string(),
      source: z.enum(["auto", "pinterest", "unsplash", "ai"]).optional(),
      aiBackend: z.enum(["auto", "openai-api", "gemini-api", "codex-cli"]).optional(),
      provider: AiProviderIdSchema.optional(),
      visionPick: z.boolean().optional(),
      force: z.boolean().optional(),
    },
    async ({ id, ...opts }) => jsonText(await fillSlideshowImages(store, id, opts)),
  );

  // ---- Phase 2: Blueprint Extraction ----

  server.tool(
    "blueprints_extract_tiktok",
    "Scrape a TikTok photo slideshow URL via Playwright, download its slides AND background audio (saving the canonical tiktok.com/music/... sound page URL), analyze layout/typography/hook with Vision AI, and save as a reusable blueprint.",
    {
      url: z.string().url(),
      name: z.string().optional(),
      niche: z.string().optional(),
      provider: AiProviderIdSchema.optional(),
      model: z.string().optional(),
    },
    async ({ url, ...opts }) =>
      jsonText(await extractBlueprintFromTikTokUrl(store, url, opts)),
  );

  server.tool(
    "tiktok_extract_audio",
    "Extract the audio MP3 and canonical TikTok Sound Page URL (https://www.tiktok.com/music/...) from any TikTok video or photo slideshow link.",
    {
      url: z.string().url(),
      attachToSlideshowId: z.string().optional(),
    },
    async ({ url, attachToSlideshowId }) => {
      const res = await extractTikTokAudio(store, url);
      if (attachToSlideshowId) {
        store.updateSlideshow(attachToSlideshowId, { music: res.music });
      }
      return jsonText(res);
    },
  );

  server.tool(
    "blueprints_extract_images",
    "Analyze local slide image files with Vision AI and save a reusable layout/hook blueprint into the FTS5 registry.",
    {
      imagePaths: z.array(z.string()).min(1).max(12),
      name: z.string().optional(),
      niche: z.string().optional(),
      platform: PlatformProfileSchema.optional(),
      provider: AiProviderIdSchema.optional(),
      model: z.string().optional(),
    },
    async ({ imagePaths, ...opts }) =>
      jsonText(await extractBlueprintFromImages(store, imagePaths, opts)),
  );

  // ---- Phase 2+: Auth (QR / Chrome Remote-Debugging CDP), TikTok Niche Research & Explore/Learn ----

  server.tool(
    "auth_status",
    "Check TikTok and Pinterest research authentication status across local persistent profiles (QR / imported cookies) and optional Chrome / Chrome Beta remote-debugging CDP.",
    {
      cdpUrl: z.string().optional(),
    },
    async ({ cdpUrl }) => jsonText(await checkAuthStatus(store, { cdpUrl })),
  );

  server.tool(
    "auth_import_cdp",
    "Import TikTok or Pinterest session cookies from an open Chrome / Chrome Beta remote-debugging window (e.g. http://127.0.0.1:9222) into viraliz's isolated profile — no QR code needed.",
    {
      service: z.enum(["tiktok", "pinterest"]),
      cdpUrl: z.string().optional(),
    },
    async ({ service, cdpUrl }) =>
      jsonText(await importAuthFromCdp(store, service, { cdpUrl })),
  );

  server.tool(
    "auth_qr_signin",
    "Open a visible local browser window to sign in to TikTok via QR code (or Pinterest login) and persist session cookies locally.",
    {
      service: z.enum(["tiktok", "pinterest"]).default("tiktok"),
      timeoutMs: z.number().int().min(15000).max(300000).default(180000),
    },
    async ({ service, timeoutMs }) =>
      jsonText(await interactiveSignIn(store, service, timeoutMs)),
  );

  server.tool(
    "research_find",
    "Search TikTok for viral photo slideshows (or videos) in a niche, with virality/freshness ranking, Chrome CDP or persistent session support, and automatic hashtag fallback.",
    {
      query: z.string().min(2),
      limit: z.number().int().min(1).max(30).default(12),
      photoOnly: z.boolean().default(true),
      sortBy: z.enum(["views", "virality", "recent"]).default("views"),
      maxAgeDays: z.number().int().min(1).max(365).optional(),
      scrollPages: z.number().int().min(1).max(5).default(2),
    },
    async ({ query, limit, photoOnly, sortBy, maxAgeDays, scrollPages }) =>
      jsonText(
        await searchTikTokNiche(store, query, {
          limit,
          photoOnly,
          sortBy,
          maxAgeDays,
          scrollPages,
        }),
      ),
  );

  server.tool(
    "research_learn_niche",
    "Explore current viral TikTok slideshows in a niche, transcribe & study Slide 1 covers with Vision AI, auto-save trending sounds (with BPM) into the Sound Library, and synthesize reusable hook/visual patterns + actionable angles.",
    {
      query: z.string().min(2),
      productId: z.string().optional(),
      niche: z.string().optional(),
      limit: z.number().int().min(2).max(8).default(5),
      sortBy: z.enum(["views", "virality", "recent"]).default("virality"),
      maxAgeDays: z.number().int().min(1).max(365).optional(),
      scrollPages: z.number().int().min(1).max(5).default(2),
      photoOnly: z.boolean().default(true),
      saveSounds: z.boolean().default(true),
      provider: AiProviderIdSchema.optional(),
    },
    async (args) => jsonText(await exploreAndLearnNiche(store, args)),
  );

  server.tool(
    "research_ingest_payload",
    "Chrome DevTools MCP bridge: ingest raw TikTok JSON captured from the user's live Chrome / Chrome Beta session (e.g. via chrome-devtools get_network_request on /api/search/, /api/post/item_list, /api/item/detail, or __UNIVERSAL_DATA_FOR_REHYDRATION__), rank by views/virality/recency, and optionally save Blueprints and trending Sounds into SQLite.",
    {
      payloadJson: z.string().min(2),
      niche: z.string().default("general"),
      limit: z.number().int().min(1).max(30).default(10),
      photoOnly: z.boolean().default(true),
      sortBy: z.enum(["views", "virality", "recent"]).default("virality"),
      maxAgeDays: z.number().int().min(1).max(365).optional(),
      saveBlueprints: z.boolean().default(true),
      downloadCovers: z.boolean().default(true),
      saveSounds: z.boolean().default(false),
    },
    async ({ payloadJson, ...opts }) =>
      jsonText(await ingestTikTokResearchPayload(store, { payload: payloadJson, ...opts })),
  );

  server.tool(
    "research_winning_hooks",
    "Scrape top-viewed TikTok slideshows in a niche and transcribe their exact Slide 1 on-screen hooks via Vision AI (cached 24h).",
    {
      query: z.string().min(2),
      limit: z.number().int().min(1).max(6).default(4),
      forceRefresh: z.boolean().default(false),
      provider: AiProviderIdSchema.optional(),
    },
    async ({ query, limit, forceRefresh, provider }) =>
      jsonText(await gatherWinningHooks(store, query, { limit, forceRefresh, provider })),
  );

  server.tool(
    "research_account",
    "Inspect a TikTok creator account's Popular tab, top-viewed slideshows, follower count, and recurring hashtags.",
    {
      handle: z.string().min(1),
      limit: z.number().int().min(1).max(30).default(12),
      photoOnly: z.boolean().default(false),
    },
    async ({ handle, limit, photoOnly }) =>
      jsonText(await scrapeTikTokAccount(store, handle, { limit, photoOnly })),
  );

  server.tool(
    "research_comments",
    "Fetch top comments from a TikTok photo slideshow or video URL (works best after signing in via viraliz auth tiktok).",
    {
      url: z.string().url(),
      limit: z.number().int().min(5).max(100).default(40),
    },
    async ({ url, limit }) =>
      jsonText(await scrapeTikTokComments(store, url, { limit })),
  );

  server.tool(
    "research_mine_ideas",
    "Mine a TikTok post's comments with AI to uncover recurring viewer questions, unmet Part 2 demand, and crisp anti-slop hooks.",
    {
      url: z.string().url(),
      topic: z.string().optional(),
      productId: z.string().optional(),
      language: z.string().optional(),
      provider: AiProviderIdSchema.optional(),
      limit: z.number().int().min(5).max(100).optional(),
    },
    async (args) => jsonText(await mineTikTokComments(store, args)),
  );

  server.tool(
    "media_lookup",
    "Free zero-API-key lookup for real App Store app icons (600x600), Open Library book covers, or iTunes movie/album/podcast artwork. Optionally downloads the top match straight to library.",
    {
      query: z.string().min(1),
      kind: z.enum(["app", "book", "movie", "album", "podcast"]).default("app"),
      author: z.string().optional(),
      country: z.string().optional(),
      limit: z.number().int().min(1).max(15).default(6),
      downloadFirst: z.boolean().default(false),
      productId: z.string().optional(),
    },
    async ({ query, kind, author, country, limit, downloadFirst, productId }) => {
      const items = await lookupMediaArtwork(query, kind, { author, country, limit });
      let downloaded = null;
      if (downloadFirst && items[0]) {
        downloaded = await downloadMediaArtworkToLibrary(store, items[0], { productId });
      }
      return jsonText({ items, downloaded });
    },
  );

  // ---- Phase 3: Accounts, Publishing, Scheduling & Calendar ----

  server.tool(
    "accounts_list",
    "List connected publishing accounts (TikTok, Instagram, YouTube).",
    {},
    async () => jsonText(store.listAccounts()),
  );

  server.tool(
    "account_connect_instagram",
    "Save an Instagram Business/Creator Graph API account and access token locally.",
    {
      igUserId: z.string().min(1),
      accessToken: z.string().min(1),
      username: z.string().optional(),
      displayName: z.string().optional(),
    },
    async (args) => jsonText(connectInstagramAccount(store, args)),
  );

  server.tool(
    "account_connect_youtube",
    "Save a YouTube channel and Google OAuth access/refresh tokens locally for YouTube Shorts uploads.",
    {
      channelId: z.string().min(1),
      accessToken: z.string().min(1),
      refreshToken: z.string().optional(),
      username: z.string().optional(),
      displayName: z.string().optional(),
    },
    async (args) => jsonText(connectYouTubeAccount(store, args)),
  );

  server.tool(
    "calendar",
    "Return the posting calendar grouped by date with scheduled/posted slideshows and their TikTok sound page links.",
    {},
    async () => jsonText(store.getCalendar()),
  );

  server.tool(
    "publish_pack",
    "Export a mobile-ready publish pack folder (all JPEGs, MP4, CAPTION.txt, SOUND_LINK.txt with tiktok.com/music/... link, and MP3).",
    {
      slideshowId: z.string(),
      includeVideo: z.boolean().default(true),
    },
    async ({ slideshowId, includeVideo }) =>
      jsonText(await exportPublishPack(store, slideshowId, { includeVideo })),
  );

  server.tool(
    "publish_tiktok_api",
    "Publish a slideshow immediately via official TikTok Content Posting API v2 (photos via Cloudflare R2 relay PULL_FROM_URL, or video via FILE_UPLOAD). Ask user confirmation first.",
    {
      slideshowId: z.string(),
      accountId: z.string(),
      mediaFormat: z.enum(["photos", "video"]).default("photos"),
      postMode: PublishModeSchema.default("draft"),
      privacyLevel: PrivacyLevelSchema.default("PUBLIC_TO_EVERYONE"),
      autoAddMusic: z.boolean().default(false),
    },
    async ({ slideshowId, accountId, mediaFormat, postMode, privacyLevel, autoAddMusic }) => {
      if (mediaFormat === "video") {
        return jsonText(
          await publishVideoViaTikTokApi(store, slideshowId, {
            accountId,
            postMode,
            privacyLevel,
          }),
        );
      }
      return jsonText(
        await publishPhotoSlideshowViaTikTokApi(store, slideshowId, {
          accountId,
          postMode,
          privacyLevel,
          autoAddMusic,
        }),
      );
    },
  );

  server.tool(
    "publish_tiktok_studio",
    "Zero-audit TikTok Studio Web uploader via Playwright persistent login. Uploads video/photos and fills caption as draft, review window, or post. Ask user confirmation first.",
    {
      slideshowId: z.string(),
      mediaFormat: z.enum(["video", "photos"]).default("video"),
      mode: z.enum(["draft", "review", "post"]).default("draft"),
      headless: z.boolean().default(false),
    },
    async ({ slideshowId, mediaFormat, mode, headless }) =>
      jsonText(
        await publishViaTikTokStudio(store, slideshowId, {
          mediaFormat,
          mode,
          headless,
        }),
      ),
  );

  server.tool(
    "publish_android_draft",
    "Zero-audit Android/ADB handoff: pushes ordered rendered slides to a connected Android phone and opens them directly in TikTok Photo Mode Editor via SystemShareActivity (ACTION_SEND_MULTIPLE). Pass dryRun=true to inspect the plan without a device.",
    {
      slideshowId: z.string(),
      device: z.string().optional(),
      variant: z.enum(["main", "lite"]).default("main"),
      openSound: z.boolean().default(false),
      dryRun: z.boolean().default(false),
    },
    async ({ slideshowId, device, variant, openSound, dryRun }) =>
      jsonText(
        await handoffSlideshowToAndroid(store, slideshowId, {
          device,
          variant,
          openSound,
          dryRun,
        }),
      ),
  );

  server.tool(
    "publish_instagram",
    "Publish a slideshow to Instagram as a native 4:5 Carousel (2-10 slides) or Reels video via Instagram Graph API (uses Cloudflare R2 relay). Ask user confirmation first.",
    {
      slideshowId: z.string(),
      accountId: z.string(),
      format: z.enum(["carousel", "reels"]).default("carousel"),
      reRenderAs4x5: z.boolean().default(true),
    },
    async ({ slideshowId, accountId, format, reRenderAs4x5 }) =>
      jsonText(
        await publishToInstagram(store, slideshowId, {
          accountId,
          format,
          reRenderAs4x5,
        }),
      ),
  );

  server.tool(
    "publish_youtube_shorts",
    "Upload a slideshow MP4 directly to YouTube Shorts via Data API v3 (supports native YouTube offline scheduling via publishAtIso). Ask user confirmation first.",
    {
      slideshowId: z.string(),
      accountId: z.string(),
      privacy: z.enum(["public", "unlisted", "private"]).default("public"),
      publishAtIso: z.string().optional(),
      categoryId: z.string().optional(),
    },
    async ({ slideshowId, accountId, privacy, publishAtIso, categoryId }) =>
      jsonText(
        await publishToYouTubeShorts(store, slideshowId, {
          accountId,
          privacy,
          publishAtIso,
          categoryId,
        }),
      ),
  );

  server.tool(
    "schedule_create",
    "Schedule a slideshow for a future ISO timestamp (uses self-hosted Cloudflare Relay for offline TikTok API jobs, or local SQLite queue for tiktok-studio / publish-pack).",
    {
      slideshowId: z.string(),
      scheduledAtIso: z.string(),
      target: PublishTargetSchema.default("tiktok-api"),
      accountId: z.string().optional(),
      postMode: PublishModeSchema.default("draft"),
      privacyLevel: PrivacyLevelSchema.default("PUBLIC_TO_EVERYONE"),
      mediaFormat: z.enum(["photos", "video"]).default("photos"),
    },
    async ({ slideshowId, scheduledAtIso, target, accountId, postMode, privacyLevel, mediaFormat }) => {
      const scheduledAt = Date.parse(scheduledAtIso);
      if (Number.isNaN(scheduledAt)) {
        throw new Error(`Invalid ISO date: ${scheduledAtIso}`);
      }
      if (target === "tiktok-api" && accountId && store.getSettings().relayUrl) {
        return jsonText(
          await scheduleViaCloudflareRelay(store, slideshowId, {
            accountId,
            scheduledAt,
            postMode,
            privacyLevel,
            mediaFormat,
          }),
        );
      }
      return jsonText(
        store.createScheduledJob({
          slideshowId,
          accountId: accountId ?? null,
          target,
          postMode,
          privacyLevel,
          mediaFormat,
          scheduledAt,
        }),
      );
    },
  );

  server.tool(
    "schedule_cancel",
    "Cancel a scheduled publishing job (also removes remote Cloudflare Relay job if present).",
    { jobId: z.string() },
    async ({ jobId }) => jsonText(await cancelScheduledJob(store, jobId)),
  );

  server.tool(
    "scheduler_tick",
    "Sync remote Cloudflare Relay job statuses and execute any due local scheduled jobs right now.",
    {},
    async () => jsonText(await runSchedulerTick(store)),
  );

  return server;
}
