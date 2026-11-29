<div align="center">

<img src="docs/assets/logo.png" alt="Viraliz" width="96" height="96" />

# Viraliz

### Make TikTok slideshows that don't look like AI made them.

A little local studio for your app's TikTok. Find what's going viral, remix it for your product, preview it in an iPhone mockup, ship it.

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/studio-dark.png" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/studio-light.png" />
  <img src="docs/assets/studio-light.png" alt="Viraliz Studio" width="100%" />
</picture>

</div>

## The vibe

You built an app. Now you need to post on TikTok every day. Ugh.

Viraliz does the boring part:

- 🔍 **Spies on what's working.** Pulls the slideshows blowing up in your niche right now, sorted by how viral they actually are.
- ♻️ **Remixes winners for your app.** One click turns a viral format into your own deck, with your app's name, icon and screenshots.
- 📱 **Previews it in an iPhone mockup.** For You feed, Search view, swipe, captions, music. See it before your followers do.
- ✍️ **Writes like a human.** No "In today's fast-paced world". A built-in linter yells at AI cliches until your hook sounds like a person.
- 🎵 **Cuts on the beat.** Drop a trending sound and slides snap to the downbeat.
- 🚀 **Ships it.** TikTok, Instagram, YouTube Shorts, or straight to your Android phone as a Photo Mode draft.

Everything stays on your machine. No account, no subscription, no cloud.

## Formats that already work

Pick one, fill in your app, done.

| Format | What it is |
| --- | --- |
| **iOS App Folder** | A home screen folder of real apps with yours marked `( my fav )`. The sneaky classic. |
| **Editorial Spotlight** | Soft magazine card, your screenshot in a phone, cute floating callouts. |
| **Top 3 Sandwich** | Your app hidden between two big names. "tag someone who needs this". |
| **Micro-Loop** | 1 to 3 slides, 6 to 10 seconds, built to get rewatched. Works on top of real video too. |
| **Beat-Sync Photo Mode** | Classic carousel, cuts land on the music. |

## Get it running

You need [Bun](https://bun.sh) and `ffmpeg`.

```bash
git clone https://github.com/agmmnn/viraliz.git
cd viraliz
bun install
```

Open the Mac app:

```bash
bun run desktop
```

Or just use it in your browser:

```bash
bun run studio
```

## Let your AI drive

Viraliz comes with an MCP server. Hook it up to Claude Code, Codex, Cursor or whatever you use, keep the studio open, and watch decks show up on your screen while your agent builds them.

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

Then just ask:

> *"Onboard my app from its App Store link, find what's viral in gym TikTok this month, and make me a 6 slide deck with an iOS folder on slide 4."*

## Bring your own brain

Viraliz uses the AI you already pay for. Claude, ChatGPT (via `codex`), Gemini, or a local model through Ollama / LM Studio. Switch it in the app or:

```bash
bun run cli settings set --provider claude-cli
```

<details>
<summary><strong>CLI cheat sheet</strong></summary>

```bash
bun run cli status                                   # what's connected
bun run cli auth import-cdp tiktok                   # reuse your Chrome TikTok login
bun run cli product onboard-url "<app store url>"    # add your app
bun run cli research learn "study apps" --sort virality --limit 5
bun run cli image ios-folder "Study AI" --apps "Notion,Quizlet,Goodnotes" --fav "Quizlet"
bun run cli slideshow micro-loop "turning saved workout reels into a real gym split"
bun run cli slideshow render <id>
bun run cli slideshow video <id> --beat-sync
bun run cli publish android <id> --dry-run
```

</details>

<details>
<summary><strong>For contributors</strong></summary>

```text
apps/
  desktop/     Electron shell for macOS
  studio/      React UI
  cli/         viraliz CLI
packages/
  core/        SQLite store, schemas, niches, personas, sounds
  prompts/     voices, hook formulas, anti-slop linter
  renderer/    Playwright renderer + FFmpeg video & beat-sync
  scrapers/    TikTok, Pinterest, Unsplash, App Store
  ai/          generation, onboarding, explore & learn
  publishers/  TikTok, Instagram, YouTube, Android, scheduler
  mcp/         MCP server
  server/      local daemon (REST, live sync, jobs)
infra/cf-relay Cloudflare relay for scheduled posting (optional)
```

```bash
bun run typecheck
bun test
bun run desktop:dmg
```

Data lives in `~/.viraliz/`. Override with `VIRALIZ_DATA_DIR`.

</details>

<details>
<summary><strong>Optional: Self-hosted Cloudflare Relay (\$0 free tier)</strong></summary>

Viraliz runs **100% locally** for Wi-Fi QR phone transfer, MP4/JPEG export, Publish Packs, and TikTok Studio drafts.

If you also want **unattended offline scheduled posting** (posts even while your Mac is asleep) or **TikTok / Instagram Direct API** publishing, you can deploy the optional Workers + KV relay on Cloudflare's free tier (no credit card or R2 subscription required):

- Setup guide: [`infra/cf-relay/README.md`](infra/cf-relay/README.md)
- Then paste your Relay URL & Secret in **Viraliz Studio → Settings → Cloud Relay** (or run `bun run cli settings set --relay-url ... --relay-secret ...`).

</details>

<div align="center">
<br />
Made with Bun, React, Playwright and FFmpeg. Runs on your laptop, forever.
</div>
