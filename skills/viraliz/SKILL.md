---
name: viraliz
description: Build, reverse-engineer, lint, visually verify, and render 1:1 viral TikTok photo slideshows, Instagram carousels, and MP4 slideshow videos with extracted TikTok audio & sound page links using viraliz (CLI + MCP).
---

# Viraliz — Viral Carousel & Video Remake Playbook

Use this skill whenever the user wants to study a viral TikTok photo slideshow/video link, build a 1:1 same-format remake, or produce original organic slideshows (`9:16` TikTok/Reels/Shorts, `4:5` Instagram Carousel, `1:1` Square, and H.264 MP4 videos) with `viraliz`.

Workspace root: `/Users/agm/Documents/Github/viral/viraliz`  
Local data store: `~/.viraliz/` (`viraliz.sqlite`, `library/`, `audio/`, `renders/`, `exports/`, `profiles/`)

---

## 1. End-to-End 1:1 Viral Remake Workflow

When given a reference TikTok URL (e.g. `https://www.tiktok.com/@user/photo/...` or `vm.tiktok.com/...`):

1. **Extract the reference post, slides, blueprint, AND audio:**
   ```bash
   cd /Users/agm/Documents/Github/viral/viraliz
   bun run cli blueprint extract-tiktok "<tiktok-url>" --provider codex-cli
   ```
   - Extracts all carousel slides into `~/.viraliz/library/`, saves layout/typography/hook metadata as a Blueprint in SQLite FTS5, **downloads the background MP3** to `~/.viraliz/audio/tiktok-<musicId>.mp3`, and **records the canonical TikTok Sound Page URL** (`https://www.tiktok.com/music/<slug>-<musicId>`).
   - To grab only the audio + sound page URL from any TikTok video or photo link (and optionally attach it to an existing slideshow):
     ```bash
     bun run cli audio extract "<tiktok-url>" --attach <slideshow-id>
     ```
   - **TikTok Research Auth (3 modes):**
     - **Chrome / Chrome Beta Remote-Debugging Auto-Connect (no QR):** enable `chrome://inspect/#remote-debugging`; `viraliz` auto-discovers Chrome's `DevToolsActivePort` (just like `chrome-devtools-mcp --autoConnect`). Run `bun run cli auth import-cdp tiktok` for one-time cookie import, or `bun run cli settings set --chrome-cdp auto` for live CDP mode.
     - **QR code login:** `bun run cli auth tiktok` (opens `tiktok.com/login/qrcode`, saves cookies locally).
     - **Check status:** `bun run cli auth status` (verifies persistent cookies + discovered Chrome `DevToolsActivePort` endpoints).
   - **Co-pilot with `chrome-devtools` MCP (Claude / Codex / ChatGPT / Antigravity):** when `chrome-devtools` MCP is also enabled, browse the user's open Chrome Beta session directly and pass discovered post URLs into `blueprints_extract_tiktok` / `sounds_add_tiktok`, or pipe raw TikTok API JSON from `get_network_request` into `research_ingest_payload`.
   - **Explore & Learn current viral slideshows:** `bun run cli research learn "<query>" --sort virality --max-age-days 30 --product <id>` (studies fresh viral Slide 1 covers with Vision AI, saves trending sounds with BPM to Sound Library, and extracts reusable angles).

2. **Visually inspect the downloaded original slides BEFORE drafting:**
   - Never rely solely on extracted JSON text — open 2–3 downloaded reference slides (Slide 1 Hook, one body slide, and the final CTA slide) with `read_file` to verify:
      - **Typography style:** bundled offline native TikTok fonts (`TikTok Sans`, `TikTok Display` with `1.122` tight line-height, `TikTok Text`), thick black `outline` white headers, solid white `pill` callout boxes (`color: "#09090b"`, `backgroundColor: "#ffffff"`), frosted translucent `glass-pill` boxes, or editorial `plain` serif cards.
     - **Inset overlays (`overlays[]`):** anatomy diagrams, app icons, screenshots, or cut-outs layered over the photo (note their exact `x`, `y`, `width`, `borderRadius`, and alternating left/right rhythm).
     - **Visual cohesion:** whether all slides share one consistent creator/setting/lighting palette (e.g. dark charcoal warm-lit gym) or distinct mood snapshots.

