/**
 * Self-hosted Cloudflare Workers + KV (+ optional R2) + Cron relay for viraliz.
 *
 * Works on Cloudflare's 100% free Workers plan (NO R2 subscription / credit card required):
 * 1. TikTok OAuth v2 client_secret (auth redirect, claim, token refresh)
 * 2. Temporary verified-domain media hosting for TikTok PHOTO PULL_FROM_URL
 *    (stored in STATE_KV by default up to 25 MiB/file with auto-TTL, or MEDIA_BUCKET R2 if bound)
 * 3. Unattended scheduled publishing via Cloudflare Cron Triggers (`*\/5 * * * *`)
 *    with automatic media + token cleanup 1 hour after posting.
 */

export interface Env {
  STATE_KV: KVNamespace;
  MEDIA_BUCKET?: R2Bucket;
  RELAY_SECRET: string;
  TIKTOK_CLIENT_KEY: string;
  TIKTOK_CLIENT_SECRET: string;
  PUBLIC_BASE_URL?: string;
}

const MAX_KV_MEDIA_BYTES = 24 * 1024 * 1024;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function putMedia(
  env: Env,
  key: string,
  req: Request,
  contentType: string,
  prefix: "now" | "scheduled",
): Promise<Response | null> {
  if (env.MEDIA_BUCKET) {
    await env.MEDIA_BUCKET.put(key, req.body, {
      httpMetadata: { contentType },
    });
    return null;
  }
  const bytes = await req.arrayBuffer();
  if (bytes.byteLength > MAX_KV_MEDIA_BYTES) {
    return json(
      {
        error:
          "File exceeds Cloudflare KV's 25 MB per-key limit. Bind an optional MEDIA_BUCKET R2 bucket in wrangler.toml for larger videos.",
      },
      413,
    );
  }
  await env.STATE_KV.put(`media:${key}`, bytes, {
    metadata: { contentType },
    expirationTtl: prefix === "now" ? 3600 : 60 * 60 * 24 * 30,
  });
  return null;
}

async function getMedia(env: Env, key: string): Promise<Response> {
  if (env.MEDIA_BUCKET) {
    const obj = await env.MEDIA_BUCKET.get(key);
    if (!obj) return json({ error: "Not found" }, 404);
    const headers = new Headers();
    obj.writeHttpMetadata(headers);
    headers.set("Cache-Control", "public, max-age=3600");
    return new Response(obj.body, { headers });
  }
  const { value, metadata } = await env.STATE_KV.getWithMetadata<{ contentType?: string }>(
    `media:${key}`,
    "arrayBuffer",
  );
  if (!value) return json({ error: "Not found" }, 404);
  return new Response(value, {
    headers: {
      "Content-Type": metadata?.contentType || "application/octet-stream",
      "Cache-Control": "public, max-age=3600",
    },
  });
}

async function deleteMedia(env: Env, keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  if (env.MEDIA_BUCKET) {
    await env.MEDIA_BUCKET.delete(keys);
    return;
  }
  await Promise.all(keys.map((k) => env.STATE_KV.delete(`media:${k}`)));
}

interface StoredJob {
  id: string;
  title: string;
  caption: string;
  imageKeys?: string[];
  videoKey?: string;
  postMode: "direct" | "draft";
  privacyLevel: string;
  autoAddMusic?: boolean;
  scheduledAt: number;
  status: "scheduled" | "running" | "posted" | "failed";
  publishId?: string | null;
  error?: string | null;
  postedAt?: number | null;
  cleanupAfter?: number | null;
  tokens?: {
    accessToken: string;
    refreshToken: string | null;
    expiresAt: number | null;
  } | null;
}

const TIKTOK_OAUTH_TOKEN_URL = "https://open.tiktokapis.com/v2/oauth/token/";
const TIKTOK_AUTH_URL = "https://www.tiktok.com/v2/auth/authorize/";
const TIKTOK_PUBLISH_CONTENT_URL = "https://open.tiktokapis.com/v2/post/publish/content/init/";
const TIKTOK_SCOPES = "user.info.basic,user.info.profile,video.upload,video.publish";

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

function baseUrl(req: Request, env: Env): string {
  return (env.PUBLIC_BASE_URL || new URL(req.url).origin).replace(/\/$/, "");
}

function authorized(req: Request, env: Env): boolean {
  const header = req.headers.get("Authorization") ?? "";
  return Boolean(env.RELAY_SECRET && header === `Bearer ${env.RELAY_SECRET}`);
}

