import { spawn } from "node:child_process";
import { existsSync } from "node:fs";

/** Resolve bundled static FFmpeg (packaged Electron app) first, falling back to system `ffmpeg`. */
export function resolveFfmpegBinary(): string {
  const custom = process.env.VIRALIZ_FFMPEG_PATH?.trim();
  if (custom && existsSync(custom)) return custom;
  return "ffmpeg";
}

/**
 * Mirrors TikTok 48.0.3 `BeatTrackingData`
 * (`com.ss.android.ugc.aweme.shortvideo.cut.stickingpoint.newrule.model.BeatTrackingData`).
 */
export interface BeatTrackingData {
  /** Total analyzed audio duration in milliseconds. */
  durationMs: number;
  /** Detected beat timestamps in milliseconds. */
  timeMs: number[];
  /** Normalized onset/energy strength at each beat (0..1). */
  energy: number[];
  /** Beat strength tier: 1 = subtle beat, 2 = medium beat, 3 = strong downbeat. */
  value: number[];
  /** Estimated tempo in beats per minute. */
  estimatedBpm: number;
}

/**
 * Hardcoded defaults extracted from TikTok 48.0.3 bytecode:
 * - `AIAutoCutSampleConfig`: `safe_zone_sec = 1.0f`, `snap_max_delta_sec = 1.0f`, `min_frames = 3`, `max_frames = 10`
 * - `AIAutoCutScoreConfig`: `bpm_mid_min = 90.0f`, `vibe_min_ms = 5000`, `vibe_max_ms = 30000`
 */
export const AI_AUTOCUT_DEFAULTS = {
  safeZoneSec: 1.0,
  snapMaxDeltaSec: 1.0,
  vibeMinMs: 5_000,
  vibeMaxMs: 30_000,
  bpmMidMin: 90.0,
  minFrames: 3,
  maxFrames: 10,
} as const;

export interface BeatSyncPlanOptions {
  /** Minimum display time per slide in seconds (default: TikTok `safe_zone_sec = 1.0`). */
  safeZoneSec?: number;
  /** Maximum shift allowed to snap a cut onto a strong beat (default: TikTok `snap_max_delta_sec = 1.0`). */
  snapMaxDeltaSec?: number;
  /** Crossfade length in seconds (used to guarantee `duration >= fade * 2.5`). */
  fadeSeconds?: number;
  /** Optional explicit total video duration in seconds. */
  targetTotalSec?: number;
  /** Preferred average seconds per slide when audio is shorter/longer than vibe range. */
  preferredSecondsPerSlide?: number;
}

export interface BeatSyncPlan {
  slideDurationsSec: number[];
  /** Cumulative transition timestamps (length = slideCount - 1) where each slide cut lands. */
  cutPointsSec: number[];
  /** Signed offset (sec) each cut shifted from equal spacing onto its snapped beat. */
  snappedDeltasSec: number[];
  /** Average absolute distance (ms) from each cut point to its nearest detected beat. */
  avgBeatErrorMs: number;
  /** Average beat energy (0..1) at the chosen cut points. */
  avgEnergyAtCuts: number;
  totalDurationSec: number;
  estimatedBpm: number;
  beatsDetected: number;
}

/**
 * Pure helper: computes beat alignment metrics for any list of cut timestamps
 * against a `BeatTrackingData` track (useful for before-vs-after comparisons).
 */
export function measureBeatAlignment(
  cutPointsSec: number[],
  beats: BeatTrackingData,
): { avgBeatErrorMs: number; maxBeatErrorMs: number; avgEnergyAtCuts: number; perCutErrorMs: number[] } {
  if (cutPointsSec.length === 0 || beats.timeMs.length === 0) {
    return { avgBeatErrorMs: 0, maxBeatErrorMs: 0, avgEnergyAtCuts: 0, perCutErrorMs: [] };
  }
  const perCutErrorMs: number[] = [];
  let energySum = 0;

  for (const cutSec of cutPointsSec) {
    const cutMs = cutSec * 1000;
    let bestErr = Number.POSITIVE_INFINITY;
    let bestEnergy = 0;
    for (let i = 0; i < beats.timeMs.length; i++) {
      const err = Math.abs(beats.timeMs[i] - cutMs);
      if (err < bestErr) {
        bestErr = err;
        bestEnergy = beats.energy[i] ?? 0;
      }
    }
    perCutErrorMs.push(Math.round(bestErr));
    energySum += bestErr <= 120 ? bestEnergy : 0;
  }

  const avgBeatErrorMs = Math.round(
    perCutErrorMs.reduce((a, b) => a + b, 0) / perCutErrorMs.length,
  );
  const maxBeatErrorMs = Math.max(...perCutErrorMs);
  const avgEnergyAtCuts = Number((energySum / perCutErrorMs.length).toFixed(3));
  return { avgBeatErrorMs, maxBeatErrorMs, avgEnergyAtCuts, perCutErrorMs };
}

