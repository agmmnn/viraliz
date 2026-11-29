# viraliz Cloudflare Workers + KV Relay (\$0 Free Tier, No Credit Card)

Self-hosted minimal backend that gives `viraliz` the exact same cloud capabilities as paid SaaS schedulers for **\$0/month** on Cloudflare's free Workers + KV plan (no R2 subscription or credit card required):

1. **TikTok OAuth v2** (`/api/tiktok/auth`, `/callback`, `/claim`, `/refresh`) without exposing your `client_secret` on client machines.
2. **Verified-domain `PULL_FROM_URL` hosting** (`/media/<key>` backed by Cloudflare KV, up to 25 MB/file with automatic TTL) required by TikTok's Photo Content Posting API.
3. **Offline Scheduled Publishing** (`*/5 * * * *` Cron Trigger) that posts on time even when your Mac is turned off, reroutes to Inbox Drafts on `reached_active_user_cap`, and deletes temporary media + tokens 1 hour after posting.

## Option A: 1-Click Deploy in Browser (Recommended)

1. Click **[Deploy to Cloudflare Workers](https://deploy.workers.cloudflare.com/?url=https://github.com/agmmnn/viraliz/tree/main/infra/cf-relay)**.
2. Cloudflare will auto-create your `STATE_KV` namespace and deploy `viraliz-relay`.
3. In the Cloudflare dashboard → **Workers & Pages → viraliz-relay → Settings → Variables and Secrets**, add:
   - `RELAY_SECRET` — any strong random string (you'll paste this into Viraliz Studio)
   - `TIKTOK_CLIENT_KEY` — from [developers.tiktok.com](https://developers.tiktok.com)
   - `TIKTOK_CLIENT_SECRET` — from [developers.tiktok.com](https://developers.tiktok.com)
   - `PUBLIC_BASE_URL` (optional) — your custom verified domain, e.g. `https://relay.yourdomain.com`

## Option B: CLI Deploy (Wrangler)

```bash
cd infra/cf-relay
bun install

# 1. Create KV namespace
npx wrangler kv namespace create STATE_KV
# Paste the returned KV id into wrangler.toml

# 2. Set your secrets
npx wrangler secret put RELAY_SECRET          # Any strong random string
npx wrangler secret put TIKTOK_CLIENT_KEY     # From developers.tiktok.com
npx wrangler secret put TIKTOK_CLIENT_SECRET  # From developers.tiktok.com

# 3. Deploy
npx wrangler deploy
```

> **Optional R2 storage (>25 MB videos):** All 1080×1920 JPEG slides and micro-loop MP4s fit easily in KV. If you schedule large >25 MB MP4 videos, uncomment `[[r2_buckets]]` in `wrangler.toml` after enabling R2 in Cloudflare.

## Connect to `viraliz`

**In Viraliz Studio (Desktop):**
Open **Settings → Cloud Relay**, paste your Worker URL and `RELAY_SECRET`, click **Test Connection → Save Relay**, then click **Authorize TikTok in browser →** and paste the `state` and `code` shown.

**Or via CLI:**

```bash
bun run cli settings set \
  --relay-url "https://relay.yourdomain.com" \
  --relay-secret "YOUR_RELAY_SECRET"

# Open https://relay.yourdomain.com/api/tiktok/auth in your browser,
# then paste the printed claim command:
bun run cli account claim --state <state> --code <code>
```
