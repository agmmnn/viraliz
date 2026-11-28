import {
  Add01Icon,
  Alert02Icon,
  CheckmarkCircle02Icon,
  DashboardSquare01Icon,
  Delete02Icon,
  EyeIcon,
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
  Upload04Icon,
} from "@hugeicons/core-free-icons";
import { Switch, SwitchThumb } from "@ui-sdk/react/switch";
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
  DeckReviewReport,
  FontSpec,
  HookVariant,
  ImageOverlay,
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
  selectedOverlayId: string | null;
  fonts: FontSpec[];
  assets: Asset[];
  sounds: SavedSound[];
  lint: LintReport | null;
  deckReview: DeckReviewReport | null;
  reviewingDeck: boolean;
  voiceProfile: VoiceProfile;
  jobs: BackgroundJob[];
  tab: "text" | "media" | "deck";
  onTabChange: (tab: "text" | "media" | "deck") => void;
  autoLayoutBusy: boolean;
  onAutoLayout: () => void;
  onRunDeckReview: () => Promise<void>;
  onSelectSlide: (idx: number) => void;
  onChangeVoiceProfile: (v: VoiceProfile) => void;
  onSelectBlock: (id: string | null) => void;
  onSelectOverlay: (id: string | null) => void;
  onUpdateSlide: (patch: Partial<Slide>) => void;
  onUpdateBlock: (blockId: string, patch: Partial<TextBlock>) => void;
  onRewriteBlock: (blockId: string, mode: "sharper" | "shorter" | "casual") => Promise<void>;
  onGenerateHookVariants: (blockId: string) => Promise<HookVariant[]>;
  onAddTextBlock: () => void;
  onDeleteTextBlock: (blockId: string) => void;
  onUpdateOverlay: (overlayId: string, patch: Partial<ImageOverlay>) => void;
  onAddOverlayAsset: (asset: Asset) => void;
  onDeleteOverlay: (overlayId: string) => void;
  onUploadImageFile: (file: File, target: "background" | "overlay") => Promise<void>;
  onGenerateSlideImage: () => Promise<void>;
  onUpdateDeckMeta: (patch: Partial<Slideshow>) => void;
  onApplyImageAsset: (asset: Asset) => void;
  onFillImages: () => void;
  onOpenIosFolder: () => void;
  onOpenEditorialCard: () => void;
  onOpenCollage: () => void;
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

const FALLBACK_FONTS: FontSpec[] = [
  { name: "TikTok Display", role: "display" },
  { name: "TikTok Sans", role: "sans" },
  { name: "TikTok Text", role: "sans" },
  { name: "Instrument Serif", role: "serif" },
  { name: "Inter", role: "sans" },
];

// Fonts loaded by lib/fonts.ts; the font name alone is a valid family for them
const fontCss = (name: string) => `'${name}', 'TikTok Sans', system-ui, sans-serif`;

/** Rough CSS look-alikes of each TikTok text style for the style picker. */
const STYLE_PREVIEW: Record<TextStyle, { className: string; style: React.CSSProperties }> = {
  outline: {
    className: "text-lg font-bold text-white",
    style: { WebkitTextStroke: "3px #000", paintOrder: "stroke fill" },
  },
  "tiktok-warm": {
    className: "text-lg font-bold",
    style: { color: "#fef08a", WebkitTextStroke: "3px #111", paintOrder: "stroke fill" },
  },
  pill: {
    className: "rounded-md bg-white px-1.5 text-base font-bold text-black",
    style: {},
  },
  "glass-pill": {
    className: "rounded-md px-1.5 text-base font-bold text-white",
    style: { background: "rgba(255,255,255,0.24)", backdropFilter: "blur(6px)" },
  },
  shadow: {
    className: "text-lg font-bold text-white",
    style: { textShadow: "0 2px 6px rgba(0,0,0,0.85)" },
  },
  plain: { className: "text-lg font-semibold text-white", style: {} },
};

/** Vertical presets that keep text clear of TikTok's top bar and bottom caption area. */
const POSITION_PRESETS = [
  { id: "top", label: "Top", y: 24, hint: "Top, below TikTok's tab bar" },
  { id: "middle", label: "Mid", y: 45, hint: "Middle of the slide" },
  { id: "bottom", label: "Low", y: 64, hint: "Lower third, above the caption" },
] as const;

