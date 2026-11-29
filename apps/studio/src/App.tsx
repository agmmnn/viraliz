import {
  Add01Icon,
  Alert02Icon,
  Calendar03Icon,
  Cancel01Icon,
  Compass01Icon,
  DashboardSquare01Icon,
  Download04Icon,
  Edit02Icon,
  Loading03Icon,
} from "@hugeicons/core-free-icons";
import { createAgent } from "@ui-sdk/react/agent";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";
import * as React from "react";
import { Toaster, toast } from "sonner";
import { CalendarView } from "@/components/CalendarView";
import { CanvasStage } from "@/components/CanvasStage";
import { ExploreView } from "@/components/ExploreView";
import { ExportHubModal } from "@/components/ExportHubModal";
import { AppMenu, DeckSwitcher, ExportMenu, type ThemePreference } from "@/components/HeaderMenus";
import { LeftSidebar } from "@/components/LeftSidebar";
import { LibraryView } from "@/components/LibraryView";
import { OnboardingModal } from "@/components/OnboardingModal";
import { RightInspector } from "@/components/RightInspector";
import { SettingsModal } from "@/components/SettingsModal";
import {
  CollageModal,
  EditorialCardModal,
  ExportVideoModal,
  IosFolderModal,
  NewDeckModal,
} from "@/components/StudioModals";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { studioApi } from "@/lib/api";
import { useStudioFonts } from "@/lib/fonts";
import {
  formatShortcut,
  hasOpenDialog,
  isEditableElement,
  isElectron,
  isMac,
  isModKey,
} from "@/lib/platform";
import type {
  Asset,
  BackgroundJob,
  Blueprint,
  CalendarEntry,
  ConnectedAccount,
  DeckReviewReport,
  FontSpec,
  ImageOverlay,
  LintReport,
  Persona,
  Product,
  SavedSound,
  Slide,
  Slideshow,
  TextBlock,
  VoiceProfile,
} from "@/lib/types";
import { cn } from "@/lib/utils";

declare global {
  interface Window {
    __viralizAgent?: ReturnType<typeof createAgent>;
    __viralizDesktop?: {
      isElectron: boolean;
      platform: string;
      isPackaged?: boolean;
      onMenuAction?: (cb: (action: string) => void) => () => void;
      onBeforeClose?: (cb: () => Promise<void> | void) => () => void;
      onUpdateReady?: (cb: (info: { version: string; releaseName?: string }) => void) => () => void;
      onWindowState?: (
        cb: (state: { focused: boolean; fullScreen: boolean; maximized: boolean }) => void,
      ) => () => void;
      onFocusDeck?: (cb: (deckId: string) => void) => () => void;
      getInfo?: () => Promise<{
        version: string;
        platform: string;
        dataDir: string;
        apiUrl: string;
        isPackaged: boolean;
      }>;
      getWindowState?: () => Promise<{
        focused: boolean;
        fullScreen: boolean;
        maximized: boolean;
      }>;
      setTheme?: (source: "system" | "light" | "dark") => Promise<{ ok: boolean }>;
      openExternal?: (url: string) => Promise<{ ok: boolean; error?: string }>;
      revealInFinder?: (absPath: string) => Promise<{ ok: boolean; error?: string }>;
      installUpdate?: () => Promise<{ ok: boolean }>;
      dismissUpdate?: (version: string) => Promise<{ ok: boolean }>;
      setDocumentState?: (state: { title?: string; edited?: boolean }) => Promise<{ ok: boolean }>;
      setProgress?: (progress: number) => Promise<{ ok: boolean }>;
      notifyJob?: (payload: {
        status: "succeeded" | "failed";
        label: string;
        error?: string;
        deckId?: string;
      }) => Promise<{ ok: boolean }>;
      startFileDrag?: (filePaths: string[], iconPath?: string) => void;
    };
  }
}

