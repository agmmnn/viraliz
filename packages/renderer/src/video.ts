import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { PLATFORM_DIMENSIONS, type Store } from "@viraliz/core";
import {
  analyzeAudioBeats,
  type BeatSyncPlan,
  planBeatSyncedDurations,
} from "./beat-sync.ts";
import { renderSlideOverlaysToPngBuffers, renderSlideshowToDisk } from "./render.ts";

export type VideoMotionMode = "none" | "subtle-zoom";

export interface VideoExportOptions {
  /** "standard" (static slides + xfade) or "micro-loop" (6-10s loopable clip — static by default, or paired with real backgroundVideoPath). */
  format?: "standard" | "micro-loop";
  /** Slide camera motion. Defaults to "none" (authentic native TikTok static slides; zero zooming text). */
  motion?: VideoMotionMode;
  /**
   * Optional real vertical video clip (e.g. handheld 6-10s UGC clip).
   * When set, each slide's TikTok text overlay is rendered as a transparent 1080x1920 PNG
   * and locked motionless on top of the real moving video via FFmpeg.
   */
  backgroundVideoPath?: string;
  secondsPerSlide?: number;
  fadeSeconds?: number;
  fps?: number;
  audioPath?: string;
  /** Optional saved sound ID or TikTok musicId from the Sound Library (`sounds` table). */
  soundId?: string;
  /** Disable auto-attaching saved slideshow/blueprint TikTok music track. */
  mute?: boolean;
  outputPath?: string;
  /** Snap slide cuts to detected audio downbeats (TikTok Sound-Sync / AIAutoCut model). */
  beatSync?: boolean;
  /** Minimum display time per slide in seconds when beatSync is enabled (default 1.0s). */
  safeZoneSec?: number;
  /** Max +/- seconds to snap a cut onto a beat (default 1.0s). */
  snapMaxDeltaSec?: number;
  /** Optional explicit total target duration in seconds when beatSync is enabled. */
  targetTotalSec?: number;
  /** Optional explicit per-slide durations (overrides secondsPerSlide and beatSync). */
  slideDurationsSec?: number[];
}

export interface VideoExportResult {
  videoPath: string;
  format: "standard" | "micro-loop";
  motion: VideoMotionMode;
  backgroundVideoUsed: string | null;
  durationSec: number;
  slideCount: number;
  audioUsed: string | null;
  soundPageUrl: string | null;
  beatSyncUsed: boolean;
  estimatedBpm: number | null;
  slideDurationsSec: number[];
  cutPointsSec: number[];
  avgBeatErrorMs: number | null;
  avgEnergyAtCuts: number | null;
}