3. **Draft copy & pass the Anti-Slop Linter (target: 100/100):**
   - Respect `writing_guide` (human-first specifics, zero em-dashes, zero AI clichés like *unlock / game changer / stop scrolling / let that sink in*, zero hashtags inside slides).
   - **Hook-count rule:** If Slide 1 promises `"4 changes"` or `"5 exercises"`, make sure the deck delivers that exact count (`slideCount = 1 + N`, or `2 + N` with a CTA slide).
   - Respect product `mentionMode`: default `caption-only` keeps slides 100% value-first and mentions the product only in the caption.
   - Always verify with `bun run cli slideshow lint <id>` (or MCP `lint_copy`) until `errorCount === 0`.

4. **Source cohesive, watermark-free visuals:**
   - **Best quality for consistent creator/character or technical diagrams (e.g. fitness anatomy overlays):** generate uniform assets (same lighting, clothing, angle, pure white diagram cards with highlighted target regions) so the deck looks like one creator shot it.
   - **Best for lifestyle / mood / real-world snapshots (zero API key):**
     ```bash
     bun run cli slideshow fill-images <id> --source pinterest --provider codex-cli
     ```
     - Keep Pinterest search queries **short (2–4 concrete English words)**, e.g. `"incline dumbbell press gym"` or `"sunlit desk coffee notebook"` (long 6+ word queries often return 0 hits).
     - Guest Pinterest searches run in an ephemeral browser context so consecutive queries never hit guest-profile throttling.
     - Use Unsplash (`--source unsplash` with `UNSPLASH_ACCESS_KEY`) or AI generation (`--source ai`) when stock results are noisy.
   - **Overlay layer (`overlays[]`):** attach inset images (anatomy cards, app icons, product badges) directly on each slide with `{ imageAssetId, x, y, width, borderRadius, shadow, backgroundColor }`.

5. **Render JPEGs & MANDATORY Visual QA:**
   ```bash
   bun run cli slideshow render <id>
   ```
   - **Always visually inspect rendered slides** via `read_file` (CLI) or `slideshows_preview` (MCP) before delivering to the user!
   - Check specifically for:
     1. **Accidental watermarked or illustration stock hits** when a real photograph was expected (replace immediately!).
     2. **Text vs subject overlap** and **TikTok Photo Mode UI safe zones** (top `14%`, bottom `28%` dot indicator + control shadow + caption/sound bar, right `15%` action rail — keep primary text inside `y: 15%..70%` and `x + width/2 <= 85%`; preview with `slideshow render <id> --debug-safe-zones` or auto-fix with `slideshow optimize-layout <id>`).
     3. **Contrast & readability** (`outline` or `pill` on busy photos; subtle `scrimOpacity: 0.06–0.28` when needed).
     4. **Text accuracy vs photo** (the exercise/object shown in the photo must match the slide heading).

6. **Export MP4 Video (with Auto-Attached TikTok Audio, Beat-Sync + Sound Page Link):**
   ```bash
   bun run cli slideshow video <id> --beat-sync
   ```
   - `--beat-sync` runs local FFmpeg PCM onset/downbeat detection (`BeatTrackingData` + TikTok `AIAutoCut` `1.0s` safe zone & snap window) so slide cuts land directly on musical downbeats. Pass `--seconds 2.3 --fade 0.25` without `--beat-sync` for fixed pacing.
   - Automatically embeds the slideshow's or linked blueprint's downloaded TikTok audio (`-stream_loop -1 ... -shortest`) and outputs both:
     - `videoPath`: ready-to-upload `1080×1920` H.264 `yuv420p` MP4
     - `soundPageUrl`: the exact `https://www.tiktok.com/music/...` link so when uploading natively on TikTok mobile, the user can select the exact trending sound for algorithm attribution!
   - Pass `--audio /path/to/custom.mp3` to override or `--mute` for silent export.

