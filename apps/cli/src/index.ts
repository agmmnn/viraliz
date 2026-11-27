#!/usr/bin/env bun
import { readFileSync } from "node:fs";
import {
  buildCollageSlide,
  detectLocalProviders,
  type EditorialTheme,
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
  type ImageFillSource,
  type ImageGenBackend,
  type ImageGenMode,
  ingestTikTokResearchPayload,
  type IosFolderTheme,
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
  type AiProviderId,
  getNicheById,
  type PlatformProfile,
  type PrivacyLevel,
  type PublishMode,
  type PublishTarget,
  SlideSchema,
  Store,
  type TextStyle,
  type VoiceProfile,
} from "@viraliz/core";
import { startHttpMcp, startStdioMcp } from "@viraliz/mcp";
import { startViralizServer } from "@viraliz/server";
import {
  CONSUMER_APP_PLAYBOOKS,
  lintSlideshowCopy,
  type RemakeMode,
  VIRAL_HOOK_FORMULAS,
  WRITING_GUIDE,
} from "@viraliz/prompts";
import {
  cancelScheduledJob,
  claimTikTokAccountFromRelay,
  connectInstagramAccount,
  connectYouTubeAccount,
  exportPublishPack,
  handoffSlideshowToAndroid,
  listAdbDevices,
  publishPhotoSlideshowViaTikTokApi,
  publishToInstagram,
  publishToYouTubeShorts,
  publishViaTikTokStudio,
  publishVideoViaTikTokApi,
  runSchedulerTick,
  scheduleViaCloudflareRelay,
  startSchedulerDaemon,
  type YouTubePrivacy,
} from "@viraliz/publishers";
import {
  analyzeAudioBeats,
  closeBrowser,
  exportSlideshowVideo,
  optimizeSlideshowPlacement,
  renderSlideshowToDisk,
} from "@viraliz/renderer";
import {
  type AuthService,
  checkAuthStatus,
  downloadMediaArtworkToLibrary,
  extractTikTokAudio,
  importAuthCookiesFile,
  importAuthFromCdp,
  interactiveSignIn,
  lookupMediaArtwork,
  type MediaLookupKind,
  scrapeTikTokAccount,
  scrapeTikTokComments,
  searchPinterest,
  searchTikTokNiche,
  searchUnsplash,
  type TikTokSortMode,
} from "@viraliz/scrapers";
import { Command } from "commander";
import { z } from "zod";

const program = new Command();

program
  .name("viraliz")
  .description(
    "Open-source viral photo slideshow engine (MCP + CLI + Headless Playwright & FFmpeg renderer)",
  )
  .version("0.1.0")
  .option("-d, --data-dir <dir>", "Custom data directory (default ~/.viraliz)");

function getStore(): Store {
  const opts = program.opts<{ dataDir?: string }>();
  return new Store(opts.dataDir);
}

program
  .command("status")
  .description("Show workspace status, detected local AI CLIs, and item counts")
  .action(async () => {
    const store = getStore();
    try {
      const settings = store.getSettings();
      const providers = await detectLocalProviders(settings.localOpenAiUrl);
      console.log(
        JSON.stringify(
          {
            dataDir: store.paths.root,
            settings,
            providers,
            counts: {
              products: store.listProducts().length,
              blueprints: store.listBlueprints({ limit: 1000 }).length,
              assets: store.listAssets().length,
              slideshows: store.listSlideshows().length,
            },
          },
          null,
          2,
        ),
      );
    } finally {
      store.close();
    }
  });

program
  .command("guide")
  .description("Print the anti-slop writing guide")
  .action(() => {
    console.log(WRITING_GUIDE);
  });

// ---- Settings ----
const settingsCmd = program.command("settings").description("View or update local settings");

settingsCmd
  .command("get")
  .description("Print current settings")
  .action(() => {
    const store = getStore();
    try {
      console.log(JSON.stringify(store.getSettings(), null, 2));
    } finally {
      store.close();
    }
  });

settingsCmd
  .command("set")
  .description("Update settings (AI provider, model, platform, image source, Unsplash key, Cloudflare Relay)")
  .option("--provider <id>", "claude-cli | codex-cli | gemini-cli | local-openai")
  .option("--model <name>", "Model name override (use 'default' to clear)")
  .option("--platform <profile>", "tiktok-9x16 | instagram-4x5 | square-1x1")
  .option("--image-provider <source>", "auto | pinterest | unsplash | ai")
  .option("--unsplash-key <key>", "Unsplash API access key")
  .option("--relay-url <url>", "Self-hosted Cloudflare Relay base URL")
  .option("--relay-secret <secret>", "Self-hosted Cloudflare Relay Bearer secret")
  .option("--chrome-cdp <url>", "Chrome / Chrome Beta remote-debugging URL ('auto' for DevToolsActivePort auto-connect, http://127.0.0.1:9222, or 'none' to clear)")
  .option("--local-url <url>", "OpenAI-compatible base URL")
  .option("--local-model <name>", "Model name for local OpenAI-compatible server")
  .action((opts) => {
    const store = getStore();
    try {
      const updated = store.updateSettings({
        ...(opts.provider ? { aiProvider: opts.provider as AiProviderId } : {}),
        ...(opts.model ? { aiModel: opts.model === "default" ? null : opts.model } : {}),
        ...(opts.platform ? { defaultPlatform: opts.platform as PlatformProfile } : {}),
        ...(opts.imageProvider ? { imageProvider: opts.imageProvider as ImageFillSource } : {}),
        ...(opts.unsplashKey ? { unsplashAccessKey: opts.unsplashKey } : {}),
        ...(opts.relayUrl ? { relayUrl: opts.relayUrl } : {}),
        ...(opts.relaySecret ? { relaySecret: opts.relaySecret } : {}),
        ...(opts.chromeCdp
          ? { chromeCdpUrl: opts.chromeCdp === "none" ? null : opts.chromeCdp }
          : {}),
        ...(opts.localUrl ? { localOpenAiUrl: opts.localUrl } : {}),
        ...(opts.localModel ? { localOpenAiModel: opts.localModel } : {}),
      });
      console.log(JSON.stringify(updated, null, 2));
    } finally {
      store.close();
    }
  });

// ---- Auth (QR Code, Chrome Remote-Debugging CDP & Persistent Browser Sessions) ----
const authCmd = program
  .command("auth")
  .description("Sign in to TikTok or Pinterest via QR code, Chrome/Chrome Beta remote-debugging CDP, or cookie import");

authCmd
  .command("status")
  .description("Check TikTok & Pinterest research login status (persistent profile and Chrome CDP)")
  .option("--cdp-url <url>", "Optional Chrome remote-debugging CDP URL to probe (e.g. http://127.0.0.1:9222)")
  .action(async (opts) => {
    const store = getStore();
    try {
      console.log(
        JSON.stringify(await checkAuthStatus(store, { cdpUrl: opts.cdpUrl }), null, 2),
      );
    } finally {
      store.close();
    }
  });

authCmd
  .command("tiktok")
  .description("Open TikTok QR login window and save session cookies locally")
  .action(async () => {
    const store = getStore();
    try {
      console.log(JSON.stringify(await interactiveSignIn(store, "tiktok"), null, 2));
    } finally {
      store.close();
    }
  });

authCmd
  .command("pinterest")
  .description("Open Pinterest login window and save session cookies locally")
  .action(async () => {
    const store = getStore();
    try {
      console.log(JSON.stringify(await interactiveSignIn(store, "pinterest"), null, 2));
    } finally {
      store.close();
    }
  });

authCmd
  .command("import-cdp <service>")
  .description("Import TikTok or Pinterest session cookies from an open Chrome / Chrome Beta remote-debugging window (no QR needed)")
  .option("--cdp-url <url>", "Chrome remote-debugging URL (default: settings.chromeCdpUrl or http://127.0.0.1:9222)")
  .action(async (service, opts) => {
    if (service !== "tiktok" && service !== "pinterest") {
      throw new Error(`Invalid service "${service}". Use "tiktok" or "pinterest".`);
    }
    const store = getStore();
    try {
      console.log(
        JSON.stringify(
          await importAuthFromCdp(store, service as AuthService, { cdpUrl: opts.cdpUrl }),
          null,
          2,
        ),
      );
    } finally {
      store.close();
    }
  });

