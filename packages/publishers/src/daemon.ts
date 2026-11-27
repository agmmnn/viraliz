import type { Store } from "@viraliz/core";
import { publishToInstagram } from "./instagram.ts";
import { exportPublishPack } from "./publish-pack.ts";
import { fetchRemoteScheduleStatuses, resolveRelayConfig } from "./relay-client.ts";
import {
  publishPhotoSlideshowViaTikTokApi,
  publishVideoViaTikTokApi,
} from "./tiktok-api.ts";
import { publishViaTikTokStudio } from "./tiktok-studio.ts";
import { publishToYouTubeShorts } from "./youtube.ts";

export interface DaemonTickReport {
  syncedRemote: number;
  executedLocal: number;
  failedLocal: number;
  details: Array<{ jobId: string; status: string; note?: string }>;
}

/**
 * Single scheduler tick:
 * 1. Syncs statuses of remote Cloudflare Relay jobs back into local SQLite.
 * 2. Executes any due local-only jobs (`remoteJobId === null` and `scheduledAt <= now`).
 */
export async function runSchedulerTick(store: Store): Promise<DaemonTickReport> {
  const details: DaemonTickReport["details"] = [];
  let syncedRemote = 0;
  let executedLocal = 0;
  let failedLocal = 0;

  // 1. Sync remote relay jobs
  const remoteJobs = store
    .listScheduledJobs()
    .filter(
      (j) =>
        j.remoteJobId &&
        (j.status === "scheduled" || j.status === "running"),
    );

  if (remoteJobs.length > 0) {
    try {
      const cfg = resolveRelayConfig(store);
      const { jobs } = await fetchRemoteScheduleStatuses(
        cfg,
        remoteJobs.map((j) => j.remoteJobId!),
      );
      for (const local of remoteJobs) {
        const remote = jobs.find((r) => r.id === local.remoteJobId);
        if (!remote || remote.status === local.status) continue;
        store.updateScheduledJob(local.id, {
          status: remote.status,
          publishId: remote.publishId ?? local.publishId,
          postMode: remote.postMode ?? local.postMode,
          error: remote.error ?? null,
          postedAt: remote.postedAt ?? local.postedAt,
        });
        if (remote.status === "posted" || remote.status === "failed") {
          store.updateSlideshow(local.slideshowId, {
            status: remote.status,
            postedAt: remote.postedAt ?? null,
            error: remote.error ?? null,
          });
        }
        syncedRemote++;
        details.push({ jobId: local.id, status: remote.status, note: "synced from relay" });
      }
    } catch {
      // Relay unreachable during tick; retry next tick
    }
  }

  // 2. Run due local jobs
  const now = Date.now();
  const dueLocal = store
    .listScheduledJobs({ status: "scheduled" })
    .filter((j) => !j.remoteJobId && j.scheduledAt <= now);

  for (const job of dueLocal) {
    store.updateScheduledJob(job.id, { status: "running", error: null });
    try {
      if (job.target === "publish-pack") {
        const pack = await exportPublishPack(store, job.slideshowId);
        store.updateScheduledJob(job.id, { status: "posted", postedAt: Date.now() });
        details.push({ jobId: job.id, status: "posted", note: `pack exported to ${pack.packDir}` });
      } else if (job.target === "instagram") {
        if (!job.accountId) throw new Error("Missing accountId for instagram job");
        const res = await publishToInstagram(store, job.slideshowId, {
          accountId: job.accountId,
          format: job.mediaFormat === "video" ? "reels" : "carousel",
        });
        store.updateScheduledJob(job.id, {
          status: "posted",
          externalPostId: res.mediaId,
          postedAt: Date.now(),
        });
        details.push({ jobId: job.id, status: "posted", note: `ig mediaId=${res.mediaId}` });
      } else if (job.target === "youtube-shorts") {
        if (!job.accountId) throw new Error("Missing accountId for youtube-shorts job");
        const res = await publishToYouTubeShorts(store, job.slideshowId, {
          accountId: job.accountId,
          privacy: job.privacyLevel === "SELF_ONLY" ? "private" : "public",
        });
        store.updateScheduledJob(job.id, {
          status: "posted",
          externalPostId: res.videoId,
          postedAt: Date.now(),
        });
        details.push({ jobId: job.id, status: "posted", note: res.url });
      } else if (job.target === "tiktok-studio") {
        const res = await publishViaTikTokStudio(store, job.slideshowId, {
          mediaFormat: job.mediaFormat,
          mode: job.postMode === "direct" ? "post" : "draft",
          headless: true,
        });
        store.updateScheduledJob(job.id, { status: "posted", postedAt: Date.now() });
        details.push({ jobId: job.id, status: "posted", note: res.note });
      } else {
        if (!job.accountId) throw new Error("Missing accountId for tiktok-api job");
        const res =
          job.mediaFormat === "video"
            ? await publishVideoViaTikTokApi(store, job.slideshowId, {
                accountId: job.accountId,
                postMode: job.postMode,
                privacyLevel: job.privacyLevel,
              })
            : await publishPhotoSlideshowViaTikTokApi(store, job.slideshowId, {
                accountId: job.accountId,
                postMode: job.postMode,
                privacyLevel: job.privacyLevel,
              });
        store.updateScheduledJob(job.id, {
          status: "posted",
          publishId: res.publishId,
          postedAt: Date.now(),
          reroutedToDraft: Boolean(
            "reroutedToDraft" in res && res.reroutedToDraft,
          ),
        });
        details.push({ jobId: job.id, status: "posted", note: `publishId=${res.publishId}` });
      }
      executedLocal++;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      store.updateScheduledJob(job.id, { status: "failed", error: msg });
      store.updateSlideshow(job.slideshowId, { status: "failed", error: msg });
      failedLocal++;
      details.push({ jobId: job.id, status: "failed", note: msg });
    }
  }

  return { syncedRemote, executedLocal, failedLocal, details };
}

export function startSchedulerDaemon(
  store: Store,
  intervalMs = 60_000,
): { stop: () => void } {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const report = await runSchedulerTick(store);
      if (report.details.length > 0) {
        console.error(`[viraliz-daemon] ${JSON.stringify(report)}`);
      }
    } catch (err) {
      console.error("[viraliz-daemon] tick error:", err);
    } finally {
      running = false;
    }
  };
  void tick();
  const timer = setInterval(() => void tick(), intervalMs);
  return { stop: () => clearInterval(timer) };
}