/** Slider with a value you can also click and type into. */
function SliderField({
  label,
  value,
  min,
  max,
  step,
  format,
  parse,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
  parse: (raw: string) => number;
  onChange: (v: number) => void;
}) {
  const [draft, setDraft] = React.useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const n = parse(draft.replace(/[^0-9.]/g, ""));
    if (Number.isFinite(n)) onChange(Math.min(max, Math.max(min, n)));
    setDraft(null);
  };
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between text-[13px]">
        <span className="text-muted-foreground">{label}</span>
        <input
          aria-label={label}
          autoComplete="off"
          spellCheck={false}
          autoCorrect="off"
          autoCapitalize="off"
          value={draft ?? format(value)}
          onFocus={(e) => {
            setDraft(format(value));
            requestAnimationFrame(() => e.target.select());
          }}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            if (e.key === "Escape") {
              setDraft(null);
              (e.target as HTMLInputElement).blur();
            }
          }}
          className="w-16 rounded-md bg-transparent px-1.5 py-0.5 text-right font-mono text-foreground tabular-nums hover:bg-[var(--tint-subtle)] focus:bg-[var(--tint-subtle)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
        />
      </div>
      <Slider min={min} max={max} step={step} value={[value]} onValueChange={([v]) => onChange(v)} />
    </div>
  );
}

