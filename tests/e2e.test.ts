import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  generateEditorialSpotlightSlideAsset,
  generateIosFolderSlideAsset,
  ingestTikTokResearchPayload,
  listNichesWithBlueprintCounts,
  normalizeExtractedBlueprintRaw,
  polishSlideshow,
} from "@viraliz/ai";
import {
  getNicheById,
  NICHE_CATALOG,
  resolveFont,
  searchNiches,
  Store,
  suggestNicheDeterministic,
} from "@viraliz/core";
import { startHttpMcp } from "@viraliz/mcp";
import { startViralizServer } from "@viraliz/server";
import {
  buildBatchGenerationPrompt,
  buildCollageDecomposePrompt,
  buildDeckLastLookPrompt,
  buildMicroLoopPrompt,
  buildReferenceRedrawPrompt,
  buildRemakePrompt,
  buildTextCardRedrawPrompt,
  CONSUMER_APP_PLAYBOOKS,
  formatWinningHooksBlock,
  getViralHookFormula,
  lintSlideshowCopy,
  VIRAL_HOOK_FORMULAS,
} from "@viraliz/prompts";
import {
  buildAndroidHandoffPlan,
  buildInstagramCaption,
  buildTikTokMusicDeepLink,
  buildYouTubeShortMetadata,
  connectInstagramAccount,
  connectYouTubeAccount,
  exportPublishPack,
  handoffSlideshowToAndroid,
  planVideoChunks,
  runSchedulerTick,
  TIKTOK_ANDROID_TARGETS,
} from "@viraliz/publishers";
import {
  AI_AUTOCUT_DEFAULTS,
  buildEdgeGradientFromRgb,
  buildSlideHtml,
  clampHorizontalSafeZone,
  closeBrowser,
  computePatchStats,
  computeTikTokExposureBoost,
  detectBeatsFromMonoPcm,
  exportSlideshowVideo,
  findBestVerticalBand,
  measureBeatAlignment,
  optimizeSlideshowPlacement,
  planBeatSyncedDurations,
  PLATFORM_SAFE_ZONES,
  renderSlideshowToDisk,
} from "@viraliz/renderer";
import {
  checkAuthStatus,
  extractItemFromRehydration,
  extractTikTokCommentsFromPayload,
  extractTikTokItemsFromPayload,
  normalizeImportedCookies,
  parseAppStoreUrl,
  parseDevToolsActivePort,
  parsePlayStoreUrl,
  parseTikTokItemStruct,
  rankTikTokPosts,
} from "@viraliz/scrapers";

const tempRoot = mkdtempSync(join(tmpdir(), "viraliz-e2e-"));
const store = new Store(tempRoot);

afterAll(async () => {
  await closeBrowser();
  store.close();
  rmSync(tempRoot, { recursive: true, force: true });
});

describe("Core SQLite + FTS5", () => {
  test("seeds starter blueprints and supports FTS5 search", () => {
    const all = store.listBlueprints();
    expect(all.length).toBeGreaterThanOrEqual(2);

    const hits = store.listBlueprints({ query: "habits" });
    expect(hits.length).toBeGreaterThanOrEqual(1);
    expect(hits[0].id).toBe("bp-starter-routine-list");
  });

  test("creates and retrieves products", () => {
    const p = store.createProduct({
      name: "QuietLog",
      url: "https://example.com/quietlog",
      niche: "productivity",
      mentionMode: "caption-only",
    });
    expect(store.getProduct(p.id)?.name).toBe("QuietLog");
  });
});

describe("Anti-Slop Copy Linter", () => {
  test("flags banned AI cliches, em-dashes, contrast templates, and slide hashtags", () => {
    const report = lintSlideshowCopy({
      title: "Stop scrolling — this game changer will unlock your routine",
      caption: "Here's the thing, let that sink in.",
      slides: [
        {
          texts: [
            {
              text: "It's not laziness, it's friction. #productivity",
            },
          ],
        },
      ],
    });
    expect(report.passed).toBe(false);
    expect(report.errorCount).toBeGreaterThanOrEqual(5);
    expect(report.score).toBeLessThan(50);
    const rules = new Set(report.issues.map((i) => i.rule));
    expect(rules.has("no-em-dash")).toBe(true);
    expect(rules.has("banned-phrase")).toBe(true);
    expect(rules.has("contrast-cliche")).toBe(true);
    expect(rules.has("no-slide-hashtags")).toBe(true);
  });

  test("passes clean, concrete human copy with score 100", () => {
    const report = lintSlideshowCopy({
      title: "3 desk tweaks that cut my afternoon fatigue",
      caption: "switching to a lamp instead of overhead bulbs helped most #desksetup #deepwork",
      slides: [
        {
          texts: [{ text: "3 desk tweaks that cut my afternoon fatigue" }],
        },
        {
          texts: [{ text: "1. put the charger in another room before 10pm" }],
        },
      ],
    });
    expect(report.passed).toBe(true);
    expect(report.score).toBe(100);
    expect(report.issues).toHaveLength(0);
  });
});

describe("Headless Playwright Renderer & FFmpeg Video Export", () => {
  let slideshowId = "";

  test("renders multi-slide JPEG deck at 1080x1920", async () => {
    const shw = store.createSlideshow({
      title: "3 quiet habits for better mornings",
      caption: "tried these for two weeks straight #morningroutine #habits",
      hashtags: ["morningroutine", "habits"],
      platform: "tiktok-9x16",
      slides: [
        {
          id: "s1",
          kind: "photo",
          imageAssetId: null,
          imagePath: null,
          backgroundColor: "#141418",
          backgroundGradient: "linear-gradient(160deg, #1d2b3a 0%, #0f172a 100%)",
          fit: "cover",
          scrimOpacity: 0,
          imagePrompt: null,
          notes: null,
          texts: [
            {
              id: "t1",
              text: "3 quiet habits that fixed my mornings",
              x: 50,
              y: 44,
              width: 80,
              align: "center",
              fontFamily: "TikTok Sans",
              color: "#ffffff",
              fontScale: 1.15,
              weight: 700,
              italic: false,
              style: "outline",
              lineHeight: 1.2,
            },
          ],
        },
        {
          id: "s2",
          kind: "text-card",
          imageAssetId: null,
          imagePath: null,
          backgroundColor: "#faf8f4",
          backgroundGradient: null,
          fit: "cover",
          scrimOpacity: 0,
          imagePrompt: null,
          notes: null,
          texts: [
            {
              id: "t2",
              text: "1. drink water before coffee",
              x: 50,
              y: 38,
              width: 80,
              align: "center",
              fontFamily: "Playfair Display",
              color: "#18181b",
              fontScale: 1.05,
              weight: 700,
              italic: false,
              style: "plain",
              lineHeight: 1.2,
            },
            {
              id: "t3",
              text: "10am crash disappeared by day four",
              x: 50,
              y: 54,
              width: 76,
              align: "center",
              fontFamily: "Inter",
              color: "#ffffff",
              fontScale: 0.78,
              weight: 600,
              italic: false,
              style: "pill",
              lineHeight: 1.3,
            },
          ],
        },
      ],
    });
    slideshowId = shw.id;

    const result = await renderSlideshowToDisk(store, shw.id, {
      loadWebFonts: false,
    });
    expect(result.files).toHaveLength(2);
    for (const file of result.files) {
      expect(existsSync(file)).toBe(true);
      const bytes = readFileSync(file);
      // JPEG magic bytes FF D8 FF
      expect(bytes[0]).toBe(0xff);
      expect(bytes[1]).toBe(0xd8);
      expect(bytes[2]).toBe(0xff);
      expect(bytes.length).toBeGreaterThan(8000);
    }
  }, 30_000);

  test("exports rendered slides as an MP4 video via FFmpeg", async () => {
    const video = await exportSlideshowVideo(store, slideshowId, {
      secondsPerSlide: 1.5,
      fadeSeconds: 0.25,
    });
    expect(existsSync(video.videoPath)).toBe(true);
    expect(statSync(video.videoPath).size).toBeGreaterThan(5000);
    expect(video.slideCount).toBe(2);
    expect(video.durationSec).toBeCloseTo(2.75, 1);
  }, 30_000);
});