authCmd
  .command("import-cookies <service> <filePath>")
  .description("Import TikTok or Pinterest cookies from a local JSON file into the isolated profile")
  .action(async (service, filePath) => {
    if (service !== "tiktok" && service !== "pinterest") {
      throw new Error(`Invalid service "${service}". Use "tiktok" or "pinterest".`);
    }
    const store = getStore();
    try {
      console.log(
        JSON.stringify(
          await importAuthCookiesFile(store, service as AuthService, filePath),
          null,
          2,
        ),
      );
    } finally {
      store.close();
    }
  });

// ---- Images ----
const imgCmd = program.command("image").description("Search or generate slide background images");

imgCmd
  .command("search <query>")
  .description("Search Pinterest or Unsplash for background photos")
  .option("--source <engine>", "pinterest | unsplash", "pinterest")
  .option("--limit <n>", "Max results", (v) => Number.parseInt(v, 10), 10)
  .action(async (query, opts) => {
    const store = getStore();
    try {
      const res =
        opts.source === "unsplash"
          ? await searchUnsplash(query, { limit: opts.limit, store })
          : await searchPinterest(query, { limit: opts.limit, store, portraitOnly: true });
      console.log(JSON.stringify(res, null, 2));
    } finally {
      store.close();
    }
  });

imgCmd
  .command("generate <subject>")
  .description("Generate or redraw a slide image into the local library (scene | subtle | varied | text-card)")
  .option("--aesthetic <desc>", "Visual look / lighting description")
  .option("--mode <mode>", "scene | subtle | varied | text-card", "scene")
  .option("--ref <imagePath>", "Reference image path for subtle/varied redraw")
  .option("--card-style <style>", "iphone-notes | recipe-card | paper-journal | minimal-poster")
  .option("--backend <name>", "auto | openai-api | gemini-api | codex-cli", "auto")
  .option("--platform <profile>", "tiktok-9x16 | instagram-4x5 | square-1x1")
  .action(async (subject, opts) => {
    const store = getStore();
    try {
      const res = await generateSlideImageToLibrary(store, {
        subject,
        aesthetic: opts.aesthetic,
        mode: opts.mode as ImageGenMode,
        referenceImagePath: opts.ref,
        cardStyle: opts.cardStyle,
        backend: opts.backend as ImageGenBackend,
        platform: opts.platform as PlatformProfile | undefined,
      });
      console.log(JSON.stringify(res, null, 2));
    } finally {
      store.close();
    }
  });

imgCmd
  .command("ios-folder <folderTitle>")
  .description("Render a 6.2M-style frosted iOS Home Screen app folder slide with real Apple App Store icons and an organic '( my fav )' badge")
  .requiredOption("--apps <csv>", "Comma-separated app names (1-9 apps, e.g. 'StudyFetch,Notion,Quizlet,Anki,Forest,GoodNotes')")
  .option("--fav <appName>", "Highlight one app with the '( my fav )' badge")
  .option("--badge <text>", "Custom organic badge text for the favorite app", "( my fav )")
  .option("--theme <name>", "mauve | cream | sage | slate | midnight", "mauve")
  .option("--subtitle <text>", "Optional caption line under the folder")
  .option("--product <id>", "Optional product ID to tag the generated asset")
  .option("--platform <profile>", "tiktok-9x16 | instagram-4x5 | square-1x1", "tiktok-9x16")
  .action(async (folderTitle, opts) => {
    const store = getStore();
    try {
      const appNames = String(opts.apps)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const favLower = opts.fav ? String(opts.fav).trim().toLowerCase() : null;
      const res = await generateIosFolderSlideAsset(store, {
        folderTitle,
        apps: appNames.map((name) => ({
          name,
          isFavorite: favLower !== null && name.toLowerCase() === favLower,
          badge: favLower !== null && name.toLowerCase() === favLower ? opts.badge : undefined,
        })),
        theme: opts.theme as IosFolderTheme,
        subtitle: opts.subtitle,
        productId: opts.product,
        platform: opts.platform as PlatformProfile,
      });
      console.log(JSON.stringify(res, null, 2));
    } finally {
      await closeBrowser();
      store.close();
    }
  });

imgCmd
  .command("editorial-card <appName>")
  .description("Render a 2026 Editorial Magazine App Spotlight slide with sleek phone frame + 2 floating pastel callout boxes")
  .requiredOption("--desc <text>", "2-sentence human reason why you use the app")
  .requiredOption("--callouts <pipeSeparated>", "Two callout texts separated by | (e.g. 'talk out loud at 2am|remembers your goals')")
  .option("--screenshot <pathOrUrl>", "App Store screenshot local path or HTTPS URL")
  .option("--header <text>", "Running center header", "APPS THAT KEEP ME SANE")
  .option("--tag <text>", "Top-left tag", "PART 1")
  .option("--theme <name>", "cream-blush | cream-sage | cream-lavender | cream-butter", "cream-blush")
  .option("--product <id>", "Optional product ID")
  .option("--platform <profile>", "tiktok-9x16 | instagram-4x5 | square-1x1", "tiktok-9x16")
  .action(async (appName, opts) => {
    const store = getStore();
    try {
      const callouts = String(opts.callouts)
        .split("|")
        .map((s) => s.trim())
        .filter(Boolean);
      const isUrl = opts.screenshot && String(opts.screenshot).startsWith("http");
      const res = await generateEditorialSpotlightSlideAsset(store, {
        appName,
        description: opts.desc,
        callouts,
        screenshotUrl: isUrl ? opts.screenshot : undefined,
        screenshotPath: !isUrl ? opts.screenshot : undefined,
        runningHeader: opts.header,
        handleTag: opts.tag,
        theme: opts.theme as EditorialTheme,
        productId: opts.product,
        platform: opts.platform as PlatformProfile,
      });
      console.log(JSON.stringify(res, null, 2));
    } finally {
      await closeBrowser();
      store.close();
    }
  });

// ---- Products ----
const productCmd = program.command("product").description("Manage products & brand briefs");

productCmd
  .command("list")
  .description("List saved products")
  .action(() => {
    const store = getStore();
    try {
      console.log(JSON.stringify(store.listProducts(), null, 2));
    } finally {
      store.close();
    }
  });

productCmd
  .command("add <name>")
  .description("Create a product")
  .option("--url <url>", "Landing page or App Store URL")
  .option("--niche <niche>", "Niche slug", "general")
  .option("--mention <mode>", "caption-only | subtle | direct", "caption-only")
  .action((name, opts) => {
    const store = getStore();
    try {
      const product = store.createProduct({
        name,
        url: opts.url,
        niche: opts.niche,
        mentionMode: opts.mention,
      });
      console.log(JSON.stringify(product, null, 2));
    } finally {
      store.close();
    }
  });

productCmd
  .command("brief <id>")
  .description("Generate a brand brief for a product via local AI CLI")
  .option("--context <text>", "Additional product notes")
  .option("--provider <id>", "Override AI provider (claude-cli | codex-cli | gemini-cli | local-openai)")
  .option("--model <name>", "Override AI model")
  .action(async (id, opts) => {
    const store = getStore();
    try {
      const updated = await generateProductBrief(store, id, opts.context, {
        provider: opts.provider as AiProviderId | undefined,
        model: opts.model,
      });
      console.log(JSON.stringify(updated, null, 2));
    } finally {
      store.close();
    }
  });

productCmd
  .command("onboard <url>")
  .description("One-step product onboarding from an App Store, Play Store, or Web URL (fetches icon, screenshots, BrandBrief, suggested niche, and optionally seeds live TikTok blueprints)")
  .option("--name <name>", "Override detected product name")
  .option("--niche <nicheId>", "Override suggested niche ID from 'niche list'")
  .option("--mention <mode>", "caption-only | subtle | direct", "caption-only")
  .option("--seed-blueprints <n>", "Immediately seed N viral TikTok blueprints for the product's niche", (v) => Number.parseInt(v, 10), 0)
  .option("--deep", "When seeding blueprints, run full slide-by-slide + audio extraction instead of fast cover gallery seed")
  .option("--screenshots <n>", "Max App Store screenshots to download (0-6)", (v) => Number.parseInt(v, 10), 3)
  .option("--no-assets", "Skip downloading app icon and screenshots")
  .option("--skip-ai", "Skip AI BrandBrief call (use store metadata + deterministic niche match only)")
  .option("--provider <id>", "Override AI provider")
  .option("--model <name>", "Override AI model")
  .action(async (url, opts) => {
    const store = getStore();
    try {
      const res = await onboardProductFromUrl(store, {
        url,
        name: opts.name,
        nicheId: opts.niche,
        mentionMode: opts.mention,
        downloadAssets: opts.assets !== false,
        maxScreenshots: opts.screenshots,
        skipAi: Boolean(opts.skipAi),
        seedBlueprintsCount: opts.seedBlueprints,
        deepExtractBlueprints: Boolean(opts.deep),
        provider: opts.provider as AiProviderId | undefined,
        model: opts.model,
      });
      console.log(JSON.stringify(res, null, 2));
    } finally {
      await closeBrowser();
      store.close();
    }
  });