export function App() {
  const [themePreference, setThemePreference] = React.useState<ThemePreference>(() => {
    try {
      const saved = localStorage.getItem("viraliz-theme");
      if (saved === "light" || saved === "dark") return saved;
    } catch {}
    return "system";
  });
  const [systemDark, setSystemDark] = React.useState(
    () => typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches,
  );
  React.useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => setSystemDark(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  const theme: "light" | "dark" =
    themePreference === "system" ? (systemDark ? "dark" : "light") : themePreference;

  React.useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    try {
      localStorage.setItem("viraliz-theme", themePreference);
    } catch {}
    void window.__viralizDesktop?.setTheme?.(themePreference);
  }, [theme, themePreference]);

  const [windowFocused, setWindowFocused] = React.useState(true);
  const [windowFullScreen, setWindowFullScreen] = React.useState(false);
  const [readyUpdate, setReadyUpdate] = React.useState<{
    version: string;
    releaseName?: string;
  } | null>(null);

  React.useEffect(() => {
    document.documentElement.dataset.windowFocused = windowFocused ? "true" : "false";
    document.documentElement.dataset.fullscreen = windowFullScreen ? "true" : "false";
  }, [windowFocused, windowFullScreen]);

  React.useEffect(() => {
    const desktop = window.__viralizDesktop;
    if (desktop?.isElectron) {
      void desktop.getWindowState?.().then((s) => {
        if (!s) return;
        setWindowFocused(s.focused);
        setWindowFullScreen(s.fullScreen);
      });
      const offWin = desktop.onWindowState?.((s) => {
        setWindowFocused(s.focused);
        setWindowFullScreen(s.fullScreen);
      });
      const offUpd = desktop.onUpdateReady?.((info) => {
        setReadyUpdate(info);
      });
      const offFocusDeck = desktop.onFocusDeck?.((deckId) => {
        setWorkspace("editor");
        setActiveId(deckId);
      });
      return () => {
        offWin?.();
        offUpd?.();
        offFocusDeck?.();
      };
    }
    const onFocus = () => setWindowFocused(true);
    const onBlur = () => setWindowFocused(false);
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  const [workspace, setWorkspace] = React.useState<"editor" | "explore" | "library" | "calendar">(
    "editor",
  );
  const [slideshows, setSlideshows] = React.useState<Slideshow[]>([]);
  const [activeId, setActiveId] = React.useState<string | null>(null);
  const [slideIndex, setSlideIndex] = React.useState(0);
  const [selectedBlockId, setSelectedBlockId] = React.useState<string | null>(null);
  const [selectedOverlayId, setSelectedOverlayId] = React.useState<string | null>(null);
  const [showSafeZones, setShowSafeZones] = React.useState(false);
  const [viewMode, setViewMode] = React.useState<"canvas" | "tiktok" | "video">("canvas");
  const [renderBust, setRenderBust] = React.useState(() => Date.now());

  const [products, setProducts] = React.useState<Product[]>([]);
  const [blueprints, setBlueprints] = React.useState<Blueprint[]>([]);
  const [personas, setPersonas] = React.useState<Persona[]>([]);
  const [sounds, setSounds] = React.useState<SavedSound[]>([]);
  const [accounts, setAccounts] = React.useState<ConnectedAccount[]>([]);
  const [calendar, setCalendar] = React.useState<CalendarEntry[]>([]);
  const [assets, setAssets] = React.useState<Asset[]>([]);
  const [fonts, setFonts] = React.useState<FontSpec[]>([]);
  const [hooks, setHooks] = React.useState<
    Array<{ id: string; name: string; pattern: string; example: string; bestVoice: VoiceProfile }>
  >([]);
  const [jobs, setJobs] = React.useState<BackgroundJob[]>([]);
  useStudioFonts(fonts);

  const [voiceProfile, setVoiceProfile] = React.useState<VoiceProfile>("genz-casual");
  const [aiProvider, setAiProvider] = React.useState<
    "claude-cli" | "codex-cli" | "gemini-cli" | "local-openai"
  >("codex-cli");
  const [relayConfigured, setRelayConfigured] = React.useState(false);
  const [lint, setLint] = React.useState<LintReport | null>(null);
  const [deckReview, setDeckReview] = React.useState<DeckReviewReport | null>(null);
  const [reviewingDeck, setReviewingDeck] = React.useState(false);

  const [sseConnected, setSseConnected] = React.useState(false);
  const [syncPulse, setSyncPulse] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [justSaved, setJustSaved] = React.useState(false);
  const [optimizing, setOptimizing] = React.useState(false);
  const [inspectorTab, setInspectorTab] = React.useState<"text" | "media" | "deck">("text");

  const [newDeckOpen, setNewDeckOpen] = React.useState(false);
  const [exportVideoOpen, setExportVideoOpen] = React.useState(false);
  const [exportHubOpen, setExportHubOpen] = React.useState(false);
  const [settingsOpen, setSettingsOpen] = React.useState(false);
  const [onboardingOpen, setOnboardingOpen] = React.useState(false);
  const [iosFolderOpen, setIosFolderOpen] = React.useState(false);
  const [editorialOpen, setEditorialOpen] = React.useState(false);
  const [collageOpen, setCollageOpen] = React.useState(false);

  const saveTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const savedFlashTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingSaveRef = React.useRef<{ id: string; patch: Partial<Slideshow> } | null>(null);
  const inFlightSaveRef = React.useRef<Promise<void> | null>(null);
  const lastLocalDeckPatchRef = React.useRef<{ id: string; at: number } | null>(null);
  const activeIdRef = React.useRef<string | null>(null);
  activeIdRef.current = activeId;
  // Latest decks, updated synchronously on local edits so back-to-back patches never see stale state
  const slideshowsRef = React.useRef<Slideshow[]>([]);
  slideshowsRef.current = slideshows;
  // Per-deck undo / redo stacks. Each entry holds the previous values of the fields an edit changed.
  const historyRef = React.useRef(
    new Map<string, { undo: Array<Partial<Slideshow>>; redo: Array<Partial<Slideshow>>; lastAt: number }>(),
  );

  // Expose @ui-sdk/react agent handle for AI co-pilot inspection
  React.useEffect(() => {
    try {
      window.__viralizAgent = createAgent();
    } catch {}
  }, []);

  const loadWorkspace = React.useCallback(async (selectId?: string) => {
    const [decks, prods, bps, pers, snds, accs, cal, asts, fnts, hks, jbs] = await Promise.all([
      studioApi.listSlideshows(),
      studioApi.listProducts(),
      studioApi.listBlueprints(),
      studioApi.listPersonas(),
      studioApi.listSounds(),
      studioApi.listAccounts(),
      studioApi.getCalendar(),
      studioApi.listAssets(),
      studioApi.listFonts(),
      studioApi.listHooks(),
      studioApi.listJobs(),
    ]);
    setSlideshows(decks);
    setProducts(prods);
    setBlueprints(bps);
    setPersonas(pers);
    setSounds(snds);
    setAccounts(accs);
    setCalendar(cal);
    setAssets(asts);
    setFonts(fnts);
    setHooks(hks);
    setJobs(jbs);
    setActiveId((prev) => {
      if (selectId && decks.some((d) => d.id === selectId)) return selectId;
      if (prev && decks.some((d) => d.id === prev)) return prev;
      return decks[0]?.id ?? null;
    });
    if (decks.length === 0) {
      try {
        if (!localStorage.getItem("viraliz-onboarded")) {
          setOnboardingOpen(true);
        }
      } catch {}
    }
    // Load slower system status/settings probe asynchronously so UI paints instantly
    void studioApi
      .status()
      .then((stat) => {
        if (stat.settings?.aiProvider) {
          setAiProvider(stat.settings.aiProvider);
        }
        setRelayConfigured(Boolean(stat.relay?.configured));
      })
      .catch(() => {});
  }, []);

  React.useEffect(() => {
    void loadWorkspace().catch((err) => {
      toast.error(`Failed to connect to Viraliz daemon: ${err.message}`);
    });
  }, [loadWorkspace]);

  // Real-time SSE Live Sync (Store writes + stdio MCP proxy + PRAGMA data_version external CLI sync + Job progress)
  React.useEffect(() => {
    const es = new EventSource("/api/events");
    es.addEventListener("connected", () => setSseConnected(true));
    es.onerror = () => setSseConnected(false);

    es.addEventListener("store.change", (ev) => {
      setSseConnected(true);
      try {
        const data = JSON.parse((ev as MessageEvent).data) as { type: string; id?: string };

        // Skip self-originated deck.updated echo from our own debounced PATCH save
        // (avoids redundant full listSlideshows refetch & image cache busting on every edit!)
        const lastLocal = lastLocalDeckPatchRef.current;
        const isSelfDeckEcho =
          data.type === "deck.updated" &&
          Boolean(lastLocal && data.id === lastLocal.id && Date.now() - lastLocal.at < 1800);
        if (isSelfDeckEcho) return;

        setSyncPulse(true);
        setTimeout(() => setSyncPulse(false), 750);

        // Someone else (MCP agent, CLI, background job) changed a deck: its local undo history is stale
        if (data.type === "external.sync") historyRef.current.clear();
        else if ((data.type === "deck.updated" || data.type === "deck.deleted") && data.id) {
          historyRef.current.delete(data.id);
        }

        if (
          data.type === "deck.updated" ||
          data.type === "deck.deleted" ||
          data.type === "external.sync"
        ) {
          void studioApi.listSlideshows().then((decks) => {
            setSlideshows(decks);
            if (data.type === "external.sync") {
              setRenderBust(Date.now());
              toast.success("Synced external update from CLI / MCP agent");
            } else if (data.type === "deck.updated" && data.id && !activeIdRef.current) {
              setActiveId(data.id);
            }
          });
        }
        if (data.type === "asset.updated" || data.type === "external.sync") {
          void studioApi.listAssets().then(setAssets);
        }
        if (data.type === "sound.updated" || data.type === "external.sync") {
          void studioApi.listSounds().then(setSounds);
        }
        if (data.type === "product.updated" || data.type === "external.sync") {
          void studioApi.listProducts().then(setProducts);
        }
        if (data.type === "persona.updated" || data.type === "external.sync") {
          void studioApi.listPersonas().then(setPersonas);
        }
        if (data.type === "calendar.updated" || data.type === "external.sync") {
          void studioApi.getCalendar().then(setCalendar);
        }
        if (data.type === "account.updated" || data.type === "external.sync") {
          void studioApi.listAccounts().then(setAccounts);
        }
        if (data.type === "settings.updated" || data.type === "external.sync") {
          void studioApi
            .status()
            .then((s) => setRelayConfigured(Boolean(s.relay?.configured)))
            .catch(() => {});
        }
        if (data.type === "blueprint.updated" || data.type === "external.sync") {
          void studioApi.listBlueprints().then(setBlueprints);
        }
      } catch {}
    });

    es.addEventListener("job.updated", (ev) => {
      try {
        const job = JSON.parse((ev as MessageEvent).data) as BackgroundJob;
        setJobs((prev) => {
          const rest = prev.filter((j) => j.id !== job.id);
          return [job, ...rest].slice(0, 20);
        });
        if (job.status === "succeeded") {
          setRenderBust(Date.now());
          toast.success(`${job.label} finished`);
          const resultObj = job.result as { slideshow?: Slideshow; videoPath?: string } | null;
          void window.__viralizDesktop?.notifyJob?.({
            status: "succeeded",
            label: job.label,
            deckId: resultObj?.slideshow?.id ?? activeIdRef.current ?? undefined,
          });
          void studioApi.listSlideshows().then((decks) => {
            setSlideshows(decks);
            if (resultObj?.slideshow?.id) {
              setActiveId(resultObj.slideshow.id);
              setSlideIndex(0);
            }
            if (job.kind === "slideshow.video" && resultObj?.videoPath) {
              setViewMode("video");
            }
          });
        } else if (job.status === "failed") {
          toast.error(`${job.label} failed: ${job.error ?? "unknown error"}`);
          void window.__viralizDesktop?.notifyJob?.({
            status: "failed",
            label: job.label,
            error: job.error ?? undefined,
            deckId: activeIdRef.current ?? undefined,
          });
        }
      } catch {}
    });

    return () => es.close();
  }, []);

  const activeSlideshow = React.useMemo(
    () => slideshows.find((s) => s.id === activeId) ?? null,
    [slideshows, activeId],
  );

  React.useEffect(() => {
    setDeckReview(null);
  }, [activeSlideshow?.id]);

  // Clamp slide index when switching decks
  React.useEffect(() => {
    if (!activeSlideshow) return;
    if (slideIndex >= activeSlideshow.slides.length) {
      setSlideIndex(Math.max(0, activeSlideshow.slides.length - 1));
    }
    const curSlide = activeSlideshow.slides[slideIndex];
    setSelectedBlockId((prev) =>
      curSlide?.texts.some((t) => t.id === prev) ? prev : (curSlide?.texts[0]?.id ?? null),
    );
    setSelectedOverlayId((prev) =>
      curSlide?.overlays?.some((o) => o.id === prev) ? prev : null,
    );
  }, [activeSlideshow?.id, activeSlideshow?.slides.length, slideIndex]);

  // Live debounced Anti-Slop Linter — ONLY re-runs when copy/hashtags/voice actually change
  // (dragging sliders or changing colors/photos triggers 0 lint network calls!)
  const lintTextKey = React.useMemo(() => {
    if (!activeSlideshow) return "";
    return JSON.stringify({
      id: activeSlideshow.id,
      title: activeSlideshow.title,
      caption: activeSlideshow.caption,
      hashtags: activeSlideshow.hashtags,
      voiceProfile,
      texts: activeSlideshow.slides.map((s) => s.texts.map((t) => t.text)),
    });
  }, [activeSlideshow, voiceProfile]);

  const activeSlideshowRef = React.useRef<Slideshow | null>(null);
  activeSlideshowRef.current = activeSlideshow;

  React.useEffect(() => {
    const deck = activeSlideshowRef.current;
    if (!deck || !lintTextKey) {
      setLint(null);
      return;
    }
    let cancelled = false;
    const t = setTimeout(() => {
      const latest = activeSlideshowRef.current;
      if (!latest) return;
      studioApi
        .lintSlideshow(latest.id, {
          title: latest.title,
          caption: latest.caption,
          hashtags: latest.hashtags,
          slides: latest.slides,
          voiceProfile,
        })
        .then((r) => {
          if (!cancelled) setLint(r);
        })
        .catch(() => {});
    }, 220);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [lintTextKey, voiceProfile]);

  const flushSave = React.useCallback(async (): Promise<void> => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = null;
    const pending = pendingSaveRef.current;
    if (!pending) {
      if (inFlightSaveRef.current) await inFlightSaveRef.current.catch(() => {});
      return;
    }
    pendingSaveRef.current = null;
    lastLocalDeckPatchRef.current = { id: pending.id, at: Date.now() };
    const req = studioApi
      .updateSlideshow(pending.id, pending.patch)
      .then(() => {
        // Refresh self-echo timestamp on completion so slow saves never falsely wipe undo history
        lastLocalDeckPatchRef.current = { id: pending.id, at: Date.now() };
        setJustSaved(true);
        if (savedFlashTimerRef.current) clearTimeout(savedFlashTimerRef.current);
        savedFlashTimerRef.current = setTimeout(() => setJustSaved(false), 1600);
      })
      .catch((err) => {
        toast.error(`Save failed: ${err instanceof Error ? err.message : String(err)}`);
      })
      .finally(() => {
        if (inFlightSaveRef.current === req) inFlightSaveRef.current = null;
        if (!pendingSaveRef.current) setSaving(false);
      });
    inFlightSaveRef.current = req;
    await req;
  }, []);

  // Safe close / quit flush: Electron IPC handshake + plain-browser keepalive fallback
  React.useEffect(() => {
    const offBeforeClose = window.__viralizDesktop?.onBeforeClose?.(() => flushSave());
    const onBeforeUnload = () => {
      const pending = pendingSaveRef.current;
      if (!pending || isElectron) return;
      pendingSaveRef.current = null;
      try {
        void fetch(`/api/slideshows/${encodeURIComponent(pending.id)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(pending.patch),
          keepalive: true,
        });
      } catch {}
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      offBeforeClose?.();
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [flushSave]);

  const pushHistory = React.useCallback((deckId: string, before: Partial<Slideshow>) => {
    const map = historyRef.current;
    const entry = map.get(deckId) ?? { undo: [], redo: [], lastAt: 0 };
    const now = Date.now();
    const top = entry.undo[entry.undo.length - 1];
    if (top && now - entry.lastAt < 600) {
      // Coalesce rapid edits (typing, slider drags) into one undo step, keeping the oldest values
      for (const key of Object.keys(before) as Array<keyof Slideshow>) {
        if (!(key in top)) (top as Record<string, unknown>)[key] = before[key];
      }
    } else {
      entry.undo.push(before);
      if (entry.undo.length > 100) entry.undo.shift();
    }
    entry.redo = [];
    entry.lastAt = now;
    map.set(deckId, entry);
  }, []);

  // Optimistic local patch + debounced SQLite persistence (+ undo history)
  const patchActiveSlideshow = React.useCallback(
    (updater: (prev: Slideshow) => Partial<Slideshow>, opts?: { recordHistory?: boolean }) => {
      const targetId = activeIdRef.current;
      if (!targetId) return;
      const deck = slideshowsRef.current.find((d) => d.id === targetId);
      if (!deck) return;
      const patch = updater(deck);
      const keys = Object.keys(patch) as Array<keyof Slideshow>;
      if (keys.length === 0) return;

      if (opts?.recordHistory !== false) {
        const before: Partial<Slideshow> = {};
        for (const key of keys) (before as Record<string, unknown>)[key] = deck[key];
        pushHistory(targetId, before);
      }

      const next = slideshowsRef.current.map((d) => (d.id === targetId ? { ...d, ...patch } : d));
      slideshowsRef.current = next;
      setSlideshows(next);

      // Merge with any unsent patch so quick successive edits to different fields are all saved
      if (pendingSaveRef.current && pendingSaveRef.current.id !== targetId) flushSave();
      pendingSaveRef.current = {
        id: targetId,
        patch: { ...(pendingSaveRef.current?.patch ?? {}), ...patch },
      };
      setSaving(true);
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(flushSave, 280);
    },
    [flushSave, pushHistory],
  );

  const stepHistory = React.useCallback(
    (direction: "undo" | "redo") => {
      const id = activeIdRef.current;
      if (!id) return;
      const entry = historyRef.current.get(id);
      const from = direction === "undo" ? entry?.undo : entry?.redo;
      const values = from?.pop();
      const deck = slideshowsRef.current.find((d) => d.id === id);
      if (!entry || !values || !deck) return;
      const current: Partial<Slideshow> = {};
      for (const key of Object.keys(values) as Array<keyof Slideshow>) {
        (current as Record<string, unknown>)[key] = deck[key];
      }
      (direction === "undo" ? entry.redo : entry.undo).push(current);
      entry.lastAt = 0;
      patchActiveSlideshow(() => values, { recordHistory: false });
    },
    [patchActiveSlideshow],
  );

  const updateCurrentSlide = (patch: Partial<Slide>) => {
    patchActiveSlideshow((deck) => ({
      slides: deck.slides.map((s, idx) => (idx === slideIndex ? { ...s, ...patch } : s)),
    }));
  };

  const updateTextBlock = (blockId: string, patch: Partial<TextBlock>) => {
    patchActiveSlideshow((deck) => ({
      slides: deck.slides.map((s, idx) =>
        idx !== slideIndex
          ? s
          : {
              ...s,
              texts: s.texts.map((t) => (t.id === blockId ? { ...t, ...patch } : t)),
            },
      ),
    }));
  };

  const handleAddTextBlock = () => {
    const newId = `tb_${crypto.randomUUID().slice(0, 6)}`;
    patchActiveSlideshow((deck) => ({
      slides: deck.slides.map((s, idx) =>
        idx !== slideIndex
          ? s
          : {
              ...s,
              texts: [
                ...s.texts,
                {
                  id: newId,
                  text: "new hook line",
                  x: 50,
                  y: 46,
                  width: 72,
                  align: "center",
                  fontFamily: "TikTok Sans",
                  color: "#ffffff",
                  fontScale: 1,
                  weight: 700,
                  italic: false,
                  style: "outline",
                  lineHeight: 1.16,
                },
              ],
            },
      ),
    }));
    setSelectedBlockId(newId);
  };

  const handleDeleteTextBlock = (blockId: string) => {
    patchActiveSlideshow((deck) => ({
      slides: deck.slides.map((s, idx) =>
        idx !== slideIndex ? s : { ...s, texts: s.texts.filter((t) => t.id !== blockId) },
      ),
    }));
  };

  const handleAddOverlayFromAsset = (asset: Asset) => {
    const newId = `ov_${crypto.randomUUID().slice(0, 6)}`;
    const overlay: ImageOverlay = {
      id: newId,
      imageAssetId: asset.id,
      imagePath: asset.filePath,
      x: 50,
      y: 58,
      width: 44,
      borderRadius: 18,
      shadow: true,
      backgroundColor: null,
    };
    patchActiveSlideshow((deck) => ({
      slides: deck.slides.map((s, idx) =>
        idx !== slideIndex ? s : { ...s, overlays: [...(s.overlays ?? []), overlay] },
      ),
    }));
    setSelectedBlockId(null);
    setSelectedOverlayId(newId);
    setInspectorTab("media");
    toast.success("Added overlay to slide");
  };

  const handleUpdateOverlay = (overlayId: string, patch: Partial<ImageOverlay>) => {
    patchActiveSlideshow((deck) => ({
      slides: deck.slides.map((s, idx) =>
        idx !== slideIndex
          ? s
          : {
              ...s,
              overlays: (s.overlays ?? []).map((o) =>
                o.id === overlayId ? { ...o, ...patch } : o,
              ),
            },
      ),
    }));
  };

  const handleDeleteOverlay = (overlayId: string) => {
    patchActiveSlideshow((deck) => ({
      slides: deck.slides.map((s, idx) =>
        idx !== slideIndex
          ? s
          : { ...s, overlays: (s.overlays ?? []).filter((o) => o.id !== overlayId) },
      ),
    }));
    setSelectedOverlayId((prev) => (prev === overlayId ? null : prev));
  };

  const handleUploadImageFile = async (file: File, target: "background" | "overlay") => {
    if (!activeSlideshow) return;
    try {
      const dataUrl = await new Promise<string>((resolveUrl, rejectUrl) => {
        const reader = new FileReader();
        reader.onload = () => resolveUrl(String(reader.result ?? ""));
        reader.onerror = () => rejectUrl(new Error("Could not read image file"));
        reader.readAsDataURL(file);
      });
      const asset = await studioApi.uploadAsset({
        filename: file.name,
        dataUrl,
        folder: target === "overlay" ? "overlays" : "uploads",
        productId: activeSlideshow.productId ?? null,
      });
      void studioApi.listAssets().then(setAssets);
      if (target === "overlay") {
        handleAddOverlayFromAsset(asset);
      } else {
        updateCurrentSlide({ imageAssetId: asset.id, imagePath: asset.filePath });
        toast.success(`Applied "${file.name}" to Slide ${slideIndex + 1}`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Image upload failed");
    }
  };

  const handleRewriteBlock = async (
    blockId: string,
    mode: "sharper" | "shorter" | "casual",
  ) => {
    if (!activeSlideshow) return;
    const block = activeSlideshow.slides[slideIndex]?.texts.find((t) => t.id === blockId);
    if (!block) return;
    try {
      const res = await studioApi.rewriteSlide(activeSlideshow.id, {
        slideIndex,
        text: block.text,
        mode,
        voiceProfile,
        provider: aiProvider,
      });
      if (res.text && res.text !== block.text) {
        updateTextBlock(blockId, { text: res.text });
        toast.success(`Rewrote slide copy (${formatShortcut("Mod+Z")} to undo)`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "AI rewrite failed");
    }
  };

  const handleGenerateSlideImage = async () => {
    if (!activeSlideshow) return;
    try {
      await studioApi.generateSlideImage(activeSlideshow.id, { slideIndex });
      toast.message(`Generating AI photo for Slide ${slideIndex + 1}...`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "AI photo generation failed");
    }
  };

  const handleGenerateHookVariants = async (blockId: string) => {
    if (!activeSlideshow) return [];
    const block = activeSlideshow.slides[slideIndex]?.texts.find((t) => t.id === blockId);
    try {
      const res = await studioApi.generateHookVariants(activeSlideshow.id, {
        slideIndex,
        currentText: block?.text,
        voiceProfile,
        provider: aiProvider,
      });
      if (res.variants.length === 0) toast.message("No hook variants returned");
      return res.variants;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Hook generation failed");
      return [];
    }
  };

  const handleRunDeckReview = async () => {
    if (!activeSlideshow) return;
    setReviewingDeck(true);
    try {
      const report = await studioApi.reviewDeck(activeSlideshow.id, aiProvider);
      setDeckReview(report);
      toast.success(`Vision QA finished: ${report.cohesionScore}/100`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Vision QA failed");
    } finally {
      setReviewingDeck(false);
    }
  };

  const handleAddPhotoSlide = (atIndex?: number) => {
    if (!activeSlideshow) return;
    const newSlide: Slide = {
      id: `sl_${crypto.randomUUID().slice(0, 6)}`,
      kind: "photo",
      backgroundColor: "#141418",
      fit: "cover",
      scrimOpacity: 0.14,
      overlays: [],
      texts: [
        {
          id: `tb_${crypto.randomUUID().slice(0, 6)}`,
          text: "write something real",
          x: 50,
          y: 46,
          width: 74,
          align: "center",
          fontFamily: "TikTok Display",
          color: "#ffffff",
          fontScale: 1.02,
          weight: 700,
          italic: false,
          style: "outline",
          lineHeight: 1.15,
        },
      ],
    };
    const nextIdx = atIndex ?? activeSlideshow.slides.length;
    patchActiveSlideshow((deck) => {
      const next = [...deck.slides];
      next.splice(nextIdx, 0, newSlide);
      return { slides: next };
    });
    setSlideIndex(nextIdx);
    setViewMode("canvas");
  };

  const handleMoveSlide = (from: number, to: number) => {
    patchActiveSlideshow((deck) => {
      const next = [...deck.slides];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return { slides: next };
    });
    setSlideIndex(to);
  };

  const handleDuplicateSlide = (idx: number) => {
    if (!activeSlideshow) return;
    const src = activeSlideshow.slides[idx];
    if (!src) return;
    const clone: Slide = {
      ...structuredClone(src),
      id: `sl_${crypto.randomUUID().slice(0, 6)}`,
      texts: src.texts.map((t) => ({ ...t, id: `tb_${crypto.randomUUID().slice(0, 6)}` })),
    };
    patchActiveSlideshow((deck) => {
      const next = [...deck.slides];
      next.splice(idx + 1, 0, clone);
      return { slides: next };
    });
    setSlideIndex(idx + 1);
  };

  const handleDeleteSlide = (idx: number) => {
    if (!activeSlideshow || activeSlideshow.slides.length <= 1) return;
    patchActiveSlideshow((deck) => ({
      slides: deck.slides.filter((_, i) => i !== idx),
    }));
    setSlideIndex(Math.max(0, idx - 1));
  };

  const handleInsertGraphicAssetSlide = (asset: Asset) => {
    if (!activeSlideshow) return;
    const newSlide: Slide = {
      id: `sl_${crypto.randomUUID().slice(0, 6)}`,
      kind: "graphic",
      imageAssetId: asset.id,
      imagePath: asset.filePath,
      backgroundColor: "#141418",
      fit: "cover",
      scrimOpacity: 0,
      overlays: [],
      texts: [],
    };
    const nextIdx = slideIndex + 1;
    patchActiveSlideshow((deck) => {
      const next = [...deck.slides];
      next.splice(nextIdx, 0, newSlide);
      return { slides: next };
    });
    setSlideIndex(nextIdx);
    setViewMode("canvas");
    void studioApi.listAssets().then(setAssets);
    toast.success("Inserted viral graphic slide");
  };

  // Keep the latest handlers in a ref so the global key listener is registered once
  const shortcutStateRef = React.useRef({
    workspace,
    viewMode,
    selectedBlockId,
    selectedOverlayId,
    slideIndex,
    activeSlideshow,
    stepHistory,
    handleDuplicateSlide,
    handleDeleteTextBlock,
    handleDeleteOverlay,
  });
  shortcutStateRef.current = {
    workspace,
    viewMode,
    selectedBlockId,
    selectedOverlayId,
    slideIndex,
    activeSlideshow,
    stepHistory,
    handleDuplicateSlide,
    handleDeleteTextBlock,
    handleDeleteOverlay,
  };

  // Run native undo/redo inside text fields first; if React's controlled value left native undo empty,
  // seamlessly fall back to deck history so Cmd+Z never feels stuck!
  const runUndoOrRedo = React.useCallback((action: "undo" | "redo") => {
    const activeEl = document.activeElement as HTMLInputElement | HTMLTextAreaElement | null;
    if (isEditableElement(activeEl) && activeEl) {
      const beforeVal = "value" in activeEl ? activeEl.value : null;
      const executed = document.execCommand(action);
      const afterVal = "value" in activeEl ? activeEl.value : null;
      if (executed && beforeVal !== afterVal) return;
    }
    if (shortcutStateRef.current.workspace === "editor") {
      shortcutStateRef.current.stepHistory(action);
    }
  }, []);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (hasOpenDialog()) return;
      const st = shortcutStateRef.current;
      const target = e.target as Element | null;
      const typing = isEditableElement(target);
      const mod = isModKey(e);
      const key = e.key.toLowerCase();

      if (mod && key === "," && !isElectron) {
        e.preventDefault();
        setSettingsOpen(true);
        return;
      }
      if (mod && key === "n" && !isElectron) {
        e.preventDefault();
        setNewDeckOpen(true);
        return;
      }
      if (mod && !isElectron && (key === "1" || key === "2" || key === "3" || key === "4")) {
        e.preventDefault();
        const map = { "1": "editor", "2": "explore", "3": "library", "4": "calendar" } as const;
        setWorkspace(map[key]);
        return;
      }
      if (mod && key === "p" && !isElectron) {
        e.preventDefault();
        setWorkspace("editor");
        setViewMode((m) => (m === "tiktok" ? "canvas" : "tiktok"));
        return;
      }
      if (st.workspace !== "editor" || !st.activeSlideshow) return;

      // In Electron, undo/redo arrive through the native Edit menu (see onMenuAction below)
      if (mod && key === "z" && !isElectron) {
        e.preventDefault();
        runUndoOrRedo(e.shiftKey ? "redo" : "undo");
        return;
      }
      if (mod && key === "y" && !typing && !isElectron) {
        e.preventDefault();
        st.stepHistory("redo");
        return;
      }
      if (typing) return;

      // Single-owner accelerators: in Electron these arrive via the native menu
      if (!isElectron && mod && key === "d") {
        e.preventDefault();
        st.handleDuplicateSlide(st.slideIndex);
      } else if (!isElectron && mod && e.shiftKey && key === "e") {
        e.preventDefault();
        setExportHubOpen(true);
      } else if (!isElectron && mod && key === "e") {
        e.preventDefault();
        setExportVideoOpen(true);
      } else if (
        !mod &&
        (e.key === "Backspace" || e.key === "Delete") &&
        st.viewMode === "canvas"
      ) {
        if (
          target?.closest(
            "button, a, aside, [role='slider'], [role='listbox'], [role='option'], [role='menu'], [role='tab']",
          )
        ) {
          return;
        }
        if (st.selectedOverlayId) {
          e.preventDefault();
          st.handleDeleteOverlay(st.selectedOverlayId);
        } else if (st.selectedBlockId) {
          e.preventDefault();
          st.handleDeleteTextBlock(st.selectedBlockId);
        }
      } else if (!mod && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
        if (
          target?.closest(
            "[role='slider'], [role='radiogroup'], [role='tablist'], [role='listbox'], [role='menu'], input[type='range']",
          )
        ) {
          return;
        }
        if (e.key === "ArrowLeft") {
          setSlideIndex((i) => Math.max(0, i - 1));
        } else {
          setSlideIndex((i) => Math.min(st.activeSlideshow!.slides.length - 1, i + 1));
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [runUndoOrRedo]);

  // Electron macOS native menu shortcuts (Cmd+N, Cmd+,, Cmd+1..4, Cmd+D, Cmd+E, Shift+Cmd+E, Cmd+P, Cmd+Z)
  React.useEffect(() => {
    const cleanup = window.__viralizDesktop?.onMenuAction?.((action) => {
      if (action === "undo" || action === "redo") {
        runUndoOrRedo(action);
      } else if (action === "duplicate-slide") {
        const st = shortcutStateRef.current;
        if (st.workspace === "editor" && st.activeSlideshow && !hasOpenDialog()) {
          st.handleDuplicateSlide(st.slideIndex);
        }
      } else if (action === "open-settings") setSettingsOpen(true);
      else if (action === "open-export-hub") setExportHubOpen(true);
      else if (action === "new-deck") setNewDeckOpen(true);
      else if (action === "export-video") setExportVideoOpen(true);
      else if (action === "workspace-editor") setWorkspace("editor");
      else if (action === "workspace-explore") setWorkspace("explore");
      else if (action === "workspace-library") setWorkspace("library");
      else if (action === "workspace-calendar") setWorkspace("calendar");
      else if (action === "toggle-tiktok-phone") {
        setWorkspace("editor");
        setViewMode((m) => (m === "tiktok" ? "canvas" : "tiktok"));
      }
    });
    return () => cleanup?.();
  }, [runUndoOrRedo]);

  const handleAutoLayout = async () => {
    if (!activeSlideshow) return;
    const prevSlides = activeSlideshow.slides;
    const targetId = activeSlideshow.id;
    setOptimizing(true);
    try {
      // Mark the server's deck.updated echo as ours so it does not wipe this undo step
      lastLocalDeckPatchRef.current = { id: targetId, at: Date.now() };
      const res = await studioApi.optimizeLayout(targetId);
      const updated = res?.slideshow ?? (await studioApi.getSlideshow(targetId));
      const count = res?.adjustments?.length ?? 0;
      if (updated?.id) {
        if (count > 0) {
          pushHistory(targetId, { slides: prevSlides });
        }
        lastLocalDeckPatchRef.current = { id: targetId, at: Date.now() };
        const next = slideshowsRef.current.map((d) => (d.id === updated.id ? updated : d));
        slideshowsRef.current = next;
        setSlideshows(next);
      }
      toast.success(
        count > 0
          ? `Auto-Layout moved text on ${count} slide(s)`
          : "Text is already readable and inside the safe zones",
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Auto-Layout failed");
    } finally {
      setOptimizing(false);
    }
  };

  const lintIssueCount = lint?.issues.length ?? 0;

  const isMacElectron = isElectron && isMac;

  const activeRunningJob = jobs.find((j) => j.status === "running" || j.status === "queued");

  // Sync native window title & macOS edited dot
  React.useEffect(() => {
    const title =
      workspace === "editor"
        ? activeSlideshow?.title
          ? `${activeSlideshow.title} — Viraliz`
          : "Viraliz Studio"
        : workspace === "explore"
          ? "Explore — Viraliz"
          : workspace === "library"
            ? "Library — Viraliz"
            : "Calendar — Viraliz";
    document.title = title;
    void window.__viralizDesktop?.setDocumentState?.({ title, edited: saving });
  }, [workspace, activeSlideshow?.title, saving]);

  // Sync macOS Dock / Windows Taskbar progress bar with active background jobs
  React.useEffect(() => {
    if (!isElectron) return;
    if (!activeRunningJob) {
      void window.__viralizDesktop?.setProgress?.(-1);
      return;
    }
    const p =
      typeof activeRunningJob.progress === "number" && activeRunningJob.progress > 0
        ? Math.min(0.99, activeRunningJob.progress / 100)
        : 2; // indeterminate progress
    void window.__viralizDesktop?.setProgress?.(p);
  }, [activeRunningJob?.id, activeRunningJob?.progress, activeRunningJob?.status]);

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-background text-foreground">
      <Toaster theme={theme} position="bottom-right" richColors />

      {/* ---- TOP CHROME BAR (Apple + Linear Tactile Minimalism) ---- */}
      <header
        className={cn(
          "surface-chrome electron-drag flex h-12 shrink-0 items-center justify-between gap-3 border-b border-border px-3.5",
          isMacElectron && !windowFullScreen && "pl-[84px]",
        )}
      >
        <div className="flex min-w-0 items-center gap-3">
          <AppMenu
            themePreference={themePreference}
            onChangeTheme={setThemePreference}
            onOpenSettings={() => setSettingsOpen(true)}
            onOpenOnboarding={() => setOnboardingOpen(true)}
          />

          {/* Primary Workspace Switcher (@ui-sdk/react) */}
          <SegmentedControl
            value={workspace}
            onValueChange={(v) => {
              if (v === "editor" || v === "explore" || v === "library" || v === "calendar") {
                setWorkspace(v);
              }
            }}
            className="uisdk-segmented"
          >
            <SegmentedControlIndicator className="uisdk-segmented-indicator" />
            <SegmentedControlItem value="editor" className="uisdk-segmented-item">
              <Icon icon={Edit02Icon} className="size-3.5" />
              Editor
            </SegmentedControlItem>
            <SegmentedControlItem value="explore" className="uisdk-segmented-item">
              <Icon icon={Compass01Icon} className="size-3.5" />
              Explore
            </SegmentedControlItem>
            <SegmentedControlItem value="library" className="uisdk-segmented-item">
              <Icon icon={DashboardSquare01Icon} className="size-3.5" />
              Library
            </SegmentedControlItem>
            <SegmentedControlItem value="calendar" className="uisdk-segmented-item">
              <Icon icon={Calendar03Icon} className="size-3.5" />
              Calendar
            </SegmentedControlItem>
          </SegmentedControl>

          {workspace === "editor" && (
            <>
              <span className="h-5 w-px shrink-0 bg-border" aria-hidden />
              <DeckSwitcher
                slideshows={slideshows}
                activeSlideshow={activeSlideshow}
                renderBust={renderBust}
                onSelect={(id) => {
                  setActiveId(id);
                  setSlideIndex(0);
                  setViewMode((m) => (m === "video" ? "canvas" : m));
                }}
                onRename={(title) => patchActiveSlideshow(() => ({ title }))}
                onDelete={async (id) => {
                  await studioApi.deleteSlideshow(id);
                  historyRef.current.delete(id);
                  toast.success("Deck deleted");
                  await loadWorkspace();
                }}
                onNew={() => setNewDeckOpen(true)}
              />
              {activeSlideshow && (
                <span
                  className={cn(
                    "text-xs text-muted-foreground transition-opacity duration-300",
                    saving || justSaved ? "opacity-100" : "opacity-0",
                  )}
                  aria-live="polite"
                >
                  {saving ? "Saving…" : "Saved"}
                </span>
              )}
            </>
          )}
        </div>

        <div className="electron-no-drag flex items-center gap-2.5">
          {/* Non-modal update ready banner */}
          {readyUpdate && (
            <div className="flex items-center gap-1.5 rounded-lg border border-sky-500/30 bg-sky-500/12 px-2 py-1 text-xs text-sky-700 dark:text-sky-300">
              <Icon icon={Download04Icon} className="size-3.5 shrink-0" />
              <span className="font-medium tabular-nums">v{readyUpdate.version} ready</span>
              <button
                type="button"
                onClick={() => void window.__viralizDesktop?.installUpdate?.()}
                className="rounded bg-sky-600 px-1.5 py-0.5 text-[11px] font-medium text-white hover:bg-sky-500"
              >
                Restart
              </button>
              <button
                type="button"
                aria-label="Dismiss update"
                onClick={() => {
                  void window.__viralizDesktop?.dismissUpdate?.(readyUpdate.version);
                  setReadyUpdate(null);
                }}
                className="rounded p-0.5 text-sky-700/70 hover:bg-sky-500/15 hover:text-sky-700 dark:text-sky-300/70 dark:hover:text-sky-200"
              >
                <Icon icon={Cancel01Icon} className="size-3" />
              </button>
            </div>
          )}

          {/* Active background job indicator */}
          {activeRunningJob && (
            <Badge variant="warning" className="gap-1.5 tabular-nums">
              <Icon icon={Loading03Icon} className="size-3.5 animate-spin-snappy" />
              {activeRunningJob.label} ({activeRunningJob.progress}%)
            </Badge>
          )}

          {/* Anti-Slop lint: only speaks up when there is something to fix */}
          {workspace === "editor" && lint && lintIssueCount > 0 && (
            <button
              type="button"
              onClick={() => {
                setInspectorTab("deck");
                requestAnimationFrame(() =>
                  document.getElementById("lint-report")?.scrollIntoView({ behavior: "smooth" }),
                );
              }}
              title="Open copy suggestions"
              className="rounded-md"
            >
              <Badge variant={lint.passed ? "warning" : "destructive"} className="gap-1.5 tabular-nums">
                <Icon icon={Alert02Icon} className="size-3.5" />
                {lintIssueCount} {lintIssueCount === 1 ? "suggestion" : "suggestions"}
              </Badge>
            </button>
          )}

          {/* Live sync status with MCP agents / CLI */}
          <span
            className="flex items-center gap-1.5 text-xs text-muted-foreground"
            title={
              sseConnected
                ? "Live sync on: decks made by Claude Code, Codex or the CLI show up here instantly"
                : "Live sync offline: reconnecting to the local Viraliz daemon"
            }
          >
            <span
              className={cn(
                "size-2 rounded-full transition-shadow duration-150",
                sseConnected ? "bg-emerald-500" : "bg-zinc-400 dark:bg-zinc-600",
                syncPulse && "ring-4 ring-emerald-400/35",
              )}
            />
            {sseConnected ? "MCP" : "Offline"}
          </span>

          {workspace === "editor" && activeSlideshow && (
            <ExportMenu
              onOpenExportHub={() => setExportHubOpen(true)}
              onPolishDeck={async () => {
                try {
                  await studioApi.polishSlideshow(activeSlideshow.id);
                  toast.message("Polishing deck (Auto-Layout + JPEGs + Beat-Sync MP4 + Pack)...");
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : "Polish failed");
                }
              }}
              onExportVideo={() => setExportVideoOpen(true)}
              onExportImages={async () => {
                await studioApi.renderSlideshow(activeSlideshow.id, false);
                toast.message("Rendering 1080×1920 JPEGs...");
              }}
              onExportPublishPack={async () => {
                try {
                  const pack = await studioApi.exportPublishPack(activeSlideshow.id);
                  toast.success(`Publish pack ready: ${pack.packDir}`);
                  void window.__viralizDesktop?.revealInFinder?.(pack.packDir);
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : "Publish pack failed");
                }
              }}
            />
          )}
        </div>
      </header>

      {/* ---- WORKSPACE BODY ---- */}
      <main className="flex min-h-0 flex-1 overflow-hidden">
        {workspace === "explore" ? (
          <ExploreView
            blueprints={blueprints}
            products={products}
            hooks={hooks}
            aiProvider={aiProvider}
            onReload={loadWorkspace}
            onSwitchToEditor={() => setWorkspace("editor")}
          />
        ) : workspace === "library" ? (
          <LibraryView
            products={products}
            personas={personas}
            sounds={sounds}
            activeSlideshow={activeSlideshow}
            onAttachSoundToDeck={(snd) => {
              patchActiveSlideshow(() => ({
                music: {
                  id: snd.musicId,
                  title: snd.title,
                  author: snd.author,
                  durationSec: snd.durationSec,
                  pageUrl: snd.pageUrl,
                  playUrl: null,
                  localPath: snd.localPath,
                },
              }));
              toast.success(`Attached "${snd.title}" to active deck`);
            }}
            onReload={loadWorkspace}
          />
        ) : workspace === "calendar" ? (
          <CalendarView
            slideshows={slideshows}
            accounts={accounts}
            calendar={calendar}
            relayConfigured={relayConfigured}
            onOpenSettings={() => setSettingsOpen(true)}
            onReload={loadWorkspace}
          />
        ) : (
        <>
        <LeftSidebar
          activeSlideshow={activeSlideshow}
          slideIndex={slideIndex}
          renderBust={renderBust}
          onSelectSlide={(idx) => {
            setSlideIndex(idx);
            setViewMode((m) => (m === "video" ? "canvas" : m));
          }}
          onAddPhotoSlide={handleAddPhotoSlide}
          onMoveSlide={handleMoveSlide}
          onDuplicateSlide={handleDuplicateSlide}
          onDeleteSlide={handleDeleteSlide}
          onOpenNewDeck={() => setNewDeckOpen(true)}
          onOpenIosFolder={() => setIosFolderOpen(true)}
          onOpenEditorialCard={() => setEditorialOpen(true)}
        />

        {activeSlideshow ? (
          <>
            <CanvasStage
              slideshow={activeSlideshow}
              product={products.find((p) => p.id === activeSlideshow.productId) ?? null}
              slideIndex={slideIndex}
              selectedBlockId={selectedBlockId}
              selectedOverlayId={selectedOverlayId}
              showSafeZones={showSafeZones}
              viewMode={viewMode}
              renderBust={renderBust}
              onSelectSlide={setSlideIndex}
              onSelectBlock={setSelectedBlockId}
              onSelectOverlay={(id) => {
                setSelectedOverlayId(id);
                if (id) setInspectorTab("media");
              }}
              onMoveBlock={(blockId, x, y) => updateTextBlock(blockId, { x, y })}
              onUpdateBlockText={(blockId, text) => updateTextBlock(blockId, { text })}
              onMoveOverlay={(overlayId, x, y) => handleUpdateOverlay(overlayId, { x, y })}
              onDropImageFile={(file) => void handleUploadImageFile(file, "background")}
              onToggleSafeZones={() => setShowSafeZones((v) => !v)}
              onChangeViewMode={setViewMode}
              onEditSlide={(idx) => {
                setSlideIndex(idx);
                setViewMode("canvas");
                setInspectorTab("text");
              }}
              onEditCaption={() => {
                setInspectorTab("deck");
                requestAnimationFrame(() => {
                  const el = document.getElementById("deck-caption");
                  el?.scrollIntoView({ behavior: "smooth", block: "center" });
                  el?.focus();
                });
              }}
            />

            <RightInspector
              slideshow={activeSlideshow}
              slideIndex={slideIndex}
              selectedBlockId={selectedBlockId}
              selectedOverlayId={selectedOverlayId}
              fonts={fonts}
              assets={assets}
              sounds={sounds}
              lint={lint}
              deckReview={deckReview}
              reviewingDeck={reviewingDeck}
              voiceProfile={voiceProfile}
              jobs={jobs}
              tab={inspectorTab}
              onTabChange={setInspectorTab}
              autoLayoutBusy={optimizing}
              onAutoLayout={handleAutoLayout}
              onRunDeckReview={handleRunDeckReview}
              onSelectSlide={setSlideIndex}
              onChangeVoiceProfile={setVoiceProfile}
              onSelectBlock={setSelectedBlockId}
              onSelectOverlay={setSelectedOverlayId}
              onUpdateSlide={updateCurrentSlide}
              onUpdateBlock={updateTextBlock}
              onRewriteBlock={handleRewriteBlock}
              onGenerateHookVariants={handleGenerateHookVariants}
              onAddTextBlock={handleAddTextBlock}
              onDeleteTextBlock={handleDeleteTextBlock}
              onUpdateOverlay={handleUpdateOverlay}
              onAddOverlayAsset={handleAddOverlayFromAsset}
              onDeleteOverlay={handleDeleteOverlay}
              onUploadImageFile={handleUploadImageFile}
              onGenerateSlideImage={handleGenerateSlideImage}
              onUpdateDeckMeta={(patch) => patchActiveSlideshow(() => patch)}
              onApplyImageAsset={(asset) => {
                updateCurrentSlide({
                  imageAssetId: asset.id,
                  imagePath: asset.filePath,
                });
                void studioApi.listAssets().then(setAssets);
                toast.success("Applied photo to slide");
              }}
              onFillImages={async () => {
                await studioApi.fillImages(activeSlideshow.id, "pinterest");
                toast.message("Auto-filling slides from Pinterest + Vision AI...");
              }}
              onOpenIosFolder={() => setIosFolderOpen(true)}
              onOpenEditorialCard={() => setEditorialOpen(true)}
              onOpenCollage={() => setCollageOpen(true)}
            />
          </>
        ) : (
          <div className="stage-ambient flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
            <div className="surface-card flex max-w-md flex-col items-center gap-4 rounded-2xl p-8">
              <img
                src="/logo-mark.png"
                alt="Viraliz"
                draggable={false}
                className="size-14 rounded-2xl object-contain shadow-[0_8px_24px_rgba(0,0,0,0.65),0_0_0_1px_rgba(255,255,255,0.1)]"
              />
              <h2 className="text-lg font-semibold">Welcome to Viraliz Studio</h2>
              <p className="text-sm leading-relaxed text-muted-foreground">
                Make a deck here, or ask Claude Code or Codex to make one. It shows up here live.
              </p>
              <Button size="lg" onClick={() => setNewDeckOpen(true)}>
                <Icon icon={Add01Icon} />
                Create First Deck
              </Button>
            </div>
          </div>
        )}
        </>
        )}
      </main>

      {/* ---- MODALS ---- */}
      <NewDeckModal
        open={newDeckOpen}
        onOpenChange={setNewDeckOpen}
        products={products}
        personas={personas}
        hooks={hooks}
        aiProvider={aiProvider}
        onChangeAiProvider={(p) => {
          setAiProvider(p);
          void studioApi.updateSettings({ aiProvider: p }).catch(() => {});
        }}
        onCreateBlank={async (title, productId) => {
          const created = await studioApi.createSlideshow({
            title,
            productId: productId ?? null,
            slides: [
              {
                id: `sl_${crypto.randomUUID().slice(0, 6)}`,
                kind: "photo",
                backgroundColor: "#141418",
                fit: "cover",
                scrimOpacity: 0.14,
                overlays: [],
                texts: [
                  {
                    id: `tb_${crypto.randomUUID().slice(0, 6)}`,
                    text: title,
                    x: 50,
                    y: 45,
                    width: 74,
                    align: "center",
                    fontFamily: "TikTok Display",
                    color: "#ffffff",
                    fontScale: 1.05,
                    weight: 700,
                    italic: false,
                    style: "outline",
                    lineHeight: 1.15,
                  },
                ],
              },
            ],
          });
          await loadWorkspace(created.id);
          toast.success("Created blank deck");
        }}
        onGenerateAi={async (body) => {
          await studioApi.generateDraft(body);
          toast.message("Generating AI slideshow draft...");
        }}
        onGenerateMicroLoop={async (body) => {
          await studioApi.generateMicroLoop(body);
          toast.message("Generating viral micro-loop...");
        }}
        onGenerateBatch={async (body) => {
          await studioApi.generateBatch(body);
          toast.message(`Generating ${body.count} viral decks in background...`);
        }}
      />

      <SettingsModal
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        aiProvider={aiProvider}
        accounts={accounts}
        onChangeAiProvider={(p) => {
          setAiProvider(p);
          void studioApi.updateSettings({ aiProvider: p }).catch(() => {});
        }}
        onRelayChanged={setRelayConfigured}
        onAccountsChanged={async () => {
          const accs = await studioApi.listAccounts();
          setAccounts(accs);
        }}
      />

      <OnboardingModal
        open={onboardingOpen}
        onOpenChange={setOnboardingOpen}
        products={products}
        aiProvider={aiProvider}
        onChangeAiProvider={(p) => {
          setAiProvider(p);
          void studioApi.updateSettings({ aiProvider: p }).catch(() => {});
        }}
        onCompleted={async () => {
          setWorkspace("editor");
          await loadWorkspace();
        }}
      />

      {activeSlideshow && (
        <>
          <ExportHubModal
            open={exportHubOpen}
            onOpenChange={setExportHubOpen}
            slideshow={activeSlideshow}
            onExportVideo={() => setExportVideoOpen(true)}
            onExportPublishPack={async () => {
              try {
                const pack = await studioApi.exportPublishPack(activeSlideshow.id);
                toast.success(`Publish pack ready: ${pack.packDir}`);
                void window.__viralizDesktop?.revealInFinder?.(pack.packDir);
              } catch (err) {
                toast.error(err instanceof Error ? err.message : "Publish pack failed");
              }
            }}
          />

          <ExportVideoModal
            open={exportVideoOpen}
            onOpenChange={setExportVideoOpen}
            sounds={sounds}
            onExport={async (opts) => {
              await studioApi.exportVideo(activeSlideshow.id, opts);
              toast.message("Encoding MP4 in background...");
            }}
          />

          <IosFolderModal
            open={iosFolderOpen}
            onOpenChange={setIosFolderOpen}
            onGenerate={async (body) => {
              const res = await studioApi.generateIosFolder({
                ...body,
                productId: activeSlideshow.productId ?? undefined,
              });
              handleInsertGraphicAssetSlide(res.asset);
            }}
          />

          <EditorialCardModal
            open={editorialOpen}
            onOpenChange={setEditorialOpen}
            onGenerate={async (body) => {
              const res = await studioApi.generateEditorialCard({
                ...body,
                productId: activeSlideshow.productId ?? undefined,
              });
              handleInsertGraphicAssetSlide(res.asset);
            }}
          />

          <CollageModal
            open={collageOpen}
            onOpenChange={setCollageOpen}
            onGenerate={async (body) => {
              await studioApi.generateCollageSlide(activeSlideshow.id, {
                ...body,
                insertAt: slideIndex + 1,
                provider: aiProvider,
              });
              toast.message("Building flat-lay collage slide in background...");
            }}
          />
        </>
      )}
    </div>
  );
}