function runFfmpeg(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn("ffmpeg", args, { stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";
    proc.stderr.on("data", (d) => {
      stderr = (stderr + d.toString("utf8")).slice(-4000);
    });
    proc.on("error", (err) => {
      reject(new Error(`Failed to start ffmpeg: ${err.message}`));
    });
    proc.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exited with code ${code}: ${stderr.trim()}`));
    });
  });
}

export async function exportSlideshowVideo(
  store: Store,
  slideshowId: string,
  options?: VideoExportOptions,
): Promise<VideoExportResult> {
  let slideshow = store.getSlideshow(slideshowId);
  if (!slideshow) throw new Error(`Slideshow not found: ${slideshowId}`);

  const bgVideoPath = options?.backgroundVideoPath?.trim() || null;
  if (bgVideoPath && !existsSync(bgVideoPath)) {
    throw new Error(`Background video file not found: ${bgVideoPath}`);
  }

  // Render static slide JPEGs first if missing on disk (needed for non-bg-video export)
  if (
    !bgVideoPath &&
    (slideshow.renderedFiles.length !== slideshow.slides.length ||
      !slideshow.renderedFiles.every((f) => existsSync(f)))
  ) {
    const rendered = await renderSlideshowToDisk(store, slideshowId);
    slideshow = rendered.slideshow;
  }

  const savedSound = options?.soundId ? store.getSound(options.soundId) : null;
  const bpMusic = slideshow.blueprintId
    ? (store.getBlueprint(slideshow.blueprintId)?.music ?? null)
    : null;
  const effectiveMusic = savedSound
    ? {
        id: savedSound.musicId,
        title: savedSound.title,
        author: savedSound.author,
        durationSec: savedSound.durationSec,
        pageUrl: savedSound.pageUrl,
        playUrl: null,
        localPath: savedSound.localPath,
      }
    : (slideshow.music ?? bpMusic);
  const resolvedAudioPath = options?.mute
    ? null
    : (options?.audioPath ?? effectiveMusic?.localPath ?? null);

  const slideCount = slideshow.slides.length;
  const files = slideshow.renderedFiles;
  const hasAudio = Boolean(resolvedAudioPath && existsSync(resolvedAudioPath));
  const format = options?.format ?? "standard";
  const isMicroLoop = format === "micro-loop";
  // Authentic TikTok default: ZERO Ken Burns zoom. Only opt-in via explicit motion: "subtle-zoom".
  const motion: VideoMotionMode = bgVideoPath ? "none" : (options?.motion ?? "none");
  const fps = options?.fps ?? 30;
  // Beat-sync defaults to a snappier 0.18s crossfade so downbeat transitions feel crisp
  const requestedFade =
    options?.fadeSeconds ?? (isMicroLoop ? 0.15 : options?.beatSync && hasAudio ? 0.18 : 0.35);

  let beatPlan: BeatSyncPlan | null = null;
  let slideDurationsSec: number[];
  let cutPointsSec: number[] = [];

  // For micro-loop format, keep total runtime in the viral 6-10s replay sweet spot
  const microLoopTargetTotal =
    options?.targetTotalSec ??
    (slideCount === 1 ? 7.5 : slideCount === 2 ? 8.5 : Math.min(10.5, slideCount * 3.0));

  if (options?.slideDurationsSec && options.slideDurationsSec.length === slideCount) {
    slideDurationsSec = options.slideDurationsSec.map((d) => Math.max(0.8, Number(d.toFixed(3))));
    let acc = 0;
    for (let i = 0; i < slideDurationsSec.length - 1; i++) {
      acc += slideDurationsSec[i];
      cutPointsSec.push(Number(acc.toFixed(3)));
    }
  } else if (options?.beatSync && hasAudio && resolvedAudioPath) {
    const beats = await analyzeAudioBeats(resolvedAudioPath);
    beatPlan = planBeatSyncedDurations(beats, slideCount, {
      safeZoneSec: options.safeZoneSec,
      snapMaxDeltaSec: options.snapMaxDeltaSec,
      fadeSeconds: requestedFade,
      targetTotalSec: isMicroLoop ? microLoopTargetTotal : options.targetTotalSec,
      preferredSecondsPerSlide: options.secondsPerSlide,
    });
    slideDurationsSec = beatPlan.slideDurationsSec;
    cutPointsSec = beatPlan.cutPointsSec;
  } else if (isMicroLoop) {
    const perSlide = Number((microLoopTargetTotal / slideCount).toFixed(3));
    slideDurationsSec = Array.from({ length: slideCount }, () => perSlide);
    for (let i = 1; i < slideCount; i++) {
      cutPointsSec.push(Number((i * perSlide).toFixed(3)));
    }
  } else {
    const secondsPerSlide = Math.max(0.8, options?.secondsPerSlide ?? 2.6);
    slideDurationsSec = Array.from({ length: slideCount }, () => secondsPerSlide);
    for (let i = 1; i < slideCount; i++) {
      cutPointsSec.push(Number((i * secondsPerSlide).toFixed(3)));
    }
  }

  const outPath =
    options?.outputPath ??
    join(store.paths.exportDir(slideshow.id), `${slideshow.id}.mp4`);
  mkdirSync(dirname(outPath), { recursive: true });
  const { width: canvasW, height: canvasH } = PLATFORM_DIMENSIONS[slideshow.platform];

  // ---- Mode A: Real Vertical Background Video + Motionless Transparent TikTok Text Overlays ----
  if (bgVideoPath) {
    const totalSec = Number(slideDurationsSec.reduce((a, b) => a + b, 0).toFixed(3));
    const pngBuffers = await renderSlideOverlaysToPngBuffers(slideshow.slides, {
      platform: slideshow.platform,
      store,
      autoContrast: store.getSettings().autoContrast,
    });
    const overlayDir = mkdtempSync(join(tmpdir(), "viraliz-vid-ov-"));
    try {
      const overlayPaths = pngBuffers.map((buf, idx) => {
        const p = join(overlayDir, `overlay-${idx + 1}.png`);
        writeFileSync(p, buf);
        return p;
      });

      const args: string[] = [
        "-y",
        "-stream_loop",
        "-1",
        "-t",
        String(totalSec),
        "-i",
        bgVideoPath,
      ];
      for (const ov of overlayPaths) {
        args.push("-i", ov);
      }
      if (hasAudio && resolvedAudioPath) {
        args.push("-stream_loop", "-1", "-i", resolvedAudioPath);
      }

      const filterParts: string[] = [
        `[0:v]scale=${canvasW}:${canvasH}:force_original_aspect_ratio=increase,crop=${canvasW}:${canvasH},fps=${fps},setsar=1,format=yuv420p[base]`,
      ];

      let prev = "base";
      let startSec = 0;
      for (let i = 0; i < overlayPaths.length; i++) {
        const endSec = Number((startSec + slideDurationsSec[i]).toFixed(3));
        const outLabel = i === overlayPaths.length - 1 ? "vout" : `ov${i}`;
        const enableExpr =
          overlayPaths.length === 1
            ? ""
            : `:enable='between(t,${startSec.toFixed(3)},${endSec.toFixed(3)})'`;
        filterParts.push(
          `[${prev}][${i + 1}:v]overlay=0:0:shortest=0${enableExpr}[${outLabel}]`,
        );
        prev = outLabel;
        startSec = endSec;
      }

      args.push("-filter_complex", filterParts.join(";"), "-map", `[${prev}]`);

      if (hasAudio) {
        const audioIdx = 1 + overlayPaths.length;
        args.push("-map", `${audioIdx}:a`, "-c:a", "aac", "-b:a", "192k", "-shortest");
      } else if (!options?.mute) {
        // Keep background video's own audio track if it has one
        args.push("-map", "0:a?", "-c:a", "aac", "-b:a", "192k", "-shortest");
      }

      args.push(
        "-t",
        String(totalSec),
        "-c:v",
        "libx264",
        "-preset",
        "medium",
        "-crf",
        "18",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        outPath,
      );

      await runFfmpeg(args);
    } finally {
      rmSync(overlayDir, { recursive: true, force: true });
    }

    store.updateSlideshow(slideshow.id, { videoPath: outPath });
    return {
      videoPath: outPath,
      format,
      motion: "none",
      backgroundVideoUsed: bgVideoPath,
      durationSec: Number(totalSec.toFixed(2)),
      slideCount,
      audioUsed: hasAudio ? resolvedAudioPath : null,
      soundPageUrl: effectiveMusic?.pageUrl ?? null,
      beatSyncUsed: Boolean(beatPlan),
      estimatedBpm: beatPlan?.estimatedBpm ?? null,
      slideDurationsSec,
      cutPointsSec,
      avgBeatErrorMs: beatPlan?.avgBeatErrorMs ?? null,
      avgEnergyAtCuts: beatPlan?.avgEnergyAtCuts ?? null,
    };
  }

  // ---- Mode B: Static Slide JPEGs (Clean Native TikTok Cuts / Crossfades; Opt-In Zoom Only) ----
  const minSlideDur = Math.min(...slideDurationsSec);
  const fadeSeconds = Number(
    Math.min(minSlideDur * 0.4, Math.max(0, requestedFade)).toFixed(3),
  );

  const exactTimelineMode = Boolean(beatPlan || options?.slideDurationsSec || isMicroLoop);
  const inputDurations = exactTimelineMode
    ? slideDurationsSec.map((dur, idx) =>
        idx === 0 || fadeSeconds === 0 ? dur : Number((dur + fadeSeconds).toFixed(3)),
      )
    : slideDurationsSec;

  if (!exactTimelineMode && files.length > 1) {
    cutPointsSec = [];
    for (let i = 1; i < files.length; i++) {
      cutPointsSec.push(Number((i * (slideDurationsSec[0] - fadeSeconds)).toFixed(3)));
    }
  }

  const useZoom = motion === "subtle-zoom";
  const args: string[] = ["-y"];

  for (let i = 0; i < files.length; i++) {
    if (useZoom) {
      // Single image frame input: zoompan=d=<totalFrames> generates the exact timed video stream
      args.push("-i", files[i]);
    } else {
      args.push("-loop", "1", "-t", String(inputDurations[i]), "-i", files[i]);
    }
  }

  if (hasAudio && resolvedAudioPath) {
    args.push("-stream_loop", "-1", "-i", resolvedAudioPath);
  }

  const filterParts: string[] = [];
  for (let i = 0; i < files.length; i++) {
    if (useZoom) {
      const totalFrames = Math.max(15, Math.round(inputDurations[i] * fps));
      const zoomStep = Number((0.065 / totalFrames).toFixed(6));
      filterParts.push(
        `[${i}:v]scale=${Math.round(canvasW * 1.12)}:-1,zoompan=z='min(zoom+${zoomStep},1.07)':d=${totalFrames}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=${canvasW}x${canvasH}:fps=${fps},format=yuv420p,setsar=1[v${i}]`,
      );
    } else {
      filterParts.push(`[${i}:v]fps=${fps},format=yuv420p,setsar=1[v${i}]`);
    }
  }

  let finalVideoLabel = "v0";
  if (files.length > 1) {
    if (fadeSeconds > 0) {
      let prev = "v0";
      let runningDuration = inputDurations[0];
      for (let i = 1; i < files.length; i++) {
        const offset = Number(Math.max(0, runningDuration - fadeSeconds).toFixed(3));
        const nextLabel = i === files.length - 1 ? "vout" : `vx${i}`;
        filterParts.push(
          `[${prev}][v${i}]xfade=transition=fade:duration=${fadeSeconds}:offset=${offset}[${nextLabel}]`,
        );
        runningDuration = runningDuration + inputDurations[i] - fadeSeconds;
        prev = nextLabel;
      }
      finalVideoLabel = "vout";
    } else {
      const inputs = files.map((_, i) => `[v${i}]`).join("");
      filterParts.push(`${inputs}concat=n=${files.length}:v=1:a=0[vout]`);
      finalVideoLabel = "vout";
    }
  }

  args.push(
    "-filter_complex",
    filterParts.join(";"),
    "-map",
    `[${finalVideoLabel}]`,
  );

  if (hasAudio) {
    args.push("-map", `${files.length}:a`, "-c:a", "aac", "-b:a", "192k", "-shortest");
  }

  args.push(
    "-c:v",
    "libx264",
    "-preset",
    "medium",
    "-crf",
    "18",
    "-pix_fmt",
    "yuv420p",
    "-movflags",
    "+faststart",
    outPath,
  );

  await runFfmpeg(args);

  const durationSec = exactTimelineMode
    ? Number(slideDurationsSec.reduce((a, b) => a + b, 0).toFixed(2))
    : files.length === 1
      ? slideDurationsSec[0]
      : Number(
          (
            files.length * slideDurationsSec[0] -
            (files.length - 1) * fadeSeconds
          ).toFixed(2),
        );

  store.updateSlideshow(slideshow.id, { videoPath: outPath });

  return {
    videoPath: outPath,
    format,
    motion,
    backgroundVideoUsed: null,
    durationSec,
    slideCount: files.length,
    audioUsed: hasAudio ? resolvedAudioPath : null,
    soundPageUrl: effectiveMusic?.pageUrl ?? null,
    beatSyncUsed: Boolean(beatPlan),
    estimatedBpm: beatPlan?.estimatedBpm ?? null,
    slideDurationsSec,
    cutPointsSec,
    avgBeatErrorMs: beatPlan?.avgBeatErrorMs ?? null,
    avgEnergyAtCuts: beatPlan?.avgEnergyAtCuts ?? null,
  };
}
