# viraliz Cloudflare Workers + R2 Relay (\$0 Free Tier)

Self-hosted minimal backend that gives `viraliz` the exact same cloud capabilities as paid SaaS schedulers for **\$0/month** on Cloudflare's free tier:

1. **TikTok OAuth v2** (`/api/tiktok/auth`, `/callback`, `/claim`, `/refresh`) without exposing your `client_secret` on client machines.
2. **Verified-domain `PULL_FROM_URL` hosting** (`/media/<key>` backed by Cloudflare R2) required by TikTok's Photo Content Posting API.
3. **Offline Scheduled Publishing** (`*/5 * * * *` Cron Trigger) that posts on time even when your Mac is turned off, reroutes to Inbox Drafts on `reached_active_user_cap`, and deletes temporary R2 media + tokens 1 hour after posting.

## 5-Minute Deploy

```bash
cd infra/cf-relay
bun install

# 1. Create R2 bucket and KV namespace
npx wrangler r2 bucket create viraliz-media
npx wrangler kv namespace create STATE_KV
# Paste the returned KV id into wrangler.toml

# 2. Set your secrets
npx wrangler secret put RELAY_SECRET          # Any strong random string
npx wrangler secret put TIKTOK_CLIENT_KEY     # From developers.tiktok.com
npx wrangler secret put TIKTOK_CLIENT_SECRET  # From developers.tiktok.com

# 3. Set PUBLIC_BASE_URL in wrangler.toml to your verified domain and deploy
npx wrangler deploy
```

## Connect to `viraliz`

```bash
bun run cli settings set \
  --relay-url "https://relay.yourdomain.com" \
  --relay-secret "YOUR_RELAY_SECRET"

# Open https://relay.yourdomain.com/api/tiktok/auth in your browser,
# then paste the printed claim command:
bun run cli account claim --state <state> --code <code>
```
