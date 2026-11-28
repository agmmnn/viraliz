import {
  ArrowLeft01Icon,
  ArrowRight01Icon,
  CheckmarkCircle02Icon,
  Globe02Icon,
  Loading03Icon,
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
import { studioApi } from "@/lib/api";
import { isModKey } from "@/lib/platform";
import type { Product, TextStyle, VoiceProfile } from "@/lib/types";
import { cn } from "@/lib/utils";

const QUICK_TOPICS = [
  { label: "Fitness & Gym", topic: "5 push day habits that finally grew my upper chest" },
  { label: "Study & Focus", topic: "the 20-minute study system that saved my finals week" },
  { label: "AI Productivity", topic: "apps I actually open every morning without thinking" },
  { label: "Daily Routine", topic: "tiny evening resets that gave me back 2 hours a day" },
];

const STYLE_PRESETS: Array<{
  id: string;
  name: string;
  tagline: string;
  voiceProfile: VoiceProfile;
  textStyle: TextStyle;
  widthPct: number;
  sampleLine: string;
  gradient: string;
  previewClass: string;
  previewStyle: React.CSSProperties;
}> = [
  {
    id: "genz-warm",
    name: "Gen-Z Candid",
    tagline: "Warm cream-yellow · narrow stacked copy",
    voiceProfile: "genz-casual",
    textStyle: "tiktok-warm",
    widthPct: 64,
    sampleLine: "nobody told me this split actually works",
    gradient: "linear-gradient(155deg, #2b2330 0%, #16141c 58%, #0d0c11 100%)",
    previewClass: "text-[13px] font-bold leading-snug",
    previewStyle: {
      color: "#fef08a",
      textShadow: "0 2px 10px rgba(0,0,0,0.85)",
      fontFamily: "'TikTok Sans', system-ui, sans-serif",
    },
  },
  {
    id: "clean-pill",
    name: "Clean Editorial",
    tagline: "Crisp pill highlights · observant human tone",
    voiceProfile: "observant-human",
    textStyle: "pill",
    widthPct: 76,
    sampleLine: "5 quiet habits that changed my mornings",
    gradient: "linear-gradient(155deg, #3b352d 0%, #24211d 55%, #121110 100%)",
    previewClass: "inline rounded-md bg-white px-1.5 py-0.5 text-[12px] font-bold leading-relaxed text-zinc-950 box-decoration-clone",
    previewStyle: { fontFamily: "'TikTok Sans', system-ui, sans-serif" },
  },
  {
    id: "coach-outline",
    name: "Coach Direct",
    tagline: "Classic bold TikTok stroke · punchy hooks",
    voiceProfile: "coach-direct",
    textStyle: "outline",
    widthPct: 78,
    sampleLine: "stop doing 14 sets on push day",
    gradient: "linear-gradient(155deg, #1d2b36 0%, #141c24 58%, #0c1015 100%)",
    previewClass: "text-[13px] font-bold leading-snug text-white",
    previewStyle: {
      WebkitTextStroke: "2.5px #09090b",
      paintOrder: "stroke fill",
      fontFamily: "'TikTok Display', 'TikTok Sans', system-ui, sans-serif",
    },
  },
];

export function OnboardingModal({
  open,
  onOpenChange,
  products,
  aiProvider,
  onChangeAiProvider,
  onCompleted,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  products: Product[];
  aiProvider: "claude-cli" | "codex-cli" | "gemini-cli" | "local-openai";
  onChangeAiProvider: (p: "claude-cli" | "codex-cli" | "gemini-cli" | "local-openai") => void;
  onCompleted: () => Promise<void>;
}) {
  const [step, setStep] = React.useState<1 | 2 | 3>(1);
  const [sourceKind, setSourceKind] = React.useState<"topic" | "url">("topic");
  const [topic, setTopic] = React.useState("");
  const [productUrl, setProductUrl] = React.useState("");
  const [selectedProductId, setSelectedProductId] = React.useState<string>("__none__");
  const [presetId, setPresetId] = React.useState<string>("genz-warm");
  const [personaName, setPersonaName] = React.useState("My Main Channel");
  const [deckFormat, setDeckFormat] = React.useState<"micro-loop" | "slideshow">("micro-loop");
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (open) setStep(1);
  }, [open]);

  const activePreset = STYLE_PRESETS.find((p) => p.id === presetId) ?? STYLE_PRESETS[0];

  const canProceedStep1 =
    sourceKind === "url"
      ? productUrl.trim().startsWith("http")
      : topic.trim().length >= 3;

  const handleFinish = async () => {
    setBusy(true);
    try {
      let productId: string | undefined =
        selectedProductId === "__none__" ? undefined : selectedProductId;

      if (sourceKind === "url" && productUrl.trim()) {
        await studioApi.onboardProductUrl(productUrl.trim(), "subtle");
        toast.message("Onboarding product URL in background...");
      }

      // Save reusable Persona so future decks inherit this creator voice & style
      let personaId: string | undefined;
      try {
        const persona = await studioApi.createPersona({
          name: personaName.trim() || activePreset.name,
          productId: productId ?? null,
          niche: "general",
          voiceProfile: activePreset.voiceProfile,
          textStyle: activePreset.textStyle,
          defaultWidthPct: activePreset.widthPct,
        });
        personaId = persona.id;
      } catch {
        // Non-fatal if persona creation is skipped
      }

      const finalTopic =
        topic.trim() ||
        (productUrl.trim() ? `honest reason I kept ${productUrl.trim()} on my home screen` : QUICK_TOPICS[0].topic);

      if (deckFormat === "micro-loop") {
        await studioApi.generateMicroLoop({
          topic: finalTopic,
          slideCount: 1,
          productId,
          personaId,
          voiceProfile: activePreset.voiceProfile,
          provider: aiProvider,
        });
        toast.success("Generating your first viral micro-loop...");
      } else {
        await studioApi.generateDraft({
          topic: finalTopic,
          slideCount: 6,
          productId,
          provider: aiProvider,
        });
        toast.success("Generating your first 6-slide viral deck...");
      }

      try {
        localStorage.setItem("viraliz-onboarded", "1");
      } catch {}
      onOpenChange(false);
      await onCompleted();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Setup failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          try {
            localStorage.setItem("viraliz-onboarded", "1");
          } catch {}
        }
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <div className="flex items-center justify-between pr-6">
            <div className="flex items-center gap-2.5">
              <img
                src="/logo-mark.png"
                alt=""
                draggable={false}
                className="size-7 rounded-lg object-contain shadow-[0_2px_8px_rgba(0,0,0,0.4)]"
              />
              <DialogTitle>Quick Setup Wizard</DialogTitle>
            </div>
            <div className="flex items-center gap-1.5">
              {([1, 2, 3] as const).map((n) => (
                <span
                  key={n}
                  className={cn(
                    "h-1.5 rounded-full transition-[width,background-color] duration-200",
                    step === n
                      ? "w-6 bg-foreground"
                      : step > n
                        ? "w-2.5 bg-emerald-500"
                        : "w-2.5 bg-border",
                  )}
                />
              ))}
            </div>
          </div>
          <DialogDescription>
            {step === 1
              ? "Step 1 of 3 · Tell Viraliz what you are promoting or creating content about."
              : step === 2
                ? "Step 2 of 3 · Pick your signature TikTok visual style & human voice."
                : "Step 3 of 3 · Choose your first viral format and launch into the editor."}
          </DialogDescription>
        </DialogHeader>

        <form
          className="mt-4 flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (step === 1) {
              if (canProceedStep1) setStep(2);
            } else if (step === 2) {
              setStep(3);
            } else if (!busy) {
              void handleFinish();
            }
          }}
        >
          {/* ---- STEP 1: TOPIC OR PRODUCT URL ---- */}
          {step === 1 && (
            <>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setSourceKind("topic")}
                  className={cn(
                    "tactile-press flex items-center gap-3 rounded-xl p-3.5 text-left",
                    sourceKind === "topic"
                      ? "bg-[var(--tint-active)] ring-2 ring-sky-400/80"
                      : "surface-well hover:bg-[var(--tint-hover)]",
                  )}
                >
                  <Icon icon={SparklesIcon} className="size-5 shrink-0 text-sky-500" />
                  <div className="flex flex-col">
                    <span className="text-sm font-semibold">Topic or Niche</span>
                    <span className="text-xs text-muted-foreground">Start with any angle or idea</span>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setSourceKind("url")}
                  className={cn(
                    "tactile-press flex items-center gap-3 rounded-xl p-3.5 text-left",
                    sourceKind === "url"
                      ? "bg-[var(--tint-active)] ring-2 ring-sky-400/80"
                      : "surface-well hover:bg-[var(--tint-hover)]",
                  )}
                >
                  <Icon icon={Globe02Icon} className="size-5 shrink-0 text-emerald-500" />
                  <div className="flex flex-col">
                    <span className="text-sm font-semibold">App Store / Web URL</span>
                    <span className="text-xs text-muted-foreground">Auto-fetch brief & screenshots</span>
                  </div>
                </button>
              </div>

              {sourceKind === "topic" ? (
                <div className="flex flex-col gap-2.5">
                  <Textarea
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && isModKey(e) && canProceedStep1) {
                        e.preventDefault();
                        setStep(2);
                      }
                    }}
                    placeholder="e.g. turning saved workout clips into an editable gym split..."
                    className="min-h-[84px]"
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_TOPICS.map((q) => (
                      <button
                        key={q.label}
                        type="button"
                        onClick={() => setTopic(q.topic)}
                        className="tactile-press rounded-full bg-[var(--tint-subtle)] px-2.5 py-1 text-xs font-medium text-muted-foreground hover:bg-[var(--tint-hover)] hover:text-foreground"
                      >
                        {q.label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-2.5">
                  <Input
                    value={productUrl}
                    onChange={(e) => setProductUrl(e.target.value)}
                    spellCheck={false}
                    autoCorrect="off"
                    autoCapitalize="off"
                    placeholder="https://apps.apple.com/us/app/... or https://yourapp.com"
                  />
                  <Input
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    placeholder="Optional viral angle (e.g. why I deleted 4 other apps for this)"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {products.length > 0 && sourceKind === "topic" && (
                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-medium text-muted-foreground">
                      Link Existing Product (optional)
                    </label>
                    <Select value={selectedProductId} onValueChange={setSelectedProductId}>
                      <SelectTrigger>
                        <SelectValue placeholder="None" />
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
                )}
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-muted-foreground">
                    Local AI CLI Engine (Zero API Key)
                  </label>
                  <Select
                    value={aiProvider}
                    onValueChange={(v) =>
                      onChangeAiProvider(v as "claude-cli" | "codex-cli" | "gemini-cli" | "local-openai")
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectItem value="codex-cli">Codex CLI (ChatGPT)</SelectItem>
                        <SelectItem value="claude-cli">Claude CLI (Anthropic)</SelectItem>
                        <SelectItem value="gemini-cli">Gemini CLI (Google)</SelectItem>
                        <SelectItem value="local-openai">Local OpenAI / Ollama</SelectItem>
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </>
          )}

          {/* ---- STEP 2: VISUAL STYLE & PERSONA ---- */}
          {step === 2 && (
            <>
              <div className="grid grid-cols-3 gap-3">
                {STYLE_PRESETS.map((preset) => {
                  const selected = preset.id === presetId;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setPresetId(preset.id)}
                      className={cn(
                        "tactile-press flex flex-col overflow-hidden rounded-2xl text-left transition-shadow duration-150",
                        selected
                          ? "ring-2 ring-sky-400 shadow-[0_8px_24px_rgba(56,189,248,0.18)]"
                          : "surface-card ring-1 ring-border hover:ring-foreground/30",
                      )}
                    >
                      <div
                        className="relative flex aspect-[9/11] w-full items-center justify-center p-3 text-center"
                        style={{ background: preset.gradient }}
                      >
                        <span className={preset.previewClass} style={preset.previewStyle}>
                          {preset.sampleLine}
                        </span>
                        {selected && (
                          <span className="absolute right-2 top-2 flex size-5 items-center justify-center rounded-full bg-sky-500 text-white">
                            <Icon icon={CheckmarkCircle02Icon} className="size-3.5" />
                          </span>
                        )}
                      </div>
                      <div className="flex flex-col gap-0.5 p-3">
                        <span className="text-sm font-semibold">{preset.name}</span>
                        <span className="text-[11px] leading-snug text-muted-foreground">
                          {preset.tagline}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-muted-foreground">
                  Save as Reusable Channel Persona
                </label>
                <Input
                  value={personaName}
                  onChange={(e) => setPersonaName(e.target.value)}
                  placeholder="e.g. Main Gym Account"
                />
              </div>
            </>
          )}

          {/* ---- STEP 3: FORMAT & LAUNCH ---- */}
          {step === 3 && (
            <div className="flex flex-col gap-3">
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setDeckFormat("micro-loop")}
                  className={cn(
                    "tactile-press flex flex-col gap-2 rounded-2xl p-4 text-left",
                    deckFormat === "micro-loop"
                      ? "bg-[var(--tint-active)] ring-2 ring-sky-400/80"
                      : "surface-well hover:bg-[var(--tint-hover)]",
                  )}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold">Viral Micro-Loop</span>
                    <Badge variant="success">Fastest</Badge>
                  </div>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    High-replay 6–10s single-hook format with candid Pinterest photo & auto-rendered preview.
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setDeckFormat("slideshow")}
                  className={cn(
                    "tactile-press flex flex-col gap-2 rounded-2xl p-4 text-left",
                    deckFormat === "slideshow"
                      ? "bg-[var(--tint-active)] ring-2 ring-sky-400/80"
                      : "surface-well hover:bg-[var(--tint-hover)]",
                  )}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold">6-Slide Photo Carousel</span>
                    <Badge variant="secondary">Story Arc</Badge>
                  </div>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    Hook → 4 concrete swipe points → organic CTA, built for TikTok Photo Mode & IG Carousels.
                  </p>
                </button>
              </div>

              <div className="surface-well flex flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-xs">
                <span className="text-muted-foreground">
                  Style: <strong className="text-foreground">{activePreset.name}</strong> · Engine:{" "}
                  <strong className="text-foreground">{aiProvider}</strong>
                </span>
                <Badge variant="secondary">Auto-opens in Editor</Badge>
              </div>
            </div>
          )}

          {/* ---- FOOTER NAVIGATION ---- */}
          <div className="flex items-center justify-between border-t border-border pt-3">
            {step > 1 ? (
              <Button type="button" variant="ghost" onClick={() => setStep((s) => (s === 3 ? 2 : 1))}>
                <Icon icon={ArrowLeft01Icon} />
                Back
              </Button>
            ) : (
              <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
                Skip for now
              </Button>
            )}

            {step < 3 ? (
              <Button type="submit" disabled={step === 1 && !canProceedStep1}>
                Continue
                <Icon icon={ArrowRight01Icon} />
              </Button>
            ) : (
              <Button type="submit" disabled={busy}>
                {busy ? (
                  <Icon icon={Loading03Icon} className="animate-spin-snappy" />
                ) : (
                  <Icon icon={SparklesIcon} />
                )}
                Generate First Deck
              </Button>
            )}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