productCmd
  .command("set-niche <productId> <nicheId>")
  .description("Assign or switch a product's niche from the 32-niche catalog")
  .action((productId, nicheId) => {
    const store = getStore();
    try {
      const niche = getNicheById(nicheId);
      if (!niche) {
        throw new Error(`Unknown niche "${nicheId}". Run 'niche list' to see available IDs.`);
      }
      const updated = store.updateProduct(productId, { niche: niche.id });
      if (!updated) throw new Error(`Product not found: ${productId}`);
      console.log(JSON.stringify({ product: updated, niche }, null, 2));
    } finally {
      store.close();
    }
  });

// ---- Niches (Structured Taxonomy & Live Blueprint Seeder) ----
const nicheCmd = program
  .command("niche")
  .description("Browse the 32 curated product niches and seed live viral TikTok blueprints per niche");

nicheCmd
  .command("list")
  .description("List niches grouped with live local blueprint counts and cover previews")
  .option("-q, --query <text>", "Filter niches by keyword")
  .option("-c, --category <name>", "Filter by category (e.g. 'Health & body', 'Food & drink')")
  .action((opts) => {
    const store = getStore();
    try {
      console.log(
        JSON.stringify(
          listNichesWithBlueprintCounts(store, {
            query: opts.query,
            category: opts.category,
          }),
          null,
          2,
        ),
      );
    } finally {
      store.close();
    }
  });

nicheCmd
  .command("seed <nicheId>")
  .description("Discover and save viral TikTok Photo Mode blueprints for a niche into local SQLite")
  .option("--count <n>", "Number of blueprints to add (1-15)", (v) => Number.parseInt(v, 10), 6)
  .option("--deep", "Run full slide-by-slide + Vision + TikTok MP3 extraction for each blueprint")
  .option("--query <q>", "Optional custom TikTok search query override")
  .option("--provider <id>", "AI provider (used with --deep)")
  .option("--model <name>", "AI model (used with --deep)")
  .action(async (nicheId, opts) => {
    const store = getStore();
    try {
      const res = await seedNicheBlueprints(store, {
        nicheId,
        count: opts.count,
        deepExtract: Boolean(opts.deep),
        customQueries: opts.query ? [opts.query] : undefined,
        provider: opts.provider as AiProviderId | undefined,
        model: opts.model,
      });
      console.log(JSON.stringify(res, null, 2));
    } finally {
      await closeBrowser();
      store.close();
    }
  });

// ---- Blueprints ----
const bpCmd = program.command("blueprint").description("Search and inspect reusable blueprints");

bpCmd
  .command("list")
  .option("--niche <niche>", "Filter by niche")
  .option("-q, --query <query>", "Full-text search query")
  .action((opts) => {
    const store = getStore();
    try {
      const bps = store.listBlueprints({ niche: opts.niche, query: opts.query });
      console.log(
        JSON.stringify(
          bps.map((b) => ({
            id: b.id,
            name: b.name,
            niche: b.niche,
            platform: b.platform,
            slides: b.slides.length,
            hookPattern: b.hookPattern,
          })),
          null,
          2,
        ),
      );
    } finally {
      store.close();
    }
  });

bpCmd
  .command("extract-tiktok <url>")
  .description("Scrape a TikTok slideshow link and extract a reusable blueprint via Vision AI")
  .option("--name <name>", "Custom blueprint name")
  .option("--niche <niche>", "Override niche slug")
  .option("--provider <id>", "Override AI vision provider")
  .option("--model <name>", "Override AI model")
  .action(async (url, opts) => {
    const store = getStore();
    try {
      const res = await extractBlueprintFromTikTokUrl(store, url, {
        name: opts.name,
        niche: opts.niche,
        provider: opts.provider as AiProviderId | undefined,
        model: opts.model,
      });
      console.log(JSON.stringify(res, null, 2));
    } finally {
      store.close();
    }
  });

bpCmd
  .command("extract-images <paths...>")
  .description("Extract a reusable blueprint from local slide image files via Vision AI")
  .option("--name <name>", "Custom blueprint name")
  .option("--niche <niche>", "Override niche slug")
  .option("--platform <profile>", "tiktok-9x16 | instagram-4x5 | square-1x1")
  .option("--provider <id>", "Override AI vision provider")
  .option("--model <name>", "Override AI model")
  .action(async (paths: string[], opts) => {
    const store = getStore();
    try {
      const bp = await extractBlueprintFromImages(store, paths, {
        name: opts.name,
        niche: opts.niche,
        platform: opts.platform as PlatformProfile | undefined,
        provider: opts.provider as AiProviderId | undefined,
        model: opts.model,
      });
      console.log(JSON.stringify(bp, null, 2));
    } finally {
      store.close();
    }
  });

// ---- Slideshows ----
const showCmd = program.command("slideshow").description("Create, lint, render, and export slideshows");

showCmd
  .command("list")
  .action(() => {
    const store = getStore();
    try {
      console.log(
        JSON.stringify(
          store.listSlideshows().map((s) => ({
            id: s.id,
            title: s.title,
            platform: s.platform,
            status: s.status,
            slides: s.slides.length,
            renderedFiles: s.renderedFiles.length,
            videoPath: s.videoPath,
          })),
          null,
          2,
        ),
      );
    } finally {
      store.close();
    }
  });

showCmd
  .command("create")
  .description("Create a slideshow from a JSON file")
  .requiredOption("-f, --file <path>", "JSON file containing title, caption, hashtags, slides")
  .action((opts) => {
    const store = getStore();
    try {
      const raw = JSON.parse(readFileSync(opts.file, "utf8"));
      const parsed = z
        .object({
          title: z.string().min(1).max(90),
          caption: z.string().optional(),
          hashtags: z.array(z.string()).optional(),
          productId: z.string().nullable().optional(),
          blueprintId: z.string().nullable().optional(),
          platform: z.enum(["tiktok-9x16", "instagram-4x5", "square-1x1"]).optional(),
          slides: z.array(SlideSchema).min(1),
        })
        .parse(raw);

      const slideshow = store.createSlideshow(parsed);
      const lint = lintSlideshowCopy(slideshow);
      console.log(JSON.stringify({ slideshow, lint }, null, 2));
    } finally {
      store.close();
    }
  });

showCmd
  .command("generate <topic>")
  .description("Generate a draft slideshow using your configured local AI CLI")
  .option("--product <id>", "Product ID")
  .option("--blueprint <id>", "Blueprint ID")
  .option("--slides <n>", "Slide count", (v) => Number.parseInt(v, 10))
  .option("--lang <language>", "Output language", "English")
  .option("--platform <profile>", "tiktok-9x16 | instagram-4x5 | square-1x1")
  .option("--winning-hooks", "Inject live-scraped winning TikTok hooks from this niche before writing")
  .option("--provider <id>", "Override AI provider (claude-cli | codex-cli | gemini-cli | local-openai)")
  .option("--model <name>", "Override AI model")
  .action(async (topic, opts) => {
    const store = getStore();
    try {
      const result = await generateSlideshowDraft(store, {
        topic,
        productId: opts.product,
        blueprintId: opts.blueprint,
        slideCount: opts.slides,
        language: opts.lang,
        platform: opts.platform as PlatformProfile | undefined,
        useWinningHooks: Boolean(opts.winningHooks),
        provider: opts.provider as AiProviderId | undefined,
        model: opts.model,
      });
      console.log(JSON.stringify(result, null, 2));
    } finally {
      store.close();
    }
  });