---

## 2. Operational Tips & Provider Quirks

- **Check active CLI auth first:** `bun run cli status` lists installed `claude`, `codex`, `gemini`, and local OpenAI servers.
  - If `claude` returns `OAuth session expired`, either run `claude auth login` or switch default to `codex-cli` (uses ChatGPT subscription):
    ```bash
    bun run cli settings set --provider codex-cli
    ```
  - `codex exec` runs safely outside git repos via `--skip-git-repo-check --ephemeral --sandbox read-only -o <file>` (already wired in `packages/ai/src/providers.ts`).
- **MCP Integration (31 tools):**
  - Stdio: `bun run /Users/agm/Documents/Github/viral/viraliz/packages/mcp/src/stdio.ts`
  - Streamable HTTP: `bun run mcp:http` (`127.0.0.1:41742/mcp`, Bearer token in `~/.viraliz/mcp.json`).
- **Key MCP Tools (73 tools):** `status`, `auth_status`, `auth_import_cdp`, `auth_qr_signin`, `writing_guide`, `lint_copy` (voice-aware), `hooks_list` (7 proven viral hook formulas), `playbooks_list` (3 empirically verified consumer-app playbooks: 6.2M Trojan iOS Folder, 4.3M Top-3 Sandwich + Tag CTA, 2026 Editorial Spotlight), `personas_list`, `personas_create`, `sounds_list`, `sounds_add_tiktok`, `products_*`, `products_onboard_url` (App Store/Play/Web metadata + icon + screenshots + brief + niche match), `niches_list` (32 curated niches with blueprint counts), `niches_seed_blueprints` (live TikTok viral blueprint seeder), `blueprints_list`, `blueprints_extract_tiktok`, `blueprints_extract_images`, `tiktok_extract_audio`, `research_find` (`views`/`virality`/`recent` + `maxAgeDays`), `research_learn_niche` (Vision AI viral pattern synthesis + auto Sound Library), `research_ingest_payload` (`chrome-devtools` MCP JSON bridge), `research_winning_hooks`, `research_account`, `research_comments`, `research_mine_ideas`, `media_lookup`, `images_search`, `images_download`, `images_generate` (`scene`/`subtle`/`varied`/`text-card`), `images_generate_ios_folder` (6.2M frosted iOS App Folder slide with real App Store icons + `( my fav )` badge), `images_generate_editorial_card` (2026 Editorial Magazine App Spotlight card with phone frame + floating callouts), `slideshows_create`, `slideshows_generate`, `slideshows_generate_micro_loop` (1–3 slide `6–10s` viral micro-loops with `tiktok-warm` & `genz-casual`/`emotion-arc`), `slideshows_remake` (`close-copy`/`blueprint`), `slideshows_generate_batch` (2–10 decks), `slideshows_fill_images` (Vision AI filtering), `slideshows_optimize_placement` (TikTok safe-zone + pixel-luma + dynamic edge gradient), `slideshows_plan_collage`, `slideshows_render`, `slideshows_preview`, `slideshows_review` (whole-deck `lastLook` Vision QA), `slideshows_export_video` (`beatSync`, `format: "micro-loop"`, `soundId`), `slideshows_polish` (one-command full pipeline), `accounts_list`, `account_connect_instagram`, `account_connect_youtube`, `calendar`, `publish_pack` (with `push-to-android.sh`), `publish_android_draft` (ADB `SystemShareActivity` Photo Mode handoff), `publish_tiktok_api`, `publish_tiktok_studio`, `publish_instagram`, `publish_youtube_shorts`, `schedule_create`, `schedule_cancel`, `scheduler_tick`.