describe("MCP Streamable HTTP Server", () => {
  test("enforces Bearer auth and serves tools/list + lint_copy", async () => {
    const srv = await startHttpMcp({ port: 0, dataDir: tempRoot });
    try {
      const unauth = await fetch(srv.url, { method: "POST", body: "{}" });
      expect(unauth.status).toBe(401);

      const listRes = await fetch(srv.url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          Authorization: `Bearer ${srv.token}`,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/list",
          params: {},
        }),
      });
      expect(listRes.status).toBe(200);
      const rawText = await listRes.text();
      expect(rawText).toContain("slideshows_render");
      expect(rawText).toContain("slideshows_export_video");
      expect(rawText).toContain("slideshows_fill_images");
      expect(rawText).toContain("blueprints_extract_tiktok");
      expect(rawText).toContain("research_find");
      expect(rawText).toContain("research_mine_ideas");
      expect(rawText).toContain("media_lookup");
      expect(rawText).toContain("publish_pack");
      expect(rawText).toContain("publish_tiktok_api");
      expect(rawText).toContain("publish_tiktok_studio");
      expect(rawText).toContain("publish_instagram");
      expect(rawText).toContain("publish_youtube_shorts");
      expect(rawText).toContain("slideshows_remake");
      expect(rawText).toContain("slideshows_generate_batch");
      expect(rawText).toContain("slideshows_review");
      expect(rawText).toContain("slideshows_optimize_placement");
      expect(rawText).toContain("slideshows_plan_collage");
      expect(rawText).toContain("slideshows_polish");
      expect(rawText).toContain("publish_android_draft");
      expect(rawText).toContain("products_onboard_url");
      expect(rawText).toContain("niches_list");
      expect(rawText).toContain("niches_seed_blueprints");
      expect(rawText).toContain("slideshows_generate_micro_loop");
      expect(rawText).toContain("personas_create");
      expect(rawText).toContain("sounds_add_tiktok");
      expect(rawText).toContain("hooks_list");
      expect(rawText).toContain("research_winning_hooks");
      expect(rawText).toContain("calendar");
      expect(rawText).toContain("images_search");
      expect(rawText).toContain("lint_copy");
      expect(rawText).toContain("writing_guide");
    } finally {
      await srv.close();
    }
  }, 20_000);
});

describe("TikTok Post & Rehydration Parser", () => {
  test("extracts photo carousel slides, metrics, and hashtags cleanly", () => {
    const mockRehydration = {
      __DEFAULT_SCOPE__: {
        "webapp.video-detail": {
          itemInfo: {
            itemStruct: {
              id: "7633600841173208333",
              desc: "underrated wellness habits #wellness #habits",
              author: { uniqueId: "creator_demo" },
              authorStats: { followerCount: 78300 },
              stats: {
                playCount: 626500,
                diggCount: 41200,
                commentCount: 890,
                shareCount: 3100,
              },
              music: {
                id: "7566846619828718367",
                title: "original sound",
                authorName: "creator_demo",
                duration: 24,
                playUrl: "https://cdn.example.com/audio.mp3",
              },
              imagePost: {
                title: "underrated wellness habits",
                images: [
                  {
                    imageURL: {
                      urlList: [
                        "https://cdn.example.com/slide1.heic",
                        "https://cdn.example.com/slide1.jpeg",
                      ],
                    },
                  },
                  {
                    imageURL: {
                      urlList: ["https://cdn.example.com/slide2.webp"],
                    },
                  },
                ],
              },
            },
          },
        },
      },
    };

    const item = extractItemFromRehydration(mockRehydration);
    expect(item).not.toBeNull();
    const parsed = parseTikTokItemStruct(item!);
    expect(parsed?.postId).toBe("7633600841173208333");
    expect(parsed?.handle).toBe("creator_demo");
    expect(parsed?.views).toBe(626500);
    expect(parsed?.followers).toBe(78300);
    expect(parsed?.hashtags).toEqual(["wellness", "habits"]);
    expect(parsed?.slideImageUrls).toEqual([
      "https://cdn.example.com/slide1.jpeg",
      "https://cdn.example.com/slide2.webp",
    ]);
    expect(parsed?.music?.id).toBe("7566846619828718367");
    expect(parsed?.music?.pageUrl).toBe(
      "https://www.tiktok.com/music/original-sound-7566846619828718367",
    );
  });

  test("extracts search items and comment lists from TikTok API envelopes", () => {
    const items = extractTikTokItemsFromPayload({
      data: [
        {
          item: {
            id: "111",
            desc: "chest day tips #gymtok",
            author: { uniqueId: "fit1" },
            stats: { playCount: 950000 },
            imagePost: { images: [{ imageURL: { urlList: ["https://cdn.example.com/a.jpg"] } }] },
          },
        },
      ],
    });
    expect(items).toHaveLength(1);
    expect(items[0].views).toBe(950000);

    const comments = extractTikTokCommentsFromPayload({
      comments: [
        {
          cid: "c1",
          text: "part 2 with pull day please??",
          digg_count: 1420,
          reply_comment_total: 12,
          create_time: 1795700000,
          user: { unique_id: "alex99", nickname: "Alex" },
        },
      ],
    });
    expect(comments).toHaveLength(1);
    expect(comments[0].user).toBe("alex99");
    expect(comments[0].likes).toBe(1420);
  });
});