showCmd
  .command("remake <blueprintId>")
  .description("Remake a Blueprint in 'close-copy' (same topic, fresh copy) or 'blueprint' (same skeleton, new topic) mode")
  .option("--mode <mode>", "close-copy | blueprint", "blueprint")
  .option("--topic <text>", "New topic/angle (recommended for blueprint mode)")
  .option("--product <id>", "Product ID")
  .option("--lang <language>", "Output language", "English")
  .option("--winning-hooks", "Inject live-scraped winning TikTok hooks")
  .option("--provider <id>", "Override AI provider")
  .option("--model <name>", "Override AI model")
  .action(async (blueprintId, opts) => {
    const store = getStore();
    try {
      const res = await remakeFromBlueprint(store, {
        blueprintId,
        mode: opts.mode as RemakeMode,
        topic: opts.topic,
        productId: opts.product,
        useWinningHooks: Boolean(opts.winningHooks),
        language: opts.lang,
        provider: opts.provider as AiProviderId | undefined,
        model: opts.model,
      });
      console.log(JSON.stringify(res, null, 2));
    } finally {
      store.close();
    }
  });

showCmd
  .command("batch <topic>")
  .description("Generate a weekly batch of 2-10 distinct, non-overlapping slideshow drafts in one pass")
  .option("--count <n>", "Number of distinct decks (2-10)", (v) => Number.parseInt(v, 10), 5)
  .option("--product <id>", "Product ID")
  .option("--blueprint <id>", "Blueprint ID")
  .option("--slides <n>", "Slides per deck", (v) => Number.parseInt(v, 10))
  .option("--lang <language>", "Output language", "English")
  .option("--platform <profile>", "tiktok-9x16 | instagram-4x5 | square-1x1")
  .option("--winning-hooks", "Inject live-scraped winning TikTok hooks")
  .option("--provider <id>", "Override AI provider")
  .action(async (topic, opts) => {
    const store = getStore();
    try {
      const res = await generateBatchSlideshows(store, {
        count: opts.count,
        topic,
        productId: opts.product,
        blueprintId: opts.blueprint,
        slideCount: opts.slides,
        useWinningHooks: Boolean(opts.winningHooks),
        language: opts.lang,
        platform: opts.platform as PlatformProfile | undefined,
        provider: opts.provider as AiProviderId | undefined,
      });
      console.log(
        JSON.stringify(
          {
            count: res.created.length,
            winningHooksUsed: res.winningHooksUsed.length,
            decks: res.created.map((c) => ({
              id: c.slideshow.id,
              angle: c.angle,
              title: c.slideshow.title,
              slides: c.slideshow.slides.length,
              lintScore: c.lint.score,
              passed: c.lint.passed,
            })),
          },
          null,
          2,
        ),
      );
    } finally {
      store.close();
    }
  });

showCmd
  .command("review <id>")
  .description("Run whole-deck 'lastLook' Vision QA on all rendered slides to catch cohesion/readability flaws")
  .option("--provider <id>", "Override AI vision provider")
  .action(async (id, opts) => {
    const store = getStore();
    try {
      console.log(
        JSON.stringify(
          await reviewRenderedDeck(store, id, {
            provider: opts.provider as AiProviderId | undefined,
          }),
          null,
          2,
        ),
      );
    } finally {
      await closeBrowser();
      store.close();
    }
  });

showCmd
  .command("optimize-layout <id>")
  .description("Sample background photo luminance/clutter, enforce TikTok safe zones, generate dynamic contain gradients, and auto-shift text blocks")
  .option("--auto-exposure", "Apply TikTok PhotoModeBrightnessConfig exposure lift (up to 1.2x) on underexposed photos")
  .action(async (id, opts) => {
    const store = getStore();
    try {
      console.log(
        JSON.stringify(
          await optimizeSlideshowPlacement(store, id, {
            autoExposure: Boolean(opts.autoExposure),
          }),
          null,
          2,
        ),
      );
    } finally {
      await closeBrowser();
      store.close();
    }
  });

showCmd
  .command("plan-collage <topic>")
  .description("Decompose a collage/flat-lay slide into overlay pieces and optionally fetch them from Pinterest")
  .option("--items <n>", "Number of collage pieces (2-8)", (v) => Number.parseInt(v, 10), 5)
  .option("--aesthetic <desc>", "Background & visual look description")
  .option("--ref <imagePath>", "Optional reference collage image")
  .option("--no-fetch", "Plan layout only without downloading Pinterest pieces")
  .option("--provider <id>", "Override AI provider")
  .action(async (topic, opts) => {
    const store = getStore();
    try {
      console.log(
        JSON.stringify(
          await buildCollageSlide(store, {
            topic,
            itemCount: opts.items,
            aesthetic: opts.aesthetic,
            referenceImagePath: opts.ref,
            fetchPieces: opts.fetch !== false,
            provider: opts.provider as AiProviderId | undefined,
          }),
          null,
          2,
        ),
      );
    } finally {
      await closeBrowser();
      store.close();
    }
  });

showCmd
  .command("lint <id>")
  .description("Run the anti-slop copy linter on a slideshow")
  .action((id) => {
    const store = getStore();
    try {
      const shw = store.getSlideshow(id);
      if (!shw) throw new Error(`Slideshow not found: ${id}`);
      console.log(JSON.stringify(lintSlideshowCopy(shw), null, 2));
    } finally {
      store.close();
    }
  });

showCmd
  .command("fill-images <id>")
  .description("Auto-fill background photos for a slideshow (Pinterest / Unsplash / AI) with Vision quality filtering")
  .option("--source <engine>", "auto | pinterest | unsplash | ai", "auto")
  .option("--ai-backend <name>", "auto | openai-api | gemini-api | codex-cli", "auto")
  .option("--provider <id>", "AI provider for query translation and Vision photo selection")
  .option("--force", "Replace existing slide images")
  .option("--no-vision", "Skip Vision AI candidate filtering for fastest execution")
  .option("--no-translate", "Skip AI query translation")
  .action(async (id, opts) => {
    const store = getStore();
    try {
      const res = await fillSlideshowImages(store, id, {
        source: opts.source as ImageFillSource,
        aiBackend: opts.aiBackend as ImageGenBackend,
        provider: opts.provider as AiProviderId | undefined,
        force: Boolean(opts.force),
        visionPick: opts.vision !== false,
        translateQueries: opts.translate !== false,
      });
      console.log(
        JSON.stringify(
          {
            slideshowId: res.slideshow.id,
            filled: res.filled,
            skipped: res.skipped,
          },
          null,
          2,
        ),
      );
    } finally {
      await closeBrowser();
      store.close();
    }
  });

showCmd
  .command("render <id>")
  .description("Render a slideshow to full-resolution JPEGs via headless Playwright")
  .option("-o, --out <dir>", "Custom output directory")
  .option("--offline", "Skip loading Google Web Fonts (bundled TikTok fonts still render offline)")
  .option("--debug-safe-zones", "Overlay TikTok/Instagram UI safe-zone danger bands for visual QA")
  .action(async (id, opts) => {
    const store = getStore();
    try {
      const res = await renderSlideshowToDisk(store, id, {
        outputDir: opts.out,
        loadWebFonts: !opts.offline,
        showSafeZones: Boolean(opts.debugSafeZones),
      });
      console.log(
        JSON.stringify(
          {
            id: res.slideshow.id,
            status: res.slideshow.status,
            outputDir: res.outputDir,
            files: res.files,
          },
          null,
          2,
        ),
      );
    } finally {
      await closeBrowser();
      store.close();
    }
  });

