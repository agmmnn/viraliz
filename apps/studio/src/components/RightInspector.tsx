import {
  Add01Icon,
  Alert02Icon,
  CheckmarkCircle02Icon,
  Delete02Icon,
  FolderLibraryIcon,
  Image01Icon,
  Loading03Icon,
  MagicWand01Icon,
  MusicNote03Icon,
  NewsIcon,
  Search01Icon,
  SparklesIcon,
  TextAlignCenterIcon,
  TextAlignLeftIcon,
  TextAlignRightIcon,
  TextFontIcon,
} from "@hugeicons/core-free-icons";
import { Tabs, TabsIndicator, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import * as React from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Input, Textarea } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Slider } from "@/components/ui/slider";
import { studioApi } from "@/lib/api";
import type {
  Asset,
  BackgroundJob,
  FontSpec,
  LintReport,
  SavedSound,
  Slide,
  Slideshow,
  StockCandidate,
  TextBlock,
  TextStyle,
  VoiceProfile,
} from "@/lib/types";
import { cn } from "@/lib/utils";

interface RightInspectorProps {
  slideshow: Slideshow;
  slideIndex: number;
  selectedBlockId: string | null;
  fonts: FontSpec[];
  assets: Asset[];
  sounds: SavedSound[];
  lint: LintReport | null;
  voiceProfile: VoiceProfile;
  jobs: BackgroundJob[];
  onChangeVoiceProfile: (v: VoiceProfile) => void;
  onSelectBlock: (id: string | null) => void;
  onUpdateSlide: (patch: Partial<Slide>) => void;
  onUpdateBlock: (blockId: string, patch: Partial<TextBlock>) => void;
  onAddTextBlock: () => void;
  onDeleteTextBlock: (blockId: string) => void;
  onUpdateDeckMeta: (patch: Partial<Slideshow>) => void;
  onApplyImageAsset: (asset: Asset) => void;
  onFillImages: () => void;
  onOpenIosFolder: () => void;
  onOpenEditorialCard: () => void;
}

const TEXT_STYLES: Array<{ id: TextStyle; label: string }> = [
  { id: "outline", label: "Outline" },
  { id: "tiktok-warm", label: "Warm" },
  { id: "pill", label: "Pill" },
  { id: "glass-pill", label: "Glass" },
  { id: "shadow", label: "Shadow" },
  { id: "plain", label: "Plain" },
];

const COLOR_SWATCHES = ["#ffffff", "#fef08a", "#09090b", "#f9ecfa", "#a7f3d0", "#fca5a5"];