describe("Publishing, Accounts, Calendar & Scheduler", () => {
  test("plans TikTok video chunks according to 10MB / 20MB boundary rules", () => {
    expect(planVideoChunks(8 * 1024 * 1024)).toEqual({
      size: 8 * 1024 * 1024,
      chunkSize: 8 * 1024 * 1024,
      chunks: 1,
    });
    expect(planVideoChunks(35 * 1024 * 1024)).toEqual({
      size: 35 * 1024 * 1024,
      chunkSize: 10 * 1024 * 1024,
      chunks: 3,
    });
  });

  test("manages accounts, tokens, calendar, publish-pack, and local daemon tick", async () => {
    const acc = store.upsertAccount({
      platform: "tiktok",
      externalId: "open_id_demo_1",
      username: "demo.creator",
      displayName: "Demo Creator",
      tokens: { accessToken: "tok_abc", refreshToken: "ref_xyz" },
    });
    expect(store.getAccount(acc.id)?.username).toBe("demo.creator");
    expect(store.getAccountTokens(acc.id)?.accessToken).toBe("tok_abc");

    const shw = store.listSlideshows()[0];
    expect(shw).toBeDefined();
    store.updateSlideshow(shw.id, {
      music: {
        id: "7566846619828718367",
        title: "original sound",
        author: "Slowed Down Songs",
        durationSec: 21,
        pageUrl: "https://www.tiktok.com/music/original-sound-7566846619828718367",
        playUrl: null,
        localPath: null,
      },
    });

    const pack = await exportPublishPack(store, shw.id, { includeVideo: false });
    expect(existsSync(pack.captionFile)).toBe(true);
    expect(pack.soundFile && existsSync(pack.soundFile)).toBe(true);
    expect(pack.soundPageUrl).toBe(
      "https://www.tiktok.com/music/original-sound-7566846619828718367",
    );

    const job = store.createScheduledJob({
      slideshowId: shw.id,
      target: "publish-pack",
      scheduledAt: Date.now() - 1000,
    });
    const cal = store.getCalendar();
    expect(cal.length).toBeGreaterThanOrEqual(1);
    expect(cal[0].items.some((i) => i.jobId === job.id)).toBe(true);

    const tick = await runSchedulerTick(store);
    expect(tick.executedLocal).toBe(1);
    expect(store.getScheduledJob(job.id)?.status).toBe("posted");
  }, 30_000);

  test("builds Instagram Carousel captions and YouTube Shorts metadata with native publishAt scheduling", () => {
    const igAcc = connectInstagramAccount(store, {
      igUserId: "17841400000123",
      accessToken: "ig_tok_123",
      username: "@fit_demo",
    });
    expect(igAcc.platform).toBe("instagram");
    expect(igAcc.username).toBe("fit_demo");

    const igCap = buildInstagramCaption("save this before chest day", ["pushday", "#gymtok"]);
    expect(igCap).toBe("save this before chest day\n\n#pushday #gymtok");

    const ytAcc = connectYouTubeAccount(store, {
      channelId: "UC123456",
      accessToken: "ya29_demo",
      refreshToken: "1//ref",
      username: "fitdemo",
    });
    expect(ytAcc.platform).toBe("youtube");

    const ytScheduled = buildYouTubeShortMetadata(
      {
        title: "Let's build your next Push Day",
        caption: "3 sets of 8-12 on each",
        hashtags: ["pushday", "gymtok"],
      },
      { publishAtIso: "2026-12-01T18:00:00Z" },
    );
    expect(ytScheduled.snippet.tags).toContain("Shorts");
    expect(ytScheduled.snippet.description).toContain("#Shorts");
    // YouTube requires privacyStatus='private' whenever publishAt is set
    expect(ytScheduled.status.privacyStatus).toBe("private");
    expect(ytScheduled.status.publishAt).toBe("2026-12-01T18:00:00.000Z");
  });
});