showCmd
  .command("video <id>")
  .description("Export a slideshow as an MP4 video via FFmpeg (supports --beat-sync, --format micro-loop, --bg-video <clip.mp4>, and --sound <soundId>)")
  .option("--format <mode>", "standard | micro-loop (6-10s loopable clip, static by default or paired with --bg-video)", "standard")
  .option("--motion <mode>", "none | subtle-zoom (default: none — authentic static TikTok slides)", "none")
  .option("--bg-video <path>", "Optional real vertical video clip to layer motionless transparent TikTok text overlays onto")
  .option("--seconds <n>", "Seconds per slide (or preferred pacing for beat-sync)", (v) => Number.parseFloat(v))
  .option("--fade <n>", "Crossfade duration in seconds", (v) => Number.parseFloat(v))
  .option("--beat-sync", "Snap slide transitions to musical downbeats via local FFmpeg beat detection")
  .option("--safe-zone <sec>", "Minimum slide duration in seconds for beat-sync (default 1.0)", (v) => Number.parseFloat(v))
  .option("--snap-delta <sec>", "Max +/- seconds to shift cuts onto a beat (default 1.0)", (v) => Number.parseFloat(v))
  .option("--target-duration <sec>", "Optional total duration target in seconds", (v) => Number.parseFloat(v))
  .option("--sound <soundId>", "Attach a saved sound ID or TikTok musicId from the Sound Library")
  .option("--audio <path>", "Optional custom background audio file")
  .option("--mute", "Export silent video without saved blueprint audio")
  .option("-o, --out <path>", "Custom output MP4 path")
  .action(async (id, opts) => {
    const store = getStore();
    try {
      const res = await exportSlideshowVideo(store, id, {
        format: opts.format as "standard" | "micro-loop",
        motion: opts.motion as "none" | "subtle-zoom",
        backgroundVideoPath: opts.bgVideo,
        secondsPerSlide: opts.seconds,
        fadeSeconds: opts.fade,
        beatSync: Boolean(opts.beatSync),
        safeZoneSec: opts.safeZone,
        snapMaxDeltaSec: opts.snapDelta,
        targetTotalSec: opts.targetDuration,
        soundId: opts.sound,
        audioPath: opts.audio,
        mute: Boolean(opts.mute),
        outputPath: opts.out,
      });
      console.log(JSON.stringify(res, null, 2));
    } finally {
      await closeBrowser();
      store.close();
    }
  });

showCmd
  .command("micro-loop <topic>")
  .description("Generate a 1-3 slide 'text-does-all-the-work' viral micro-loop (6-10s format, never shows app UI)")
  .option("--slides <n>", "Number of slides (1-3)", (v) => Number.parseInt(v, 10), 1)
  .option("--product <id>", "Attach product ID")
  .option("--persona <id>", "Use a saved Persona profile (voice, width, style, caption template)")
  .option("--voice <profile>", "observant-human | genz-casual | emotion-arc | coach-direct")
  .option("--formula <id>", "Hook formula ID (see 'hooks list', e.g. status-swap, category-mashup, feeling-reframe)")
  .option("--sound <soundId>", "Attach a saved trending sound ID from 'sound list'")
  .option("--language <lang>", "Output language", "English")
  .option("--provider <id>", "Override AI provider")
  .option("--model <name>", "Override AI model")
  .action(async (topic, opts) => {
    const store = getStore();
    try {
      const res = await generateMicroLoopDraft(store, {
        topic,
        slideCount: opts.slides,
        productId: opts.product,
        personaId: opts.persona,
        voiceProfile: opts.voice as VoiceProfile | undefined,
        hookFormulaId: opts.formula,
        soundId: opts.sound,
        language: opts.language,
        provider: opts.provider as AiProviderId | undefined,
        model: opts.model,
      });
      console.log(JSON.stringify(res, null, 2));
    } finally {
      store.close();
    }
  });

showCmd
  .command("polish <id>")
  .description("One-command finishing pipeline: lint -> optimize-layout -> render -> optional Vision review -> beat-sync MP4 -> publish-pack (with push-to-android.sh)")
  .option("--review", "Also run whole-deck 'lastLook' Vision QA after rendering")
  .option("--auto-exposure", "Apply TikTok PhotoModeBrightnessConfig exposure lift on dark frames")
  .option("--skip-layout", "Skip pixel-luma and safe-zone layout optimization")
  .option("--no-beat-sync", "Disable beat-sync on MP4 export")
  .option("--no-video", "Skip MP4 export")
  .option("--no-pack", "Skip publish-pack export")
  .option("--offline", "Skip external Google Web Fonts (bundled TikTok fonts still render)")
  .option("--debug-safe-zones", "Overlay TikTok safe-zone guides on rendered slides")
  .option("--provider <id>", "AI provider for --review")
  .action(async (id, opts) => {
    const store = getStore();
    try {
      const res = await polishSlideshow(store, id, {
        runVisionReview: Boolean(opts.review),
        autoExposure: Boolean(opts.autoExposure),
        skipOptimizeLayout: Boolean(opts.skipLayout),
        beatSync: opts.beatSync !== false,
        includeVideo: opts.video !== false,
        includePublishPack: opts.pack !== false,
        offline: Boolean(opts.offline),
        showSafeZones: Boolean(opts.debugSafeZones),
        provider: opts.provider as AiProviderId | undefined,
      });
      console.log(JSON.stringify(res, null, 2));
    } finally {
      await closeBrowser();
      store.close();
    }
  });

// ---- Audio (TikTok Sound Extractor) ----
const audioCmd = program
  .command("audio")
  .description("Extract audio MP3 and TikTok Sound Page URL from any TikTok video or photo link");

audioCmd
  .command("extract <url>")
  .description("Download audio from a TikTok link and print its canonical tiktok.com/music/... sound page URL")
  .option("--attach <slideshowId>", "Attach the extracted music track to an existing slideshow")
  .action(async (url, opts) => {
    const store = getStore();
    try {
      const res = await extractTikTokAudio(store, url);
      if (opts.attach) {
        store.updateSlideshow(opts.attach, { music: res.music });
      }
      console.log(JSON.stringify(res, null, 2));
    } finally {
      store.close();
    }
  });

audioCmd
  .command("analyze-beats <audioPath>")
  .description("Detect musical beats, downbeats, and BPM from a local MP3/M4A/WAV via FFmpeg PCM analysis")
  .action(async (audioPath) => {
    const beats = await analyzeAudioBeats(audioPath);
    console.log(JSON.stringify(beats, null, 2));
  });

// ---- Reusable Sound Library ----
const soundCmd = program
  .command("sound")
  .description("Manage a reusable local library of trending TikTok sounds (MP3 + sound page link + BPM)");

soundCmd
  .command("list")
  .description("List saved trending sounds in local SQLite")
  .option("--niche <id>", "Filter by niche")
  .option("-q, --query <text>", "Filter by title/author/notes")
  .action((opts) => {
    const store = getStore();
    try {
      console.log(JSON.stringify(store.listSounds({ niche: opts.niche, query: opts.query }), null, 2));
    } finally {
      store.close();
    }
  });

soundCmd
  .command("add <tiktokUrl>")
  .description("Extract audio + BPM + canonical TikTok sound URL and save to the Sound Library")
  .option("--niche <id>", "Niche ID", "general")
  .option("--notes <text>", "Notes about trend/lyrics", "")
  .option("--views <n>", "Observed viral views of source post", (v) => Number.parseInt(v, 10))
  .action(async (tiktokUrl, opts) => {
    const store = getStore();
    try {
      console.log(
        JSON.stringify(
          await saveTikTokSoundToLibrary(store, {
            url: tiktokUrl,
            niche: opts.niche,
            notes: opts.notes,
            sourceViews: opts.views,
          }),
          null,
          2,
        ),
      );
    } finally {
      store.close();
    }
  });

soundCmd
  .command("delete <id>")
  .description("Remove a sound from the Sound Library")
  .action((id) => {
    const store = getStore();
    try {
      console.log(JSON.stringify({ deleted: store.deleteSound(id) }, null, 2));
    } finally {
      store.close();
    }
  });

// ---- Personas (Creator Voices & Authorized Multi-Channel Profiles) ----
const personaCmd = program
  .command("persona")
  .description("Manage creator voice personas, visual styles, and signature caption/bio templates");

personaCmd
  .command("list")
  .description("List saved personas")
  .option("--product <id>", "Filter by product ID")
  .option("--niche <id>", "Filter by niche")
  .action((opts) => {
    const store = getStore();
    try {
      console.log(JSON.stringify(store.listPersonas({ productId: opts.product, niche: opts.niche }), null, 2));
    } finally {
      store.close();
    }
  });

