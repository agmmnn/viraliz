import {
  Compass01Icon,
  FireIcon,
  Loading03Icon,
  MagicWand01Icon,
  MusicNote03Icon,
  Search01Icon,
  SparklesIcon,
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
import { studioApi } from "@/lib/api";
import type { Blueprint, Product, TextStyle, ViralHookFormula } from "@/lib/types";
import { cn } from "@/lib/utils";

interface ExploreViewProps {
  blueprints: Blueprint[];
  products: Product[];
  hooks: ViralHookFormula[];
  aiProvider: "claude-cli" | "codex-cli" | "gemini-cli" | "local-openai";
  onReload: () => Promise<void>;
  onSwitchToEditor: () => void;
}

const COVER_GRADIENTS: Record<string, string> = {
  productivity: "linear-gradient(160deg, #3c352d 0%, #24211d 52%, #11100f 100%)",
  fitness: "linear-gradient(160deg, #1d2c3a 0%, #141c24 55%, #0a0e13 100%)",
  study: "linear-gradient(160deg, #2d263b 0%, #1c1826 55%, #0e0d14 100%)",
  lifestyle: "linear-gradient(160deg, #3a2b2b 0%, #231b1c 55%, #110d0e 100%)",
  skincare: "linear-gradient(160deg, #3e3139 0%, #261e23 55%, #130f12 100%)",
  finance: "linear-gradient(160deg, #1d322b 0%, #13201c 55%, #0a110f 100%)",
  tech: "linear-gradient(160deg, #1f263c 0%, #141826 55%, #0b0d14 100%)",
  general: "linear-gradient(160deg, #2b2b34 0%, #1a1a21 55%, #0e0e13 100%)",
};

function pickCoverGradient(bp: Blueprint): string {
  const hay = `${bp.niche} ${bp.look?.paletteWords ?? ""} ${bp.tags.join(" ")}`.toLowerCase();
  if (hay.includes("cream") || hay.includes("editorial") || hay.includes("warm")) {
    return "linear-gradient(160deg, #4b4034 0%, #2a241f 55%, #141210 100%)";
  }
  if (hay.includes("mauve") || hay.includes("lavender") || hay.includes("pastel")) {
    return "linear-gradient(160deg, #433247 0%, #251d29 55%, #130f16 100%)";
  }
  if (hay.includes("sage") || hay.includes("green") || hay.includes("matcha")) {
    return "linear-gradient(160deg, #283b31 0%, #18241e 55%, #0d1310 100%)";
  }
  if (hay.includes("gym") || hay.includes("fitness") || hay.includes("workout")) {
    return COVER_GRADIENTS.fitness;
  }
  return COVER_GRADIENTS[bp.niche.toLowerCase()] ?? COVER_GRADIENTS.general;
}

function formatCompactViews(n: number | null | undefined): string | null {
  if (!n || n <= 0) return null;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}K`;
  return String(n);
}

function coverTextStyle(style: TextStyle | undefined, color: string | undefined): {
  className: string;
  inline: React.CSSProperties;
} {
  const c = color || "#ffffff";
  switch (style) {
    case "tiktok-warm":
      return {
        className: "text-[15px] font-bold leading-snug",
        inline: {
          color: c === "#ffffff" ? "#fef08a" : c,
          textShadow: "0 2px 10px rgba(0,0,0,0.85)",
        },
      };
    case "pill":
      return {
        className:
          "inline rounded-md bg-white px-2 py-0.5 text-[13.5px] font-bold leading-relaxed text-zinc-950 box-decoration-clone",
        inline: {},
      };
    case "glass-pill":
      return {
        className:
          "inline rounded-md border border-white/20 bg-black/55 px-2 py-0.5 text-[13.5px] font-bold leading-relaxed text-white backdrop-blur-sm box-decoration-clone",
        inline: {},
      };
    case "shadow":
      return {
        className: "text-[15px] font-bold leading-snug",
        inline: { color: c, textShadow: "0 2px 12px rgba(0,0,0,0.9)" },
      };
    case "plain":
      return {
        className: "text-[15px] font-semibold leading-snug",
        inline: { color: c },
      };
    default:
      return {
        className: "text-[15px] font-bold leading-snug",
        inline: {
          color: c,
          WebkitTextStroke: "3px #09090b",
          paintOrder: "stroke fill",
          textShadow: "0 2px 8px rgba(0,0,0,0.5)",
        },
      };
  }
}

export const ExploreView = React.memo(function ExploreView({
  blueprints,
  products,
  hooks,
  aiProvider,
  onReload,
  onSwitchToEditor,
}: ExploreViewProps) {
  const [query, setQuery] = React.useState("");
  const [sortBy, setSortBy] = React.useState<"virality" | "views" | "recent">("virality");
  const [exploreProductId, setExploreProductId] = React.useState<string>("__none__");
  const [exploring, setExploring] = React.useState(false);

  const [bpFilter, setBpFilter] = React.useState("");
  const [nicheTab, setNicheTab] = React.useState<string>("all");
  const [remakeTarget, setRemakeTarget] = React.useState<Blueprint | null>(null);
  const [remakeTopic, setRemakeTopic] = React.useState("");
  const [remakeProductId, setRemakeProductId] = React.useState<string>("__none__");
  const [remaking, setRemaking] = React.useState(false);

  const niches = React.useMemo(() => {
    const counts = new Map<string, number>();
    for (const bp of blueprints) {
      const key = (bp.niche || "general").toLowerCase();
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [blueprints]);

  const filteredBlueprints = React.useMemo(() => {
    const q = bpFilter.trim().toLowerCase();
    return blueprints.filter((bp) => {
      if (nicheTab !== "all" && (bp.niche || "general").toLowerCase() !== nicheTab) return false;
      if (!q) return true;
      const firstCopy = bp.slides[0]?.texts?.[0]?.text ?? "";
      return (
        bp.name.toLowerCase().includes(q) ||
        bp.niche.toLowerCase().includes(q) ||
        (bp.hookPattern ?? "").toLowerCase().includes(q) ||
        (bp.look?.description ?? "").toLowerCase().includes(q) ||
        firstCopy.toLowerCase().includes(q) ||
        bp.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [blueprints, bpFilter, nicheTab]);

  const handleExploreSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setExploring(true);
    try {
      await studioApi.exploreNiche({
        query: query.trim(),
        sortBy,
        limit: 5,
        productId: exploreProductId === "__none__" ? undefined : exploreProductId,
      });
      toast.message(`Exploring live TikTok virals for "${query.trim()}" in background...`);
      setQuery("");
      void onReload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Explore failed");
    } finally {
      setExploring(false);
    }
  };

  const handleRemakeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!remakeTarget) return;
    setRemaking(true);
    try {
      await studioApi.remakeBlueprint(remakeTarget.id, {
        topic: remakeTopic.trim() || remakeTarget.name,
        productId: remakeProductId === "__none__" ? undefined : remakeProductId,
        provider: aiProvider,
      });
      toast.message(`Remaking "${remakeTarget.name}" with ${aiProvider}...`);
      setRemakeTarget(null);
      setRemakeTopic("");
      onSwitchToEditor();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Remake failed");
    } finally {
      setRemaking(false);
    }
  };

  return (
    <div className="stage-ambient flex flex-1 flex-col overflow-y-auto overscroll-contain">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-7 py-6">
        {/* ---- LIVE TIKTOK VIRAL EXPLORE BAR ---- */}
        <section className="flex flex-col gap-4 rounded-xl border border-border bg-card/85 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex size-9 items-center justify-center rounded-lg border border-border bg-background text-foreground">
                <Icon icon={Compass01Icon} className="size-4" />
              </div>
              <div>
                <h1 className="text-base font-semibold tracking-tight">Explore & Viral Blueprint Gallery</h1>
                <p className="text-xs text-muted-foreground">
                  Scrape live high-virality TikTok slideshows via Chrome CDP, study their visual covers with Vision AI, and remake any format in one click.
                </p>
              </div>
            </div>
            <Badge variant="secondary" className="tabular-nums">
              {blueprints.length} blueprints
            </Badge>
          </div>

          <form onSubmit={handleExploreSubmit} className="grid grid-cols-1 gap-3 md:grid-cols-12">
            <div className="relative md:col-span-5">
              <Icon
                icon={Search01Icon}
                className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                spellCheck={false}
                autoCorrect="off"
                autoCapitalize="off"
                placeholder="e.g. study apps, gym split, morning routine..."
                className="pl-8"
              />
            </div>

            <div className="md:col-span-2">
              <Select value={sortBy} onValueChange={(v) => setSortBy(v as typeof sortBy)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="virality">Virality Ratio</SelectItem>
                    <SelectItem value="views">Most Views</SelectItem>
                    <SelectItem value="recent">Most Recent</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>

            <div className="md:col-span-3">
              <Select value={exploreProductId} onValueChange={setExploreProductId}>
                <SelectTrigger>
                  <SelectValue placeholder="Tailor to product" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="__none__">Any niche (general)</SelectItem>
                    {products.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>

            <div className="md:col-span-2">
              <Button type="submit" disabled={exploring} className="w-full">
                {exploring ? (
                  <Icon icon={Loading03Icon} className="animate-spin-snappy" />
                ) : (
                  <Icon icon={FireIcon} />
                )}
                Explore Live
              </Button>
            </div>
          </form>
        </section>

        {/* ---- 9:16 VISUAL BLUEPRINTS GALLERY ---- */}
        <section className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setNicheTab("all")}
                className={cn(
                  "tactile-press rounded-full px-3 py-1 text-xs font-medium tabular-nums",
                  nicheTab === "all"
                    ? "bg-foreground text-background"
                    : "surface-well text-muted-foreground hover:text-foreground",
                )}
              >
                All ({blueprints.length})
              </button>
              {niches.slice(0, 8).map(([niche, count]) => (
                <button
                  key={niche}
                  type="button"
                  onClick={() => setNicheTab(niche)}
                  className={cn(
                    "tactile-press rounded-full px-3 py-1 text-xs font-medium capitalize tabular-nums",
                    nicheTab === niche
                      ? "bg-foreground text-background"
                      : "surface-well text-muted-foreground hover:text-foreground",
                  )}
                >
                  {niche} ({count})
                </button>
              ))}
            </div>

            <div className="relative w-64">
              <Icon
                icon={Search01Icon}
                className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                value={bpFilter}
                onChange={(e) => setBpFilter(e.target.value)}
                spellCheck={false}
                autoCorrect="off"
                autoCapitalize="off"
                placeholder="Filter blueprints..."
                className="pl-8"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {filteredBlueprints.map((bp) => {
              const firstSlide = bp.slides[0];
              const hookBlock = firstSlide?.texts?.[0];
              const hookText =
                hookBlock?.text?.trim() || firstSlide?.visualDescription?.trim() || bp.name;
              const styled = coverTextStyle(hookBlock?.style, hookBlock?.color);
              const viewsLabel = formatCompactViews(bp.views);
              const virality =
                bp.views && bp.followers && bp.followers > 0
                  ? `${Math.round(bp.views / bp.followers)}×`
                  : null;

              return (
                <div
                  key={bp.id}
                  className="surface-card flex flex-col justify-between overflow-hidden rounded-2xl"
                >
                  {/* Live 9:16 Visual Cover Preview */}
                  <div
                    className="relative flex aspect-[9/11] w-full flex-col justify-between overflow-hidden p-4"
                    style={{ background: pickCoverGradient(bp) }}
                  >
                    {/* Subtle light bloom matching blueprint aesthetic */}
                    <div
                      className="pointer-events-none absolute inset-0 opacity-60"
                      style={{
                        background:
                          "radial-gradient(circle at 25% 20%, rgba(255,255,255,0.16), transparent 55%), radial-gradient(circle at 80% 80%, rgba(0,0,0,0.45), transparent 60%)",
                      }}
                    />

                    {/* Top badges */}
                    <div className="relative z-10 flex items-center justify-between gap-2">
                      <span className="rounded-full bg-black/55 px-2.5 py-0.5 text-[11px] font-medium capitalize text-white backdrop-blur-md">
                        {bp.niche}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {viewsLabel && (
                          <span className="rounded-full bg-black/55 px-2 py-0.5 text-[11px] font-semibold text-emerald-300 backdrop-blur-md tabular-nums">
                            {viewsLabel}
                            {virality ? ` · ${virality}` : ""}
                          </span>
                        )}
                        <span className="rounded-full bg-black/55 px-2 py-0.5 text-[11px] font-mono text-zinc-200 backdrop-blur-md tabular-nums">
                          {bp.slides.length} slides
                        </span>
                      </div>
                    </div>

                    {/* Center rendered Slide 1 Hook Typography */}
                    <div className="relative z-10 my-auto flex flex-col items-center px-2 text-center">
                      <span
                        className={cn("line-clamp-4", styled.className)}
                        style={{
                          fontFamily: hookBlock?.fontFamily
                            ? `'${hookBlock.fontFamily}', 'TikTok Sans', system-ui, sans-serif`
                            : "'TikTok Display', 'TikTok Sans', system-ui, sans-serif",
                          ...styled.inline,
                        }}
                      >
                        {hookText}
                      </span>
                    </div>

                    {/* Bottom slide arc indicator + sound */}
                    <div className="relative z-10 flex items-center justify-between gap-2 text-[11px] text-white/80">
                      <div className="flex items-center gap-1">
                        {bp.slides.slice(0, 7).map((s, idx) => (
                          <span
                            key={`${bp.id}-dot-${idx}`}
                            title={`Slide ${idx + 1}: ${s.role}`}
                            className={cn(
                              "h-1 rounded-full",
                              idx === 0 ? "w-4 bg-white" : "w-1.5 bg-white/45",
                            )}
                          />
                        ))}
                      </div>
                      {bp.music ? (
                        <span className="flex max-w-[140px] items-center gap-1 truncate rounded-full bg-black/45 px-2 py-0.5 text-[10px] backdrop-blur-sm">
                          <Icon icon={MusicNote03Icon} className="size-3 shrink-0" />
                          <span className="truncate">{bp.music.title}</span>
                        </span>
                      ) : bp.look?.paletteWords ? (
                        <span className="truncate text-[10px] text-white/65">
                          {bp.look.paletteWords}
                        </span>
                      ) : null}
                    </div>
                  </div>

                  {/* Metadata & Remake CTA */}
                  <div className="flex flex-1 flex-col justify-between gap-3 p-4">
                    <div className="flex flex-col gap-1.5">
                      <h3 className="line-clamp-1 text-[14.5px] font-semibold text-foreground">
                        {bp.name}
                      </h3>
                      {(bp.hookPattern || bp.look?.description) && (
                        <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                          {bp.hookPattern || bp.look?.description}
                        </p>
                      )}
                      {bp.tags.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {bp.tags.slice(0, 3).map((tag) => (
                            <Badge key={tag} variant="secondary" className="text-[11px]">
                              #{tag}
                            </Badge>
                          ))}
                        </div>
                      )}
                    </div>

                    <Button
                      variant="secondary"
                      className="w-full"
                      onClick={() => {
                        setRemakeTarget(bp);
                        setRemakeTopic(bp.name);
                      }}
                    >
                      <Icon icon={MagicWand01Icon} />
                      Remake Blueprint
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <Separator />

        {/* ---- VIRAL HOOK FORMULAS REFERENCE ---- */}
        <section className="flex flex-col gap-3 pb-6">
          <div>
            <h2 className="text-sm font-semibold tracking-tight tabular-nums">
              Proven Viral Hook Formulas ({hooks.length})
            </h2>
            <p className="text-xs text-muted-foreground">
              Built-in high-retention Slide 1 patterns available in Micro-Loop, A/B Hook Lab & AI Slideshow generation.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {hooks.map((h) => (
              <div
                key={h.id}
                className="flex flex-col gap-1.5 rounded-xl border border-border bg-card/85 p-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold text-foreground">{h.name}</span>
                  <Badge variant="secondary">{h.bestVoice}</Badge>
                </div>
                <p className="selectable text-xs font-mono text-muted-foreground">{h.pattern}</p>
                <p className="selectable text-[13px] text-foreground">"{h.example}"</p>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* ---- REMAKE BLUEPRINT DIALOG ---- */}
      <Dialog open={Boolean(remakeTarget)} onOpenChange={(o) => !o && setRemakeTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remake Viral Blueprint</DialogTitle>
            <DialogDescription>
              Adapts "{remakeTarget?.name}" ({remakeTarget?.slides.length} slides) to your topic & product using {aiProvider}.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleRemakeSubmit} className="mt-4 flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <label className="text-[13px] font-medium text-muted-foreground">
                Your Topic / Angle
              </label>
              <Textarea
                value={remakeTopic}
                onChange={(e) => setRemakeTopic(e.target.value)}
                placeholder="e.g. 5 push day habits that finally grew my upper chest"
                required
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-[13px] font-medium text-muted-foreground">
                Target Product (optional)
              </label>
              <Select value={remakeProductId} onValueChange={setRemakeProductId}>
                <SelectTrigger>
                  <SelectValue placeholder="No product" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="__none__">No product</SelectItem>
                    {products.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="ghost" onClick={() => setRemakeTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={remaking}>
                {remaking ? (
                  <Icon icon={Loading03Icon} className="animate-spin-snappy" />
                ) : (
                  <Icon icon={SparklesIcon} />
                )}
                Generate Remake
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
});