/**
 * Pure DSP helper: detects beats & downbeats from a mono float32 PCM signal
 * using 40ms energy frames, positive half-wave onset flux, adaptive local-mean
 * peak picking, and median-interval BPM estimation.
 */
export function detectBeatsFromMonoPcm(
  samples: Float32Array,
  sampleRate = 22050,
): BeatTrackingData {
  const durationMs = Math.round((samples.length / sampleRate) * 1000);
  if (samples.length < sampleRate * 0.5) {
    return { durationMs, timeMs: [], energy: [], value: [], estimatedBpm: 0 };
  }

  // 40ms analysis hop (25 frames/sec) with 50% overlap (80ms window)
  const hopSamples = Math.round(sampleRate * 0.04);
  const winSamples = hopSamples * 2;
  const frameCount = Math.max(1, Math.floor((samples.length - winSamples) / hopSamples));
  const rms = new Float64Array(frameCount);

  // Emphasize low/mid percussive energy via simple 1-pole low-pass + fullband blend
  let lp = 0;
  const alpha = 0.14; // ~500Hz emphasis at 22050Hz for kick/bass downbeats
  for (let f = 0; f < frameCount; f++) {
    const start = f * hopSamples;
    let sumFull = 0;
    let sumLow = 0;
    for (let i = 0; i < winSamples; i++) {
      const s = samples[start + i] ?? 0;
      lp += alpha * (s - lp);
      sumFull += s * s;
      sumLow += lp * lp;
    }
    const rmsFull = Math.sqrt(sumFull / winSamples);
    const rmsLow = Math.sqrt(sumLow / winSamples);
    rms[f] = rmsFull * 0.45 + rmsLow * 0.55;
  }

  // Positive onset flux (half-wave rectified first difference)
  const flux = new Float64Array(frameCount);
  for (let f = 1; f < frameCount; f++) {
    flux[f] = Math.max(0, rms[f] - rms[f - 1]);
  }

  // Adaptive threshold using ±10 frame (±400ms) neighborhood
  const halfWin = 10;
  const minGapFrames = 7; // 280ms refractory (~214 BPM ceiling)
  const rawPeaks: Array<{ frame: number; strength: number }> = [];
  let lastPeakFrame = -minGapFrames;

  for (let f = 2; f < frameCount - 2; f++) {
    const val = flux[f];
    if (val <= 0) continue;
    // Local maximum in ±2 frames
    if (val < flux[f - 1] || val < flux[f + 1] || val < flux[f - 2] || val < flux[f + 2]) {
      continue;
    }
    let localSum = 0;
    let localN = 0;
    for (let k = Math.max(0, f - halfWin); k <= Math.min(frameCount - 1, f + halfWin); k++) {
      localSum += flux[k];
      localN++;
    }
    const localMean = localSum / Math.max(1, localN);
    if (val > localMean * 1.45 && val > 0.004) {
      if (f - lastPeakFrame >= minGapFrames) {
        // Blend onset spike with overall frame loudness so loud downbeats outrank quiet ticks
        const strength = val * 0.7 + rms[f] * 0.3;
        rawPeaks.push({ frame: f, strength });
        lastPeakFrame = f;
      } else if (rawPeaks.length > 0 && val > flux[rawPeaks[rawPeaks.length - 1].frame]) {
        // Keep the stronger peak inside the refractory window
        const strength = val * 0.7 + rms[f] * 0.3;
        rawPeaks[rawPeaks.length - 1] = { frame: f, strength };
        lastPeakFrame = f;
      }
    }
  }

  if (rawPeaks.length === 0) {
    return { durationMs, timeMs: [], energy: [], value: [], estimatedBpm: 0 };
  }

  const maxStrength = Math.max(...rawPeaks.map((p) => p.strength), 1e-6);
  const timeMs: number[] = [];
  const energy: number[] = [];
  const value: number[] = [];

  // Percentile thresholds for value tier (3 = top 30% downbeats, 2 = middle 40%, 1 = soft)
  const sortedNorm = rawPeaks
    .map((p) => p.strength / maxStrength)
    .sort((a, b) => a - b);
  const p70 = sortedNorm[Math.floor(sortedNorm.length * 0.7)] ?? 0.65;
  const p30 = sortedNorm[Math.floor(sortedNorm.length * 0.3)] ?? 0.35;

  for (const p of rawPeaks) {
    const tMs = Math.round(p.frame * 40);
    const norm = Number((p.strength / maxStrength).toFixed(3));
    timeMs.push(tMs);
    energy.push(norm);
    value.push(norm >= p70 ? 3 : norm >= p30 ? 2 : 1);
  }

  // Median inter-beat interval -> BPM folded into 70..175 BPM social music range
  const intervals: number[] = [];
  for (let i = 1; i < timeMs.length; i++) {
    const dt = timeMs[i] - timeMs[i - 1];
    if (dt >= 250 && dt <= 1600) intervals.push(dt);
  }
  let estimatedBpm = 110;
  if (intervals.length > 0) {
    intervals.sort((a, b) => a - b);
    const medianMs = intervals[Math.floor(intervals.length / 2)];
    let bpm = 60_000 / medianMs;
    while (bpm < 70) bpm *= 2;
    while (bpm > 175) bpm /= 2;
    estimatedBpm = Number(bpm.toFixed(1));
  }

  return { durationMs, timeMs, energy, value, estimatedBpm };
}