personaCmd
  .command("create <name>")
  .description("Create a creator voice persona for a product or connected account")
  .option("--product <id>", "Link to product ID")
  .option("--account <id>", "Link to connected Account ID")
  .option("--niche <id>", "Niche ID", "general")
  .option("--voice <profile>", "observant-human | genz-casual | emotion-arc | coach-direct", "genz-casual")
  .option("--mention <mode>", "caption-only | subtle | direct", "subtle")
  .option("--style <textStyle>", "outline | tiktok-warm | shadow | pill | glass-pill | plain", "tiktok-warm")
  .option("--width <pct>", "Default text block width % (45-84)", (v) => Number.parseFloat(v), 64)
  .option("--caption-template <tpl>", "Recurring signature caption template")
  .option("--bio <text>", "Channel bio template")
  .option("--vibe <desc>", "Visual vibe description for photo sourcing", "")
  .action((name, opts) => {
    const store = getStore();
    try {
      console.log(
        JSON.stringify(
          store.createPersona({
            name,
            productId: opts.product,
            accountId: opts.account,
            niche: opts.niche,
            voiceProfile: opts.voice as VoiceProfile,
            mentionMode: opts.mention,
            textStyle: opts.style as TextStyle,
            defaultWidthPct: opts.width,
            captionTemplate: opts.captionTemplate,
            bioTemplate: opts.bio,
            visualVibe: opts.vibe,
          }),
          null,
          2,
        ),
      );
    } finally {
      store.close();
    }
  });

personaCmd
  .command("delete <id>")
  .description("Delete a persona")
  .action((id) => {
    const store = getStore();
    try {
      console.log(JSON.stringify({ deleted: store.deletePersona(id) }, null, 2));
    } finally {
      store.close();
    }
  });

// ---- Viral Hook Formulas ----
program
  .command("hooks")
  .description("List the 7 battle-tested consumer-app viral hook formulas")
  .action(() => {
    console.log(JSON.stringify(VIRAL_HOOK_FORMULAS, null, 2));
  });

// ---- Research (TikTok Niche Discovery & Comment Mining) ----
const researchCmd = program
  .command("research")
  .description("Discover viral TikTok slideshows by niche, inspect accounts, and mine comments");

researchCmd
  .command("find <query>")
  .description("Search TikTok for most-viewed viral slideshows in a niche (with hashtag fallback)")
  .option("--limit <n>", "Max posts", (v) => Number.parseInt(v, 10), 12)
  .option("--sort <mode>", "views | virality | recent", "views")
  .option("--max-age-days <n>", "Only include posts newer than N days", (v) => Number.parseInt(v, 10))
  .option("--scrolls <n>", "Search scroll depth (1-5)", (v) => Number.parseInt(v, 10), 2)
  .option("--all", "Include videos as well as photo slideshows")
  .action(async (query, opts) => {
    const store = getStore();
    try {
      const res = await searchTikTokNiche(store, query, {
        limit: opts.limit,
        photoOnly: !opts.all,
        sortBy: opts.sort as TikTokSortMode,
        maxAgeDays: opts.maxAgeDays,
        scrollPages: opts.scrolls,
      });
      console.log(
        JSON.stringify(
          {
            query: res.query,
            via: res.via,
            authMode: res.authMode,
            count: res.posts.length,
            posts: res.posts.map((p) => ({
              postId: p.postId,
              handle: p.handle,
              views: p.views,
              followers: p.followers,
              viralityRatio: p.viralityRatio,
              createdAt: p.createTime ? new Date(p.createTime).toISOString() : null,
              likes: p.likes,
              comments: p.comments,
              slides: p.slideImageUrls.length,
              title: p.title || p.description.slice(0, 80),
              url: p.url,
              soundPageUrl: p.music?.pageUrl ?? null,
            })),
          },
          null,
          2,
        ),
      );
    } finally {
      store.close();
    }
  });

researchCmd
  .command("learn <query>")
  .description("Explore current viral TikTok slideshows in a niche, analyze Slide 1 covers with Vision AI, save trending sounds, and extract reusable angles")
  .option("--product <id>", "Tailor actionable angles for a specific product ID")
  .option("--niche <slug>", "Niche slug for saved sounds")
  .option("--limit <n>", "Posts to inspect with Vision AI (2-8)", (v) => Number.parseInt(v, 10), 5)
  .option("--sort <mode>", "views | virality | recent", "virality")
  .option("--max-age-days <n>", "Only analyze posts newer than N days", (v) => Number.parseInt(v, 10))
  .option("--scrolls <n>", "Search scroll depth (1-5)", (v) => Number.parseInt(v, 10), 2)
  .option("--all", "Include videos as well as photo slideshows")
  .option("--no-save-sounds", "Do not auto-save discovered trending sounds to Sound Library")
  .option("--provider <id>", "Override AI provider")
  .action(async (query, opts) => {
    const store = getStore();
    try {
      console.log(
        JSON.stringify(
          await exploreAndLearnNiche(store, {
            query,
            productId: opts.product,
            niche: opts.niche,
            limit: opts.limit,
            sortBy: opts.sort as TikTokSortMode,
            maxAgeDays: opts.maxAgeDays,
            scrollPages: opts.scrolls,
            photoOnly: !opts.all,
            saveSounds: opts.saveSounds,
            provider: opts.provider as AiProviderId | undefined,
          }),
          null,
          2,
        ),
      );
    } finally {
      store.close();
    }
  });

researchCmd
  .command("ingest <jsonFile>")
  .description("Ingest a raw TikTok JSON payload (captured via Chrome DevTools MCP or browser network tab) into blueprints & sounds")
  .option("--niche <slug>", "Niche slug", "general")
  .option("--limit <n>", "Max posts", (v) => Number.parseInt(v, 10), 10)
  .option("--sort <mode>", "views | virality | recent", "virality")
  .option("--max-age-days <n>", "Only include posts newer than N days", (v) => Number.parseInt(v, 10))
  .option("--all", "Include videos as well as photo slideshows")
  .option("--save-blueprints", "Save extracted posts as browsable blueprints")
  .option("--save-sounds", "Save extracted music tracks into Sound Library")
  .action(async (jsonFile, opts) => {
    const store = getStore();
    try {
      const raw = readFileSync(jsonFile, "utf8");
      console.log(
        JSON.stringify(
          await ingestTikTokResearchPayload(store, {
            payload: raw,
            niche: opts.niche,
            limit: opts.limit,
            photoOnly: !opts.all,
            sortBy: opts.sort as TikTokSortMode,
            maxAgeDays: opts.maxAgeDays,
            saveBlueprints: Boolean(opts.saveBlueprints),
            saveSounds: Boolean(opts.saveSounds),
          }),
          null,
          2,
        ),
      );
    } finally {
      store.close();
    }
  });

researchCmd
  .command("hooks <query>")
  .description("Scrape top-viewed TikTok slideshows in a niche and transcribe Slide 1 winning hooks via Vision AI (24h cache)")
  .option("--limit <n>", "Max hooks (1-6)", (v) => Number.parseInt(v, 10), 4)
  .option("--refresh", "Bypass 24h cache")
  .option("--provider <id>", "Override AI vision provider")
  .action(async (query, opts) => {
    const store = getStore();
    try {
      console.log(
        JSON.stringify(
          await gatherWinningHooks(store, query, {
            limit: opts.limit,
            forceRefresh: Boolean(opts.refresh),
            provider: opts.provider as AiProviderId | undefined,
          }),
          null,
          2,
        ),
      );
    } finally {
      store.close();
    }
  });

researchCmd
  .command("account <handle>")
  .description("Inspect a TikTok account's Popular tab, top posts, and top hashtags")
  .option("--limit <n>", "Max posts", (v) => Number.parseInt(v, 10), 12)
  .option("--photos-only", "Only return photo slideshows")
  .action(async (handle, opts) => {
    const store = getStore();
    try {
      const res = await scrapeTikTokAccount(store, handle, {
        limit: opts.limit,
        photoOnly: Boolean(opts.photosOnly),
      });
      console.log(JSON.stringify(res, null, 2));
    } finally {
      store.close();
    }
  });

researchCmd
  .command("comments <url>")
  .description("Fetch top comments from a TikTok post URL")
  .option("--limit <n>", "Max comments", (v) => Number.parseInt(v, 10), 40)
  .action(async (url, opts) => {
    const store = getStore();
    try {
      const res = await scrapeTikTokComments(store, url, { limit: opts.limit });
      console.log(JSON.stringify(res, null, 2));
    } finally {
      store.close();
    }
  });

