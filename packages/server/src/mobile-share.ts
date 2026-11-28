import { randomBytes } from "node:crypto";
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { networkInterfaces } from "node:os";
import { basename, extname } from "node:path";
import type { Slideshow } from "@viraliz/core";
import QRCode from "qrcode";

interface SharedFile {
  name: string;
  path: string;
  kind: "slide" | "video";
  mime: string;
}

interface ShareSession {
  token: string;
  deckId: string;
  title: string;
  caption: string;
  hashtags: string[];
  soundTitle: string | null;
  soundUrl: string | null;
  files: SharedFile[];
  expiresAt: number;
}

export function detectLanIpv4(): string {
  const nets = networkInterfaces();
  const preferred: string[] = [];
  const fallback: string[] = [];
  for (const [name, addrs] of Object.entries(nets)) {
    for (const addr of addrs ?? []) {
      if (addr.family !== "IPv4" || addr.internal) continue;
      if (addr.address.startsWith("169.254.")) continue;
      if (/^(en0|en1|wlan|wi-fi|eth0)/i.test(name)) {
        preferred.push(addr.address);
      } else {
        fallback.push(addr.address);
      }
    }
  }
  return preferred[0] ?? fallback[0] ?? "127.0.0.1";
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderMobileGalleryHtml(session: ShareSession): string {
  const fullCaption = [
    session.caption.trim(),
    session.hashtags.map((h) => `#${h.replace(/^#/, "")}`).join(" "),
  ]
    .filter(Boolean)
    .join("\n\n");

  const videoFileIndex = session.files.findIndex((f) => f.kind === "video");
  const slideItems = session.files
    .map((f, idx) => ({ f, idx }))
    .filter(({ f }) => f.kind === "slide");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"/>
<title>${escapeHtml(session.title)} — Viraliz Phone Handoff</title>
<style>
  * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
  body {
    margin: 0;
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif;
    background: #0a0a0d;
    color: #f4f4f6;
    padding: 20px 16px 48px;
    max-width: 540px;
    margin-inline: auto;
  }
  .badge {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    font-weight: 600;
    color: #a1a1aa;
    background: rgba(255,255,255,0.06);
    border: 1px solid rgba(255,255,255,0.1);
    padding: 4px 10px;
    border-radius: 999px;
  }
  h1 { font-size: 22px; line-height: 1.25; margin: 12px 0 4px; letter-spacing: -0.02em; }
  .sub { font-size: 13px; color: #a1a1aa; margin: 0 0 18px; }
  .card {
    background: #141418;
    border: 1px solid rgba(255,255,255,0.09);
    border-radius: 16px;
    padding: 14px;
    margin-bottom: 14px;
  }
  .card-title { font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.06em; color: #a1a1aa; margin-bottom: 8px; }
  .caption-box {
    font-size: 14px;
    line-height: 1.5;
    white-space: pre-wrap;
    color: #e4e4e7;
    background: rgba(255,255,255,0.03);
    border-radius: 10px;
    padding: 10px 12px;
    margin-bottom: 10px;
  }
  .btn {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    width: 100%;
    padding: 12px 16px;
    border-radius: 12px;
    border: 0;
    font-size: 15px;
    font-weight: 600;
    cursor: pointer;
    text-decoration: none;
    background: #fafafa;
    color: #09090b;
  }
  .btn.secondary {
    background: rgba(255,255,255,0.09);
    color: #fafafa;
    margin-top: 8px;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }
  .slide-card {
    background: #141418;
    border: 1px solid rgba(255,255,255,0.09);
    border-radius: 14px;
    overflow: hidden;
    display: flex;
    flex-direction: column;
  }
  .slide-card img {
    width: 100%;
    aspect-ratio: 9 / 16;
    object-fit: cover;
    display: block;
    background: #000;
  }
  .slide-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 8px 10px;
    font-size: 12px;
    color: #d4d4d8;
  }
  .slide-foot a {
    color: #38bdf8;
    font-weight: 600;
    text-decoration: none;
  }
  .tip { font-size: 12px; color: #71717a; text-align: center; margin-top: 18px; line-height: 1.5; }
</style>
</head>
<body>
  <span class="badge">Viraliz · Local Wi-Fi Transfer</span>
  <h1>${escapeHtml(session.title)}</h1>
  <p class="sub">${slideItems.length} slides${videoFileIndex >= 0 ? " · MP4 ready" : ""} · Press & hold any image to Save to Photos</p>

  ${
    fullCaption
      ? `<div class="card">
    <div class="card-title">Caption & Hashtags</div>
    <div class="caption-box" id="cap">${escapeHtml(fullCaption)}</div>
    <button class="btn" id="copy-btn" onclick="copyCaption()">Copy Caption + Hashtags</button>
    ${
      session.soundUrl
        ? `<a class="btn secondary" href="${escapeHtml(session.soundUrl)}" target="_blank" rel="noopener">Open TikTok Sound: ${escapeHtml(session.soundTitle || "Original Sound")}</a>`
        : ""
    }
  </div>`
      : session.soundUrl
        ? `<div class="card">
    <a class="btn secondary" href="${escapeHtml(session.soundUrl)}" target="_blank" rel="noopener">Open TikTok Sound: ${escapeHtml(session.soundTitle || "Original Sound")}</a>
  </div>`
        : ""
  }

  ${
    videoFileIndex >= 0
      ? `<div class="card">
    <div class="card-title">MP4 Video</div>
    <a class="btn" href="/s/${session.token}/file/${videoFileIndex}?download=1" download="${escapeHtml(session.files[videoFileIndex].name)}">Download MP4 Video</a>
  </div>`
      : ""
  }

  <div class="grid">
    ${slideItems
      .map(
        ({ f, idx }, order) => `<div class="slide-card">
      <a href="/s/${session.token}/file/${idx}" target="_blank">
        <img src="/s/${session.token}/file/${idx}" alt="Slide ${order + 1}" loading="lazy"/>
      </a>
      <div class="slide-foot">
        <span>Slide ${order + 1}</span>
        <a href="/s/${session.token}/file/${idx}?download=1" download="${escapeHtml(f.name)}">Save</a>
      </div>
    </div>`,
      )
      .join("")}
  </div>

  <p class="tip">Served directly over your local Wi-Fi from Viraliz Desktop. Nothing is uploaded to the cloud. Link expires automatically in 30 minutes.</p>

<script>
function copyCaption() {
  var text = document.getElementById('cap').innerText;
  var btn = document.getElementById('copy-btn');
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(function() {
      btn.textContent = 'Copied!';
      setTimeout(function() { btn.textContent = 'Copy Caption + Hashtags'; }, 1800);
    });
  } else {
    var ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    btn.textContent = 'Copied!';
    setTimeout(function() { btn.textContent = 'Copy Caption + Hashtags'; }, 1800);
  }
}
</script>
</body>
</html>`;
}

/**
 * Ephemeral, strictly token-gated read-only LAN HTTP server for Wireless Phone Handoff.
 * Keeps the main Viraliz daemon + MCP strictly bound to 127.0.0.1 while exposing ONLY
 * the explicitly shared deck's rendered JPEGs/MP4 to the user's phone on the same Wi-Fi.
 */
export class MobileShareManager {
  private server: Server | null = null;
  private port: number | null = null;
  private sessions = new Map<string, ShareSession>();
  private cleanupTimer: ReturnType<typeof setInterval> | null = null;

  private pruneExpired(): void {
    const now = Date.now();
    for (const [token, sess] of this.sessions) {
      if (sess.expiresAt <= now) {
        this.sessions.delete(token);
      }
    }
  }

  private async ensureServer(): Promise<number> {
    if (this.server && this.port) return this.port;

    const srv = createServer((req, res) => {
      this.pruneExpired();
      const url = new URL(req.url ?? "/", "http://localhost");
      const method = (req.method ?? "GET").toUpperCase();
      if (method !== "GET") {
        res.writeHead(405);
        res.end("Method Not Allowed");
        return;
      }

      const galleryMatch = /^\/s\/([A-Za-z0-9_-]+)\/?$/.exec(url.pathname);
      if (galleryMatch) {
        const sess = this.sessions.get(galleryMatch[1]);
        if (!sess) {
          res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("Share link expired or invalid. Generate a fresh QR code in Viraliz.");
          return;
        }
        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
        });
        res.end(renderMobileGalleryHtml(sess));
        return;
      }

      const fileMatch = /^\/s\/([A-Za-z0-9_-]+)\/file\/(\d+)$/.exec(url.pathname);
      if (fileMatch) {
        const sess = this.sessions.get(fileMatch[1]);
        const idx = Number.parseInt(fileMatch[2], 10);
        const item = sess?.files[idx];
        if (!sess || !item || !existsSync(item.path)) {
          res.writeHead(404);
          res.end("File not found");
          return;
        }
        const st = statSync(item.path);
        const asDownload = url.searchParams.get("download") === "1";
        res.writeHead(200, {
          "Content-Type": item.mime,
          "Content-Length": String(st.size),
          "Cache-Control": "no-cache",
          ...(asDownload
            ? { "Content-Disposition": `attachment; filename="${item.name.replace(/"/g, "")}"` }
            : {}),
        });
        createReadStream(item.path).pipe(res);
        return;
      }

      res.writeHead(404);
      res.end("Not found");
    });

    await new Promise<void>((resolveListen, rejectListen) => {
      srv.once("error", rejectListen);
      srv.listen(0, "0.0.0.0", () => resolveListen());
    });

    const addr = srv.address();
    const boundPort = typeof addr === "object" && addr ? addr.port : 0;
    this.server = srv;
    this.port = boundPort;
    this.cleanupTimer = setInterval(() => this.pruneExpired(), 60_000);
    return boundPort;
  }

  async createShare(
    slideshow: Slideshow,
    options?: { exportDir?: string },
  ): Promise<{
    url: string;
    lanIp: string;
    port: number;
    qrSvg: string;
    expiresAt: number;
    exportDir: string | null;
    slideCount: number;
    hasVideo: boolean;
    files: Array<{ name: string; path: string; kind: "slide" | "video" }>;
  }> {
    const port = await this.ensureServer();
    const lanIp = detectLanIpv4();
    const token = randomBytes(12).toString("base64url");

    const files: SharedFile[] = [];
    for (const filePath of slideshow.renderedFiles) {
      if (!existsSync(filePath)) continue;
      const ext = extname(filePath).toLowerCase();
      files.push({
        name: basename(filePath),
        path: filePath,
        kind: "slide",
        mime: ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg",
      });
    }
    if (slideshow.videoPath && existsSync(slideshow.videoPath)) {
      files.push({
        name: basename(slideshow.videoPath),
        path: slideshow.videoPath,
        kind: "video",
        mime: "video/mp4",
      });
    }

    const expiresAt = Date.now() + 30 * 60_000;
    this.sessions.set(token, {
      token,
      deckId: slideshow.id,
      title: slideshow.title,
      caption: slideshow.caption,
      hashtags: slideshow.hashtags,
      soundTitle: slideshow.music?.title ?? null,
      soundUrl: slideshow.music?.pageUrl ?? null,
      files,
      expiresAt,
    });

    const url = `http://${lanIp}:${port}/s/${token}`;
    const qrSvg = await QRCode.toString(url, {
      type: "svg",
      margin: 1,
      width: 220,
      color: { dark: "#09090b", light: "#ffffff" },
    });

    return {
      url,
      lanIp,
      port,
      qrSvg,
      expiresAt,
      exportDir: options?.exportDir ?? null,
      slideCount: files.filter((f) => f.kind === "slide").length,
      hasVideo: files.some((f) => f.kind === "video"),
      files: files.map((f) => ({ name: f.name, path: f.path, kind: f.kind })),
    };
  }

  async close(): Promise<void> {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
    this.sessions.clear();
    if (this.server) {
      const srv = this.server;
      this.server = null;
      this.port = null;
      await new Promise<void>((r) => srv.close(() => r()));
    }
  }
}
