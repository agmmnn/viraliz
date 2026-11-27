import {
  Compass01Icon,
  FireIcon,
  Loading03Icon,
  MagicWand01Icon,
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
import type { Blueprint, Product, ViralHookFormula } from "@/lib/types";

interface ExploreViewProps {
  blueprints: Blueprint[];
  products: Product[];
  hooks: ViralHookFormula[];
  aiProvider: "claude-cli" | "codex-cli" | "gemini-cli" | "local-openai";
  onReload: () => Promise<void>;
  onSwitchToEditor: () => void;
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
  const [remakeTarget, setRemakeTarget] = React.useState<Blueprint | null>(null);
  const [remakeTopic, setRemakeTopic] = React.useState("");
  const [remakeProductId, setRemakeProductId] = React.useState<string>("__none__");
  const [remaking, setRemaking] = React.useState(false);

  const filteredBlueprints = React.useMemo(() => {
    const q = bpFilter.trim().toLowerCase();
    if (!q) return blueprints;
    return blueprints.filter(
      (bp) =>
        bp.name.toLowerCase().includes(q) ||
        bp.niche.toLowerCase().includes(q) ||
        bp.description.toLowerCase().includes(q) ||
        bp.tags.some((t) => t.toLowerCase().includes(q)),
    );
  }, [blueprints, bpFilter]);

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
    <div className="stage-ambient flex flex-1 flex-col overflow-y-auto">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-7 px-8 py-7">
        {/* ---- LIVE TIKTOK VIRAL EXPLORE BAR ---- */}
        <section className="surface-card flex flex-col gap-4 rounded-2xl p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex size-10 items-center justify-center rounded-xl bg-[var(--tint-hover)] text-foreground">
                <Icon icon={Compass01Icon} className="size-5" />
              </div>
              <div>
                <h1 className="text-lg font-semibold tracking-tight">Explore & Viral Discovery</h1>
                <p className="text-sm text-muted-foreground">
                  Scrape live high-virality TikTok slideshows via Chrome CDP, study their covers with Vision AI, and save trending sounds.
                </p>
              </div>
            </div>
            <Badge variant="secondary">{blueprints.length} saved blueprints</Badge>
          </div>

          <form onSubmit={handleExploreSubmit} className="grid grid-cols-1 gap-3 md:grid-cols-12">
            <div className="relative md:col-span-5">
              <Icon
                icon={Search01Icon}
                className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground"
              />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="e.g. study apps, gym split, morning routine..."
                className="pl-9"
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
                  <Icon icon={Loading03Icon} className="animate-spin" />
                ) : (
                  <Icon icon={FireIcon} />
                )}
                Explore Live
              </Button>
            </div>
          </form>
        </section>

        {/* ---- BLUEPRINTS LIBRARY ---- */}
        <section className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold tracking-tight">Viral Blueprints</h2>
              <p className="text-sm text-muted-foreground">
                Proven slide structures extracted from real viral decks. Remake any blueprint for your own product in one click.
              </p>
            </div>
            <div className="relative w-64">
              <Icon
                icon={Search01Icon}
                className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground"
              />
              <Input
                value={bpFilter}
                onChange={(e) => setBpFilter(e.target.value)}
                placeholder="Filter blueprints..."
                className="pl-9"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {filteredBlueprints.map((bp) => (
              <div
                key={bp.id}
                className="surface-card flex flex-col justify-between gap-4 rounded-2xl p-5"
              >
                <div className="flex flex-col gap-3">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-[15px] font-semibold leading-snug text-foreground">
                      {bp.name}
                    </h3>
                    <Badge variant="secondary" className="shrink-0">
                      {bp.slides.length} slides
                    </Badge>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant="default">{bp.niche}</Badge>
                    {bp.tags.slice(0, 3).map((tag) => (
                      <Badge key={tag} variant="secondary">
                        #{tag}
                      </Badge>
                    ))}
                  </div>

                  <p className="line-clamp-2 text-sm leading-relaxed text-muted-foreground">
                    {bp.description}
                  </p>

                  {bp.slides.length > 0 && (
                    <div className="surface-well flex flex-col gap-1.5 rounded-xl p-3">
                      {bp.slides.slice(0, 3).map((sl, idx) => (
                        <div
                          key={`${bp.id}-${idx}`}
                          className="flex items-baseline gap-2 text-xs"
                        >
                          <span className="font-mono font-semibold text-muted-foreground">
                            {idx + 1}.
                          </span>
                          <span className="truncate text-foreground">
                            {sl.sampleCopy || sl.role}
                          </span>
                        </div>
                      ))}
                      {bp.slides.length > 3 && (
                        <span className="text-xs text-muted-foreground">
                          +{bp.slides.length - 3} more slides
                        </span>
                      )}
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
            ))}
          </div>
        </section>

        <Separator />

        {/* ---- VIRAL HOOK FORMULAS REFERENCE ---- */}
        <section className="flex flex-col gap-4 pb-6">
          <div>
            <h2 className="text-base font-semibold tracking-tight">
              Proven Viral Hook Formulas ({hooks.length})
            </h2>
            <p className="text-sm text-muted-foreground">
              Built-in high-retention Slide 1 patterns available in Micro-Loop & AI Slideshow generation.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {hooks.map((h) => (
              <div key={h.id} className="surface-card flex flex-col gap-2 rounded-2xl p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-foreground">{h.name}</span>
                  <Badge variant="secondary">{h.bestVoice}</Badge>
                </div>
                <p className="text-xs font-mono text-muted-foreground">{h.pattern}</p>
                <p className="text-sm text-foreground">"{h.example}"</p>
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
                  <Icon icon={Loading03Icon} className="animate-spin" />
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
