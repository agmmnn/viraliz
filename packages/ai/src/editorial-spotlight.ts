import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import { tmpdir } from "node:os";
import type { Asset, PlatformProfile, Store } from "@viraliz/core";
import { PLATFORM_DIMENSIONS } from "@viraliz/core";
import { getBrowser } from "@viraliz/renderer";

export type EditorialTheme = "cream-blush" | "cream-sage" | "cream-lavender" | "cream-butter";

const EDITORIAL_THEMES: Record<
  EditorialTheme,
  {
    bg: string;
    ink: string;
    mutedInk: string;
    calloutBg: string;
    calloutBorder: string;
  }
> = {
  "cream-blush": {
    bg: "#fcfbf7",
    ink: "#261c1b",
    mutedInk: "#4f4240",
    calloutBg: "#f9ecfa",
    calloutBorder: "#261c1b",
  },
  "cream-sage": {
    bg: "#fbfbf8",
    ink: "#1d261e",
    mutedInk: "#404d42",
    calloutBg: "#ebf4eb",
    calloutBorder: "#1d261e",
  },
  "cream-lavender": {
    bg: "#fbfaff",
    ink: "#221d2b",
    mutedInk: "#484057",
    calloutBg: "#efeafc",
    calloutBorder: "#221d2b",
  },
  "cream-butter": {
    bg: "#fdfcf6",
    ink: "#262218",
    mutedInk: "#524a38",
    calloutBg: "#fcf5cf",
    calloutBorder: "#262218",
  },
};

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function toDataUrl(urlOrPath?: string | null): Promise<string | null> {
  if (!urlOrPath) return null;
  if (urlOrPath.startsWith("data:")) return urlOrPath;
  if (existsSync(urlOrPath)) {
    const ext = extname(urlOrPath).toLowerCase();
    const mime = ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg";
    return `data:${mime};base64,${readFileSync(urlOrPath).toString("base64")}`;
  }
  if (!urlOrPath.startsWith("http")) return null;
  try {
    const res = await fetch(urlOrPath, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return null;
    const ct = (res.headers.get("content-type") ?? "image/jpeg").split(";")[0];
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 1024) return null;
    return `data:${ct};base64,${buf.toString("base64")}`;
  } catch {
    return null;
  }
}

/**
 * Renders a 2026 Editorial Magazine App Spotlight card (inspired by @wloverae's 120K viral format):
 * warm off-white editorial canvas, tiny uppercase running header, giant lowercase serif app title,
 * concise personal summary, sleek iPhone screenshot frame, and 2 floating pastel callout boxes.
 */
