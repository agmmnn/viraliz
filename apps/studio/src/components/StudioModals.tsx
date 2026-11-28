import {
  DashboardSquare01Icon,
  Film01Icon,
  FolderLibraryIcon,
  Loading03Icon,
  NewsIcon,
  SparklesIcon,
} from "@hugeicons/core-free-icons";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";
import { Switch, SwitchThumb } from "@ui-sdk/react/switch";
import * as React from "react";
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
import type {
  Persona,
  Product,
  SavedSound,
  ViralHookFormula,
  VoiceProfile,
} from "@/lib/types";

export function NewDeckModal({
  open,
  onOpenChange,
  products,
  personas,
  hooks,
  aiProvider,
  onChangeAiProvider,
  onCreateBlank,
  onGenerateAi,
  onGenerateMicroLoop,
  onGenerateBatch,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  products: Product[];
  personas: Persona[];
  hooks: ViralHookFormula[];
  aiProvider: "claude-cli" | "codex-cli" | "gemini-cli" | "local-openai";
  onChangeAiProvider: (p: "claude-cli" | "codex-cli" | "gemini-cli" | "local-openai") => void;
  onCreateBlank: (title: string, productId?: string) => Promise<void>;
  onGenerateAi: (body: {
    topic: string;
    productId?: string;
    slideCount: number;
    provider: "claude-cli" | "codex-cli" | "gemini-cli" | "local-openai";
  }) => Promise<void>;
  onGenerateMicroLoop: (body: {
    topic: string;
    productId?: string;
    personaId?: string;
    voiceProfile: VoiceProfile;
    hookFormulaId?: string;
    slideCount: number;
    provider: "claude-cli" | "codex-cli" | "gemini-cli" | "local-openai";
  }) => Promise<void>;
  onGenerateBatch: (body: {
    topic: string;
    count: number;
    slideCount: number;
    productId?: string;
    provider: "claude-cli" | "codex-cli" | "gemini-cli" | "local-openai";
  }) => Promise<void>;
}) {
  const [mode, setMode] = React.useState<"micro-loop" | "slideshow" | "batch" | "blank">("micro-loop");
  const [topic, setTopic] = React.useState("");
  const [productId, setProductId] = React.useState<string>("__none__");
  const [personaId, setPersonaId] = React.useState<string>("__none__");
  const [voiceProfile, setVoiceProfile] = React.useState<VoiceProfile>("genz-casual");
  const [hookFormulaId, setHookFormulaId] = React.useState<string>("category-mashup");
  const [slideCount, setSlideCount] = React.useState<number>(1);
  const [batchCount, setBatchCount] = React.useState<number>(3);
  const [submitting, setSubmitting] = React.useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topic.trim()) return;
    setSubmitting(true);
    try {
      const pid = productId === "__none__" ? undefined : productId;
      if (mode === "blank") {
        await onCreateBlank(topic.trim(), pid);
      } else if (mode === "slideshow") {
        await onGenerateAi({
          topic: topic.trim(),
          productId: pid,
          slideCount: Math.max(4, slideCount),
          provider: aiProvider,
        });
      } else if (mode === "batch") {
        await onGenerateBatch({
          topic: topic.trim(),
          count: Math.min(6, Math.max(2, batchCount)),
          slideCount: Math.max(4, slideCount),
          productId: pid,
          provider: aiProvider,
        });
      } else {
        await onGenerateMicroLoop({
          topic: topic.trim(),
          productId: pid,
          personaId: personaId === "__none__" ? undefined : personaId,
          voiceProfile,
          hookFormulaId,
          slideCount: Math.min(3, Math.max(1, slideCount)),
          provider: aiProvider,
        });
      }
      setTopic("");
      onOpenChange(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New Viral Deck</DialogTitle>
          <DialogDescription>
            Generate a single micro-loop, a multi-slide Photo Mode deck, a weekly batch of 3–6 viral angles, or a blank canvas.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-3.5">
          <SegmentedControl
            value={mode}
            onValueChange={(v) => {
              if (v === "micro-loop" || v === "slideshow" || v === "batch" || v === "blank") {
                setMode(v);
                setSlideCount(v === "micro-loop" ? 1 : 6);
              }
            }}
            className="uisdk-segmented w-full"
          >
            <SegmentedControlIndicator className="uisdk-segmented-indicator" />
            <SegmentedControlItem value="micro-loop" className="uisdk-segmented-item flex-1">
              Micro-Loop
            </SegmentedControlItem>
            <SegmentedControlItem value="slideshow" className="uisdk-segmented-item flex-1">
              Slideshow
            </SegmentedControlItem>
            <SegmentedControlItem value="batch" className="uisdk-segmented-item flex-1">
              Batch
            </SegmentedControlItem>
            <SegmentedControlItem value="blank" className="uisdk-segmented-item flex-1">
              Blank
            </SegmentedControlItem>
          </SegmentedControl>

          <div className="flex flex-col gap-1.5">
            <label className="text-[13px] font-medium text-muted-foreground">
              {mode === "blank" ? "Deck Title" : "Topic / Viral Angle"}
            </label>
            <Textarea
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder={
                mode === "micro-loop"
                  ? "e.g. turning saved workout clips into an editable gym split"
                  : mode === "batch"
                    ? "e.g. gym routines, macro tracking, and recovery habits for busy lifters"
                    : "e.g. 5 study habits that actually saved my GPA"
              }
              required
            />
          </div>

          <div className={mode === "batch" ? "grid grid-cols-3 gap-3" : "grid grid-cols-2 gap-3"}>
            <div className="flex flex-col gap-1.5">
              <label className="text-[13px] font-medium text-muted-foreground">Product</label>
              <Select value={productId} onValueChange={setProductId}>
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

            {mode === "batch" && (
              <div className="flex flex-col gap-1.5">
                <label className="text-[13px] font-medium text-muted-foreground">Decks</label>
                <Input
                  type="number"
                  min={2}
                  max={6}
                  value={batchCount}
                  onChange={(e) => setBatchCount(Number.parseInt(e.target.value, 10) || 3)}
                />
              </div>
            )}

            {mode !== "blank" && (
              <div className="flex flex-col gap-1.5">
                <label className="text-[13px] font-medium text-muted-foreground">Slides</label>
                <Input
                  type="number"
                  min={mode === "micro-loop" ? 1 : 3}
                  max={mode === "micro-loop" ? 3 : 12}
                  value={slideCount}
                  onChange={(e) => setSlideCount(Number.parseInt(e.target.value, 10) || 1)}
                />
              </div>
            )}
          </div>

          {mode === "micro-loop" && (
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <label className="text-[13px] font-medium text-muted-foreground">Hook Formula</label>
                <Select value={hookFormulaId} onValueChange={setHookFormulaId}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {hooks.map((h) => (
                        <SelectItem key={h.id} value={h.id}>
                          {h.name}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-[13px] font-medium text-muted-foreground">
                  {personas.length > 0 ? "Persona / Voice" : "Voice Profile"}
                </label>
                {personas.length > 0 ? (
                  <Select value={personaId} onValueChange={setPersonaId}>
                    <SelectTrigger>
                      <SelectValue placeholder="Default voice" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectItem value="__none__">Custom ({voiceProfile})</SelectItem>
                        {personas.map((per) => (
                          <SelectItem key={per.id} value={per.id}>
                            {per.name} ({per.voiceProfile})
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                ) : (
                  <Select
                    value={voiceProfile}
                    onValueChange={(v) => setVoiceProfile(v as VoiceProfile)}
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
                )}
              </div>
            </div>
          )}

          {mode !== "blank" && (
            <div className="flex flex-col gap-1.5">
              <label className="text-[13px] font-medium text-muted-foreground">AI Provider</label>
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
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? (
                <Icon icon={Loading03Icon} className="animate-spin" />
              ) : (
                <Icon icon={SparklesIcon} />
              )}
              {mode === "blank" ? "Create Deck" : "Generate"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ExportVideoModal({
  open,
  onOpenChange,
  sounds,
  onExport,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  sounds: SavedSound[];
  onExport: (opts: {
    format: "standard" | "micro-loop";
    beatSync: boolean;
    soundId?: string;
    mute: boolean;
  }) => Promise<void>;
}) {
  const [format, setFormat] = React.useState<"standard" | "micro-loop">("standard");
  const [beatSync, setBeatSync] = React.useState(true);
  const [mute, setMute] = React.useState(false);
  const [soundId, setSoundId] = React.useState<string>("__deck__");
  const [busy, setBusy] = React.useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await onExport({
        format,
        beatSync,
        soundId: soundId === "__deck__" ? undefined : soundId,
        mute,
      });
      onOpenChange(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Export MP4 Video</DialogTitle>
          <DialogDescription>
            Clean static TikTok cuts, with optional FFmpeg downbeat Beat-Sync.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="mt-4 flex flex-col gap-3.5">
          <SegmentedControl
            value={format}
            onValueChange={(v) => {
              if (v === "standard" || v === "micro-loop") setFormat(v);
            }}
            className="uisdk-segmented w-full"
          >
            <SegmentedControlIndicator className="uisdk-segmented-indicator" />
            <SegmentedControlItem value="standard" className="uisdk-segmented-item flex-1">
              Standard Slideshow
            </SegmentedControlItem>
            <SegmentedControlItem value="micro-loop" className="uisdk-segmented-item flex-1">
              6–10s Micro-Loop
            </SegmentedControlItem>
          </SegmentedControl>

          <div className="flex flex-col gap-1.5">
            <label className="text-[13px] font-medium text-muted-foreground">Sound Track</label>
            <Select value={soundId} onValueChange={setSoundId}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="__deck__">Use deck's attached TikTok audio</SelectItem>
                  {sounds.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.title} {s.bpm ? `(${Math.round(s.bpm)} BPM)` : ""}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>

          <div className="surface-well flex flex-col gap-3.5 rounded-xl p-4">
            <div className="flex items-center justify-between gap-4">
              <div className="flex flex-col gap-0.5">
                <span className="text-sm font-medium">FFmpeg Beat-Sync</span>
                <span className="text-xs text-muted-foreground">
                  Snap slide cuts to musical downbeats (1.0s safe zone)
                </span>
              </div>
              <Switch
                checked={beatSync}
                onCheckedChange={(v) => setBeatSync(Boolean(v))}
                className="uisdk-switch"
              >
                <SwitchThumb className="uisdk-switch-thumb" />
              </Switch>
            </div>

            <div className="flex items-center justify-between gap-4">
              <span className="text-sm font-medium">Mute Audio</span>
              <Switch
                checked={mute}
                onCheckedChange={(v) => setMute(Boolean(v))}
                className="uisdk-switch"
              >
                <SwitchThumb className="uisdk-switch-thumb" />
              </Switch>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? (
                <Icon icon={Loading03Icon} className="animate-spin" />
              ) : (
                <Icon icon={Film01Icon} />
              )}
              Start MP4 Export
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function IosFolderModal({
  open,
  onOpenChange,
  onGenerate,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onGenerate: (body: {
    folderTitle: string;
    apps: Array<{ name: string; isFavorite?: boolean; badge?: string }>;
    theme: "mauve" | "cream" | "sage" | "slate" | "midnight";
    subtitle?: string;
  }) => Promise<void>;
}) {
  const [folderTitle, setFolderTitle] = React.useState("Study AI");
  const [appsCsv, setAppsCsv] = React.useState(
    "StudyFetch, Notion, Goodnotes, Quizlet, AnkiMobile, Obsidian",
  );
  const [favApp, setFavApp] = React.useState("StudyFetch");
  const [badge, setBadge] = React.useState("( my fav )");
  const [subtitle, setSubtitle] = React.useState("");
  const [theme, setTheme] = React.useState<"mauve" | "cream" | "sage" | "slate" | "midnight">(
    "mauve",
  );
  const [busy, setBusy] = React.useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const names = appsCsv
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 9);
    if (names.length === 0) return;
    setBusy(true);
    try {
      const favLower = favApp.trim().toLowerCase();
      await onGenerate({
        folderTitle: folderTitle.trim() || "Apps",
        apps: names.map((name) => ({
          name,
          isFavorite: favLower !== "" && name.toLowerCase() === favLower,
          badge: favLower !== "" && name.toLowerCase() === favLower ? badge : undefined,
        })),
        theme,
        subtitle: subtitle.trim() || undefined,
      });
      onOpenChange(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>iOS App Folder Slide (6.2M Format)</DialogTitle>
          <DialogDescription>
            Fetches real 600×600 Apple App Store icons and adds an organic "( my fav )" badge over your target app.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="mt-4 flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <label className="text-[13px] font-medium text-muted-foreground">Folder Name</label>
              <Input value={folderTitle} onChange={(e) => setFolderTitle(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-[13px] font-medium text-muted-foreground">Theme</label>
              <Select
                value={theme}
                onValueChange={(v) => setTheme(v as typeof theme)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="mauve">Dusty Mauve</SelectItem>
                    <SelectItem value="cream">Warm Cream</SelectItem>
                    <SelectItem value="sage">Soft Sage</SelectItem>
                    <SelectItem value="slate">Cool Slate</SelectItem>
                    <SelectItem value="midnight">Midnight</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-[13px] font-medium text-muted-foreground">
              Apps (1–9, comma separated)
            </label>
            <Textarea
              value={appsCsv}
              onChange={(e) => setAppsCsv(e.target.value)}
              spellCheck={false}
              autoCorrect="off"
              autoCapitalize="off"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <label className="text-[13px] font-medium text-muted-foreground">Highlight App</label>
              <Input
                value={favApp}
                onChange={(e) => setFavApp(e.target.value)}
                spellCheck={false}
                autoCorrect="off"
                autoCapitalize="off"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-[13px] font-medium text-muted-foreground">Organic Badge</label>
              <Input value={badge} onChange={(e) => setBadge(e.target.value)} />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-[13px] font-medium text-muted-foreground">
              Optional Subtitle
            </label>
            <Input
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
              placeholder="e.g. the ones that actually save hours"
            />
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? (
                <Icon icon={Loading03Icon} className="animate-spin" />
              ) : (
                <Icon icon={FolderLibraryIcon} />
              )}
              Insert Folder Slide
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function EditorialCardModal({
  open,
  onOpenChange,
  onGenerate,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onGenerate: (body: {
    appName: string;
    description: string;
    callouts: string[];
    screenshotUrl?: string;
    theme: "cream-blush" | "cream-sage" | "cream-lavender" | "cream-butter";
  }) => Promise<void>;
}) {
  const [appName, setAppName] = React.useState("tolan");
  const [description, setDescription] = React.useState(
    "I use it when my head is loud at 1am and I do not want to dump everything into a group chat.",
  );
  const [callout1, setCallout1] = React.useState("talk out loud while walking home");
  const [callout2, setCallout2] = React.useState("remembers what happened last Tuesday");
  const [screenshotUrl, setScreenshotUrl] = React.useState("");
  const [theme, setTheme] = React.useState<
    "cream-blush" | "cream-sage" | "cream-lavender" | "cream-butter"
  >("cream-lavender");
  const [busy, setBusy] = React.useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!appName.trim()) return;
    setBusy(true);
    try {
      await onGenerate({
        appName: appName.trim(),
        description: description.trim(),
        callouts: [callout1.trim(), callout2.trim()].filter(Boolean),
        screenshotUrl: screenshotUrl.trim() || undefined,
        theme,
      });
      onOpenChange(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Editorial Magazine Spotlight Card</DialogTitle>
          <DialogDescription>
            Warm off-white 2026 magazine card with lowercase serif header, iPhone frame, and 2 floating pastel callouts.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="mt-4 flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <label className="text-[13px] font-medium text-muted-foreground">App Name</label>
              <Input
                value={appName}
                onChange={(e) => setAppName(e.target.value)}
                spellCheck={false}
                autoCorrect="off"
                autoCapitalize="off"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-[13px] font-medium text-muted-foreground">Palette</label>
              <Select value={theme} onValueChange={(v) => setTheme(v as typeof theme)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="cream-lavender">Cream + Lavender</SelectItem>
                    <SelectItem value="cream-blush">Cream + Blush</SelectItem>
                    <SelectItem value="cream-sage">Cream + Sage</SelectItem>
                    <SelectItem value="cream-butter">Cream + Butter</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-[13px] font-medium text-muted-foreground">
              Honest 2-Sentence Reason
            </label>
            <Textarea value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <label className="text-[13px] font-medium text-muted-foreground">Left Callout</label>
              <Input value={callout1} onChange={(e) => setCallout1(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-[13px] font-medium text-muted-foreground">Right Callout</label>
              <Input value={callout2} onChange={(e) => setCallout2(e.target.value)} />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-[13px] font-medium text-muted-foreground">
              App Screenshot URL (optional)
            </label>
            <Input
              value={screenshotUrl}
              onChange={(e) => setScreenshotUrl(e.target.value)}
              spellCheck={false}
              autoCorrect="off"
              autoCapitalize="off"
              placeholder="https://is1-ssl.mzstatic.com/..."
            />
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? (
                <Icon icon={Loading03Icon} className="animate-spin" />
              ) : (
                <Icon icon={NewsIcon} />
              )}
              Insert Editorial Slide
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function CollageModal({
  open,
  onOpenChange,
  onGenerate,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onGenerate: (body: { topic: string; itemCount: number; aesthetic?: string }) => Promise<void>;
}) {
  const [topic, setTopic] = React.useState("my everyday gym bag essentials");
  const [itemCount, setItemCount] = React.useState(4);
  const [aesthetic, setAesthetic] = React.useState("warm cream flat-lay aesthetic");
  const [busy, setBusy] = React.useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topic.trim()) return;
    setBusy(true);
    try {
      await onGenerate({
        topic: topic.trim(),
        itemCount: Math.min(6, Math.max(2, itemCount)),
        aesthetic: aesthetic.trim() || undefined,
      });
      onOpenChange(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Flat-Lay Collage Slide</DialogTitle>
          <DialogDescription>
            Plans a multi-object flat-lay collage, sources each piece from Pinterest, and places them as editable, draggable overlays.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="mt-4 flex flex-col gap-3.5">
          <div className="flex flex-col gap-1.5">
            <label className="text-[13px] font-medium text-muted-foreground">Collage Topic</label>
            <Input
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="e.g. my 2026 study desk setup"
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <label className="text-[13px] font-medium text-muted-foreground">Pieces (2–6)</label>
              <Input
                type="number"
                min={2}
                max={6}
                value={itemCount}
                onChange={(e) => setItemCount(Number.parseInt(e.target.value, 10) || 4)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-[13px] font-medium text-muted-foreground">Aesthetic Vibe</label>
              <Input
                value={aesthetic}
                onChange={(e) => setAesthetic(e.target.value)}
                placeholder="e.g. clean minimal cream"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? (
                <Icon icon={Loading03Icon} className="animate-spin-snappy" />
              ) : (
                <Icon icon={DashboardSquare01Icon} />
              )}
              Build Collage Slide
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
