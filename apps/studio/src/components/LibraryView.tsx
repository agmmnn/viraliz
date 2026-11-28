import {
  Add01Icon,
  Delete02Icon,
  Globe02Icon,
  Loading03Icon,
  MusicNote03Icon,
  PauseIcon,
  PlayIcon,
  SparklesIcon,
  UserCircleIcon,
  AudioWave01Icon,
} from "@hugeicons/core-free-icons";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";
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
import type {
  BeatAnalysisResult,
  Persona,
  Product,
  SavedSound,
  Slideshow,
  TextStyle,
  VoiceProfile,
} from "@/lib/types";

interface LibraryViewProps {
  products: Product[];
  personas: Persona[];
  sounds: SavedSound[];
  activeSlideshow: Slideshow | null;
  onAttachSoundToDeck: (sound: SavedSound) => void;
  onReload: () => Promise<void>;
}

export const LibraryView = React.memo(function LibraryView({
  products,
  personas,
  sounds,
  activeSlideshow,
  onAttachSoundToDeck,
  onReload,
}: LibraryViewProps) {
  const [section, setSection] = React.useState<"products" | "personas" | "sounds">("products");

  // Product URL Onboarding
  const [onboardUrl, setOnboardUrl] = React.useState("");
  const [mentionMode, setMentionMode] = React.useState<"caption-only" | "subtle" | "direct">("subtle");
  const [onboarding, setOnboarding] = React.useState(false);

  // Manual Persona Creator
  const [personaName, setPersonaName] = React.useState("");
  const [personaNiche, setPersonaNiche] = React.useState("fitness");
  const [personaVoice, setPersonaVoice] = React.useState<VoiceProfile>("genz-casual");
  const [personaStyle, setPersonaStyle] = React.useState<TextStyle>("tiktok-warm");
  const [personaProductId, setPersonaProductId] = React.useState<string>("__none__");
  const [creatingPersona, setCreatingPersona] = React.useState(false);

  // Sound preview & Beat-Sync Timeline analyzer
  const [playingSoundId, setPlayingSoundId] = React.useState<string | null>(null);
  const audioRef = React.useRef<HTMLAudioElement | null>(null);
  const [analyzingSoundId, setAnalyzingSoundId] = React.useState<string | null>(null);
  const [beatResult, setBeatResult] = React.useState<BeatAnalysisResult | null>(null);
  const [soundImportUrl, setSoundImportUrl] = React.useState("");
  const [importingSound, setImportingSound] = React.useState(false);

  React.useEffect(() => {
    return () => {
      audioRef.current?.pause();
    };
  }, []);

  const handleOnboardUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onboardUrl.trim()) return;
    setOnboarding(true);
    try {
      await studioApi.onboardProductUrl(onboardUrl.trim(), mentionMode);
      toast.message("Onboarding product from URL in background...");
      setOnboardUrl("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Onboarding failed");
    } finally {
      setOnboarding(false);
    }
  };

  const handleCreatePersona = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!personaName.trim()) return;
    setCreatingPersona(true);
    try {
      await studioApi.createPersona({
        name: personaName.trim(),
        niche: personaNiche.trim() || "general",
        voiceProfile: personaVoice,
        textStyle: personaStyle,
        productId: personaProductId === "__none__" ? null : personaProductId,
      });
      toast.success(`Created persona "${personaName.trim()}"`);
      setPersonaName("");
      await onReload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create persona");
    } finally {
      setCreatingPersona(false);
    }
  };

  const toggleAudioPreview = (sound: SavedSound) => {
    if (!sound.localPath) {
      toast.error("No local audio file downloaded for this sound");
      return;
    }
    if (playingSoundId === sound.id) {
      audioRef.current?.pause();
      setPlayingSoundId(null);
      return;
    }
    if (audioRef.current) {
      audioRef.current.pause();
    }
    const audio = new Audio(studioApi.localFileUrl(sound.localPath));
    audio.onended = () => setPlayingSoundId(null);
    audioRef.current = audio;
    setPlayingSoundId(sound.id);
    void audio.play().catch(() => setPlayingSoundId(null));
  };

  const handleAnalyzeBeats = async (sound: SavedSound) => {
    setAnalyzingSoundId(sound.id);
    try {
      const slideCount = activeSlideshow?.slides.length ?? 6;
      const res = await studioApi.analyzeSoundBeats(sound.id, slideCount);
      setBeatResult(res);
      toast.success(`Detected ${res.plan.beatsDetected} beats (${Math.round(res.plan.estimatedBpm)} BPM)`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Beat analysis failed");
    } finally {
      setAnalyzingSoundId(null);
    }
  };

  const handleImportSoundUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!soundImportUrl.trim()) return;
    setImportingSound(true);
    try {
      await studioApi.importSoundFromUrl(soundImportUrl.trim());
      toast.message("Extracting TikTok audio & detecting BPM in background...");
      setSoundImportUrl("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Sound import failed");
    } finally {
      setImportingSound(false);
    }
  };

  return (
    <div className="stage-ambient flex flex-1 flex-col overflow-y-auto overscroll-contain">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-7 py-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-base font-semibold tracking-tight">Brand Library & Audio Engine</h1>
            <p className="text-xs text-muted-foreground">
              Manage onboarded consumer apps, creator voice personas, and beat-synced TikTok sounds.
            </p>
          </div>

          <SegmentedControl
            value={section}
            onValueChange={(v) => {
              if (v === "products" || v === "personas" || v === "sounds") setSection(v);
            }}
            className="uisdk-segmented"
          >
            <SegmentedControlIndicator className="uisdk-segmented-indicator" />
            <SegmentedControlItem value="products" className="uisdk-segmented-item tabular-nums">
              Products ({products.length})
            </SegmentedControlItem>
            <SegmentedControlItem value="personas" className="uisdk-segmented-item tabular-nums">
              Personas ({personas.length})
            </SegmentedControlItem>
            <SegmentedControlItem value="sounds" className="uisdk-segmented-item tabular-nums">
              Sounds & Beats ({sounds.length})
            </SegmentedControlItem>
          </SegmentedControl>
        </div>

        {/* ---- PRODUCTS SECTION ---- */}
        {section === "products" && (
          <div className="flex flex-col gap-4">
            <form
              onSubmit={handleOnboardUrl}
              className="flex flex-col gap-3.5 rounded-xl border border-border bg-card/85 p-5"
            >
              <div className="flex items-center gap-3">
                <div className="flex size-9 items-center justify-center rounded-lg border border-border bg-background text-foreground">
                  <Icon icon={Globe02Icon} className="size-4" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold">One-Click App Store / Website Onboarding</h2>
                  <p className="text-xs text-muted-foreground">
                    Paste any App Store or website link. Viraliz fetches metadata, screenshots, niche, and value props automatically.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
                <div className="md:col-span-7">
                  <Input
                    value={onboardUrl}
                    onChange={(e) => setOnboardUrl(e.target.value)}
                    spellCheck={false}
                    autoCorrect="off"
                    autoCapitalize="off"
                    placeholder="https://apps.apple.com/us/app/..."
                    required
                  />
                </div>
                <div className="md:col-span-3">
                  <Select
                    value={mentionMode}
                    onValueChange={(v) => setMentionMode(v as typeof mentionMode)}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectItem value="subtle">Subtle Mention (Recommended)</SelectItem>
                        <SelectItem value="caption-only">Caption Only</SelectItem>
                        <SelectItem value="direct">Direct Feature</SelectItem>
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </div>
                <div className="md:col-span-2">
                  <Button type="submit" disabled={onboarding} className="w-full">
                    {onboarding ? (
                      <Icon icon={Loading03Icon} className="animate-spin" />
                    ) : (
                      <Icon icon={SparklesIcon} />
                    )}
                    Onboard
                  </Button>
                </div>
              </div>
            </form>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
              {products.map((prod) => (
                <div
                  key={prod.id}
                  className="flex flex-col justify-between gap-2.5 rounded-xl border border-border bg-card/85 p-4"
                >
                  <div className="flex flex-col gap-2">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-sm font-semibold text-foreground">{prod.name}</h3>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        className="size-7 hover:text-red-400"
                        onClick={async () => {
                          await studioApi.deleteProduct(prod.id);
                          toast.success(`Removed ${prod.name}`);
                          await onReload();
                        }}
                      >
                        <Icon icon={Delete02Icon} />
                      </Button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <Badge variant="default">{prod.niche}</Badge>
                      <Badge variant="secondary">{prod.mentionMode}</Badge>
                    </div>
                    {prod.url && (
                      <p className="selectable truncate font-mono text-[11px] text-muted-foreground">
                        {prod.url}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ---- PERSONAS SECTION ---- */}
        {section === "personas" && (
          <div className="flex flex-col gap-4">
            <form
              onSubmit={handleCreatePersona}
              className="flex flex-col gap-3.5 rounded-xl border border-border bg-card/85 p-5"
            >
              <div className="flex items-center gap-3">
                <div className="flex size-9 items-center justify-center rounded-lg border border-border bg-background text-foreground">
                  <Icon icon={UserCircleIcon} className="size-4" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold">Create Creator Persona</h2>
                  <p className="text-xs text-muted-foreground">
                    Lock in a repeatable human voice, TikTok text style, and product association for batch generation.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
                <div className="md:col-span-3">
                  <Input
                    value={personaName}
                    onChange={(e) => setPersonaName(e.target.value)}
                    placeholder="Persona name (e.g. Gym Bro Maya)"
                    required
                  />
                </div>
                <div className="md:col-span-2">
                  <Input
                    value={personaNiche}
                    onChange={(e) => setPersonaNiche(e.target.value)}
                    spellCheck={false}
                    autoCorrect="off"
                    autoCapitalize="off"
                    placeholder="Niche"
                  />
                </div>
                <div className="md:col-span-2">
                  <Select
                    value={personaVoice}
                    onValueChange={(v) => setPersonaVoice(v as VoiceProfile)}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectItem value="genz-casual">Gen-Z Casual</SelectItem>
                        <SelectItem value="emotion-arc">Emotion Arc</SelectItem>
                        <SelectItem value="observant-human">Observant Human</SelectItem>
                        <SelectItem value="coach-direct">Coach Direct</SelectItem>
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </div>
                <div className="md:col-span-2">
                  <Select
                    value={personaStyle}
                    onValueChange={(v) => setPersonaStyle(v as TextStyle)}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectItem value="tiktok-warm">Warm Yellow</SelectItem>
                        <SelectItem value="outline">Outline</SelectItem>
                        <SelectItem value="glass-pill">Glass Pill</SelectItem>
                        <SelectItem value="pill">Solid Pill</SelectItem>
                        <SelectItem value="shadow">Shadow</SelectItem>
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </div>
                <div className="md:col-span-2">
                  <Select value={personaProductId} onValueChange={setPersonaProductId}>
                    <SelectTrigger>
                      <SelectValue placeholder="Product" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectItem value="__none__">Any product</SelectItem>
                        {products.map((p) => (
                          <SelectItem key={p.id} value={p.id}>
                            {p.name}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </div>
                <div className="md:col-span-1">
                  <Button type="submit" disabled={creatingPersona} className="w-full">
                    <Icon icon={Add01Icon} />
                  </Button>
                </div>
              </div>
            </form>

            {personas.length === 0 ? (
              <div className="surface-well flex flex-col items-center gap-2 rounded-xl border border-border p-8 text-center">
                <p className="text-xs text-muted-foreground">
                  No creator personas yet. Add one above to reuse consistent voice & typography across decks.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                {personas.map((per) => (
                  <div
                    key={per.id}
                    className="flex flex-col justify-between gap-2.5 rounded-xl border border-border bg-card/85 p-4"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold">{per.name}</h3>
                        <span className="text-xs text-muted-foreground">{per.niche}</span>
                      </div>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        className="size-7 hover:text-red-400"
                        onClick={async () => {
                          await studioApi.deletePersona(per.id);
                          toast.success(`Deleted ${per.name}`);
                          await onReload();
                        }}
                      >
                        <Icon icon={Delete02Icon} />
                      </Button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <Badge variant="default">{per.voiceProfile}</Badge>
                      <Badge variant="secondary">{per.textStyle}</Badge>
                      <Badge variant="secondary" className="tabular-nums">
                        {per.defaultWidthPct}% col
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ---- SOUNDS & VISUAL BEAT-SYNC TIMELINE ---- */}
        {section === "sounds" && (
          <div className="flex flex-col gap-4">
            {/* Direct TikTok Sound Extractor */}
            <form
              onSubmit={handleImportSoundUrl}
              className="flex flex-col gap-3.5 rounded-xl border border-border bg-card/85 p-5"
            >
              <div className="flex items-center gap-3">
                <div className="flex size-9 items-center justify-center rounded-lg border border-border bg-background text-foreground">
                  <Icon icon={MusicNote03Icon} className="size-4" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold">Import Trending Sound from TikTok Link</h2>
                  <p className="text-xs text-muted-foreground">
                    Paste any TikTok video or photo link. Viraliz extracts the MP3 locally and detects BPM downbeats automatically.
                  </p>
                </div>
              </div>
              <div className="flex flex-col gap-2.5 sm:flex-row">
                <Input
                  value={soundImportUrl}
                  onChange={(e) => setSoundImportUrl(e.target.value)}
                  spellCheck={false}
                  autoCorrect="off"
                  autoCapitalize="off"
                  placeholder="https://www.tiktok.com/@creator/video/... or vm.tiktok.com/..."
                  required
                />
                <Button type="submit" disabled={importingSound} className="shrink-0">
                  <Icon
                    icon={importingSound ? Loading03Icon : MusicNote03Icon}
                    className={importingSound ? "animate-spin-snappy" : undefined}
                  />
                  Import Sound
                </Button>
              </div>
            </form>

            {/* Visual Beat-Sync Timeline Card */}
            {beatResult && (
              <div className="flex flex-col gap-3.5 rounded-xl border border-border bg-card/85 p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="flex size-9 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                      <Icon icon={AudioWave01Icon} className="size-4" />
                    </div>
                    <div>
                      <h2 className="text-sm font-semibold">
                        Beat-Sync Timeline · {beatResult.sound.title}
                      </h2>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {Math.round(beatResult.plan.estimatedBpm)} BPM ·{" "}
                        {beatResult.plan.beatsDetected} detected beats · Avg cut error{" "}
                        {beatResult.plan.avgBeatErrorMs}ms · Total{" "}
                        {beatResult.plan.totalDurationSec.toFixed(1)}s
                      </p>
                    </div>
                  </div>
                  <Badge variant="success">TikTok AIAutoCut 1.0s Safe Zone</Badge>
                </div>

                {/* Energy Beats Bar Graph */}
                <div className="surface-well relative flex h-24 items-end gap-[2px] overflow-hidden rounded-xl px-3 py-3">
                  {beatResult.beats.timeMs.slice(0, 96).map((tMs, idx) => {
                    const energy = beatResult.beats.energy[idx] ?? 0.3;
                    const tier = beatResult.beats.value[idx] ?? 1;
                    return (
                      <div
                        key={`${tMs}-${idx}`}
                        className="flex-1 rounded-t-sm transition-[transform,opacity] duration-150"
                        style={{
                          height: `${Math.max(14, Math.round(energy * 100))}%`,
                          backgroundColor:
                            tier === 3
                              ? "rgba(52, 211, 153, 0.9)"
                              : tier === 2
                                ? "rgba(250, 204, 21, 0.7)"
                                : "rgba(255, 255, 255, 0.25)",
                        }}
                      />
                    );
                  })}
                </div>

                {/* Snapped Slide Duration Blocks */}
                <div className="flex w-full gap-1.5">
                  {beatResult.plan.slideDurationsSec.map((dur, idx) => {
                    const pct = (dur / Math.max(0.1, beatResult.plan.totalDurationSec)) * 100;
                    return (
                      <div
                        key={idx}
                        style={{ width: `${pct}%` }}
                        className="surface-well flex flex-col items-center justify-center rounded-lg border border-border py-2 text-center"
                      >
                        <span className="text-xs font-semibold text-foreground">
                          S{idx + 1}
                        </span>
                        <span className="text-[11px] font-mono text-muted-foreground tabular-nums">
                          {dur.toFixed(2)}s
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {sounds.length === 0 ? (
              <div className="surface-well flex flex-col items-center gap-2 rounded-xl border border-border p-8 text-center">
                <Icon icon={MusicNote03Icon} className="size-6 text-muted-foreground" />
                <p className="text-xs text-muted-foreground">
                  No saved TikTok sounds yet. Run Explore Live on any niche to automatically capture & BPM-analyze trending sounds.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                {sounds.map((snd) => {
                  const isPlaying = playingSoundId === snd.id;
                  const isAttached = activeSlideshow?.music?.id === snd.musicId;
                  return (
                    <div
                      key={snd.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card/85 p-3.5"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <Button
                          size="icon"
                          variant={isPlaying ? "default" : "secondary"}
                          className="rounded-full"
                          disabled={!snd.localPath}
                          onClick={() => toggleAudioPreview(snd)}
                        >
                          <Icon icon={isPlaying ? PauseIcon : PlayIcon} />
                        </Button>
                        <div className="min-w-0">
                          <h3 className="truncate text-[13px] font-semibold text-foreground">
                            {snd.title}
                          </h3>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                            {snd.author && (
                              <span className="text-xs text-muted-foreground">{snd.author}</span>
                            )}
                            {snd.bpm && (
                              <Badge variant="secondary" className="tabular-nums">
                                {Math.round(snd.bpm)} BPM
                              </Badge>
                            )}
                            {snd.durationSec && (
                              <Badge variant="secondary" className="tabular-nums">
                                {Math.round(snd.durationSec)}s
                              </Badge>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {snd.localPath && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={analyzingSoundId === snd.id}
                            onClick={() => void handleAnalyzeBeats(snd)}
                          >
                            {analyzingSoundId === snd.id ? (
                              <Icon icon={Loading03Icon} className="animate-spin" />
                            ) : (
                              <Icon icon={AudioWave01Icon} />
                            )}
                            Beats
                          </Button>
                        )}
                        {activeSlideshow && (
                          <Button
                            size="sm"
                            variant={isAttached ? "default" : "secondary"}
                            onClick={() => onAttachSoundToDeck(snd)}
                          >
                            {isAttached ? "Attached" : "Use"}
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
});