export async function generateEditorialSpotlightSlideAsset(
  store: Store,
  input: {
    appName: string;
    description: string;
    screenshotPath?: string | null;
    screenshotUrl?: string | null;
    callouts: [string, string] | string[];
    runningHeader?: string;
    handleTag?: string;
    theme?: EditorialTheme;
    platform?: PlatformProfile;
    productId?: string;
    folder?: string;
  },
): Promise<{ asset: Asset }> {
  const platform: PlatformProfile = input.platform ?? "tiktok-9x16";
  const dims = PLATFORM_DIMENSIONS[platform];
  const theme = EDITORIAL_THEMES[input.theme ?? "cream-blush"];
  const screenDataUrl = await toDataUrl(input.screenshotPath ?? input.screenshotUrl ?? null);
  const callout1 = (input.callouts[0] ?? "").trim();
  const callout2 = (input.callouts[1] ?? "").trim();
  const headerCenter = (input.runningHeader ?? "APPS THAT KEEP ME SANE").toUpperCase();
  const headerLeft = (input.handleTag ?? "PART 1").toUpperCase();

  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: ${dims.width}px;
    height: ${dims.height}px;
    overflow: hidden;
    background: ${theme.bg};
    color: ${theme.ink};
    font-family: -apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  .canvas {
    position: relative;
    width: ${dims.width}px;
    height: ${dims.height}px;
    background: ${theme.bg};
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 190px 76px 0 76px;
  }
  .running-bar {
    width: 100%;
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 24px;
    font-weight: 600;
    letter-spacing: 0.08em;
    color: ${theme.mutedInk};
    margin-bottom: 44px;
  }
  .app-title {
    font-family: "Georgia", "Times New Roman", "Didot", serif;
    font-size: 138px;
    font-weight: 400;
    letter-spacing: -0.045em;
    line-height: 0.94;
    color: ${theme.ink};
    text-align: center;
    margin-bottom: 36px;
  }
  .app-desc {
    font-size: 33px;
    line-height: 1.42;
    font-weight: 400;
    color: ${theme.mutedInk};
    text-align: center;
    max-width: 820px;
    margin-bottom: 58px;
  }
  .phone-stage {
    position: relative;
    width: 100%;
    flex: 1;
    display: flex;
    justify-content: center;
    align-items: flex-start;
  }
  .phone-frame {
    width: 520px;
    height: 980px;
    border-radius: 68px;
    background: #141418;
    padding: 18px;
    box-shadow: 0 28px 70px rgba(0, 0, 0, 0.16);
    position: relative;
  }
  .phone-notch {
    position: absolute;
    top: 30px;
    left: 50%;
    transform: translateX(-50%);
    width: 146px;
    height: 32px;
    border-radius: 20px;
    background: #09090b;
    z-index: 4;
  }
  .phone-screen {
    width: 100%;
    height: 100%;
    border-radius: 52px;
    overflow: hidden;
    background: #eceae4;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .phone-screen img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: top center;
    display: block;
  }
  .phone-placeholder {
    font-family: "Georgia", serif;
    font-size: 46px;
    color: #52525b;
    text-align: center;
    padding: 40px;
  }
  .callout {
    position: absolute;
    width: 356px;
    padding: 30px 24px 26px 24px;
    background: ${theme.calloutBg};
    border: 3px solid ${theme.calloutBorder};
    border-radius: 22px;
    font-size: 29px;
    line-height: 1.28;
    font-weight: 500;
    color: ${theme.ink};
    text-align: center;
    box-shadow: 0 12px 30px rgba(0, 0, 0, 0.08);
    z-index: 8;
  }
  .callout::before {
    content: "✶";
    position: absolute;
    top: -24px;
    left: 50%;
    transform: translateX(-50%);
    font-size: 40px;
    line-height: 1;
    color: ${theme.ink};
  }
  .callout-left {
    left: -34px;
    top: 320px;
  }
  .callout-right {
    right: -34px;
    top: 560px;
  }
</style>
</head>
<body>
  <div class="canvas">
    <div class="running-bar">
      <span>${escapeHtml(headerLeft)}</span>
      <span>${escapeHtml(headerCenter)}</span>
      <span>SAVE FOR LATER</span>
    </div>
    <div class="app-title">${escapeHtml(input.appName.toLowerCase())}</div>
    <div class="app-desc">${escapeHtml(input.description)}</div>
    <div class="phone-stage">
      <div class="phone-frame">
        <div class="phone-notch"></div>
        <div class="phone-screen">
          ${
            screenDataUrl
              ? `<img src="${screenDataUrl}" alt="${escapeHtml(input.appName)}" />`
              : `<div class="phone-placeholder">${escapeHtml(input.appName)}</div>`
          }
        </div>
      </div>
      ${callout1 ? `<div class="callout callout-left">${escapeHtml(callout1)}</div>` : ""}
      ${callout2 ? `<div class="callout callout-right">${escapeHtml(callout2)}</div>` : ""}
    </div>
  </div>
</body>
</html>`;

  const browser = await getBrowser();
  const page = await browser.newPage({
    viewport: { width: dims.width, height: dims.height },
    deviceScaleFactor: 1,
  });

  const tmpFile = join(tmpdir(), `editorial-card-${crypto.randomUUID().slice(0, 8)}.jpg`);
  try {
    await page.setContent(html, { waitUntil: "load" });
    await page.waitForTimeout(150);
    const jpeg = await page.screenshot({ type: "jpeg", quality: 94 });
    writeFileSync(tmpFile, jpeg);
  } finally {
    await page.close().catch(() => {});
  }

  const asset = store.addAssetFromFile(tmpFile, {
    folder: input.folder ?? "editorial-cards",
    origin: "generated",
    alt: `Editorial spotlight card: ${input.appName}`,
    tags: ["editorial-spotlight", input.appName.toLowerCase()],
    productId: input.productId ?? null,
  });
  try {
    unlinkSync(tmpFile);
  } catch {}

  return { asset };
}