describe("Advanced Prompts & Pixel-Luma Dynamic Text Placement", () => {
  test("builds winning hooks, close-copy/blueprint remake, batch, redraw, lastLook, and collage prompts", () => {
    const bp = store.listBlueprints()[0];
    const hooksBlock = formatWinningHooksBlock([
      { hook: "3 desk habits that fixed my 3pm crash", views: 2400000, handle: "demo", slideCount: 6 },
    ]);
    expect(hooksBlock).toContain("PROVEN WINNING HOOKS");
    expect(hooksBlock).toContain("2400K views");

    const closeCopy = buildRemakePrompt({ mode: "close-copy", blueprint: bp });
    expect(closeCopy.prompt).toContain("CLOSE COPY");
    const reformat = buildRemakePrompt({ mode: "blueprint", blueprint: bp, topic: "sleep hygiene" });
    expect(reformat.prompt).toContain("JUST THE BLUEPRINT");

    const batch = buildBatchGenerationPrompt({ count: 5, topic: "deep work" });
    expect(batch.prompt).toContain("batch of 5");

    expect(buildReferenceRedrawPrompt({ mode: "subtle", subject: "coffee cup" })).toContain("Recreate the attached reference");
    expect(buildTextCardRedrawPrompt({ cardStyle: "iphone-notes", heading: "Morning", bodyLines: ["Water first"] })).toContain("iOS Notes");
    expect(buildDeckLastLookPrompt({ slideCount: 5, title: "Push Day" }).prompt).toContain("weakestSlideIndex");
    expect(buildCollageDecomposePrompt({ topic: "gym bag essentials" }).prompt).toContain("pieces");
  });

  test("shifts white plain text away from bright top band into darker calmer band", () => {
    const cols = 10;
    const rows = 20;
    // Top half bright white (0.95), bottom half dark calm (0.12)
    const grid: number[] = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        grid.push(r < 10 ? 0.95 : 0.12);
      }
    }
    const topStats = computePatchStats(grid, cols, rows, { xPct: 50, yPct: 24, widthPct: 80, heightPct: 12 });
    expect(topStats.meanLuma).toBeGreaterThan(0.9);

    const best = findBestVerticalBand({
      grid,
      cols,
      rows,
      block: { x: 50, y: 24, width: 80, color: "#ffffff", style: "plain" },
      occupiedYs: [],
    });
    expect(best.improved).toBe(true);
    expect(best.y).toBeGreaterThanOrEqual(54);
    expect(best.y).toBeLessThanOrEqual(PLATFORM_SAFE_ZONES["tiktok-9x16"].maxTextY);
    expect(best.stats.meanLuma).toBeLessThan(0.25);
  });

  test("bundles offline TikTok fonts (Display/Text/Sans), glass-pill, safe-zone clamping, edge gradient, and exposure lift", () => {
    expect(resolveFont("TikTok Display").defaultLineHeight).toBe(1.122);
    expect(resolveFont("TikTok Text").localFontFaces?.length).toBe(3);
    expect(resolveFont("TikTok Sans").localFontFaces?.[0]?.file).toBe("TikTokSans-VF.otf");

    const { html } = buildSlideHtml({
      platform: "tiktok-9x16",
      loadWebFonts: false,
      showSafeZones: true,
      slide: {
        id: "s-tiktok-native",
        kind: "photo",
        imageAssetId: null,
        imagePath: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
        backgroundColor: "#111114",
        backgroundGradient: buildEdgeGradientFromRgb([120, 80, 60], [40, 30, 20]),
        fit: "contain",
        scrimOpacity: 0.1,
        exposureBoost: computeTikTokExposureBoost(0.16),
        overlays: [],
        texts: [
          {
            id: "t1",
            text: "Upper Chest Focus",
            x: 50,
            y: 22,
            width: 78,
            align: "center",
            fontFamily: "TikTok Display",
            color: "#ffffff",
            fontScale: 1.1,
            weight: 700,
            italic: false,
            style: "glass-pill",
            lineHeight: 1.2,
          },
        ],
        imagePrompt: null,
        notes: null,
      },
    });
    expect(html).toContain("@font-face { font-family: 'TikTok Display';");
    expect(html).toContain("data:font/otf;base64,");
    expect(html).toContain("backdrop-filter:blur(10px)");
    expect(html).toContain("filter:brightness(1.20)");
    expect(html).toContain("TOP UI ZONE (14%)");
    expect(html).toContain("BOTTOM INDICATOR + CAPTION + SOUND (28%)");
    expect(html).toContain("linear-gradient(180deg, rgb(102, 68, 51) 0%, rgb(34, 26, 17) 100%)");

    // Force text sitting in TikTok bottom caption zone (y=84) back inside <=70%
    const darkGrid = new Array(200).fill(0.15);
    const pulled = findBestVerticalBand({
      grid: darkGrid,
      cols: 10,
      rows: 20,
      block: { x: 50, y: 84, width: 70, color: "#ffffff", style: "pill" },
      occupiedYs: [],
      platform: "tiktok-9x16",
    });
    expect(pulled.forcedSafeZone).toBe(true);
    expect(pulled.y).toBeLessThanOrEqual(70);

    // Clamp text spilling into right 15% action rail
    const horiz = clampHorizontalSafeZone({ x: 75, width: 40, align: "left" }, "tiktok-9x16");
    expect(horiz.changed).toBe(true);
    expect(horiz.x + horiz.width / 2).toBeLessThanOrEqual(85);

    // Centered headlines keep x=50 dead-center and narrow width symmetrically to <=70%
    const centered = clampHorizontalSafeZone({ x: 50, width: 78, align: "center" }, "tiktok-9x16");
    expect(centered.x).toBe(50);
    expect(centered.width).toBe(70);

    // Outlined hook at y=27 does not jump 40+ points to the bottom edge (max +-15% drift)
    const brightTopGrid: number[] = [];
    for (let r = 0; r < 20; r++) {
      for (let c = 0; c < 10; c++) brightTopGrid.push(r < 10 ? 0.92 : 0.12);
    }
    const outlineHook = findBestVerticalBand({
      grid: brightTopGrid,
      cols: 10,
      rows: 20,
      block: { x: 50, y: 27, width: 70, color: "#ffffff", style: "outline" },
      occupiedYs: [],
      platform: "tiktok-9x16",
    });
    expect(Math.abs(outlineHook.y - 27)).toBeLessThanOrEqual(15);

    // Exposure lift only kicks in on genuinely dark (<0.28) frames
    expect(computeTikTokExposureBoost(0.45)).toBe(1.0);
    expect(computeTikTokExposureBoost(0.16)).toBe(1.2);
  });

  test("optimizeSlideshowPlacement handles mixed photo/text-card slides, contain gradients, autoExposure, broken images, and deterministic order", async () => {
    const localTemp = mkdtempSync(join(tmpdir(), "viraliz-contrast-mixed-"));
    const localStore = new Store(localTemp);
    try {
      const svgDataUrl = (topHex: string, bottomHex: string) =>
        `data:image/svg+xml;base64,${Buffer.from(
          `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920"><rect width="1080" height="960" fill="${topHex}"/><rect y="960" width="1080" height="960" fill="${bottomHex}"/></svg>`,
        ).toString("base64")}`;

      // Zero-photo deck should return early with no adjustments
      const textOnlyDeck = localStore.createSlideshow({
        title: "Text-only deck",
        platform: "tiktok-9x16",
        slides: [
          {
            id: "tc-only",
            kind: "text-card",
            imageAssetId: null,
            imagePath: null,
            backgroundColor: "#faf8f4",
            backgroundGradient: null,
            fit: "cover",
            scrimOpacity: 0,
            exposureBoost: 1.0,
            overlays: [],
            texts: [
              {
                id: "t-tc",
                text: "Just a text card",
                x: 50,
                y: 50,
                width: 70,
                align: "center",
                fontFamily: "TikTok Display",
                color: "#111114",
                fontScale: 1.0,
                weight: 700,
                italic: false,
                style: "plain",
                lineHeight: 1.2,
              },
            ],
            imagePrompt: null,
            notes: null,
          },
        ],
      });
      const textOnlyRes = await optimizeSlideshowPlacement(localStore, textOnlyDeck.id, { autoExposure: true });
      expect(textOnlyRes.adjustments).toEqual([]);

      const mixedDeck = localStore.createSlideshow({
        title: "Mixed placement regression deck",
        platform: "tiktok-9x16",
        slides: [
          {
            id: "s0-text-card",
            kind: "text-card",
            imageAssetId: null,
            imagePath: null,
            backgroundColor: "#faf8f4",
            backgroundGradient: null,
            fit: "cover",
            scrimOpacity: 0,
            exposureBoost: 1.0,
            overlays: [],
            texts: [
              {
                id: "t0",
                text: "Unchanged text card",
                x: 75,
                y: 84,
                width: 40,
                align: "left",
                fontFamily: "TikTok Display",
                color: "#111114",
                fontScale: 1.0,
                weight: 700,
                italic: false,
                style: "plain",
                lineHeight: 1.2,
              },
            ],
            imagePrompt: null,
            notes: null,
          },
          {
            id: "s1-bright-top",
            kind: "photo",
            imageAssetId: null,
            imagePath: svgDataUrl("#f5f5f5", "#141418"),
            backgroundColor: "#111114",
            backgroundGradient: null,
            fit: "cover",
            scrimOpacity: 0,
            exposureBoost: 1.0,
            overlays: [],
            texts: [
              {
                id: "t1",
                text: "Shift down & clamp left",
                x: 75,
                y: 22,
                width: 40,
                align: "left",
                fontFamily: "TikTok Display",
                color: "#ffffff",
                fontScale: 1.0,
                weight: 700,
                italic: false,
                style: "plain",
                lineHeight: 1.2,
              },
            ],
            imagePrompt: null,
            notes: null,
          },
          {
            id: "s2-contain",
            kind: "photo",
            imageAssetId: null,
            imagePath: svgDataUrl("#78503c", "#281e14"),
            backgroundColor: "#111114",
            backgroundGradient: null,
            fit: "contain",
            scrimOpacity: 0,
            exposureBoost: 1.0,
            overlays: [],
            texts: [],
            imagePrompt: null,
            notes: null,
          },
          {
            id: "s3-underexposed",
            kind: "photo",
            imageAssetId: null,
            imagePath: svgDataUrl("#101014", "#101014"),
            backgroundColor: "#111114",
            backgroundGradient: null,
            fit: "cover",
            scrimOpacity: 0,
            exposureBoost: 1.0,
            overlays: [],
            texts: [],
            imagePrompt: null,
            notes: null,
          },
          {
            id: "s4-broken-image",
            kind: "photo",
            imageAssetId: null,
            imagePath: "data:image/png;base64,not-a-valid-png",
            backgroundColor: "#111114",
            backgroundGradient: null,
            fit: "cover",
            scrimOpacity: 0,
            exposureBoost: 1.0,
            overlays: [],
            texts: [
              {
                id: "t4",
                text: "Broken image slide",
                x: 50,
                y: 22,
                width: 70,
                align: "center",
                fontFamily: "TikTok Display",
                color: "#ffffff",
                fontScale: 1.0,
                weight: 700,
                italic: false,
                style: "plain",
                lineHeight: 1.2,
              },
            ],
            imagePrompt: null,
            notes: null,
          },
          {
            id: "s5-bottom-unsafe",
            kind: "photo",
            imageAssetId: null,
            imagePath: svgDataUrl("#f5f5f5", "#141418"),
            backgroundColor: "#111114",
            backgroundGradient: null,
            fit: "cover",
            scrimOpacity: 0,
            exposureBoost: 1.0,
            overlays: [],
            texts: [
              {
                id: "t5",
                text: "Pulled out of caption zone",
                x: 50,
                y: 84,
                width: 70,
                align: "center",
                fontFamily: "TikTok Display",
                color: "#ffffff",
                fontScale: 1.0,
                weight: 700,
                italic: false,
                style: "plain",
                lineHeight: 1.2,
              },
            ],
            imagePrompt: null,
            notes: null,
          },
        ],
      });

      const res = await optimizeSlideshowPlacement(localStore, mixedDeck.id, { autoExposure: true });
      const slideIndices = res.adjustments.map((a) => a.slideIndex);
      // Deterministic ascending order, skipping text-card (0) and broken image (4)
      expect(slideIndices).toEqual([...slideIndices].sort((a, b) => a - b));
      expect(slideIndices).not.toContain(0);
      expect(slideIndices).not.toContain(4);
      expect(slideIndices).toContain(1);
      expect(slideIndices).toContain(2);
      expect(slideIndices).toContain(3);
      expect(slideIndices).toContain(5);

      const updated = localStore.getSlideshow(mixedDeck.id)!;
      // Slide 0 text-card untouched
      expect(updated.slides[0].texts[0].y).toBe(84);
      expect(updated.slides[0].texts[0].x).toBe(75);
      // Slide 1 shifted down into dark band & clamped horizontally
      expect(updated.slides[1].texts[0].y).toBeGreaterThanOrEqual(54);
      expect(updated.slides[1].texts[0].x + updated.slides[1].texts[0].width / 2).toBeLessThanOrEqual(85);
      // Slide 2 received dynamic contain gradient
      expect(updated.slides[2].backgroundGradient).toMatch(/^linear-gradient\(180deg, rgb\(/);
      // Slide 3 received autoExposure lift
      expect(updated.slides[3].exposureBoost).toBeGreaterThan(1.0);
      // Slide 5 pulled into vertical safe zone
      expect(updated.slides[5].texts[0].y).toBeLessThanOrEqual(PLATFORM_SAFE_ZONES["tiktok-9x16"].maxTextY);
    } finally {
      localStore.close();
      rmSync(localTemp, { recursive: true, force: true });
    }
  });

  test("optimizeSlideshowPlacement samples a 10-slide photo deck in parallel without a 300ms per-slide sleep", async () => {
    const localTemp = mkdtempSync(join(tmpdir(), "viraliz-contrast-perf-"));
    const localStore = new Store(localTemp);
    try {
      const brightTopDarkBottom = `data:image/svg+xml;base64,${Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920"><rect width="1080" height="960" fill="#f5f5f5"/><rect y="960" width="1080" height="960" fill="#141418"/></svg>`,
      ).toString("base64")}`;

      const makePhotoSlide = (i: number) => ({
        id: `perf-slide-${i}`,
        kind: "photo" as const,
        imageAssetId: null,
        imagePath: brightTopDarkBottom,
        backgroundColor: "#111114",
        backgroundGradient: null,
        fit: "cover" as const,
        scrimOpacity: 0,
        exposureBoost: 1.0,
        overlays: [],
        texts: [
          {
            id: `perf-text-${i}`,
            text: `Slide ${i + 1}`,
            x: 50,
            y: 22,
            width: 70,
            align: "center" as const,
            fontFamily: "TikTok Display",
            color: "#ffffff",
            fontScale: 1.0,
            weight: 700,
            italic: false,
            style: "plain" as const,
            lineHeight: 1.2,
          },
        ],
        imagePrompt: null,
        notes: null,
      });

      // Ensure Chromium is already warm even if this test is run in isolation
      const warmupDeck = localStore.createSlideshow({
        title: "Warmup 1-slide",
        platform: "tiktok-9x16",
        slides: [makePhotoSlide(0)],
      });
      await optimizeSlideshowPlacement(localStore, warmupDeck.id);

      const tenSlideDeck = localStore.createSlideshow({
        title: "10-slide parallel contrast deck",
        platform: "tiktok-9x16",
        slides: Array.from({ length: 10 }, (_, i) => makePhotoSlide(i)),
      });

      const t0 = performance.now();
      const res = await optimizeSlideshowPlacement(localStore, tenSlideDeck.id);
      const elapsedMs = performance.now() - t0;

      expect(res.adjustments).toHaveLength(10);
      expect(res.adjustments.map((a) => a.slideIndex)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
      // A 300ms per-slide sequential sleep imposes a hard >=3,000ms floor across 10 slides
      expect(elapsedMs).toBeLessThan(2500);
    } finally {
      localStore.close();
      rmSync(localTemp, { recursive: true, force: true });
    }
  });

  test("detects 120 BPM synthetic kicks and snaps slide cuts onto downbeats with lower error than fixed pacing", () => {
    // Generate 10s mono PCM @ 22050Hz with crisp 120 BPM kick pulses (every 500ms)
    const sr = 22050;
    const durSec = 10;
    const samples = new Float32Array(sr * durSec);
    for (let beat = 0; beat < 20; beat++) {
      const start = Math.round((beat * 0.5 + 0.1) * sr);
      const amp = beat % 4 === 0 ? 0.95 : 0.45; // downbeat every 2.0s
      for (let i = 0; i < Math.round(sr * 0.08) && start + i < samples.length; i++) {
        samples[start + i] = amp * Math.sin((2 * Math.PI * 95 * i) / sr) * Math.exp(-i / (sr * 0.025));
      }
    }

    const beats = detectBeatsFromMonoPcm(samples, sr);
    expect(beats.durationMs).toBe(10_000);
    expect(beats.timeMs.length).toBeGreaterThanOrEqual(15);
    expect(beats.estimatedBpm).toBeGreaterThanOrEqual(112);
    expect(beats.estimatedBpm).toBeLessThanOrEqual(128);

    const plan = planBeatSyncedDurations(beats, 5, { fadeSeconds: 0.18 });
    expect(plan.slideDurationsSec).toHaveLength(5);
    expect(plan.cutPointsSec).toHaveLength(4);
    for (const dur of plan.slideDurationsSec) {
      expect(dur).toBeGreaterThanOrEqual(AI_AUTOCUT_DEFAULTS.safeZoneSec);
    }
    const fixedCuts = [1, 2, 3, 4].map((i) => i * 2.3);
    const fixedAlign = measureBeatAlignment(fixedCuts.map((c) => c % 10), beats);
    expect(plan.avgBeatErrorMs).toBeLessThanOrEqual(fixedAlign.avgBeatErrorMs);
    expect(plan.avgBeatErrorMs).toBeLessThanOrEqual(50);
  });

  test("Phase 3: flags Photo Mode telemetry signal issues and computes reading-pace metrics", () => {
    const wall = Array.from({ length: 42 }, (_, i) => `word${i}`).join(" ");
    const report = lintSlideshowCopy({
      title: "same line",
      caption: "#gym #pushday #chest #workout #fitness #lifting #hypertrophy #gains",
      slides: [
        { kind: "photo", texts: [{ text: "4 chest day fixes" }] },
        { kind: "photo", texts: [{ text: wall }] },
      ],
    });
    const rules = report.issues.map((i) => i.rule);
    expect(rules).toContain("caption-only-hashtags");
    expect(rules).toContain("too-many-hashtags");
    expect(rules).toContain("slide-reading-pace");
    expect(report.metrics.slideCount).toBe(2);
    expect(report.metrics.hashtagCount).toBe(8);
    expect(report.metrics.captionWordsWithoutHashtags).toBe(0);
    expect(report.metrics.estimatedDeckReadSec).toBeGreaterThan(10);

    const dup = lintSlideshowCopy({
      title: "my morning desk setup",
      caption: "my morning desk setup #desk",
      slides: [{ kind: "photo", texts: [{ text: "my desk setup" }] }],
    });
    expect(dup.issues.map((i) => i.rule)).toContain("title-caption-duplicate");
  });

  test("Phase 4 & 5: builds Android SystemShareActivity handoff plan, emits push-to-android.sh, and runs one-command polishSlideshow", async () => {
    expect(buildTikTokMusicDeepLink("7566846619828718367", "main")).toBe(
      "snssdk1233://music/detail/7566846619828718367",
    );
    expect(buildTikTokMusicDeepLink("7566846619828718367", "lite")).toBe(
      "snssdk1340://music/detail/7566846619828718367",
    );

    const plan = buildAndroidHandoffPlan({
      slideshowId: "shw_demo",
      slideFiles: ["/tmp/slide-01.jpg", "/tmp/slide-02.jpg"],
      variant: "main",
      musicId: "7566846619828718367",
    });
    expect(plan.shareComponent).toBe(TIKTOK_ANDROID_TARGETS.main.component);
    expect(plan.shellScript).toContain("ACTION_SEND_MULTIPLE".replace("ACTION_", "android.intent.action."));
    expect(plan.shellScript).toContain("com.ss.android.ugc.aweme.share.SystemShareActivity");
    expect(plan.shellScript).toContain("snssdk1233://music/detail/7566846619828718367");

    const shw = store.listSlideshows()[0];
    expect(shw).toBeDefined();

    const dry = await handoffSlideshowToAndroid(store, shw.id, { dryRun: true });
    expect(dry.dryRun).toBe(true);
    expect(dry.executed).toBe(false);
    expect(dry.soundDeepLink).toBe("snssdk1233://music/detail/7566846619828718367");

    const polished = await polishSlideshow(store, shw.id, {
      runVisionReview: false,
      offline: true,
      beatSync: true,
      includeVideo: true,
      includePublishPack: true,
    });
    expect(polished.lint.metrics.slideCount).toBe(shw.slides.length);
    expect(polished.renderedFiles.length).toBe(shw.slides.length);
    expect(polished.video && existsSync(polished.video.videoPath)).toBe(true);
    expect(polished.publishPack && existsSync(polished.publishPack.androidPushScript)).toBe(true);
    const scriptText = readFileSync(polished.publishPack!.androidPushScript, "utf8");
    expect(scriptText).toContain("SystemShareActivity");
  }, 45_000);

  test("App Store URL parser, 32-niche taxonomy catalog, and deterministic niche suggestion", () => {
    expect(NICHE_CATALOG.length).toBeGreaterThanOrEqual(30);
    expect(getNicheById("gym-workout-apps")?.category).toBe("Health & body");
    expect(searchNiches("calorie").some((n) => n.id === "calorie-macro-trackers")).toBe(true);

    const parsedApp = parseAppStoreUrl("https://apps.apple.com/us/app/youcan/id1660982988?uo=4");
    expect(parsedApp).toEqual({ appId: "1660982988", country: "us", slug: "youcan" });
    expect(parsePlayStoreUrl("https://play.google.com/store/apps/details?id=com.youcan.gym")).toEqual({
      packageId: "com.youcan.gym",
    });

    const match = suggestNicheDeterministic(
      "YouCan - Gym workout planner, strength training log, hypertrophy sets and reps tracker for lifting weights",
    );
    expect(match.suggested.id).toBe("gym-workout-apps");
    expect(match.alternatives.length).toBeGreaterThanOrEqual(3);

    const catalog = listNichesWithBlueprintCounts(store, { category: "Health & body" });
    expect(catalog.length).toBeGreaterThanOrEqual(10);
    expect(catalog[0]).toHaveProperty("blueprintCount");
    expect(catalog[0]).toHaveProperty("previewBlueprints");
  });

  test("Personas, Sound Library, 7 Viral Hook Formulas, genz-casual linter, tiktok-warm style, and micro-loop MP4", async () => {
    expect(VIRAL_HOOK_FORMULAS).toHaveLength(7);
    expect(getViralHookFormula("status-swap")?.bestVoice).toBe("genz-casual");

    // Voice-aware linter: "genuinely" allowed in genz-casual, AI clichés still blocked
    const casualOk = lintSlideshowCopy({
      voiceProfile: "genz-casual",
      title: "forget your notes app",
      caption: "made my night actually #gymtok",
      slides: [{ texts: [{ text: "when your gym bro skips legs and u genuinely feel the betrayal!" }] }],
    });
    expect(casualOk.score).toBe(100);
    expect(casualOk.issues).toHaveLength(0);

    const casualSlop = lintSlideshowCopy({
      voiceProfile: "genz-casual",
      slides: [{ texts: [{ text: "unlock this game changer — stop scrolling" }] }],
    });
    expect(casualSlop.passed).toBe(false);

    // Persona + Sound Library CRUD
    const persona = store.createPersona({
      name: "Late-Night Lifter",
      niche: "gym-workout-apps",
      voiceProfile: "genz-casual",
      textStyle: "tiktok-warm",
      defaultWidthPct: 62,
      captionTemplate: "made my split actually @YouCan #gymtok",
    });
    expect(store.getPersona(persona.id)?.voiceProfile).toBe("genz-casual");

    const sound = store.saveSound({
      musicId: "7552177557798439693",
      title: "original sound",
      author: "critikalbruhh",
      niche: "gym-workout-apps",
      bpm: 100,
      durationSec: 19,
      pageUrl: "https://www.tiktok.com/music/original-sound-7552177557798439693",
    });
    expect(store.getSound("7552177557798439693")?.id).toBe(sound.id);

    // Micro-loop prompt & tiktok-warm HTML rendering
    const mlPrompt = buildMicroLoopPrompt({
      topic: "saving workout clips into a weekly split",
      persona,
      hookFormulaId: "status-swap",
    });
    expect(mlPrompt.system).toContain("GEN-Z CASUAL");
    expect(mlPrompt.prompt).toContain("NEVER show an app screenshot");

    const { html } = buildSlideHtml({
      platform: "tiktok-9x16",
      loadWebFonts: false,
      slide: {
        id: "s-warm",
        kind: "photo",
        imageAssetId: null,
        imagePath: null,
        backgroundColor: "#141418",
        backgroundGradient: null,
        fit: "cover",
        scrimOpacity: 0,
        overlays: [],
        texts: [
          {
            id: "tw1",
            text: "forget your notes app, show me your actual split",
            x: 50,
            y: 46,
            width: 62,
            align: "center",
            fontFamily: "TikTok Sans",
            color: "#ffffff",
            fontScale: 0.98,
            weight: 700,
            italic: false,
            style: "tiktok-warm",
            lineHeight: 1.2,
          },
        ],
        imagePrompt: null,
        notes: null,
      },
    });
    expect(html).toContain("color: #fef08a;");

    // Micro-loop MP4 export (6-10s loopable, static by default, plus real bg-video transparent PNG overlay test)
    const shw = store.listSlideshows()[0];
    const loopMp4 = await exportSlideshowVideo(store, shw.id, {
      format: "micro-loop",
      mute: true,
      targetTotalSec: 6.5,
    });
    expect(loopMp4.format).toBe("micro-loop");
    expect(loopMp4.backgroundVideoUsed).toBeNull();
    expect(loopMp4.durationSec).toBeCloseTo(6.5, 1);
    expect(existsSync(loopMp4.videoPath)).toBe(true);

    // Real background-video compositing: lock transparent PNG TikTok text onto a moving video clip
    const bgClip = join(tempRoot, "bg-clip.mp4");
    const proc = Bun.spawnSync([
      "ffmpeg",
      "-y",
      "-f",
      "lavfi",
      "-i",
      "color=c=#223344:s=540x960:d=2:r=30",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      bgClip,
    ]);
    expect(proc.exitCode).toBe(0);

    const bgOut = join(tempRoot, "bg-composited.mp4");
    const vidOverlay = await exportSlideshowVideo(store, shw.id, {
      format: "micro-loop",
      backgroundVideoPath: bgClip,
      mute: true,
      targetTotalSec: 3.0,
      outputPath: bgOut,
    });
    expect(vidOverlay.backgroundVideoUsed).toBe(bgClip);
    expect(existsSync(vidOverlay.videoPath)).toBe(true);
  }, 45_000);

  test("Chrome CDP auth settings, cookie import normalization, auth status, and TikTok virality/freshness ranking", async () => {
    // Settings chromeCdpUrl persistence
    const updated = store.updateSettings({ chromeCdpUrl: "http://127.0.0.1:9222" });
    expect(updated.chromeCdpUrl).toBe("http://127.0.0.1:9222");
    store.updateSettings({ chromeCdpUrl: null });
    expect(store.getSettings().chromeCdpUrl).toBeNull();

    // Cookie domain filtering + extension expirationDate / no_restriction normalization
    const futureSec = Math.floor(Date.now() / 1000) + 86400;
    const normalized = normalizeImportedCookies(
      [
        {
          name: "sessionid",
          value: "abc123",
          domain: ".tiktok.com",
          path: "/",
          expirationDate: futureSec,
          sameSite: "no_restriction",
          httpOnly: true,
        },
        {
          name: "irrelevant",
          value: "nope",
          domain: ".google.com",
          path: "/",
        },
      ],
      "tiktok",
    );
    expect(normalized).toHaveLength(1);
    expect(normalized[0]?.name).toBe("sessionid");
    expect(normalized[0]?.sameSite).toBe("None");
    expect(normalized[0]?.secure).toBe(true);
    expect(normalized[0]?.expires).toBe(futureSec);

    // Offline auth status check on clean temp store
    const auth = await checkAuthStatus(store);
    expect(auth.configuredCdpUrl).toBeNull();
    expect(auth.services).toHaveLength(2);
    expect(auth.services.find((s) => s.service === "tiktok")?.effectiveMode).toBe("anonymous");

    // createTime + viralityRatio parsing & freshness/virality ranking
    const nowSec = Math.floor(Date.now() / 1000);
    const megaOld = parseTikTokItemStruct({
      id: "1001",
      createTime: nowSec - 90 * 86400,
      author: { uniqueId: "bigacct" },
      authorStats: { followerCount: 1_000_000 },
      stats: { playCount: 2_000_000, diggCount: 50_000 },
      imagePost: { images: [{ imageURL: { urlList: ["https://cdn.example/1.jpg"] } }, { imageURL: { urlList: ["https://cdn.example/2.jpg"] } }] },
    });
    const microBreakout = parseTikTokItemStruct({
      id: "1002",
      createTime: nowSec - 3 * 86400,
      author: { uniqueId: "microcreator" },
      authorStats: { followerCount: 1_500 },
      stats: { playCount: 450_000, diggCount: 40_000 },
      imagePost: { images: [{ imageURL: { urlList: ["https://cdn.example/a.jpg"] } }, { imageURL: { urlList: ["https://cdn.example/b.jpg"] } }] },
    });
    expect(megaOld?.viralityRatio).toBe(2);
    expect(microBreakout?.viralityRatio).toBe(300);
    expect(microBreakout?.createTime).toBe((nowSec - 3 * 86400) * 1000);

    const byVirality = rankTikTokPosts([megaOld!, microBreakout!], { sortBy: "virality" });
    expect(byVirality[0]?.postId).toBe("1002");

    const freshOnly = rankTikTokPosts([megaOld!, microBreakout!], { maxAgeDays: 14 });
    expect(freshOnly).toHaveLength(1);
    expect(freshOnly[0]?.postId).toBe("1002");

    // DevToolsActivePort auto-discovery parser (Chrome 136+/144+ autoConnect format)
    const activePort = parseDevToolsActivePort("54321\n/devtools/browser/abc-123-def\n");
    expect(activePort).toEqual({
      port: 54321,
      wsPath: "/devtools/browser/abc-123-def",
      wsUrl: "ws://127.0.0.1:54321/devtools/browser/abc-123-def",
    });
    expect(parseDevToolsActivePort("not-a-port\n/bad")).toBeNull();

    // Chrome DevTools MCP bridge: ingest raw TikTok network JSON into blueprints & sounds
    const ingested = await ingestTikTokResearchPayload(store, {
      payload: JSON.stringify({
        data: [
          {
            item: {
              id: "777888999",
              createTime: nowSec - 2 * 86400,
              desc: "when u find an app that actually tracks ur split #gymtok",
              author: { uniqueId: "gymtester" },
              authorStats: { followerCount: 2000 },
              stats: { playCount: 820000, diggCount: 61000 },
              music: {
                id: "9988776655",
                title: "night drive beat",
                authorName: "djtest",
                duration: 18,
              },
              imagePost: {
                images: [
                  { imageURL: { urlList: ["https://cdn.example/s1.jpg"] } },
                  { imageURL: { urlList: ["https://cdn.example/s2.jpg"] } },
                ],
              },
            },
          },
        ],
      }),
      niche: "gym-workout-apps",
      saveBlueprints: true,
      downloadCovers: false,
      saveSounds: true,
    });
    expect(ingested.extractedCount).toBe(1);
    expect(ingested.posts[0]?.viralityRatio).toBe(410);
    expect(ingested.savedBlueprints).toHaveLength(1);
    expect(ingested.savedSounds).toHaveLength(1);
    expect(store.getSound("9988776655")?.title).toBe("night drive beat");

    // Empirical upgrades: Vision style coercion, 1-slide micro-loop 32-word cap, Consumer App Playbooks, & iOS Folder card
    expect(CONSUMER_APP_PLAYBOOKS).toHaveLength(3);
    const coerced = normalizeExtractedBlueprintRaw({
      slides: [{ role: "intro", kind: "poster", texts: [{ style: "regular", align: "middle", text: "hi" }] }],
    }) as { slides: Array<{ role: string; kind: string; texts: Array<{ style: string; align: string }> }> };
    expect(coerced.slides[0]?.role).toBe("hook");
    expect(coerced.slides[0]?.kind).toBe("photo");
    expect(coerced.slides[0]?.texts[0]?.style).toBe("plain");
    expect(coerced.slides[0]?.texts[0]?.align).toBe("center");

    const singleSlideLoop = lintSlideshowCopy({
      voiceProfile: "genz-casual",
      title: "right generation",
      caption: "made my study week actually #studytok",
      slides: [
        {
          texts: [
            {
              text: "ik i was born in the right generation bc wdym an app turns 40 lecture slides into flashcards and practice quizzes in ten seconds",
            },
          ],
        },
      ],
    });
    expect(singleSlideLoop.score).toBe(100);

    const dummyIcon = store.listAssets()[0]?.filePath;
    const folderSlide = await generateIosFolderSlideAsset(store, {
      folderTitle: "Study",
      theme: "mauve",
      apps: [
        { name: "StudyFetch", isFavorite: true, iconPath: dummyIcon },
        { name: "Notion", iconPath: dummyIcon },
        { name: "Quizlet", iconPath: dummyIcon },
      ],
    });
    expect(existsSync(folderSlide.asset.filePath)).toBe(true);
    expect(folderSlide.resolvedApps[0]?.badge).toBe("( my fav )");

    const editorialSlide = await generateEditorialSpotlightSlideAsset(store, {
      appName: "tolan",
      description: "Quiet 1am check-ins without dumping everything into a group chat.",
      callouts: ["talk while walking home", "remembers last Tuesday"],
      screenshotPath: dummyIcon,
      theme: "cream-lavender",
    });
    expect(existsSync(editorialSlide.asset.filePath)).toBe(true);
  });

  test("Unified @viraliz/server daemon: REST API, preview-html, SSE live sync, and Bearer /mcp", async () => {
    const srv = await startViralizServer({ port: 0, dataDir: tempRoot });
    try {
      const health = await fetch(`${srv.url}/api/health`).then((r) => r.json()) as { ok: boolean };
      expect(health.ok).toBe(true);

      const decks = await fetch(`${srv.url}/api/slideshows`).then((r) => r.json()) as Array<{ id: string }>;
      expect(decks.length).toBeGreaterThanOrEqual(1);

      const preview = await fetch(`${srv.url}/api/slideshows/${decks[0].id}/preview-html`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slideIndex: 0, showSafeZones: true }),
      }).then((r) => r.json()) as { html: string; width: number; height: number };
      expect(preview.width).toBe(1080);
      expect(preview.html).toContain("TOP UI ZONE");

      // Verify SSE stream delivers live store.change event
      const ac = new AbortController();
      const sseRes = await fetch(`${srv.url}/api/events`, { signal: ac.signal });
      const reader = sseRes.body!.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      const firstChunk = await reader.read();
      buf += decoder.decode(firstChunk.value);
      expect(buf).toContain("event: connected");

      srv.store.updateSlideshow(decks[0].id, { title: "Live Synced Title" });
      const secondChunk = await reader.read();
      buf += decoder.decode(secondChunk.value);
      expect(buf).toContain("event: store.change");
      expect(buf).toContain("deck.updated");
      ac.abort();

      // Verify Bearer-protected /mcp works on the exact same unified daemon
      const mcpUnauth = await fetch(srv.mcpUrl, { method: "POST", body: "{}" });
      expect(mcpUnauth.status).toBe(401);
    } finally {
      await srv.close();
    }
  });
});