researchCmd
  .command("mine <url>")
  .description("Mine a TikTok post's comments with AI for recurring questions, Part 2 ideas, and hooks")
  .option("--topic <text>", "Optional topic context")
  .option("--product <id>", "Optional product ID")
  .option("--lang <language>", "Output language", "English")
  .option("--provider <id>", "Override AI provider")
  .option("--limit <n>", "Max comments", (v) => Number.parseInt(v, 10), 50)
  .action(async (url, opts) => {
    const store = getStore();
    try {
      const res = await mineTikTokComments(store, {
        url,
        topic: opts.topic,
        productId: opts.product,
        language: opts.lang,
        provider: opts.provider as AiProviderId | undefined,
        limit: opts.limit,
      });
      console.log(JSON.stringify(res, null, 2));
    } finally {
      store.close();
    }
  });

// ---- Media Lookup (Free App Icons & Book/Movie/Album Covers) ----
const mediaCmd = program
  .command("media")
  .description("Free zero-key lookup for App Store app icons, Open Library book covers, movies, albums & podcasts");

mediaCmd
  .command("lookup <query>")
  .description("Search for an app icon or book/movie/album/podcast cover")
  .option("--kind <type>", "app | book | movie | album | podcast", "app")
  .option("--author <name>", "Book author (when --kind book)")
  .option("--country <code>", "App Store country code", "us")
  .option("--limit <n>", "Max matches", (v) => Number.parseInt(v, 10), 6)
  .option("--download", "Download the top match directly into ~/.viraliz/library")
  .option("--product <id>", "Optional product ID to tag downloaded asset")
  .action(async (query, opts) => {
    const store = getStore();
    try {
      const items = await lookupMediaArtwork(query, opts.kind as MediaLookupKind, {
        author: opts.author,
        country: opts.country,
        limit: opts.limit,
      });
      let downloaded = null;
      if (opts.download && items[0]) {
        downloaded = await downloadMediaArtworkToLibrary(store, items[0], {
          productId: opts.product,
        });
      }
      console.log(JSON.stringify({ items, downloaded }, null, 2));
    } finally {
      store.close();
    }
  });

// ---- Accounts ----
const accountCmd = program.command("account").description("Manage connected publishing accounts");

accountCmd
  .command("list")
  .description("List connected TikTok / IG / YouTube accounts")
  .action(() => {
    const store = getStore();
    try {
      console.log(JSON.stringify(store.listAccounts(), null, 2));
    } finally {
      store.close();
    }
  });

accountCmd
  .command("claim")
  .description("Claim TikTok OAuth tokens from your self-hosted Cloudflare Relay")
  .requiredOption("--state <state>", "OAuth state returned by relay")
  .requiredOption("--code <code>", "One-time claim code returned by relay")
  .action(async (opts) => {
    const store = getStore();
    try {
      console.log(
        JSON.stringify(await claimTikTokAccountFromRelay(store, opts.state, opts.code), null, 2),
      );
    } finally {
      store.close();
    }
  });

accountCmd
  .command("remove <id>")
  .description("Remove a connected account and wipe its stored tokens")
  .action((id) => {
    const store = getStore();
    try {
      console.log(JSON.stringify({ deleted: store.deleteAccount(id) }, null, 2));
    } finally {
      store.close();
    }
  });

accountCmd
  .command("add-instagram")
  .description("Connect an Instagram Business/Creator Graph API account")
  .requiredOption("--ig-user-id <id>", "Instagram Graph Business Account ID")
  .requiredOption("--token <token>", "Instagram Graph API long-lived access token")
  .option("--username <handle>", "Instagram @username")
  .option("--name <displayName>", "Display name")
  .action((opts) => {
    const store = getStore();
    try {
      console.log(
        JSON.stringify(
          connectInstagramAccount(store, {
            igUserId: opts.igUserId,
            accessToken: opts.token,
            username: opts.username,
            displayName: opts.name,
          }),
          null,
          2,
        ),
      );
    } finally {
      store.close();
    }
  });

accountCmd
  .command("add-youtube")
  .description("Connect a YouTube channel via Google OAuth tokens for Shorts uploads")
  .requiredOption("--channel-id <id>", "YouTube channel ID")
  .requiredOption("--token <token>", "Google OAuth access token (youtube.upload scope)")
  .option("--refresh-token <token>", "Optional Google OAuth refresh token")
  .option("--username <handle>", "YouTube @handle")
  .option("--name <displayName>", "Channel display name")
  .action((opts) => {
    const store = getStore();
    try {
      console.log(
        JSON.stringify(
          connectYouTubeAccount(store, {
            channelId: opts.channelId,
            accessToken: opts.token,
            refreshToken: opts.refreshToken,
            username: opts.username,
            displayName: opts.name,
          }),
          null,
          2,
        ),
      );
    } finally {
      store.close();
    }
  });

// ---- Publish ----
const publishCmd = program
  .command("publish")
  .description("Publish a slideshow via TikTok API, Zero-Audit TikTok Studio Web, or Mobile Publish Pack");

publishCmd
  .command("pack <slideshowId>")
  .description("Export mobile-ready folder (JPEGs, MP4, CAPTION.txt, SOUND_LINK.txt + MP3 + push-to-android.sh)")
  .option("--no-video", "Skip MP4 export")
  .option("-o, --out <dir>", "Custom output folder")
  .action(async (slideshowId, opts) => {
    const store = getStore();
    try {
      const pack = await exportPublishPack(store, slideshowId, {
        includeVideo: opts.video !== false,
        outputDir: opts.out,
      });
      console.log(JSON.stringify(pack, null, 2));
    } finally {
      await closeBrowser();
      store.close();
    }
  });

publishCmd
  .command("android-devices")
  .description("List connected Android devices available via ADB for direct TikTok Photo Mode handoff")
  .action(async () => {
    console.log(JSON.stringify(await listAdbDevices(), null, 2));
  });

publishCmd
  .command("android <slideshowId>")
  .description("Push ordered slides to a connected Android phone via ADB and open directly in TikTok Photo Mode Editor (SystemShareActivity)")
  .option("--device <serial>", "Target ADB device serial")
  .option("--lite", "Target TikTok Lite (com.zhiliaoapp.musically.go) instead of TikTok Main")
  .option("--open-sound", "Also open the slideshow's TikTok sound deep-link on the device")
  .option("--dry-run", "Generate handoff plan and script without executing ADB commands")
  .action(async (slideshowId, opts) => {
    const store = getStore();
    try {
      const res = await handoffSlideshowToAndroid(store, slideshowId, {
        device: opts.device,
        variant: opts.lite ? "lite" : "main",
        openSound: Boolean(opts.openSound),
        dryRun: Boolean(opts.dryRun),
      });
      console.log(JSON.stringify(res, null, 2));
    } finally {
      await closeBrowser();
      store.close();
    }
  });

publishCmd
  .command("tiktok-api <slideshowId>")
  .description("Publish via official TikTok Content Posting API v2 (Drafts or Direct)")
  .requiredOption("--account <id>", "Connected TikTok account ID")
  .option("--format <type>", "photos | video", "photos")
  .option("--mode <mode>", "draft | direct", "draft")
  .option("--privacy <level>", "PUBLIC_TO_EVERYONE | MUTUAL_FOLLOW_FRIENDS | FOLLOWER_OF_CREATOR | SELF_ONLY", "PUBLIC_TO_EVERYONE")
  .option("--auto-music", "Let TikTok attach stock music (direct photo posts only)")
  .action(async (slideshowId, opts) => {
    const store = getStore();
    try {
      const res =
        opts.format === "video"
          ? await publishVideoViaTikTokApi(store, slideshowId, {
              accountId: opts.account,
              postMode: opts.mode as PublishMode,
              privacyLevel: opts.privacy as PrivacyLevel,
            })
          : await publishPhotoSlideshowViaTikTokApi(store, slideshowId, {
              accountId: opts.account,
              postMode: opts.mode as PublishMode,
              privacyLevel: opts.privacy as PrivacyLevel,
              autoAddMusic: Boolean(opts.autoMusic),
            });
      console.log(JSON.stringify(res, null, 2));
    } finally {
      await closeBrowser();
      store.close();
    }
  });