/**
 * Extracts mono 22.05kHz float32 PCM via FFmpeg and returns TikTok-compatible `BeatTrackingData`.
 * Runs 100% locally with zero API keys or external libraries.
 */
export async function analyzeAudioBeats(audioPath: string): Promise<BeatTrackingData> {
  const sampleRate = 22050;
  const chunks: Buffer[] = [];

  await new Promise<void>((resolve, reject) => {
    const proc = spawn(
      resolveFfmpegBinary(),
      ["-v", "error", "-i", audioPath, "-ac", "1", "-ar", String(sampleRate), "-f", "f32le", "pipe:1"],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    let stderr = "";
    proc.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
    proc.stderr.on("data", (d) => {
      stderr = (stderr + d.toString("utf8")).slice(-2000);
    });
    proc.on("error", (err) => reject(new Error(`Failed to start ffmpeg for beat analysis: ${err.message}`)));
    proc.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg beat analysis failed (${code}): ${stderr.trim()}`));
    });
  });

  const buf = Buffer.concat(chunks);
  const alignedBytes = buf.byteLength - (buf.byteLength % 4);
  const samples = new Float32Array(
    buf.buffer,
    buf.byteOffset,
    alignedBytes / 4,
  );
  return detectBeatsFromMonoPcm(samples, sampleRate);
}

/**
 * Pure deterministic planner modeled on TikTok's `AIAutoCutSampleConfig` + `AIAutoCutScoreConfig`:
 * - Enforces `safeZoneSec >= 1.0s` minimum slide display time
 * - Snaps each slide boundary onto the highest-energy downbeat within `±snapMaxDeltaSec` (`1.0s`)
 * - Fits total deck length smoothly to the audio track within TikTok's `vibeMinMs..vibeMaxMs` (`5s..30s`)
 */
export function planBeatSyncedDurations(
  beats: BeatTrackingData,
  slideCount: number,
  options?: BeatSyncPlanOptions,
): BeatSyncPlan {
  if (slideCount <= 0) {
    throw new Error("slideCount must be >= 1");
  }

  const fadeSec = Math.max(0, options?.fadeSeconds ?? 0.2);
  const minSlideSec = Math.max(
    options?.safeZoneSec ?? AI_AUTOCUT_DEFAULTS.safeZoneSec,
    fadeSec > 0 ? fadeSec * 2.5 : 0.8,
  );
  const snapMaxDeltaSec = options?.snapMaxDeltaSec ?? AI_AUTOCUT_DEFAULTS.snapMaxDeltaSec;

  const audioDurSec = beats.durationMs / 1000;
  // Tempo-aware preferred pacing: brisker cuts when BPM >= 90 (TikTok bpm_mid_min)
  const tempoPerSlide =
    options?.preferredSecondsPerSlide ??
    (beats.estimatedBpm >= AI_AUTOCUT_DEFAULTS.bpmMidMin ? 2.15 : 2.55);

  const minAllowedTotal = Math.max(
    AI_AUTOCUT_DEFAULTS.vibeMinMs / 1000,
    slideCount * minSlideSec,
  );
  const maxAllowedTotal = Math.max(
    minAllowedTotal,
    AI_AUTOCUT_DEFAULTS.vibeMaxMs / 1000,
  );

  let targetTotalSec: number;
  if (options?.targetTotalSec) {
    targetTotalSec = Math.max(minAllowedTotal, options.targetTotalSec);
  } else if (audioDurSec >= minAllowedTotal && audioDurSec <= maxAllowedTotal) {
    // Fit the slideshow naturally to the full TikTok audio clip (within vibe 5..30s)!
    const perSlideIfFull = audioDurSec / slideCount;
    if (perSlideIfFull >= minSlideSec && perSlideIfFull <= 4.2) {
      targetTotalSec = audioDurSec;
    } else {
      targetTotalSec = Math.min(
        maxAllowedTotal,
        Math.max(minAllowedTotal, slideCount * tempoPerSlide),
      );
    }
  } else {
    targetTotalSec = Math.min(
      maxAllowedTotal,
      Math.max(minAllowedTotal, slideCount * tempoPerSlide),
    );
  }
  targetTotalSec = Number(targetTotalSec.toFixed(3));

  if (slideCount === 1) {
    return {
      slideDurationsSec: [targetTotalSec],
      cutPointsSec: [],
      snappedDeltasSec: [],
      avgBeatErrorMs: 0,
      avgEnergyAtCuts: 0,
      totalDurationSec: targetTotalSec,
      estimatedBpm: beats.estimatedBpm,
      beatsDetected: beats.timeMs.length,
    };
  }

  // Loop beat timestamps if targetTotalSec exceeds audioDurSec (matching `-stream_loop -1`)
  const expandedBeats: Array<{ sec: number; energy: number; value: number }> = [];
  if (beats.timeMs.length > 0 && audioDurSec > 0.5) {
    const loops = Math.ceil(targetTotalSec / audioDurSec);
    for (let loop = 0; loop < loops; loop++) {
      const offsetSec = loop * audioDurSec;
      for (let i = 0; i < beats.timeMs.length; i++) {
        const sec = offsetSec + beats.timeMs[i] / 1000;
        if (sec <= targetTotalSec + snapMaxDeltaSec) {
          expandedBeats.push({
            sec,
            energy: beats.energy[i] ?? 0.5,
            value: beats.value[i] ?? 1,
          });
        }
      }
    }
  }

  const cutPointsSec: number[] = [];
  const snappedDeltasSec: number[] = [];
  let prevCut = 0;

  for (let i = 1; i < slideCount; i++) {
    const idealSec = (targetTotalSec * i) / slideCount;
    const remainingSlidesAfter = slideCount - i;
    const minCut = prevCut + minSlideSec;
    const maxCut = targetTotalSec - remainingSlidesAfter * minSlideSec;

    const searchLow = Math.max(minCut, idealSec - snapMaxDeltaSec);
    const searchHigh = Math.min(maxCut, idealSec + snapMaxDeltaSec);

    let chosen = Math.min(maxCut, Math.max(minCut, idealSec));
    let bestScore = -1;

    for (const b of expandedBeats) {
      if (b.sec < searchLow || b.sec > searchHigh) continue;
      const distNorm = Math.abs(b.sec - idealSec) / Math.max(0.05, snapMaxDeltaSec);
      // Strongly prefer downbeats (value=3) and high energy while staying close to ideal rhythm
      const tierBonus = b.value === 3 ? 0.55 : b.value === 2 ? 0.25 : 0;
      const score = b.energy + tierBonus - distNorm * 0.45;
      if (score > bestScore) {
        bestScore = score;
        chosen = b.sec;
      }
    }

    chosen = Number(chosen.toFixed(3));
    cutPointsSec.push(chosen);
    snappedDeltasSec.push(Number((chosen - idealSec).toFixed(3)));
    prevCut = chosen;
  }

  // Derive clean per-slide durations summing to targetTotalSec
  const slideDurationsSec: number[] = [];
  let cursor = 0;
  for (const cut of cutPointsSec) {
    slideDurationsSec.push(Number((cut - cursor).toFixed(3)));
    cursor = cut;
  }
  slideDurationsSec.push(Number((targetTotalSec - cursor).toFixed(3)));

  // Alignment stats (wrap cut points modulo audioDurSec if looped)
  const wrappedCuts =
    audioDurSec > 0.5
      ? cutPointsSec.map((c) => c % audioDurSec)
      : cutPointsSec;
  const align = measureBeatAlignment(wrappedCuts, beats);

  return {
    slideDurationsSec,
    cutPointsSec,
    snappedDeltasSec,
    avgBeatErrorMs: align.avgBeatErrorMs,
    avgEnergyAtCuts: align.avgEnergyAtCuts,
    totalDurationSec: targetTotalSec,
    estimatedBpm: beats.estimatedBpm,
    beatsDetected: beats.timeMs.length,
  };
}
