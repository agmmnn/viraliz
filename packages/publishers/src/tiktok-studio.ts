import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Store } from "@viraliz/core";
import {
  exportSlideshowVideo,
  renderSlideshowToDisk,
} from "@viraliz/renderer";
import { openPersistentContext } from "@viraliz/scrapers";

export interface TikTokStudioOptions {
  mediaFormat?: "video" | "photos";
  /**
   * - `draft`: clicks "Save draft" automatically
   * - `post`: clicks "Post" automatically
   * - `review`: opens a visible browser pre-uploaded with caption so you can pick trending music/schedule manually
   */
  mode?: "draft" | "post" | "review";
  headless?: boolean;
  reviewWaitMs?: number;
}

export interface TikTokStudioResult {
  ok: boolean;
  mode: "draft" | "post" | "review";
  mediaFormat: "video" | "photos";
  uploadedFiles: string[];
  screenshotPath: string;
  soundPageUrl: string | null;
  note: string;
}

/**
 * Zero-Audit TikTok Studio Web publisher using your persisted Playwright TikTok login
 * (`~/.viraliz/profiles/tiktok`). Requires no TikTok Developer App or domain.
 */
export async function publishViaTikTokStudio(
  store: Store,
  slideshowId: string,
  options?: TikTokStudioOptions,
): Promise<TikTokStudioResult> {
  let shw = store.getSlideshow(slideshowId);
  if (!shw) throw new Error(`Slideshow not found: ${slideshowId}`);

  const mediaFormat = options?.mediaFormat ?? "video";
  const mode = options?.mode ?? "draft";
  const headless = mode === "review" ? false : (options?.headless ?? false);

  let filesToUpload: string[] = [];
  if (mediaFormat === "video") {
    if (!shw.videoPath || !existsSync(shw.videoPath)) {
      const exported = await exportSlideshowVideo(store, shw.id);
      shw = store.getSlideshow(shw.id) ?? shw;
      shw.videoPath = exported.videoPath;
    }
    filesToUpload = [shw.videoPath];
  } else {
    if (
      shw.renderedFiles.length !== shw.slides.length ||
      !shw.renderedFiles.every((f) => existsSync(f))
    ) {
      shw = (await renderSlideshowToDisk(store, shw.id)).slideshow;
    }
    filesToUpload = shw.renderedFiles;
  }

  const outDir = store.paths.exportDir(shw.id);
  mkdirSync(outDir, { recursive: true });
  const screenshotPath = join(outDir, "tiktok-studio-result.png");

  const ctx = await openPersistentContext(store, "tiktok", headless);
  const page = ctx.pages()[0] ?? (await ctx.newPage());

  const fullCaption = [
    shw.caption.trim(),
    shw.hashtags.map((h) => `#${h.replace(/^#/, "")}`).join(" "),
  ]
    .filter(Boolean)
    .join(" ")
    .trim();

  try {
    await page.goto("https://www.tiktok.com/tiktokstudio/upload?from=webapp", {
      waitUntil: "domcontentloaded",
      timeout: 35_000,
    });
    await page.waitForTimeout(3500);

    if (page.url().includes("/login")) {
      await page.screenshot({ path: screenshotPath }).catch(() => {});
      throw new Error(
        "TikTok Studio requires an active login. Run `bun run cli auth tiktok` once to sign in via QR code.",
      );
    }

    const fileInput = page.locator('input[type="file"]').first();
    await fileInput.waitFor({ state: "attached", timeout: 20_000 });
    await fileInput.setInputFiles(filesToUpload);

    // Wait for TikTok Studio editor caption box to appear after upload processing
    const captionBox = page
      .locator('[contenteditable="true"], [data-e2e="caption-editor"]')
      .first();
    await captionBox.waitFor({ state: "visible", timeout: 45_000 });
    await page.waitForTimeout(1500);

    if (fullCaption) {
      await captionBox.click();
      await page.keyboard.press("Meta+A").catch(() => {});
      await page.keyboard.press("Backspace").catch(() => {});
      await page.keyboard.insertText(fullCaption);
      await page.waitForTimeout(800);
    }

    let note = "";

    if (mode === "review") {
      await page.screenshot({ path: screenshotPath }).catch(() => {});
      note =
        "Media uploaded and caption pre-filled in TikTok Studio. Review, optionally attach sound/schedule, and close the browser when finished.";
      const waitMs = options?.reviewWaitMs ?? 300_000;
      const deadline = Date.now() + waitMs;
      while (Date.now() < deadline && !page.isClosed()) {
        await new Promise((r) => setTimeout(r, 1500));
      }
    } else if (mode === "draft") {
      const draftBtn = page
        .locator('button:has-text("Save draft"), button:has-text("Draft")')
        .first();
      await draftBtn.waitFor({ state: "visible", timeout: 15_000 });
      await draftBtn.click();
      await page.waitForTimeout(4000);
      await page.screenshot({ path: screenshotPath }).catch(() => {});
      note = "Saved to TikTok Studio drafts.";
      store.updateSlideshow(shw.id, { status: "posted", postedAt: Date.now() });
    } else {
      const postBtn = page
        .locator('button[data-e2e="post_video_button"], button:has-text("Post")')
        .last();
      await postBtn.waitFor({ state: "visible", timeout: 15_000 });
      await postBtn.click();
      await page.waitForTimeout(5000);
      await page.screenshot({ path: screenshotPath }).catch(() => {});
      note = "Submitted Post in TikTok Studio.";
      store.updateSlideshow(shw.id, { status: "posted", postedAt: Date.now() });
    }

    return {
      ok: true,
      mode,
      mediaFormat,
      uploadedFiles: filesToUpload,
      screenshotPath,
      soundPageUrl: shw.music?.pageUrl ?? null,
      note,
    };
  } catch (err) {
    await page.screenshot({ path: screenshotPath }).catch(() => {});
    throw err;
  } finally {
    await ctx.close().catch(() => {});
  }
}