publishCmd
  .command("tiktok-studio <slideshowId>")
  .description("Zero-audit upload via TikTok Studio Web (Playwright persistent TikTok login)")
  .option("--format <type>", "video | photos", "video")
  .option("--mode <mode>", "draft | review | post", "review")
  .option("--headless", "Run headless (for draft/post modes)")
  .action(async (slideshowId, opts) => {
    const store = getStore();
    try {
      const res = await publishViaTikTokStudio(store, slideshowId, {
        mediaFormat: opts.format as "video" | "photos",
        mode: opts.mode as "draft" | "review" | "post",
        headless: Boolean(opts.headless),
      });
      console.log(JSON.stringify(res, null, 2));
    } finally {
      await closeBrowser();
      store.close();
    }
  });

publishCmd
  .command("instagram <slideshowId>")
  .description("Publish as an Instagram 4:5 Carousel (auto re-rendered) or Reels video via Graph API")
  .requiredOption("--account <id>", "Connected Instagram account ID")
  .option("--format <type>", "carousel | reels", "carousel")
  .option("--keep-aspect", "Keep original slideshow aspect ratio instead of re-rendering at 4:5")
  .action(async (slideshowId, opts) => {
    const store = getStore();
    try {
      const res = await publishToInstagram(store, slideshowId, {
        accountId: opts.account,
        format: opts.format as "carousel" | "reels",
        reRenderAs4x5: !opts.keepAspect,
      });
      console.log(JSON.stringify(res, null, 2));
    } finally {
      await closeBrowser();
      store.close();
    }
  });

publishCmd
  .command("youtube-shorts <slideshowId>")
  .description("Upload MP4 directly to YouTube Shorts via Data API v3 (supports native --publish-at scheduling)")
  .requiredOption("--account <id>", "Connected YouTube account ID")
  .option("--privacy <level>", "public | unlisted | private", "public")
  .option("--publish-at <iso>", "Optional ISO-8601 future timestamp for native YouTube offline scheduling")
  .option("--category <id>", "YouTube category ID", "22")
  .action(async (slideshowId, opts) => {
    const store = getStore();
    try {
      const res = await publishToYouTubeShorts(store, slideshowId, {
        accountId: opts.account,
        privacy: opts.privacy as YouTubePrivacy,
        publishAtIso: opts.publishAt,
        categoryId: opts.category,
      });
      console.log(JSON.stringify(res, null, 2));
    } finally {
      await closeBrowser();
      store.close();
    }
  });

// ---- Schedule, Calendar & Daemon ----
const scheduleCmd = program.command("schedule").description("Schedule slideshows (offline Cloudflare Relay or local daemon)");

scheduleCmd
  .command("add <slideshowId>")
  .description("Schedule a slideshow at an ISO timestamp (e.g. 2026-11-28T18:00:00+03:00)")
  .requiredOption("--at <iso>", "ISO-8601 date/time")
  .option("--target <target>", "tiktok-api | tiktok-studio | publish-pack", "tiktok-api")
  .option("--account <id>", "Connected TikTok account ID (for tiktok-api)")
  .option("--format <type>", "photos | video", "photos")
  .option("--mode <mode>", "draft | direct", "draft")
  .option("--privacy <level>", "PUBLIC_TO_EVERYONE | SELF_ONLY | ...", "PUBLIC_TO_EVERYONE")
  .action(async (slideshowId, opts) => {
    const store = getStore();
    try {
      const scheduledAt = Date.parse(opts.at);
      if (Number.isNaN(scheduledAt)) throw new Error(`Invalid ISO timestamp: ${opts.at}`);
      const target = opts.target as PublishTarget;
      const job =
        target === "tiktok-api" && opts.account && store.getSettings().relayUrl
          ? await scheduleViaCloudflareRelay(store, slideshowId, {
              accountId: opts.account,
              scheduledAt,
              postMode: opts.mode as PublishMode,
              privacyLevel: opts.privacy as PrivacyLevel,
              mediaFormat: opts.format as "photos" | "video",
            })
          : store.createScheduledJob({
              slideshowId,
              accountId: opts.account ?? null,
              target,
              postMode: opts.mode as PublishMode,
              privacyLevel: opts.privacy as PrivacyLevel,
              mediaFormat: opts.format as "photos" | "video",
              scheduledAt,
            });
      console.log(JSON.stringify(job, null, 2));
    } finally {
      await closeBrowser();
      store.close();
    }
  });

scheduleCmd
  .command("list")
  .action(() => {
    const store = getStore();
    try {
      console.log(JSON.stringify(store.listScheduledJobs(), null, 2));
    } finally {
      store.close();
    }
  });

scheduleCmd
  .command("cancel <jobId>")
  .action(async (jobId) => {
    const store = getStore();
    try {
      console.log(JSON.stringify(await cancelScheduledJob(store, jobId), null, 2));
    } finally {
      store.close();
    }
  });

program
  .command("playbooks")
  .description("List empirically verified multi-slide consumer-app viral playbooks (6.2M Trojan Folder, 4.3M Top-3 Sandwich, 2026 Editorial Spotlight)")
  .action(() => {
    console.log(JSON.stringify(CONSUMER_APP_PLAYBOOKS, null, 2));
  });

program
  .command("calendar")
  .description("View scheduled and posted slideshows grouped by date")
  .action(() => {
    const store = getStore();
    try {
      console.log(JSON.stringify(store.getCalendar(), null, 2));
    } finally {
      store.close();
    }
  });

program
  .command("daemon")
  .description("Run the local scheduler daemon (syncs remote Cloudflare Relay + runs due local jobs)")
  .option("--once", "Run a single tick and exit")
  .option("--interval <sec>", "Poll interval in seconds", (v) => Number.parseInt(v, 10), 60)
  .action(async (opts) => {
    const store = getStore();
    if (opts.once) {
      try {
        console.log(JSON.stringify(await runSchedulerTick(store), null, 2));
      } finally {
        await closeBrowser();
        store.close();
      }
      return;
    }
    console.error(`viraliz daemon running (poll every ${opts.interval}s)...`);
    const handle = startSchedulerDaemon(store, opts.interval * 1000);
    process.on("SIGINT", () => {
      handle.stop();
      void closeBrowser().finally(() => {
        store.close();
        process.exit(0);
      });
    });
  });

// ---- Studio (Single-Owner Daemon: REST + SSE + Streamable HTTP MCP + Studio UI) ----
program
  .command("studio")
  .description("Start the Viraliz Studio daemon (REST + SSE live sync + Streamable HTTP MCP + Studio UI)")
  .option("-p, --port <port>", "Port number", (v) => Number.parseInt(v, 10), 41742)
  .action(async (opts) => {
    const rootOpts = program.opts<{ dataDir?: string }>();
    const srv = await startViralizServer({ port: opts.port, dataDir: rootOpts.dataDir });
    console.error(`Viraliz Studio listening at ${srv.url}`);
    console.error(`Streamable HTTP MCP endpoint: ${srv.mcpUrl}`);
    console.error(`Live sync active: stdio MCP clients (Claude Code / Codex / Antigravity) auto-proxy into this daemon.`);
    process.on("SIGINT", () => {
      void srv.close().finally(() => process.exit(0));
    });
    process.on("SIGTERM", () => {
      void srv.close().finally(() => process.exit(0));
    });
  });

// ---- MCP ----
const mcpCmd = program.command("mcp").description("Run the local MCP server");

mcpCmd
  .command("stdio")
  .description("Start MCP over stdio (for Antigravity, Claude Code, Cursor, Codex)")
  .action(async () => {
    const opts = program.opts<{ dataDir?: string }>();
    await startStdioMcp(opts.dataDir);
  });

mcpCmd
  .command("http")
  .description("Start Streamable HTTP MCP server on 127.0.0.1")
  .option("-p, --port <port>", "Port number", (v) => Number.parseInt(v, 10), 41742)
  .action(async (opts) => {
    const rootOpts = program.opts<{ dataDir?: string }>();
    const srv = await startHttpMcp({ port: opts.port, dataDir: rootOpts.dataDir });
    console.error(`viraliz HTTP MCP listening at ${srv.url}`);
    console.error(`Authorization: Bearer ${srv.token}`);
  });

await program.parseAsync(process.argv);
