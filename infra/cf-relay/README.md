# viraliz Cloudflare Workers + KV Relay (\$0 Free Tier, No Credit Card)

Self-hosted minimal backend that gives `viraliz` the exact same cloud capabilities as paid SaaS schedulers for **\$0/month** on Cloudflare's free Workers + KV plan (no R2 subscription or credit card required):

1. **TikTok OAuth v2** (`/api/tiktok/auth`, `/callback`, `/claim`, `/refresh`) without exposing your `client_secret` on client machines.
2. **Verified-domain `PULL_FROM_URL` hosting** (`/media/<key>` backed by Cloudflare KV, up to 25 MB/file with automatic TTL) required by TikTok's Photo Content Posting API.
3. **Offline Scheduled Publishing** (`*/5 * * * *` Cron Trigger) that posts on time even when your Mac is turned off, reroutes to Inbox Drafts on `reached_active_user_cap`, and deletes temporary media + tokens 1 hour after posting.

---

## Step 1: Deploy the Worker (1-Click, Free Plan)

1. Click **[Deploy to Cloudflare Workers](https://deploy.workers.cloudflare.com/?url=https://github.com/agmmnn/viraliz/tree/main/infra/cf-relay)**.
2. Cloudflare will auto-create your `STATE_KV` namespace and deploy `viraliz-relay`.
3. Copy your deployed Worker URL (for example: `https://viraliz-relay.<your-subdomain>.workers.dev`).

---

## Step 2: Create a TikTok Developer App (2 min)

1. Go to [developers.tiktok.com](https://developers.tiktok.com) → **Manage apps → Connect an app** (or switch to **Sandbox** mode to test immediately with your own TikTok account without waiting for App Review).
2. Add these two products to your app:
   - **Login Kit** (scopes: `user.info.basic`, `user.info.profile`)
   - **Content Posting API** (scopes: `video.upload`, `video.publish` — also covers Photo Mode slideshows)
3. Under **Login Kit → Web → Redirect URI**, add your exact Worker callback URL:
   ```text
   https://<your-worker-domain>/api/tiktok/callback
   ```
4. *(For Photo Mode `PULL_FROM_URL`)* Under **Content Posting API → URL properties**, verify your relay domain or URL prefix (`https://<your-worker-domain>/media/`).
5. Copy your **Client Key** and **Client Secret** from the app overview page.

---

## Step 3: Add Runtime Secrets in Cloudflare

In the Cloudflare dashboard, open **Workers & Pages → `viraliz-relay` → Settings → Variables and Secrets** (*make sure you are in **Settings → Variables and Secrets**, NOT Build variables*):

| Variable / Secret | Type | Value |
| --- | --- | --- |
| `RELAY_SECRET` | Secret | Any strong random string (you will paste this into Viraliz Studio) |
| `TIKTOK_CLIENT_KEY` | Secret | Client Key from Step 2 |
| `TIKTOK_CLIENT_SECRET` | Secret | Client Secret from Step 2 |
| `PUBLIC_BASE_URL` *(optional)* | Text | Your custom verified domain, e.g. `https://relay.yourdomain.com` |

Click **Deploy** at the bottom of the Variables and Secrets card so the new secrets take effect (~2 seconds; no git redeploy needed).

---

## Step 4: Connect to Viraliz Studio

**In Viraliz Studio (Desktop):**
1. Open **Settings → Cloud Relay**.
2. Paste your Worker URL and `RELAY_SECRET`.
3. Click **Test Connection** (should show `Connected to viraliz-relay`), then click **Save Relay**.
4. Click **1. Authorize TikTok in browser →**, approve access on TikTok, and paste the printed `state` and `code` into **Link Account**.

**Or via CLI:**

```bash
bun run cli settings set \
  --relay-url "https://viraliz-relay.<your-subdomain>.workers.dev" \
  --relay-secret "YOUR_RELAY_SECRET"

# Open https://viraliz-relay.<your-subdomain>.workers.dev/api/tiktok/auth in your browser,
# then paste the printed claim command:
bun run cli account claim --state <state> --code <code>
```

---

## Alternative: CLI Deploy (Wrangler)

```bash
cd infra/cf-relay
bun install

# 1. Create KV namespace
npx wrangler kv namespace create STATE_KV
# Paste the returned KV id into wrangler.toml

# 2. Set your secrets
npx wrangler secret put RELAY_SECRET
npx wrangler secret put TIKTOK_CLIENT_KEY
npx wrangler secret put TIKTOK_CLIENT_SECRET

# 3. Deploy
npx wrangler deploy
```

> **Optional R2 storage (>25 MB videos):** All 1080×1920 JPEG slides and micro-loop MP4s fit easily in KV. If you schedule large >25 MB MP4 videos, uncomment `[[r2_buckets]]` in `wrangler.toml` after enabling R2 in Cloudflare.