export const RightInspector = React.memo(function RightInspector({
  slideshow,
  slideIndex,
  selectedBlockId,
  fonts,
  assets,
  sounds,
  lint,
  voiceProfile,
  jobs,
  onChangeVoiceProfile,
  onSelectBlock,
  onUpdateSlide,
  onUpdateBlock,
  onAddTextBlock,
  onDeleteTextBlock,
  onUpdateDeckMeta,
  onApplyImageAsset,
  onFillImages,
  onOpenIosFolder,
  onOpenEditorialCard,
}: RightInspectorProps) {
  const slide = slideshow.slides[slideIndex];
  const activeBlock =
    slide?.texts.find((t) => t.id === selectedBlockId) ?? slide?.texts[0] ?? null;

  const [tab, setTab] = React.useState<"text" | "media" | "deck">("text");
  const [pinQuery, setPinQuery] = React.useState("");
  const [pinResults, setPinResults] = React.useState<StockCandidate[]>([]);
  const [searchingPins, setSearchingPins] = React.useState(false);
  const [downloadingPinId, setDownloadingPinId] = React.useState<string | null>(null);

  const runPinterestSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinQuery.trim()) return;
    setSearchingPins(true);
    try {
      const hits = await studioApi.searchImages(pinQuery.trim(), "pinterest");
      setPinResults(hits);
    } catch {
      setPinResults([]);
    } finally {
      setSearchingPins(false);
    }
  };

  const handlePickCandidate = async (cand: StockCandidate) => {
    setDownloadingPinId(cand.id);
    try {
      const asset = await studioApi.downloadImage(
        cand.imageUrl,
        cand.alt || pinQuery,
        slideshow.productId ?? undefined,
      );
      onApplyImageAsset(asset);
    } finally {
      setDownloadingPinId(null);
    }
  };

  if (!slide) return null;

  return (
    <aside className="surface-panel flex h-full w-[368px] shrink-0 flex-col border-l border-border">
      <Tabs
        value={tab}
        onValueChange={(v) => {
          if (v === "text" || v === "media" || v === "deck") setTab(v);
        }}
        className="flex h-full flex-col"
      >
        <div className="p-3.5">
          <TabsList className="uisdk-tabs-list">
            <TabsIndicator className="uisdk-tabs-indicator" />
            <TabsTab value="text" className="uisdk-tabs-tab">
              <Icon icon={TextFontIcon} className="size-4" />
              Text
            </TabsTab>
            <TabsTab value="media" className="uisdk-tabs-tab">
              <Icon icon={Image01Icon} className="size-4" />
              Media
            </TabsTab>
            <TabsTab value="deck" className="uisdk-tabs-tab">
              <Icon icon={SparklesIcon} className="size-4" />
              Deck
            </TabsTab>
          </TabsList>
        </div>

        <Separator />

        {/* ---- TEXT TAB ---- */}
        <TabsPanel value="text" className="flex flex-1 flex-col gap-5 overflow-y-auto p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Text Blocks ({slide.texts.length})
            </span>
            <Button size="sm" variant="secondary" onClick={onAddTextBlock}>
              <Icon icon={Add01Icon} />
              Add
            </Button>
          </div>

          {slide.texts.length > 1 && (
            <div className="flex flex-wrap gap-2">
              {slide.texts.map((tb, idx) => (
                <button
                  key={tb.id}
                  type="button"
                  onClick={() => onSelectBlock(tb.id)}
                  className={cn(
                    "tactile-press rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer",
                    activeBlock?.id === tb.id
                      ? "bg-[var(--tint-active)] text-foreground"
                      : "bg-[var(--tint-subtle)] text-muted-foreground hover:text-foreground",
                  )}
                >
                  Block {idx + 1}
                </button>
              ))}
            </div>
          )}

          {activeBlock ? (
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <label className="text-[13px] font-medium text-muted-foreground">Copy</label>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    className="size-7 hover:text-red-400"
                    onClick={() => onDeleteTextBlock(activeBlock.id)}
                  >
                    <Icon icon={Delete02Icon} />
                  </Button>
                </div>
                <Textarea
                  value={activeBlock.text}
                  onChange={(e) => onUpdateBlock(activeBlock.id, { text: e.target.value })}
                  placeholder="Write crisp human TikTok copy..."
                />
              </div>

              <div className="flex flex-col gap-2">
                <label className="text-[13px] font-medium text-muted-foreground">
                  TikTok Style
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {TEXT_STYLES.map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() =>
                        onUpdateBlock(activeBlock.id, {
                          style: st.id,
                          ...(st.id === "tiktok-warm" ? { color: "#fef08a" } : {}),
                        })
                      }
                      className={cn(
                        "tactile-press rounded-lg px-2.5 py-2 text-[13px] font-medium cursor-pointer",
                        activeBlock.style === st.id
                          ? "surface-card text-foreground ring-1 ring-ring"
                          : "bg-[var(--tint-subtle)] text-muted-foreground hover:bg-[var(--tint-hover)] hover:text-foreground",
                      )}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <label className="text-[13px] font-medium text-muted-foreground">Font</label>
                <Select
                  value={activeBlock.fontFamily}
                  onValueChange={(val) => onUpdateBlock(activeBlock.id, { fontFamily: val })}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Choose font" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {(fonts.length > 0
                        ? fonts
                        : [
                            { name: "TikTok Display", role: "display" },
                            { name: "TikTok Sans", role: "sans" },
                            { name: "TikTok Text", role: "sans" },
                            { name: "Instrument Serif", role: "serif" },
                            { name: "Inter", role: "sans" },
                          ]
                      ).map((f) => (
                        <SelectItem key={f.name} value={f.name}>
                          {f.name}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </div>

              <div className="grid grid-cols-2 gap-3.5">
                <div className="flex flex-col gap-2">
                  <label className="text-[13px] font-medium text-muted-foreground">Alignment</label>
                  <div className="surface-well grid grid-cols-3 rounded-lg p-1">
                    {(
                      [
                        { v: "left", icon: TextAlignLeftIcon },
                        { v: "center", icon: TextAlignCenterIcon },
                        { v: "right", icon: TextAlignRightIcon },
                      ] as const
                    ).map(({ v, icon }) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => onUpdateBlock(activeBlock.id, { align: v })}
                        className={cn(
                          "tactile-press flex h-8 items-center justify-center rounded-md cursor-pointer",
                          activeBlock.align === v
                            ? "bg-[var(--tint-active)] text-foreground"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        <Icon icon={icon} className="size-4" />
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-col gap-2">
                  <label className="text-[13px] font-medium text-muted-foreground">Color</label>
                  <div className="flex items-center gap-1.5 pt-2">
                    {COLOR_SWATCHES.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        aria-label={hex}
                        onClick={() => onUpdateBlock(activeBlock.id, { color: hex })}
                        className={cn(
                          "tactile-hover-scale tactile-press size-[22px] shrink-0 rounded-full cursor-pointer",
                          activeBlock.color.toLowerCase() === hex
                            ? "ring-2 ring-foreground ring-offset-2 ring-offset-background"
                            : "ring-1 ring-foreground/20",
                        )}
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between text-[13px]">
                  <span className="text-muted-foreground">Scale</span>
                  <span className="font-mono text-foreground tabular-nums">
                    {activeBlock.fontScale.toFixed(2)}×
                  </span>
                </div>
                <Slider
                  min={0.5}
                  max={1.8}
                  step={0.02}
                  value={[activeBlock.fontScale]}
                  onValueChange={([v]) => onUpdateBlock(activeBlock.id, { fontScale: v })}
                />
              </div>

              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between text-[13px]">
                  <span className="text-muted-foreground">Column Width</span>
                  <span className="font-mono text-foreground tabular-nums">
                    {Math.round(activeBlock.width)}%
                  </span>
                </div>
                <Slider
                  min={35}
                  max={92}
                  step={1}
                  value={[activeBlock.width]}
                  onValueChange={([v]) => onUpdateBlock(activeBlock.id, { width: v })}
                />
              </div>

              <div className="grid grid-cols-2 gap-3.5">
                <div className="flex flex-col gap-1.5">
                  <div className="flex justify-between text-[13px]">
                    <span className="text-muted-foreground">X</span>
                    <span className="font-mono tabular-nums">{Math.round(activeBlock.x)}%</span>
                  </div>
                  <Slider
                    min={10}
                    max={90}
                    step={1}
                    value={[activeBlock.x]}
                    onValueChange={([v]) => onUpdateBlock(activeBlock.id, { x: v })}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <div className="flex justify-between text-[13px]">
                    <span className="text-muted-foreground">Y</span>
                    <span className="font-mono tabular-nums">{Math.round(activeBlock.y)}%</span>
                  </div>
                  <Slider
                    min={10}
                    max={88}
                    step={1}
                    value={[activeBlock.y]}
                    onValueChange={([v]) => onUpdateBlock(activeBlock.id, { y: v })}
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="surface-well flex flex-col items-center gap-3 rounded-xl p-6 text-center">
              <p className="text-sm text-muted-foreground">
                This slide has no text overlays (great for iOS Folder or Editorial graphic slides).
              </p>
              <Button size="sm" variant="secondary" onClick={onAddTextBlock}>
                <Icon icon={Add01Icon} />
                Add Text Block
              </Button>
            </div>
          )}
        </TabsPanel>

        {/* ---- MEDIA TAB ---- */}
        <TabsPanel value="media" className="flex flex-1 flex-col gap-5 overflow-y-auto p-4">
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between text-[13px]">
              <span className="text-muted-foreground">Readability Scrim</span>
              <span className="font-mono tabular-nums">
                {Math.round((slide.scrimOpacity ?? 0) * 100)}%
              </span>
            </div>
            <Slider
              min={0}
              max={0.6}
              step={0.02}
              value={[slide.scrimOpacity ?? 0]}
              onValueChange={([v]) => onUpdateSlide({ scrimOpacity: v })}
            />

            <div className="flex items-center justify-between text-[13px]">
              <span className="text-muted-foreground">Exposure Lift</span>
              <span className="font-mono tabular-nums">
                {(slide.exposureBoost ?? 1).toFixed(2)}×
              </span>
            </div>
            <Slider
              min={0.85}
              max={1.25}
              step={0.01}
              value={[slide.exposureBoost ?? 1]}
              onValueChange={([v]) => onUpdateSlide({ exposureBoost: v })}
            />
          </div>

          <Separator />

          <div className="flex flex-col gap-2.5">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Viral Card Builders
            </span>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="secondary" size="sm" onClick={onOpenIosFolder}>
                <Icon icon={FolderLibraryIcon} />
                iOS Folder
              </Button>
              <Button variant="secondary" size="sm" onClick={onOpenEditorialCard}>
                <Icon icon={NewsIcon} />
                Editorial Card
              </Button>
            </div>
            <Button variant="outline" size="sm" onClick={onFillImages}>
              <Icon icon={MagicWand01Icon} />
              Auto-Fill All Slides (Pinterest + Vision)
            </Button>
          </div>

          <Separator />

          {/* Live Pinterest Search */}
          <form onSubmit={runPinterestSearch} className="flex flex-col gap-2.5">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Pinterest Live Search
            </span>
            <div className="flex gap-2">
              <Input
                value={pinQuery}
                onChange={(e) => setPinQuery(e.target.value)}
                placeholder="e.g. cozy desk matcha"
              />
              <Button type="submit" size="icon" variant="secondary" disabled={searchingPins}>
                {searchingPins ? (
                  <Icon icon={Loading03Icon} className="animate-spin" />
                ) : (
                  <Icon icon={Search01Icon} />
                )}
              </Button>
            </div>
          </form>

          {pinResults.length > 0 && (
            <div className="grid grid-cols-3 gap-2">
              {pinResults.slice(0, 9).map((cand) => (
                <button
                  key={cand.id}
                  type="button"
                  disabled={downloadingPinId === cand.id}
                  onClick={() => void handlePickCandidate(cand)}
                  className="perf-grid-item tactile-hover-lift tactile-press group relative aspect-[9/14] overflow-hidden rounded-lg bg-muted ring-1 ring-border cursor-pointer"
                >
                  <img
                    src={cand.thumbUrl}
                    alt={cand.alt}
                    className="size-full object-cover"
                    loading="lazy"
                    decoding="async"
                  />
                  {downloadingPinId === cand.id && (
                    <div className="absolute inset-0 flex items-center justify-center bg-black/60">
                      <Icon icon={Loading03Icon} className="size-5 animate-spin-snappy text-white" />
                    </div>
                  )}
                </button>
              ))}
            </div>
          )}

          <Separator />

          {/* Local Library */}
          <div className="flex flex-col gap-2.5">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Local Library ({assets.length})
            </span>
            <div className="grid grid-cols-3 gap-2">
              {assets.slice(0, 18).map((ast) => (
                <button
                  key={ast.id}
                  type="button"
                  onClick={() => onApplyImageAsset(ast)}
                  className={cn(
                    "perf-grid-item tactile-hover-lift tactile-press relative aspect-[9/14] overflow-hidden rounded-lg bg-muted ring-1 cursor-pointer",
                    slide.imageAssetId === ast.id
                      ? "ring-2 ring-foreground"
                      : "ring-border hover:ring-ring",
                  )}
                >
                  <img
                    src={studioApi.assetFileUrl(ast.id)}
                    alt={ast.alt ?? ast.filename}
                    className="size-full object-cover"
                    loading="lazy"
                    decoding="async"
                  />
                </button>
              ))}
            </div>
          </div>
        </TabsPanel>

        {/* ---- DECK TAB ---- */}
        <TabsPanel value="deck" className="flex flex-1 flex-col gap-5 overflow-y-auto p-4">
          <div className="flex flex-col gap-2">
            <label className="text-[13px] font-medium text-muted-foreground">Deck Title</label>
            <Input
              value={slideshow.title}
              onChange={(e) => onUpdateDeckMeta({ title: e.target.value })}
            />
          </div>

          <div className="flex flex-col gap-2">
            <label className="text-[13px] font-medium text-muted-foreground">Caption</label>
            <Textarea
              value={slideshow.caption}
              onChange={(e) => onUpdateDeckMeta({ caption: e.target.value })}
              placeholder="Natural human caption..."
            />
          </div>

          <div className="flex flex-col gap-2">
            <label className="text-[13px] font-medium text-muted-foreground">
              Hashtags (comma separated)
            </label>
            <Input
              value={slideshow.hashtags.join(", ")}
              onChange={(e) =>
                onUpdateDeckMeta({
                  hashtags: e.target.value
                    .split(",")
                    .map((s) => s.replace(/^#/, "").trim())
                    .filter(Boolean),
                })
              }
            />
          </div>

          <div className="flex flex-col gap-2">
            <label className="text-[13px] font-medium text-muted-foreground">Voice Profile</label>
            <Select
              value={voiceProfile}
              onValueChange={(v) => onChangeVoiceProfile(v as VoiceProfile)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="observant-human">Observant Human</SelectItem>
                  <SelectItem value="genz-casual">Gen-Z Casual</SelectItem>
                  <SelectItem value="emotion-arc">Emotion Arc</SelectItem>
                  <SelectItem value="coach-direct">Coach Direct</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>

          {sounds.length > 0 && (
            <div className="flex flex-col gap-2">
              <label className="flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground">
                <Icon icon={MusicNote03Icon} className="size-3.5" />
                Attached Trending Sound
              </label>
              <Select
                value={slideshow.music?.id ?? "__none__"}
                onValueChange={(val) => {
                  if (val === "__none__") {
                    onUpdateDeckMeta({ music: null });
                    return;
                  }
                  const snd = sounds.find((s) => s.musicId === val);
                  if (snd) {
                    onUpdateDeckMeta({
                      music: {
                        id: snd.musicId,
                        title: snd.title,
                        author: snd.author,
                        durationSec: snd.durationSec,
                        pageUrl: snd.pageUrl,
                        playUrl: null,
                        localPath: snd.localPath,
                      },
                    });
                  }
                }}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Pick saved sound" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="__none__">No sound</SelectItem>
                    {sounds.map((s) => (
                      <SelectItem key={s.id} value={s.musicId}>
                        {s.title} {s.bpm ? `(${Math.round(s.bpm)} BPM)` : ""}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
          )}

          <Separator />

          {/* Live Anti-Slop Lint Report */}
          {lint && (
            <div className="flex flex-col gap-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Anti-Slop Telemetry
                </span>
                <Badge variant={lint.score >= 90 ? "success" : lint.passed ? "warning" : "destructive"}>
                  {lint.score}/100
                </Badge>
              </div>
              <div className="surface-well grid grid-cols-3 gap-2 rounded-xl p-3 text-center">
                <div className="flex flex-col gap-0.5">
                  <span className="text-base font-semibold tabular-nums">
                    {lint.metrics.totalWords}
                  </span>
                  <span className="text-xs text-muted-foreground">Words</span>
                </div>
                <div className="flex flex-col gap-0.5">
                  <span className="text-base font-semibold tabular-nums">
                    {lint.metrics.estimatedTotalReadSec}s
                  </span>
                  <span className="text-xs text-muted-foreground">Read time</span>
                </div>
                <div className="flex flex-col gap-0.5">
                  <span className="text-base font-semibold tabular-nums">
                    {lint.metrics.hashtagCount}
                  </span>
                  <span className="text-xs text-muted-foreground">Tags</span>
                </div>
              </div>

              {lint.issues.length === 0 ? (
                <div className="flex items-center gap-2.5 rounded-lg bg-emerald-500/12 px-3 py-2.5 text-[13px] text-emerald-700 dark:text-emerald-300">
                  <Icon icon={CheckmarkCircle02Icon} className="size-4 shrink-0" />
                  Clean human voice, zero AI clichés.
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  {lint.issues.map((issue, i) => (
                    <div
                      key={`${issue.rule}-${i}`}
                      className="flex items-start gap-2.5 rounded-lg bg-amber-500/12 px-3 py-2.5 text-[13px] text-amber-900 dark:text-amber-200"
                    >
                      <Icon icon={Alert02Icon} className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
                      <div className="flex flex-col gap-0.5">
                        <span className="font-medium">
                          {issue.location} · {issue.rule}
                        </span>
                        <span className="opacity-80">{issue.suggestion}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Live Job Queue Activity */}
          {jobs.length > 0 && (
            <>
              <Separator />
              <div className="flex flex-col gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Recent Jobs
                </span>
                {jobs.slice(0, 4).map((job) => (
                  <div
                    key={job.id}
                    className="surface-well flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-[13px]"
                  >
                    <span className="truncate text-foreground">{job.label}</span>
                    <Badge
                      variant={
                        job.status === "succeeded"
                          ? "success"
                          : job.status === "failed"
                            ? "destructive"
                            : "warning"
                      }
                    >
                      {job.status === "running" ? `${job.progress}%` : job.status}
                    </Badge>
                  </div>
                ))}
              </div>
            </>
          )}
        </TabsPanel>
      </Tabs>
    </aside>
  );
});
