import {
  Calendar03Icon,
  Cancel01Icon,
  CheckmarkCircle02Icon,
  CloudIcon,
  Download01Icon,
  Loading03Icon,
  PlayIcon,
  SendToMobileIcon,
} from "@hugeicons/core-free-icons";
import * as React from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { studioApi } from "@/lib/api";
import type { CalendarEntry, ConnectedAccount, Slideshow } from "@/lib/types";

interface CalendarViewProps {
  slideshows: Slideshow[];
  accounts: ConnectedAccount[];
  calendar: CalendarEntry[];
  relayConfigured?: boolean;
  onOpenSettings?: () => void;
  onReload: () => Promise<void>;
}

export const CalendarView = React.memo(function CalendarView({
  slideshows,
  accounts,
  calendar,
  relayConfigured = false,
  onOpenSettings,
  onReload,
}: CalendarViewProps) {
  const [slideshowId, setSlideshowId] = React.useState<string>(slideshows[0]?.id ?? "");
  const [target, setTarget] = React.useState<
    "publish-pack" | "tiktok-studio" | "tiktok-api" | "instagram" | "youtube-shorts"
  >("publish-pack");
  const [accountId, setAccountId] = React.useState<string>("__none__");
  const [mediaFormat, setMediaFormat] = React.useState<"photos" | "video">("photos");
  const [whenStr, setWhenStr] = React.useState(() => {
    const d = new Date(Date.now() + 3600_000);
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  });
  const [scheduling, setScheduling] = React.useState(false);
  const [ticking, setTicking] = React.useState(false);
  const [packingId, setPackingId] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!slideshowId && slideshows[0]) {
      setSlideshowId(slideshows[0].id);
    }
  }, [slideshows, slideshowId]);

  const handleSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!slideshowId) return;
    const ts = new Date(whenStr).getTime();
    if (!Number.isFinite(ts)) {
      toast.error("Invalid schedule date/time");
      return;
    }
    setScheduling(true);
    try {
      await studioApi.scheduleSlideshow({
        slideshowId,
        target,
        accountId: accountId === "__none__" ? null : accountId,
        mediaFormat,
        postMode: "draft",
        scheduledAt: ts,
      });
      toast.success("Scheduled post in local calendar");
      await onReload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to schedule");
    } finally {
      setScheduling(false);
    }
  };

  const handleRunTick = async () => {
    setTicking(true);
    try {
      const rep = await studioApi.runSchedulerTick();
      toast.success(
        `Scheduler tick done: ${rep.executedLocal} executed, ${rep.syncedRemote} synced`,
      );
      await onReload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Tick failed");
    } finally {
      setTicking(false);
    }
  };

  const handleExportPack = async (id: string) => {
    setPackingId(id);
    try {
      const pack = await studioApi.exportPublishPack(id);
      toast.success(`Exported Publish Pack (${pack.files.length} files) to ${pack.packDir}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Publish Pack export failed");
    } finally {
      setPackingId(null);
    }
  };

  return (
    <div className="stage-ambient flex flex-1 flex-col overflow-y-auto overscroll-contain">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-7 py-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex size-9 items-center justify-center rounded-lg border border-border bg-card text-foreground">
              <Icon icon={Calendar03Icon} className="size-4" />
            </div>
            <div>
              <h1 className="text-base font-semibold tracking-tight">Calendar & Publishing Queue</h1>
              <p className="text-xs text-muted-foreground">
                Schedule slideshows & micro-loops across TikTok, Instagram, YouTube Shorts, or export 1-click Publish Packs.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Badge variant="secondary" className="tabular-nums">
              {accounts.length} connected accounts
            </Badge>
            <Button variant="secondary" disabled={ticking} onClick={() => void handleRunTick()}>
              {ticking ? (
                <Icon icon={Loading03Icon} className="animate-spin-snappy" />
              ) : (
                <Icon icon={PlayIcon} />
              )}
              Run Scheduler Tick
            </Button>
          </div>
        </div>

        {/* Schedule Form */}
        <form
          onSubmit={handleSchedule}
          className="grid grid-cols-1 gap-3.5 rounded-xl border border-border bg-card/85 p-5 md:grid-cols-12"
        >
          <div className="flex flex-col gap-1.5 md:col-span-4">
            <label className="text-[13px] font-medium text-muted-foreground">Deck</label>
            <Select value={slideshowId} onValueChange={setSlideshowId}>
              <SelectTrigger>
                <SelectValue placeholder="Choose deck" />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {slideshows.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.title || s.id} ({s.slides.length}s)
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-col gap-1.5 md:col-span-3">
            <label className="text-[13px] font-medium text-muted-foreground">Target</label>
            <Select value={target} onValueChange={(v) => setTarget(v as typeof target)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="publish-pack">Publish Pack + Android Handoff</SelectItem>
                  <SelectItem value="tiktok-studio">TikTok Studio Draft</SelectItem>
                  <SelectItem value="tiktok-api">TikTok Direct API</SelectItem>
                  <SelectItem value="instagram">Instagram Carousel / Reels</SelectItem>
                  <SelectItem value="youtube-shorts">YouTube Shorts</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-col gap-1.5 md:col-span-2">
            <label className="text-[13px] font-medium text-muted-foreground">Format</label>
            <Select
              value={mediaFormat}
              onValueChange={(v) => setMediaFormat(v as "photos" | "video")}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="photos">Photo Carousel</SelectItem>
                  <SelectItem value="video">MP4 Video</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-col gap-1.5 md:col-span-3">
            <label className="text-[13px] font-medium text-muted-foreground">Schedule Time</label>
            <Input
              type="datetime-local"
              value={whenStr}
              onChange={(e) => setWhenStr(e.target.value)}
              required
            />
          </div>

          {accounts.length > 0 && (
            <div className="flex flex-col gap-1.5 md:col-span-4">
              <label className="text-[13px] font-medium text-muted-foreground">Account</label>
              <Select value={accountId} onValueChange={setAccountId}>
                <SelectTrigger>
                  <SelectValue placeholder="Optional account" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="__none__">No account (local pack)</SelectItem>
                    {accounts.map((acc) => (
                      <SelectItem key={acc.id} value={acc.id}>
                        {acc.platform} · @{acc.handle}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
          )}

          {(target === "tiktok-api" || target === "instagram") && !relayConfigured && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/25 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-900 md:col-span-12 dark:text-amber-200">
              <div className="flex items-center gap-2">
                <Icon icon={CloudIcon} className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <span>
                  Direct API posting uses an optional self-hosted Cloudflare Relay ($0 free tier)
                  for OAuth and verified-domain media hosting.
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {onOpenSettings && (
                  <Button type="button" size="sm" variant="secondary" onClick={onOpenSettings}>
                    Configure Cloud Relay…
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setTarget("publish-pack")}
                >
                  Use Local Publish Pack
                </Button>
              </div>
            </div>
          )}

          <div className="flex items-end justify-end gap-2 md:col-span-12">
            {slideshowId && (
              <Button
                type="button"
                variant="outline"
                disabled={packingId === slideshowId}
                onClick={() => void handleExportPack(slideshowId)}
              >
                {packingId === slideshowId ? (
                  <Icon icon={Loading03Icon} className="animate-spin" />
                ) : (
                  <Icon icon={Download01Icon} />
                )}
                Export Publish Pack Now
              </Button>
            )}
            <Button type="submit" disabled={scheduling || !slideshowId}>
              {scheduling ? (
                <Icon icon={Loading03Icon} className="animate-spin" />
              ) : (
                <Icon icon={SendToMobileIcon} />
              )}
              Schedule Post
            </Button>
          </div>
        </form>

        {/* Scheduled Jobs Queue */}
        <section className="flex flex-col gap-2.5">
          <h2 className="text-sm font-semibold tracking-tight tabular-nums">
            Publishing Queue ({calendar.length})
          </h2>

          {calendar.length === 0 ? (
            <div className="surface-well flex flex-col items-center gap-2 rounded-xl border border-border p-8 text-center">
              <p className="text-xs text-muted-foreground">
                No scheduled posts yet. Pick a deck above to queue a post or export a Publish Pack with <code>push-to-android.sh</code>.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card/85">
              {calendar.map((entry) => {
                const { job, slideshow, account } = entry;
                const dt = new Date(job.scheduledAt);
                return (
                  <div
                    key={job.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-[var(--tint-subtle)]"
                  >
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-[13px] font-semibold text-foreground">
                          {slideshow?.title ?? job.slideshowId}
                        </span>
                        <Badge variant="secondary">{job.target}</Badge>
                        <Badge variant="secondary">{job.mediaFormat}</Badge>
                        {account && <Badge variant="default">@{account.handle}</Badge>}
                      </div>
                      <span className="selectable text-xs text-muted-foreground tabular-nums">
                        {dt.toLocaleString()} {job.error ? `· Error: ${job.error}` : ""}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <Badge
                        variant={
                          job.status === "posted"
                            ? "success"
                            : job.status === "failed"
                              ? "destructive"
                              : job.status === "cancelled"
                                ? "secondary"
                                : "warning"
                        }
                      >
                        {job.status === "posted" && <Icon icon={CheckmarkCircle02Icon} className="size-3.5" />}
                        {job.status}
                      </Badge>

                      {job.status === "scheduled" && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="hover:text-red-400"
                          onClick={async () => {
                            await studioApi.cancelScheduledJob(job.id);
                            toast.message("Cancelled scheduled job");
                            await onReload();
                          }}
                        >
                          <Icon icon={Cancel01Icon} />
                          Cancel
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
});