function randomToken(bytes = 24): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return btoa(String.fromCharCode(...arr))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

async function refreshAccessToken(env: Env, refreshToken: string) {
  const res = await fetch(TIKTOK_OAUTH_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_key: env.TIKTOK_CLIENT_KEY,
      client_secret: env.TIKTOK_CLIENT_SECRET,
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    }),
  });
  const data = (await res.json()) as Record<string, unknown>;
  if (!res.ok || !data.access_token) {
    throw new Error(String(data.error_description ?? data.error ?? `Refresh failed (${res.status})`));
  }
  return data as {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
    refresh_expires_in?: number;
  };
}

async function publishScheduledJob(env: Env, origin: string, job: StoredJob): Promise<StoredJob> {
  if (!job.tokens?.accessToken) {
    return { ...job, status: "failed", error: "Missing TikTok tokens for scheduled job." };
  }

  let accessToken = job.tokens.accessToken;
  if (job.tokens.expiresAt && job.tokens.expiresAt < Date.now() + 300_000 && job.tokens.refreshToken) {
    const refreshed = await refreshAccessToken(env, job.tokens.refreshToken);
    accessToken = refreshed.access_token;
  }

  const sendPhoto = async (mode: "direct" | "draft") => {
    const photoUrls = (job.imageKeys ?? []).map((k) => `${origin}/media/${k}`);
    const direct = mode === "direct";
    const res = await fetch(TIKTOK_PUBLISH_CONTENT_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json; charset=UTF-8",
      },
      body: JSON.stringify({
        media_type: "PHOTO",
        post_mode: direct ? "DIRECT_POST" : "MEDIA_UPLOAD",
        post_info: {
          title: job.title.slice(0, 90),
          ...(job.caption ? { description: job.caption.slice(0, 4000) } : {}),
          ...(direct
            ? {
                privacy_level: job.privacyLevel || "PUBLIC_TO_EVERYONE",
                auto_add_music: Boolean(job.autoAddMusic),
              }
            : {}),
        },
        source_info: {
          source: "PULL_FROM_URL",
          photo_images: photoUrls,
          photo_cover_index: 0,
        },
      }),
    });
    const data = (await res.json()) as {
      data?: { publish_id?: string };
      error?: { code?: string; message?: string };
    };
    return { res, data };
  };

  let mode = job.postMode;
  let { data } = await sendPhoto(mode);

  // Automatic fallback to Inbox Drafts when TikTok daily direct-post user cap is hit
  if (mode === "direct" && data.error?.code === "reached_active_user_cap") {
    mode = "draft";
    ({ data } = await sendPhoto("draft"));
  }

  if (data.error?.code && data.error.code !== "ok") {
    return {
      ...job,
      status: "failed",
      error: data.error.message || data.error.code,
      tokens: null,
      cleanupAfter: Date.now() + 3_600_000,
    };
  }

  return {
    ...job,
    postMode: mode,
    status: "posted",
    publishId: data.data?.publish_id ?? null,
    postedAt: Date.now(),
    error: null,
    // Immediately wipe TikTok tokens; keep R2 images 1h so TikTok finishes pulling
    tokens: null,
    cleanupAfter: Date.now() + 3_600_000,
  };
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const origin = baseUrl(req, env);

    // 1. Public temporary media serving for TikTok PULL_FROM_URL (KV or optional R2)
    if (req.method === "GET" && url.pathname.startsWith("/media/")) {
      const key = url.pathname.slice("/media/".length);
      if (!key || key.includes("..")) return json({ error: "Invalid key" }, 400);
      return getMedia(env, key);
    }

    // 2. TikTok OAuth start (opens in system browser)
    if (req.method === "GET" && url.pathname === "/api/tiktok/auth") {
      if (!env.TIKTOK_CLIENT_KEY || !env.TIKTOK_CLIENT_SECRET) {
        const safeCallback = escapeHtml(`${origin}/api/tiktok/callback`);
        return new Response(
          `<!doctype html><html><body style="font-family:system-ui,-apple-system,sans-serif;padding:40px;max-width:640px;margin:auto;line-height:1.55;color:#111">
            <h2>TikTok App Credentials Not Configured Yet</h2>
            <p>Your <code>viraliz-relay</code> worker is running, but <code>TIKTOK_CLIENT_KEY</code> and <code>TIKTOK_CLIENT_SECRET</code> are not set in Cloudflare yet.</p>
            <ol>
              <li>Create an app at <a href="https://developers.tiktok.com" target="_blank" rel="noreferrer">developers.tiktok.com</a> (use <strong>Sandbox</strong> mode to test immediately).</li>
              <li>Add <strong>Login Kit</strong> + <strong>Content Posting API</strong> and set this Redirect URI:<br>
                <code style="display:block;margin-top:6px;background:#f4f4f6;padding:10px;border-radius:8px;word-break:break-all">${safeCallback}</code>
              </li>
              <li>In Cloudflare Dashboard → <strong>Workers &amp; Pages → Settings → Variables and Secrets</strong>, add <code>TIKTOK_CLIENT_KEY</code> and <code>TIKTOK_CLIENT_SECRET</code>, then click <strong>Deploy</strong>.</li>
              <li>Refresh this page to authorize TikTok.</li>
            </ol>
          </body></html>`,
          { status: 500, headers: { "Content-Type": "text/html; charset=utf-8" } },
        );
      }
      const state = url.searchParams.get("state") || randomToken(18);
      const redirectUri = `${origin}/api/tiktok/callback`;
      const authUrl = `${TIKTOK_AUTH_URL}?${new URLSearchParams({
        client_key: env.TIKTOK_CLIENT_KEY,
        scope: TIKTOK_SCOPES,
        response_type: "code",
        redirect_uri: redirectUri,
        state,
      })}`;
      return Response.redirect(authUrl, 302);
    }

    // 3. TikTok OAuth callback -> parks one-time claim code in KV
    if (req.method === "GET" && url.pathname === "/api/tiktok/callback") {
      const code = url.searchParams.get("code");
      const state = url.searchParams.get("state");
      if (!code || !state) return json({ error: "Missing code or state" }, 400);

      const tokenRes = await fetch(TIKTOK_OAUTH_TOKEN_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_key: env.TIKTOK_CLIENT_KEY,
          client_secret: env.TIKTOK_CLIENT_SECRET,
          code,
          grant_type: "authorization_code",
          redirect_uri: `${origin}/api/tiktok/callback`,
        }),
      });
      const token = (await tokenRes.json()) as Record<string, unknown>;
      if (!tokenRes.ok || !token.access_token) {
        return json({ error: "TikTok OAuth exchange failed", detail: token }, 400);
      }

      const profileRes = await fetch(
        "https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,username,profile_deep_link",
        { headers: { Authorization: `Bearer ${token.access_token}` } },
      );
      const profileData = (await profileRes.json().catch(() => null)) as {
        data?: { user?: Record<string, unknown> };
      } | null;

      const claimCode = randomToken(32);
      await env.STATE_KV.put(
        `claim:${state}`,
        JSON.stringify({ claimCode, token, profile: profileData?.data?.user ?? null }),
        { expirationTtl: 600 },
      );

      const safeState = escapeHtml(state);
      const safeCode = escapeHtml(claimCode);
      return new Response(
        `<!doctype html><html><body style="font-family:system-ui,-apple-system,sans-serif;padding:40px;max-width:620px;margin:auto;line-height:1.5;color:#111">
          <h2>TikTok account linked</h2>
          <p>Paste these values into <strong>Viraliz Studio → Settings → Cloud Relay → Link Account</strong>:</p>
          <p><strong>State:</strong><br><code style="display:block;background:#f4f4f6;padding:10px;border-radius:8px;word-break:break-all">${safeState}</code></p>
          <p><strong>Code:</strong><br><code style="display:block;background:#f4f4f6;padding:10px;border-radius:8px;word-break:break-all">${safeCode}</code></p>
          <p style="margin-top:24px;color:#555;font-size:13px">Or via CLI:</p>
          <pre style="background:#111;color:#fff;padding:14px;border-radius:8px;overflow:auto">bun run cli account claim --state ${safeState} --code ${safeCode}</pre>
        </body></html>`,
        { headers: { "Content-Type": "text/html; charset=utf-8" } },
      );
    }

    // All remaining routes require RELAY_SECRET bearer auth
    if (!authorized(req, env)) {
      return json({ error: "Unauthorized" }, 401);
    }

    if (req.method === "POST" && url.pathname === "/api/tiktok/claim") {
      const { state, code } = (await req.json()) as { state?: string; code?: string };
      if (!state || !code) return json({ error: "Missing state or code" }, 400);
      const raw = await env.STATE_KV.get(`claim:${state}`);
      if (!raw) return json({ error: "Claim expired or not found" }, 404);
      const stored = JSON.parse(raw) as {
        claimCode: string;
        token: unknown;
        profile: unknown;
      };
      if (stored.claimCode !== code) return json({ error: "Invalid claim code" }, 403);
      await env.STATE_KV.delete(`claim:${state}`);
      return json({ token: stored.token, profile: stored.profile });
    }

    if (req.method === "POST" && url.pathname === "/api/tiktok/refresh") {
      const { refreshToken } = (await req.json()) as { refreshToken?: string };
      if (!refreshToken) return json({ error: "Missing refreshToken" }, 400);
      return json(await refreshAccessToken(env, refreshToken));
    }

    if (req.method === "POST" && url.pathname === "/api/uploads/put") {
      const prefix = url.searchParams.get("prefix") === "scheduled" ? "scheduled" : "now";
      const ext = (url.searchParams.get("ext") || "jpg").replace(/[^a-z0-9]/gi, "");
      const key = `${prefix}/${Date.now()}-${randomToken(12)}.${ext}`;
      const contentType = req.headers.get("Content-Type") || "image/jpeg";
      const errResp = await putMedia(env, key, req, contentType, prefix);
      if (errResp) return errResp;
      return json({ key, publicUrl: `${origin}/media/${key}` });
    }

    if (req.method === "POST" && url.pathname === "/api/uploads/delete") {
      const { keys } = (await req.json()) as { keys?: string[] };
      if (Array.isArray(keys) && keys.length > 0) {
        await deleteMedia(env, keys);
      }
      return json({ deleted: keys?.length ?? 0 });
    }

    if (req.method === "POST" && url.pathname === "/api/schedule") {
      const body = (await req.json()) as Omit<StoredJob, "status">;
      const jobId = `rjob_${randomToken(10)}`;
      const job: StoredJob = {
        ...body,
        id: jobId,
        status: "scheduled",
        publishId: null,
        error: null,
        postedAt: null,
        cleanupAfter: null,
      };
      await env.STATE_KV.put(`job:${jobId}`, JSON.stringify(job), {
        expirationTtl: 60 * 60 * 24 * 30,
      });
      return json({ job: { id: job.id, status: job.status, scheduledAt: job.scheduledAt } });
    }

    if (req.method === "POST" && url.pathname === "/api/schedule/status") {
      const { ids } = (await req.json()) as { ids?: string[] };
      const jobs = [];
      for (const id of ids ?? []) {
        const raw = await env.STATE_KV.get(`job:${id}`);
        if (!raw) continue;
        const j = JSON.parse(raw) as StoredJob;
        jobs.push({
          id: j.id,
          status: j.status,
          publishId: j.publishId ?? null,
          postMode: j.postMode,
          error: j.error ?? null,
          postedAt: j.postedAt ?? null,
        });
      }
      return json({ jobs });
    }

    if (req.method === "DELETE" && url.pathname.startsWith("/api/schedule/")) {
      const id = url.pathname.slice("/api/schedule/".length);
      const raw = await env.STATE_KV.get(`job:${id}`);
      if (raw) {
        const j = JSON.parse(raw) as StoredJob;
        const keys = [...(j.imageKeys ?? []), ...(j.videoKey ? [j.videoKey] : [])];
        if (keys.length) await deleteMedia(env, keys);
        await env.STATE_KV.delete(`job:${id}`);
      }
      return json({ cancelled: true });
    }

    return json({ ok: true, service: "viraliz-relay", storage: env.MEDIA_BUCKET ? "r2" : "kv" });
  },

  async scheduled(_controller: ScheduledController, env: Env): Promise<void> {
    const origin = (env.PUBLIC_BASE_URL || "").replace(/\/$/, "");
    if (!origin) return;

    const list = await env.STATE_KV.list({ prefix: "job:" });
    const now = Date.now();

    for (const key of list.keys) {
      const raw = await env.STATE_KV.get(key.name);
      if (!raw) continue;
      const job = JSON.parse(raw) as StoredJob;

      if (job.status === "scheduled" && job.scheduledAt <= now) {
        const result = await publishScheduledJob(env, origin, job);
        await env.STATE_KV.put(key.name, JSON.stringify(result), {
          expirationTtl: 60 * 60 * 24 * 7,
        });
      } else if (job.cleanupAfter && job.cleanupAfter <= now) {
        const keys = [...(job.imageKeys ?? []), ...(job.videoKey ? [job.videoKey] : [])];
        if (keys.length) await deleteMedia(env, keys);
        await env.STATE_KV.put(
          key.name,
          JSON.stringify({ ...job, imageKeys: [], videoKey: undefined, cleanupAfter: null }),
          { expirationTtl: 60 * 60 * 24 * 7 },
        );
      }
    }
  },
};
