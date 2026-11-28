import {
  CheckmarkCircle02Icon,
  Copy01Icon,
  DragDropVerticalIcon,
  Film01Icon,
  FolderLibraryIcon,
  Image02Icon,
  Loading03Icon,
  PackageIcon,
  RefreshIcon,
  SmartPhone01Icon,
} from "@hugeicons/core-free-icons";
import * as React from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
import { Separator } from "@/components/ui/separator";
import { studioApi } from "@/lib/api";
import { isElectron } from "@/lib/platform";
import type { MobileShareResult, Slideshow } from "@/lib/types";
import { cn } from "@/lib/utils";

export function ExportHubModal({
  open,
  onOpenChange,
  slideshow,
  onExportVideo,
  onExportPublishPack,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  slideshow: Slideshow;
  onExportVideo: () => void;
  onExportPublishPack: () => Promise<void>;
}) {
  const [share, setShare] = React.useState<MobileShareResult | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [copiedCaption, setCopiedCaption] = React.useState(false);
  const [copiedUrl, setCopiedUrl] = React.useState(false);

  const generateShare = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await studioApi.createMobileShare(slideshow.id);
      setShare(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not prepare Wi-Fi handoff");
    } finally {
      setLoading(false);
    }
  }, [slideshow.id]);

  React.useEffect(() => {
    if (open) {
      void generateShare();
    } else {
      setShare(null);
      setError(null);
    }
  }, [open, generateShare]);

  const fullCaption = React.useMemo(() => {
    return [
      slideshow.caption.trim(),
      slideshow.hashtags.map((h) => `#${h.replace(/^#/, "")}`).join(" "),
    ]
      .filter(Boolean)
      .join("\n\n");
  }, [slideshow.caption, slideshow.hashtags]);

  const handleCopyCaption = async () => {
    if (!fullCaption) return;
    await navigator.clipboard.writeText(fullCaption);
    setCopiedCaption(true);
    toast.success("Copied caption & hashtags");
    setTimeout(() => setCopiedCaption(false), 1800);
  };

  const handleCopyUrl = async () => {
    if (!share?.url) return;
    await navigator.clipboard.writeText(share.url);
    setCopiedUrl(true);
    toast.success("Copied Wi-Fi transfer link");
    setTimeout(() => setCopiedUrl(false), 1800);
  };

  const handleRevealPath = async (absPath: string) => {
    if (window.__viralizDesktop?.revealInFinder) {
      const res = await window.__viralizDesktop.revealInFinder(absPath);
      if (!res.ok) toast.error(res.error ?? "Could not open in Finder");
      return;
    }
    await navigator.clipboard.writeText(absPath);
    toast.success("Copied local file path to clipboard");
  };

  const slideFiles = React.useMemo(
    () => (share?.files ?? []).filter((f) => f.kind === "slide" && f.path),
    [share?.files],
  );
  const videoFile = React.useMemo(
    () => (share?.files ?? []).find((f) => f.kind === "video" && f.path) ?? null,
    [share?.files],
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Icon icon={SmartPhone01Icon} className="size-5" />
            Send to Phone & Export Hub
          </DialogTitle>
          <DialogDescription>
            Scan with your iPhone or Android camera on the same Wi-Fi to save 1080×1920 slides & MP4 straight to your Camera Roll.
          </DialogDescription>
        </DialogHeader>

        <div className="mt-4 flex flex-col gap-4">
          {/* ---- QR TRANSFER CARD ---- */}
          <div className="surface-well flex flex-col items-center gap-4 rounded-2xl p-5 sm:flex-row sm:items-start">
            <div className="flex size-[188px] shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-white p-2.5 shadow-[0_6px_24px_rgba(0,0,0,0.22)]">
              {loading ? (
                <div className="flex flex-col items-center gap-2 text-zinc-600">
                  <Icon icon={Loading03Icon} className="size-6 animate-spin-snappy" />
                  <span className="text-xs font-medium">Rendering slides…</span>
                </div>
              ) : share?.qrSvg ? (
                <div
                  className="size-full [&>svg]:size-full"
                  dangerouslySetInnerHTML={{ __html: share.qrSvg }}
                />
              ) : (
                <span className="selectable px-3 text-center text-xs text-red-600">
                  {error ?? "Unavailable"}
                </span>
              )}
            </div>

            <div className="flex min-w-0 flex-1 flex-col gap-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge variant="success">Local Wi-Fi · Zero Cloud</Badge>
                {share && (
                  <Badge variant="secondary" className="tabular-nums">
                    {share.slideCount} slides{share.hasVideo ? " + MP4" : ""}
                  </Badge>
                )}
              </div>

              <h3 className="text-[15px] font-semibold leading-snug">
                {slideshow.title}
              </h3>

              <p className="text-xs leading-relaxed text-muted-foreground">
                Point your phone camera at this QR code. Your Mac serves these files directly over your local Wi-Fi (<code className="font-mono text-foreground">{share?.lanIp ?? "LAN"}</code>) with a temporary 30-minute token.
              </p>

              {share?.url && (
                <div className="flex items-center gap-1.5">
                  <code className="flex-1 truncate rounded-lg bg-background/70 px-2.5 py-1.5 font-mono text-[11px] text-muted-foreground ring-1 ring-border">
                    {share.url}
                  </code>
                  <Button size="icon-sm" variant="secondary" title="Copy URL" onClick={() => void handleCopyUrl()}>
                    <Icon icon={copiedUrl ? CheckmarkCircle02Icon : Copy01Icon} className="size-3.5" />
                  </Button>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    title="Refresh QR & re-render latest edits"
                    disabled={loading}
                    onClick={() => void generateShare()}
                  >
                    <Icon icon={RefreshIcon} className={cn("size-3.5", loading && "animate-spin-snappy")} />
                  </Button>
                </div>
              )}
            </div>
          </div>

          {/* ---- QUICK HANDOFF ACTIONS ---- */}
          <div className="grid grid-cols-2 gap-2.5">
            <Button
              variant="secondary"
              disabled={!fullCaption}
              onClick={() => void handleCopyCaption()}
            >
              <Icon icon={copiedCaption ? CheckmarkCircle02Icon : Copy01Icon} />
              {copiedCaption ? "Copied Caption" : "Copy Caption & Tags"}
            </Button>

            <Button
              variant="secondary"
              disabled={!share?.exportDir && !share?.files?.[0]?.path}
              onClick={() => {
                const target = share?.files?.[0]?.path ?? share?.exportDir;
                if (target) void handleRevealPath(target);
              }}
            >
              <Icon icon={FolderLibraryIcon} />
              {isElectron ? "Reveal in Finder" : "Copy Export Path"}
            </Button>
          </div>

          {/* ---- NATIVE DRAG-OUT TO FINDER / AIRDROP (Electron only) ---- */}
          {isElectron && (slideFiles.length > 0 || videoFile) && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-[var(--tint-subtle)] px-3 py-2">
              <span className="text-[11px] font-medium text-muted-foreground">
                Drag to Finder / AirDrop:
              </span>
              {slideFiles.length > 0 && (
                <div
                  draggable
                  onDragStart={(e) => {
                    e.preventDefault();
                    window.__viralizDesktop?.startFileDrag?.(
                      slideFiles.map((f) => f.path),
                      slideFiles[0]?.path,
                    );
                  }}
                  title="Drag all rendered slides directly into Finder, AirDrop, or Messages"
                  className="inline-flex cursor-grab items-center gap-1.5 rounded-md border border-border bg-background px-2 py-1 text-xs font-medium text-foreground shadow-xs hover:bg-[var(--tint-hover)] active:cursor-grabbing"
                >
                  <Icon icon={DragDropVerticalIcon} className="size-3 text-muted-foreground" />
                  <Icon icon={Image02Icon} className="size-3.5 text-sky-500" />
                  <span className="tabular-nums">{slideFiles.length} Slides (JPG)</span>
                </div>
              )}
              {videoFile && (
                <div
                  draggable
                  onDragStart={(e) => {
                    e.preventDefault();
                    window.__viralizDesktop?.startFileDrag?.(
                      [videoFile.path],
                      slideFiles[0]?.path,
                    );
                  }}
                  title="Drag rendered MP4 directly into Finder, AirDrop, or TikTok"
                  className="inline-flex cursor-grab items-center gap-1.5 rounded-md border border-border bg-background px-2 py-1 text-xs font-medium text-foreground shadow-xs hover:bg-[var(--tint-hover)] active:cursor-grabbing"
                >
                  <Icon icon={DragDropVerticalIcon} className="size-3 text-muted-foreground" />
                  <Icon icon={Film01Icon} className="size-3.5 text-emerald-500" />
                  <span>Video (MP4)</span>
                </div>
              )}
            </div>
          )}

          <Separator />

          {/* ---- EXPORT FORMATS STATUS ---- */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs tabular-nums text-muted-foreground">
              <Icon icon={Image02Icon} className="size-4" />
              <span>
                {share ? `${share.slideCount} rendered JPEGs` : "Ready to render"}
                {share?.hasVideo ? " · MP4 ready" : " · No MP4 yet"}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {!share?.hasVideo && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    onOpenChange(false);
                    onExportVideo();
                  }}
                >
                  <Icon icon={Film01Icon} />
                  Export MP4
                </Button>
              )}
              <Button
                size="sm"
                variant="outline"
                onClick={() => void onExportPublishPack()}
              >
                <Icon icon={PackageIcon} />
                Publish Pack
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
