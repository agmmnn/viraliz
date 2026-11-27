<div align="center">

<img src="docs/assets/logo.png" alt="Viraliz Logo" width="96" height="96" />

# Viraliz

### Make TikTok slideshows & micro-loops that actually look human — and ship them on autopilot.

**Open-source, local-first desktop studio + 73-tool MCP engine for viral Photo Mode carousels, 6–10s micro-loops, beat-synced MP4s, and multi-platform scheduling.**

[![Local-First](https://img.shields.io/badge/Local--First-SQLite%20%2B%20FTS5-111116?style=flat-square)](https://github.com/agmmnn/viraliz)
[![Desktop App](https://img.shields.io/badge/Desktop-macOS%20Electron%20%2B%20Web-111116?style=flat-square)](#get-started-in-30-seconds)
[![MCP Ready](https://img.shields.io/badge/MCP-73%20Tools%20%2B%20Live%20Sync-10b981?style=flat-square)](#use-it-with-your-ai-agent-live-mcp-sync)
[![Zero API Tax](https://img.shields.io/badge/AI-Claude%20%7C%20Codex%20%7C%20Gemini%20%7C%20Ollama-84cc16?style=flat-square)](#bring-your-own-ai)

<br />

<img src="docs/assets/studio-tiktok-phone.png" alt="Viraliz Studio — iPhone 18 Pro TikTok Preview" width="100%" />

</div>

---

## Stop posting AI slop.

Most AI slideshow tools spit out generic stock photos, robotic *"In today's fast-paced world—"* hooks, ugly Ken Burns zoom, and text buried under TikTok's like button. Everyone scrolls past them in 0.4 seconds.

**Viraliz** is built around what *actually* pulls millions of views in 2026:

- **Looks native to TikTok** — offline bundled `TikTok Sans`, `TikTok Display`, `TikTok Text`, authentic `Warm`, `Outline`, `Pill`, and `Glass` styles, zero forced Ken Burns zoom, and pixel-aware **Auto-Layout** that moves your text into calm, high-contrast spots inside TikTok's safe zones.
- **Preview on a real iPhone before you post** — toggle **TikTok Phone** to watch your deck auto-slide inside an iPhone 18 Pro frame in both **For You (FYP)** and **Search** views, complete with swipe gestures, captions, hashtags, and synced audio.
- **Your AI agent + your hands, live together** — ask Claude Code, Codex, Cursor, or Antigravity to draft a deck over MCP and watch it appear live on your canvas via SSE. Drag text at 60fps, swap a photo from Pinterest, hit export.
- **100% local, zero subscriptions** — everything lives in `~/.viraliz/`. Use the Claude, ChatGPT (`codex`), Gemini, or Ollama setup you already have.

<div align="center">
  <img src="docs/assets/studio-light-editor.png" alt="Viraliz Studio — Light Mode Canvas Editor" width="100%" />
  <sub><em>Crisp Light & Dark modes, pixel-exact selection handles, zero-flash 60fps text dragging, and live Anti-Slop scoring.</em></sub>
</div>

---

## Get Started in 30 Seconds

**Requirements:** [Bun](https://bun.sh) (`>= 1.2`) and `ffmpeg` (for MP4 & Beat-Sync).

```bash
git clone https://github.com/agmmnn/viraliz.git
cd viraliz
bun install
```

### Launch the Desktop App (macOS)

```bash
bun run desktop
```

### Or run in your browser

```bash
bun run studio
```

That's it. Viraliz boots a single local daemon (REST + SSE Live Sync + Streamable HTTP MCP) and opens the Studio.

---

## What's Inside the Studio?

| Workspace | What you do there |
| --- | --- |
| **Editor** | Reorder slides, drag text at 60fps with zero background flash, switch `Outline / Warm / Pill / Glass` styles, search Pinterest live, check **Safe Zones**, run **Auto-Layout**, preview in **TikTok Phone** (FYP + Search), and export 1080×1920 JPEGs or Beat-Sync MP4s. |
| **Explore** | Scrape what's *actually* popping on TikTok right now (sorted by virality ratio), study covers with Vision AI, browse saved **Viral Blueprints**, and click **Remake Blueprint** to adapt any winning format to your app in one shot. |
| **Library** | Paste any **App Store or website URL** to auto-onboard your product (icon, screenshots, niche, angle), create **Creator Personas** with locked voice profiles, and inspect **Beat-Sync Audio Timelines** on saved trending TikTok sounds. |
| **Calendar** | Schedule slideshows & micro-loops to **TikTok**, **Instagram Carousels/Reels**, **YouTube Shorts**, or export 1-click mobile **Publish Packs** (with `push-to-android.sh` ADB handoff). |

<div align="center">
  <img src="docs/assets/studio-explore.png" alt="Viraliz Explore & Viral Blueprints" width="100%" />
</div>

---

## Built-In Viral Formats

No blank-page syndrome — pick a proven format and go:

1. **6–10s Micro-Loops** — ultra-tight 1–3 slide hooks (under 32 words) designed for instant replays, with optional `--bg-video` transparent text overlay compositing onto real handheld clips.
2. **Trojan-Horse iOS App Folder** *(the 6.2M-view format)* — fetches real 600×600 Apple App Store icons and drops an organic `( my fav )` badge right over your app.
3. **2026 Editorial Magazine Spotlight** — warm off-white editorial card with lowercase serif header, iPhone screenshot mockup, and floating pastel callout pills.
4. **Beat-Sync Photo Mode** — detects musical downbeats via FFmpeg onset flux and snaps slide cuts cleanly onto the beat (respecting TikTok's `1.0s` safe zone).
5. **Anti-Slop Copy Linter** — flags AI clichés, em-dashes, hashtag spam, and robotic tone in real time across 4 human voice profiles (`genz-casual`, `observant-human`, `emotion-arc`, `coach-direct`) and 7 hook formulas.

---

## Use It with Your AI Agent (Live MCP Sync)

Viraliz ships a **73-tool MCP server**. When Viraliz Studio (or the Desktop App) is open, `stdio` MCP automatically proxies into the live daemon — so anything your agent builds shows up on your screen immediately.

Add this to **Claude Code**, **Claude Desktop**, **Codex**, **Cursor**, or **Antigravity**:

```json
{
  "mcpServers": {
    "viraliz": {
      "command": "bun",
      "args": ["run", "/absolute/path/to/viraliz/packages/mcp/src/stdio.ts"]
    }
  }
}
```

Then just prompt your agent:

> *"Onboard my app from `https://apps.apple.com/us/app/youcan/id1660982988`, explore viral gym split slideshows on TikTok, build a 6-slide deck with an iOS App Folder slide for slide 4, auto-fill candid photos, and render it."*

Watch every slide appear live in Viraliz Studio.

---

## Bring Your Own AI

Switch providers anytime right inside **New Viral Deck** (or via CLI):

```bash
bun run cli settings set --provider codex-cli     # ChatGPT subscription
bun run cli settings set --provider claude-cli    # Claude subscription
bun run cli settings set --provider gemini-cli    # Google Gemini CLI
bun run cli settings set --provider local-openai  # Ollama / LM Studio
```

---

<details>
<summary><strong>⚡ CLI Cheat Sheet</strong> (click to expand)</summary>

```bash
# Check workspace status, detected AI CLIs, and TikTok auth
bun run cli status
bun run cli auth status

# Connect TikTok research session (no QR needed if Chrome Beta remote debugging is on)
bun run cli auth import-cdp tiktok
bun run cli auth tiktok

# Onboard any consumer app from its App Store or web URL
bun run cli product onboard-url "https://apps.apple.com/us/app/youcan/id1660982988"

# Explore live viral TikTok slideshows + auto-save trending sounds
bun run cli research learn "study apps" --sort virality --max-age-days 30 --limit 5

# Generate viral graphic cards
bun run cli image ios-folder "Study AI" --apps "StudyFetch,Notion,Goodnotes,Quizlet,AnkiMobile,Obsidian" --fav "StudyFetch"
bun run cli image editorial-card "tolan" --desc "Quiet 1am check-ins." --callouts "talk while walking home|remembers last Tuesday"

# Draft, render, and export Beat-Sync MP4 (or composite onto real video)
bun run cli slideshow micro-loop "turning saved workout reels into a real gym split" --voice genz-casual --formula category-mashup
bun run cli slideshow render <slideshow-id>
bun run cli slideshow video <slideshow-id> --beat-sync
bun run cli slideshow video <slideshow-id> --format micro-loop --bg-video /path/to/clip.mp4 --sound <sound-id>

# One-command polish or Android Photo Mode handoff
bun run cli slideshow polish <slideshow-id> --beat-sync
bun run cli publish android <slideshow-id> --dry-run
```

</details>

<details>
<summary><strong>🗂️ Monorepo Structure & Dev Scripts</strong></summary>

```text
viraliz/
├── apps/
│   ├── desktop/     # Native macOS Electron shell + Bun daemon sidecar (.dmg ready)
│   ├── studio/      # React 19 + Vite + Tailwind v4 + shadcn/ui + ui-sdk + Hugeicons
│   └── cli/         # `viraliz` CLI
├── packages/
│   ├── core/        # bun:sqlite + FTS5 store, Zod schemas, 32-niche catalog, personas, sounds, fonts
│   ├── prompts/     # 4 voice profiles, 7 viral hook formulas, consumer-app playbooks, anti-slop linter
│   ├── renderer/    # Headless Playwright 1080×1920 renderer, pixel-luma Auto-Layout, FFmpeg Beat-Sync
│   ├── scrapers/    # TikTok Web research (CDP / QR), Pinterest, Unsplash, Apple App Store metadata
│   ├── ai/          # Local AI CLI runner, App Store onboarding, Explore & Learn, iOS Folder & Editorial generators
│   ├── publishers/  # TikTok API v2, Android ADB handoff, TikTok Studio, Instagram, YouTube Shorts, scheduler
│   ├── mcp/         # 73-tool MCP server (stdio auto-proxy + Streamable HTTP)
│   └── server/      # Unified Bun daemon (REST + SSE Live Sync + Job Queue + MCP + SPA hosting)
├── infra/
│   └── cf-relay/    # Optional self-hosted Cloudflare Workers + R2 relay for offline scheduling
└── skills/
    └── viraliz/SKILL.md
```

```bash
bun run desktop       # Build Studio & launch macOS Electron app
bun run desktop:dmg   # Compile Bun sidecar & package macOS .dmg
bun run studio        # Launch local daemon & open Studio in browser
bun run typecheck     # Typecheck all 11 workspace packages
bun test              # Run full E2E test suite
```

**Environment Variables:**
- `VIRALIZ_DATA_DIR` — Override default `~/.viraliz` data directory
- `VIRALIZ_CHROME_PATH` — Explicit Chrome / Chrome Beta / Chromium path
- `VIRALIZ_CHROME_CDP` — Chrome CDP URL (`auto`, `http://127.0.0.1:9222`, or `ws://...`)

</details>

---

<div align="center">
  Built with Bun, React, Playwright, FFmpeg & Electron. Local-first forever.
</div>
