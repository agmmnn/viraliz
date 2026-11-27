import { chmodSync, copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { Store } from "@viraliz/core";
import {
  exportSlideshowVideo,
  renderSlideshowToDisk,
} from "@viraliz/renderer";
import { buildAndroidHandoffPlan, buildTikTokMusicDeepLink } from "./android-adb.ts";

export interface PublishPackResult {
  packDir: string;
  slides: string[];
  videoPath: string | null;
  captionFile: string;
  soundFile: string | null;
  soundPageUrl: string | null;
  androidSoundDeepLink: string | null;
  androidPushScript: string;
}

/**
 * Bundle rendered JPEGs, optional MP4, ready-to-paste CAPTION.txt, and
 * SOUND_LINK.txt (with the exact https://www.tiktok.com/music/... link)
 * into a clean folder ready for AirDrop / mobile posting with trending audio.
 */
export async function exportPublishPack(
  store: Store,
  slideshowId: string,
  options?: { includeVideo?: boolean; outputDir?: string },
): Promise<PublishPackResult> {
  let shw = store.getSlideshow(slideshowId);
  if (!shw) throw new Error(`Slideshow not found: ${slideshowId}`);

  if (
    shw.renderedFiles.length !== shw.slides.length ||
    !shw.renderedFiles.every((f) => existsSync(f))
  ) {
    shw = (await renderSlideshowToDisk(store, shw.id)).slideshow;
  }

  let videoSrc = shw.videoPath;
  if (options?.includeVideo !== false && (!videoSrc || !existsSync(videoSrc))) {
    const exported = await exportSlideshowVideo(store, shw.id);
    videoSrc = exported.videoPath;
    shw = store.getSlideshow(shw.id) ?? shw;
  }

  const packDir =
    options?.outputDir ?? join(store.paths.exportDir(shw.id), "publish-pack");
  mkdirSync(packDir, { recursive: true });

  const slides: string[] = [];
  for (const file of shw.renderedFiles) {
    const dest = join(packDir, basename(file));
    copyFileSync(file, dest);
    slides.push(dest);
  }

  let videoPath: string | null = null;
  if (videoSrc && existsSync(videoSrc)) {
    videoPath = join(packDir, `${shw.id}.mp4`);
    copyFileSync(videoSrc, videoPath);
  }

  const fullCaption = [
    shw.caption.trim(),
    shw.hashtags.map((h) => `#${h.replace(/^#/, "")}`).join(" "),
  ]
    .filter(Boolean)
    .join("\n\n");

  const captionFile = join(packDir, "CAPTION.txt");
  writeFileSync(
    captionFile,
    `Title: ${shw.title}\n\n${fullCaption}\n`,
    "utf8",
  );

  const bpMusic = shw.blueprintId
    ? (store.getBlueprint(shw.blueprintId)?.music ?? null)
    : null;
  const music = shw.music ?? bpMusic;

  let soundFile: string | null = null;
  const androidSoundDeepLink = music?.id
    ? buildTikTokMusicDeepLink(music.id, "main")
    : null;
  if (music) {
    soundFile = join(packDir, "SOUND_LINK.txt");
    const lines = [
      `Track: ${music.title}${music.author ? ` — ${music.author}` : ""}`,
      music.pageUrl ? `TikTok Sound Page: ${music.pageUrl}` : "",
      androidSoundDeepLink ? `Android TikTok Deep-Link: ${androidSoundDeepLink}` : "",
      music.durationSec ? `Duration: ${music.durationSec}s` : "",
      "",
      "Tip: Open the TikTok Sound Page on your phone, tap 'Use this sound', and select the slides from this folder (or run ./push-to-android.sh with USB debugging enabled).",
    ].filter((l) => l !== undefined);
    writeFileSync(soundFile, `${lines.join("\n")}\n`, "utf8");

    if (music.localPath && existsSync(music.localPath)) {
      copyFileSync(music.localPath, join(packDir, basename(music.localPath)));
    }
  }

  const androidPlan = buildAndroidHandoffPlan({
    slideshowId: shw.id,
    slideFiles: slides,
    variant: "main",
    musicId: music?.id ?? null,
    soundPageUrl: music?.pageUrl ?? null,
  });
  const androidPushScript = join(packDir, "push-to-android.sh");
  writeFileSync(androidPushScript, androidPlan.shellScript, "utf8");
  try {
    chmodSync(androidPushScript, 0o755);
  } catch {
    // non-POSIX filesystem
  }

  writeFileSync(
    join(packDir, "manifest.json"),
    JSON.stringify(
      {
        slideshowId: shw.id,
        title: shw.title,
        caption: fullCaption,
        platform: shw.platform,
        slideCount: slides.length,
        videoPath,
        soundPageUrl: music?.pageUrl ?? null,
        androidSoundDeepLink,
        androidPushScript,
        exportedAt: new Date().toISOString(),
      },
      null,
      2,
    ),
    "utf8",
  );

  return {
    packDir,
    slides,
    videoPath,
    captionFile,
    soundFile,
    soundPageUrl: music?.pageUrl ?? null,
    androidSoundDeepLink,
    androidPushScript,
  };
}
