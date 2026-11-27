export type JobStatus = "queued" | "running" | "succeeded" | "failed";

export interface BackgroundJob<T = unknown> {
  id: string;
  kind: string;
  label: string;
  status: JobStatus;
  progress: number;
  message: string;
  result: T | null;
  error: string | null;
  createdAt: number;
  updatedAt: number;
}

export type JobListener = (job: BackgroundJob) => void;

/**
 * Lightweight in-process async job runner that streams progress updates over SSE
 * so long-running AI CLI, Pinterest, Playwright, and FFmpeg tasks never block Studio UI.
 */
export class JobQueue {
  private jobs = new Map<string, BackgroundJob>();
  private listeners = new Set<JobListener>();

  onUpdate(listener: JobListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(job: BackgroundJob): void {
    for (const listener of this.listeners) {
      try {
        listener(job);
      } catch {}
    }
  }

  list(limit = 30): BackgroundJob[] {
    return Array.from(this.jobs.values())
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, limit);
  }

  get(id: string): BackgroundJob | null {
    return this.jobs.get(id) ?? null;
  }

  enqueue<T>(
    kind: string,
    label: string,
    task: (report: (progress: number, message: string) => void) => Promise<T>,
  ): BackgroundJob<T> {
    const now = Date.now();
    const job: BackgroundJob<T> = {
      id: `job_${crypto.randomUUID().slice(0, 8)}`,
      kind,
      label,
      status: "queued",
      progress: 0,
      message: "Queued",
      result: null,
      error: null,
      createdAt: now,
      updatedAt: now,
    };
    this.jobs.set(job.id, job);
    this.emit(job);

    // Trim old completed jobs past 60 entries
    if (this.jobs.size > 60) {
      const oldest = Array.from(this.jobs.values())
        .filter((j) => j.status === "succeeded" || j.status === "failed")
        .sort((a, b) => a.createdAt - b.createdAt);
      for (const item of oldest.slice(0, this.jobs.size - 60)) {
        this.jobs.delete(item.id);
      }
    }

    const report = (progress: number, message: string) => {
      job.status = "running";
      job.progress = Math.max(0, Math.min(100, Math.round(progress)));
      job.message = message;
      job.updatedAt = Date.now();
      this.emit(job);
    };

    void Promise.resolve()
      .then(async () => {
        report(10, `Starting ${label}...`);
        const result = await task(report);
        job.status = "succeeded";
        job.progress = 100;
        job.message = "Completed";
        job.result = result;
        job.updatedAt = Date.now();
        this.emit(job);
      })
      .catch((err) => {
        job.status = "failed";
        job.message = "Failed";
        job.error = err instanceof Error ? err.message : String(err);
        job.updatedAt = Date.now();
        this.emit(job);
      });

    return job;
  }
}