export const RightInspector = React.memo(function RightInspector({
  slideshow,
  slideIndex,
  selectedBlockId,
  selectedOverlayId,
  fonts,
  assets,
  sounds,
  lint,
  deckReview,
  reviewingDeck,
  voiceProfile,
  jobs,
  tab,
  onTabChange,
  autoLayoutBusy,
  onAutoLayout,
  onRunDeckReview,
  onSelectSlide,
  onChangeVoiceProfile,
  onSelectBlock,
  onSelectOverlay,
  onUpdateSlide,
  onUpdateBlock,
  onRewriteBlock,
  onGenerateHookVariants,
  onAddTextBlock,
  onDeleteTextBlock,
  onUpdateOverlay,
  onAddOverlayAsset,
  onDeleteOverlay,
  onUploadImageFile,
  onGenerateSlideImage,
  onUpdateDeckMeta,
  onApplyImageAsset,
  onFillImages,
  onOpenIosFolder,
  onOpenEditorialCard,
  onOpenCollage,
}: RightInspectorProps) {
  const slide = slideshow.slides[slideIndex];
  const fontOptions = fonts.length > 0 ? fonts : FALLBACK_FONTS;
  const activeBlock =
    slide?.texts.find((t) => t.id === selectedBlockId) ?? slide?.texts[0] ?? null;
  const activeOverlay =
    slide?.overlays?.find((o) => o.id === selectedOverlayId) ?? slide?.overlays?.[0] ?? null;

  const [pinQuery, setPinQuery] = React.useState("");
  const [pinResults, setPinResults] = React.useState<StockCandidate[]>([]);
  const [searchingPins, setSearchingPins] = React.useState(false);
  const [downloadingPinId, setDownloadingPinId] = React.useState<string | null>(null);
  const [rewritingMode, setRewritingMode] = React.useState<string | null>(null);
  const [hookVariants, setHookVariants] = React.useState<HookVariant[]>([]);
  const [loadingHooks, setLoadingHooks] = React.useState(false);
  const [uploadingPhoto, setUploadingPhoto] = React.useState(false);
  const [uploadingOverlay, setUploadingOverlay] = React.useState(false);
  const [generatingImg, setGeneratingImg] = React.useState(false);
  const bgFileInputRef = React.useRef<HTMLInputElement>(null);
  const overlayFileInputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    setHookVariants([]);
  }, [slideshow.id, slideIndex, activeBlock?.id]);

  const handleRewrite = async (mode: "sharper" | "shorter" | "casual") => {
    if (!activeBlock || !activeBlock.text.trim()) return;
    setRewritingMode(mode);
    try {
      await onRewriteBlock(activeBlock.id, mode);
    } finally {
      setRewritingMode(null);
    }
  };

  const handleLoadHooks = async () => {
    if (!activeBlock) return;
    setLoadingHooks(true);
    try {
      const variants = await onGenerateHookVariants(activeBlock.id);
      setHookVariants(variants);
    } finally {
      setLoadingHooks(false);
    }
  };

  const handleFileInput = async (
    e: React.ChangeEvent<HTMLInputElement>,
    target: "background" | "overlay",
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (target === "background") setUploadingPhoto(true);
    else setUploadingOverlay(true);
    try {
      await onUploadImageFile(file, target);
    } finally {
      if (target === "background") setUploadingPhoto(false);
      else setUploadingOverlay(false);
    }
  };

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
    <aside className="surface-panel flex h-full w-[356px] shrink-0 flex-col border-l border-border">
      <Tabs
        value={tab}
        onValueChange={(v) => {
          if (v === "text" || v === "media" || v === "deck") onTabChange(v);
        }}
        className="flex h-full min-h-0 flex-col"
      >
        <div className="p-3">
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
        <TabsPanel value="text" className="flex flex-1 flex-col gap-4 overflow-y-auto overscroll-contain p-3.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground tabular-nums">
              Text ({slide.texts.length})
            </span>
            <Button size="sm" variant="secondary" onClick={onAddTextBlock}>
              <Icon icon={Add01Icon} />
              Add
            </Button>
          </div>

          {slide.texts.length > 1 && (
            <div className="flex flex-wrap gap-1.5">
              {slide.texts.map((tb, idx) => (
                <button
                  key={tb.id}
                  type="button"
                  onClick={() => onSelectBlock(tb.id)}
                  title={tb.text}
                  className={cn(
                    "tactile-press max-w-full truncate rounded-lg px-2.5 py-1.5 text-xs font-medium",
                    activeBlock?.id === tb.id
                      ? "bg-[var(--tint-active)] text-foreground ring-1 ring-sky-400/70"
                      : "bg-[var(--tint-subtle)] text-muted-foreground hover:text-foreground",
                  )}
                >
                  {tb.text.trim().slice(0, 22) || `Text ${idx + 1}`}
                </button>
              ))}
            </div>
          )}

          {activeBlock ? (
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <label htmlFor="block-copy" className="text-[13px] font-medium text-muted-foreground">
                    Copy
                  </label>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 gap-1.5 px-2 text-xs hover:text-red-500"
                    title="Delete this text (⌫)"
                    onClick={() => onDeleteTextBlock(activeBlock.id)}
                  >
                    <Icon icon={Delete02Icon} className="size-3.5" />
                    Delete text
                  </Button>
                </div>
                <Textarea
                  id="block-copy"
                  value={activeBlock.text}
                  onChange={(e) => onUpdateBlock(activeBlock.id, { text: e.target.value })}
                  placeholder="Write crisp human TikTok copy..."
                />
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-medium text-muted-foreground">AI rewrite:</span>
                  {(
                    [
                      { id: "sharper", label: "Sharper" },
                      { id: "shorter", label: "Shorter" },
                      { id: "casual", label: "More casual" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={Boolean(rewritingMode) || loadingHooks || !activeBlock.text.trim()}
                      onClick={() => void handleRewrite(opt.id)}
                      className="tactile-press inline-flex items-center gap-1 rounded-md bg-[var(--tint-subtle)] px-2 py-1 text-[11px] font-medium text-foreground hover:bg-[var(--tint-hover)] disabled:opacity-45"
                    >
                      <Icon
                        icon={rewritingMode === opt.id ? Loading03Icon : SparklesIcon}
                        className={cn("size-3", rewritingMode === opt.id && "animate-spin-snappy")}
                      />
                      {opt.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    disabled={Boolean(rewritingMode) || loadingHooks}
                    onClick={() => void handleLoadHooks()}
                    className="tactile-press inline-flex items-center gap-1 rounded-md bg-sky-500/12 px-2 py-1 text-[11px] font-medium text-sky-700 hover:bg-sky-500/20 disabled:opacity-45 dark:text-sky-300"
                  >
                    <Icon
                      icon={loadingHooks ? Loading03Icon : MagicWand01Icon}
                      className={cn("size-3", loadingHooks && "animate-spin-snappy")}
                    />
                    3 Hooks
                  </button>
                </div>
                {hookVariants.length > 0 && (
                  <div className="surface-well flex flex-col gap-1.5 rounded-xl p-2">
                    <div className="flex items-center justify-between px-1">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        A/B Hook Variants (click to apply)
                      </span>
                      <button
                        type="button"
                        onClick={() => setHookVariants([])}
                        className="text-[11px] text-muted-foreground hover:text-foreground"
                      >
                        Dismiss
                      </button>
                    </div>
                    {hookVariants.map((hv, idx) => (
                      <button
                        key={`${hv.formula}-${idx}`}
                        type="button"
                        onClick={() => {
                          onUpdateBlock(activeBlock.id, { text: hv.text });
                          setHookVariants([]);
                        }}
                        className="tactile-press flex flex-col gap-0.5 rounded-lg bg-background/70 px-2.5 py-2 text-left ring-1 ring-border hover:ring-sky-400/70"
                      >
                        <span className="text-[11px] font-semibold text-sky-600 dark:text-sky-400">
                          {hv.formula}
                        </span>
                        <span className="text-xs font-medium text-foreground">{hv.text}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-2">
                <span className="text-[13px] font-medium text-muted-foreground">Style</span>
                <div className="grid grid-cols-3 gap-2">
                  {TEXT_STYLES.map((st) => {
                    const selected = activeBlock.style === st.id;
                    return (
                      <button
                        key={st.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() =>
                          onUpdateBlock(activeBlock.id, {
                            style: st.id,
                            ...(st.id === "tiktok-warm" ? { color: "#fef08a" } : {}),
                          })
                        }
                        className={cn(
                          "tactile-press flex flex-col items-center gap-1 rounded-lg p-1 pb-1.5",
                          selected
                            ? "ring-2 ring-sky-400"
                            : "ring-1 ring-[var(--border)] hover:ring-foreground/25",
                        )}
                      >
                        <span
                          className="flex h-11 w-full items-center justify-center rounded-md"
                          style={{
                            background:
                              "linear-gradient(135deg, #8b8f98 0%, #4b5563 55%, #1f2430 100%)",
                          }}
                        >
                          <span
                            className={STYLE_PREVIEW[st.id].className}
                            style={{
                              fontFamily: fontCss(activeBlock.fontFamily),
                              ...STYLE_PREVIEW[st.id].style,
                            }}
                          >
                            Aa
                          </span>
                        </span>
                        <span
                          className={cn(
                            "text-xs font-medium",
                            selected ? "text-foreground" : "text-muted-foreground",
                          )}
                        >
                          {st.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <span className="text-[13px] font-medium text-muted-foreground">Font</span>
                <Select
                  value={activeBlock.fontFamily}
                  onValueChange={(val) => onUpdateBlock(activeBlock.id, { fontFamily: val })}
                >
                  <SelectTrigger style={{ fontFamily: fontCss(activeBlock.fontFamily) }}>
                    <SelectValue placeholder="Choose font" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {fontOptions.map((f) => (
                        <SelectItem
                          key={f.name}
                          value={f.name}
                          style={{ fontFamily: f.cssFamily ?? f.name, fontSize: 15 }}
                        >
                          {f.name}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </div>

              <div className="flex flex-col gap-2">
                <span className="text-[13px] font-medium text-muted-foreground">Color</span>
                <div className="flex items-center gap-2">
                  {COLOR_SWATCHES.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      aria-label={`Color ${hex}`}
                      aria-pressed={activeBlock.color.toLowerCase() === hex}
                      onClick={() => onUpdateBlock(activeBlock.id, { color: hex })}
                      className={cn(
                        "tactile-hover-scale tactile-press size-6 shrink-0 rounded-full",
                        activeBlock.color.toLowerCase() === hex
                          ? "ring-2 ring-sky-400 ring-offset-2 ring-offset-background"
                          : "ring-1 ring-foreground/20",
                      )}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                  <label
                    title="Custom color"
                    className={cn(
                      "tactile-hover-scale relative size-6 shrink-0 overflow-hidden rounded-full",
                      COLOR_SWATCHES.includes(activeBlock.color.toLowerCase())
                        ? "ring-1 ring-foreground/20"
                        : "ring-2 ring-sky-400 ring-offset-2 ring-offset-background",
                    )}
                    style={{
                      background: COLOR_SWATCHES.includes(activeBlock.color.toLowerCase())
                        ? "conic-gradient(#f87171, #fbbf24, #a3e635, #38bdf8, #a78bfa, #f472b6, #f87171)"
                        : activeBlock.color,
                    }}
                  >
                    <input
                      type="color"
                      aria-label="Custom color"
                      value={/^#[0-9a-f]{6}$/i.test(activeBlock.color) ? activeBlock.color : "#ffffff"}
                      onChange={(e) => onUpdateBlock(activeBlock.id, { color: e.target.value })}
                      className="absolute inset-0 size-full opacity-0"
                    />
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3.5">
                <div className="flex flex-col gap-2">
                  <span className="text-[13px] font-medium text-muted-foreground">Alignment</span>
                  <div className="surface-well grid grid-cols-3 rounded-lg p-1">
                    {(
                      [
                        { v: "left", icon: TextAlignLeftIcon, label: "Align left" },
                        { v: "center", icon: TextAlignCenterIcon, label: "Align center" },
                        { v: "right", icon: TextAlignRightIcon, label: "Align right" },
                      ] as const
                    ).map(({ v, icon, label }) => (
                      <button
                        key={v}
                        type="button"
                        aria-label={label}
                        title={label}
                        aria-pressed={activeBlock.align === v}
                        onClick={() => onUpdateBlock(activeBlock.id, { align: v })}
                        className={cn(
                          "tactile-press flex h-7 items-center justify-center rounded-md",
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
                  <span className="text-[13px] font-medium text-muted-foreground">Position</span>
                  <div className="surface-well grid grid-cols-3 rounded-lg p-1">
                    {POSITION_PRESETS.map((p) => {
                      const active = Math.abs(activeBlock.y - p.y) < 3 && Math.abs(activeBlock.x - 50) < 3;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          title={p.hint}
                          aria-pressed={active}
                          onClick={() => onUpdateBlock(activeBlock.id, { x: 50, y: p.y })}
                          className={cn(
                            "tactile-press flex h-7 items-center justify-center rounded-md text-xs font-medium",
                            active
                              ? "bg-[var(--tint-active)] text-foreground"
                              : "text-muted-foreground hover:text-foreground",
                          )}
                        >
                          {p.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <SliderField
                label="Size"
                value={activeBlock.fontScale}
                min={0.5}
                max={1.8}
                step={0.02}
                format={(v) => `${v.toFixed(2)}×`}
                parse={(raw) => Number.parseFloat(raw)}
                onChange={(v) => onUpdateBlock(activeBlock.id, { fontScale: v })}
              />
              <SliderField
                label="Text width"
                value={activeBlock.width}
                min={35}
                max={92}
                step={1}
                format={(v) => `${Math.round(v)}%`}
                parse={(raw) => Number.parseFloat(raw)}
                onChange={(v) => onUpdateBlock(activeBlock.id, { width: v })}
              />
              <p className="text-xs text-muted-foreground">
                Drag the text on the canvas to place it anywhere.
              </p>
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

          {slideshow.slides.some((s) => s.texts.length > 0) && (
            <div className="mt-auto flex flex-col gap-2 pt-2">
              <Separator />
              <Button
                variant="secondary"
                className="w-full"
                disabled={autoLayoutBusy}
                onClick={onAutoLayout}
              >
                <Icon
                  icon={autoLayoutBusy ? Loading03Icon : MagicWand01Icon}
                  className={cn(autoLayoutBusy && "animate-spin-snappy")}
                />
                Auto-Layout all slides
              </Button>
              <p className="text-center text-xs text-muted-foreground">
                Moves text to calm, readable spots inside TikTok's safe zones.
              </p>
            </div>
          )}
        </TabsPanel>

        {/* ---- MEDIA TAB ---- */}
        <TabsPanel value="media" className="flex flex-1 flex-col gap-4 overflow-y-auto overscroll-contain p-3.5">
          <input
            ref={bgFileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="hidden"
            onChange={(e) => void handleFileInput(e, "background")}
          />
          <input
            ref={overlayFileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="hidden"
            onChange={(e) => void handleFileInput(e, "overlay")}
          />

          {/* Quick Local Upload + AI Photo Generate */}
          <div className="flex flex-col gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Slide Background
            </span>
            <div className="grid grid-cols-2 gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={uploadingPhoto}
                onClick={() => bgFileInputRef.current?.click()}
              >
                <Icon
                  icon={uploadingPhoto ? Loading03Icon : Upload04Icon}
                  className={cn(uploadingPhoto && "animate-spin-snappy")}
                />
                Upload Photo
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={generatingImg}
                onClick={async () => {
                  setGeneratingImg(true);
                  try {
                    await onGenerateSlideImage();
                  } finally {
                    setGeneratingImg(false);
                  }
                }}
              >
                <Icon
                  icon={generatingImg ? Loading03Icon : SparklesIcon}
                  className={cn(generatingImg && "animate-spin-snappy")}
                />
                AI Photo
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Tip: drag any photo from Finder straight onto the canvas.
            </p>
          </div>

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

          {/* Floating Image Overlays (Product Screenshots / Stickers) */}
          <div className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground tabular-nums">
                Overlays ({slide.overlays?.length ?? 0})
              </span>
              <Button
                size="sm"
                variant="secondary"
                disabled={uploadingOverlay}
                onClick={() => overlayFileInputRef.current?.click()}
              >
                <Icon
                  icon={uploadingOverlay ? Loading03Icon : Add01Icon}
                  className={cn(uploadingOverlay && "animate-spin-snappy")}
                />
                Add Screenshot
              </Button>
            </div>

            {(slide.overlays?.length ?? 0) > 0 && (
              <div className="surface-well flex flex-col gap-3 rounded-xl p-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  {slide.overlays.map((ov, idx) => (
                    <button
                      key={ov.id}
                      type="button"
                      onClick={() => onSelectOverlay(ov.id)}
                      className={cn(
                        "tactile-press rounded-md px-2 py-1 text-xs font-medium",
                        activeOverlay?.id === ov.id
                          ? "bg-[var(--tint-active)] text-foreground ring-1 ring-emerald-400/70"
                          : "bg-[var(--tint-subtle)] text-muted-foreground hover:text-foreground",
                      )}
                    >
                      Overlay {idx + 1}
                    </button>
                  ))}
                  {activeOverlay && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="ml-auto h-7 gap-1 px-2 text-xs hover:text-red-500"
                      onClick={() => onDeleteOverlay(activeOverlay.id)}
                    >
                      <Icon icon={Delete02Icon} className="size-3.5" />
                      Remove
                    </Button>
                  )}
                </div>

                {activeOverlay && (
                  <>
                    <SliderField
                      label="Overlay Width"
                      value={activeOverlay.width}
                      min={12}
                      max={85}
                      step={1}
                      format={(v) => `${Math.round(v)}%`}
                      parse={(raw) => Number.parseFloat(raw)}
                      onChange={(v) => onUpdateOverlay(activeOverlay.id, { width: v })}
                    />
                    <SliderField
                      label="Corner Radius"
                      value={activeOverlay.borderRadius}
                      min={0}
                      max={48}
                      step={2}
                      format={(v) => `${Math.round(v)}px`}
                      parse={(raw) => Number.parseFloat(raw)}
                      onChange={(v) => onUpdateOverlay(activeOverlay.id, { borderRadius: v })}
                    />
                    <div className="flex items-center justify-between text-[13px]">
                      <span className="text-muted-foreground">Drop Shadow</span>
                      <Switch
                        checked={activeOverlay.shadow}
                        onCheckedChange={(v) =>
                          onUpdateOverlay(activeOverlay.id, { shadow: Boolean(v) })
                        }
                        className="uisdk-switch"
                      >
                        <SwitchThumb className="uisdk-switch-thumb" />
                      </Switch>
                    </div>
                  </>
                )}
              </div>
            )}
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
            <Button variant="secondary" size="sm" onClick={onOpenCollage}>
              <Icon icon={DashboardSquare01Icon} />
              Flat-Lay Collage Slide
            </Button>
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
                spellCheck={false}
                autoCorrect="off"
                autoCapitalize="off"
                placeholder="e.g. cozy desk matcha"
              />
              <Button type="submit" size="icon" variant="secondary" disabled={searchingPins}>
                {searchingPins ? (
                  <Icon icon={Loading03Icon} className="animate-spin-snappy" />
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
                  className="perf-grid-item tactile-hover-lift tactile-press group relative aspect-[9/14] overflow-hidden rounded-lg bg-muted ring-1 ring-border"
                >
                  <img
                    src={cand.thumbUrl}
                    alt={cand.alt}
                    draggable={false}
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
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground tabular-nums">
              Local Library ({assets.length})
            </span>
            <div className="grid grid-cols-3 gap-2">
              {assets.slice(0, 18).map((ast) => (
                <div
                  key={ast.id}
                  className={cn(
                    "perf-grid-item group relative aspect-[9/14] overflow-hidden rounded-lg bg-muted ring-1",
                    slide.imageAssetId === ast.id
                      ? "ring-2 ring-foreground"
                      : "ring-border hover:ring-ring",
                  )}
                >
                  <button
                    type="button"
                    onClick={() => onApplyImageAsset(ast)}
                    title="Set as slide background"
                    className="tactile-press size-full"
                  >
                    <img
                      src={studioApi.assetFileUrl(ast.id)}
                      alt={ast.alt ?? ast.filename}
                      draggable={false}
                      className="size-full object-cover"
                      loading="lazy"
                      decoding="async"
                    />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onAddOverlayAsset(ast);
                    }}
                    title="Place as floating overlay"
                    className="absolute right-1 bottom-1 rounded-md bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold text-white opacity-0 backdrop-blur-sm transition-opacity duration-150 group-hover:opacity-100 hover:bg-black"
                  >
                    + Overlay
                  </button>
                </div>
              ))}
            </div>
          </div>
        </TabsPanel>

        {/* ---- DECK TAB ---- */}
        <TabsPanel value="deck" className="flex flex-1 flex-col gap-4 overflow-y-auto overscroll-contain p-3.5">
          <div className="flex flex-col gap-2">
            <label className="text-[13px] font-medium text-muted-foreground">Deck Title</label>
            <Input
              value={slideshow.title}
              onChange={(e) => onUpdateDeckMeta({ title: e.target.value })}
            />
          </div>

          <div className="flex flex-col gap-2">
            <label htmlFor="deck-caption" className="text-[13px] font-medium text-muted-foreground">
              Caption
            </label>
            <Textarea
              id="deck-caption"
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
              spellCheck={false}
              autoCorrect="off"
              autoCapitalize="off"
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

          {/* Whole-Deck Vision AI QA (LastLook) */}
          <div className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Vision AI Deck QA
              </span>
              {deckReview && (
                <Badge variant={deckReview.passed ? "success" : "warning"} className="tabular-nums">
                  {deckReview.cohesionScore}/100
                </Badge>
              )}
            </div>
            <Button
              size="sm"
              variant="secondary"
              disabled={reviewingDeck}
              onClick={() => void onRunDeckReview()}
            >
              <Icon
                icon={reviewingDeck ? Loading03Icon : EyeIcon}
                className={cn(reviewingDeck && "animate-spin-snappy")}
              />
              {reviewingDeck ? "Inspecting slides with Vision AI…" : "Run LastLook Vision QA"}
            </Button>
            {deckReview && (
              <div className="surface-well flex flex-col gap-2 rounded-xl p-3">
                <p className="selectable text-xs leading-relaxed text-foreground">
                  {deckReview.summary}
                </p>
                {deckReview.slideFindings
                  .filter((f) => f.issues.length > 0 || f.recommendedAction !== "none")
                  .slice(0, 5)
                  .map((f) => (
                    <button
                      key={f.slideIndex}
                      type="button"
                      onClick={() => onSelectSlide(f.slideIndex)}
                      className="tactile-press flex flex-col gap-0.5 rounded-lg bg-background/70 px-2.5 py-2 text-left ring-1 ring-border hover:ring-sky-400/70"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold tabular-nums">
                          Slide {f.slideIndex + 1}
                        </span>
                        <Badge variant="secondary" className="text-[10px] tabular-nums">
                          {f.recommendedAction !== "none" ? f.recommendedAction : `${f.score}/100`}
                        </Badge>
                      </div>
                      {f.issues[0] && (
                        <span className="selectable text-xs text-muted-foreground">
                          {f.issues[0]}
                        </span>
                      )}
                    </button>
                  ))}
              </div>
            )}
          </div>

          <Separator />

          {/* Live Anti-Slop Lint Report */}
          {lint && (
            <div id="lint-report" className="flex scroll-mt-4 flex-col gap-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Anti-Slop Telemetry
                </span>
                <Badge
                  variant={lint.score >= 90 ? "success" : lint.passed ? "warning" : "destructive"}
                  className="tabular-nums"
                >
                  {lint.score}/100
                </Badge>
              </div>
              <div className="surface-well grid grid-cols-3 gap-2 rounded-xl p-3 text-center">
                <div className="flex flex-col gap-0.5">
                  <span className="text-base font-semibold tabular-nums">
                    {(lint.metrics.perSlideWords ?? []).reduce((a, b) => a + b, 0)}
                  </span>
                  <span className="text-xs text-muted-foreground">Words</span>
                </div>
                <div className="flex flex-col gap-0.5">
                  <span className="text-base font-semibold tabular-nums">
                    {Math.round(lint.metrics.estimatedDeckReadSec ?? 0)}s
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
                      <div className="selectable flex flex-col gap-0.5">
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
                      className="tabular-nums"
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
