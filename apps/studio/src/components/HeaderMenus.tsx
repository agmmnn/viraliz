import {
  Add01Icon,
  ArrowDown01Icon,
  ComputerIcon,
  Delete02Icon,
  Film01Icon,
  Image02Icon,
  Moon02Icon,
  PackageIcon,
  Search01Icon,
  Settings02Icon,
  SmartPhone01Icon,
  SparklesIcon,
  Sun02Icon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Input } from "@/components/ui/input";
import { studioApi } from "@/lib/api";
import { formatShortcut, isEditableElement, MOD_KEY } from "@/lib/platform";
import type { Slideshow } from "@/lib/types";
import { cn } from "@/lib/utils";

export { MOD_KEY };
export type ThemePreference = "system" | "light" | "dark";

/** Minimal anchored popover: closes on outside click and Escape, restores trigger focus, supports menu arrow keys. */
export function Popover({
  open,
  onClose,
  trigger,
  align = "start",
  side = "bottom",
  className,
  children,
}: {
  open: boolean;
  onClose: () => void;
  trigger: React.ReactNode;
  align?: "start" | "end";
  side?: "top" | "bottom";
  className?: string;
  children: React.ReactNode;
}) {
  const rootRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
        const triggerBtn = rootRef.current?.querySelector<HTMLElement>(":scope > button");
        requestAnimationFrame(() => triggerBtn?.focus());
        return;
      }
      if (
        (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Home" || e.key === "End") &&
        !isEditableElement(e.target)
      ) {
        const items = Array.from(
          rootRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? [],
        );
        if (items.length === 0) return;
        e.preventDefault();
        const currentIdx = items.indexOf(document.activeElement as HTMLElement);
        let nextIdx = 0;
        if (e.key === "ArrowDown") nextIdx = currentIdx < 0 ? 0 : (currentIdx + 1) % items.length;
        else if (e.key === "ArrowUp")
          nextIdx = currentIdx <= 0 ? items.length - 1 : currentIdx - 1;
        else if (e.key === "End") nextIdx = items.length - 1;
        items[nextIdx]?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open, onClose]);

  return (
    <div ref={rootRef} className="electron-no-drag relative">
      {trigger}
      {open && (
        <div
          role="menu"
          className={cn(
            "surface-popover emil-popover absolute z-50 flex flex-col rounded-xl p-1.5",
            side === "top"
              ? align === "end"
                ? "bottom-[calc(100%+6px)] right-0 origin-bottom-right"
                : "bottom-[calc(100%+6px)] left-0 origin-bottom-left"
              : align === "end"
                ? "top-[calc(100%+6px)] right-0 origin-top-right"
                : "top-[calc(100%+6px)] left-0 origin-top-left",
            className,
          )}
        >
          {children}
        </div>
      )}
    </div>
  );
}

export function MenuItem({
  icon,
  label,
  hint,
  shortcut,
  onSelect,
}: {
  icon: Parameters<typeof Icon>[0]["icon"];
  label: string;
  hint?: string;
  shortcut?: string;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onSelect}
      className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-1.5 text-left hover:bg-[var(--tint-hover)] focus-visible:bg-[var(--tint-hover)]"
    >
      <Icon icon={icon} className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-[13px] font-medium">{label}</span>
        {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
      </span>
      {shortcut && (
        <kbd className="mt-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">
          {shortcut}
        </kbd>
      )}
    </button>
  );
}

function deckCover(deck: Slideshow, renderBust: number): string | null {
  const first = deck.slides[0];
  if (first?.imageAssetId) return studioApi.assetFileUrl(first.imageAssetId);
  if (first?.imagePath) return studioApi.localFileUrl(first.imagePath);
  if (deck.renderedFiles[0]) return studioApi.localFileUrl(deck.renderedFiles[0], renderBust);
  return null;
}

/** Header deck title: shows which deck is open, switches decks, renames and deletes them. */
export function DeckSwitcher({
  slideshows,
  activeSlideshow,
  renderBust,
  onSelect,
  onRename,
  onDelete,
  onNew,
}: {
  slideshows: Slideshow[];
  activeSlideshow: Slideshow | null;
  renderBust: number;
  onSelect: (id: string) => void;
  onRename: (title: string) => void;
  onDelete: (id: string) => void;
  onNew: () => void;
}) {
  const [open, setOpen] = React.useState(false);
  const [search, setSearch] = React.useState("");
  const [confirmDeleteId, setConfirmDeleteId] = React.useState<string | null>(null);
  const [draftTitle, setDraftTitle] = React.useState(activeSlideshow?.title ?? "");

  React.useEffect(() => {
    if (open) {
      setDraftTitle(activeSlideshow?.title ?? "");
      setSearch("");
      setConfirmDeleteId(null);
    }
  }, [open, activeSlideshow?.id]);

  const close = React.useCallback(() => setOpen(false), []);

  const commitTitle = () => {
    const next = draftTitle.trim();
    if (activeSlideshow && next && next !== activeSlideshow.title) onRename(next);
  };

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return slideshows;
    return slideshows.filter(
      (s) => s.title.toLowerCase().includes(q) || s.caption.toLowerCase().includes(q),
    );
  }, [slideshows, search]);

  return (
    <div className="flex items-center gap-1">
      <Popover
        open={open}
        onClose={() => {
          commitTitle();
          close();
        }}
        className="w-[340px]"
        trigger={
          <button
            type="button"
            onClick={() => {
              if (open) commitTitle();
              setOpen((o) => !o);
            }}
            title="Switch, rename or delete decks"
            className="flex h-8 max-w-[260px] items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium hover:bg-[var(--tint-hover)]"
          >
            <span className="truncate">{activeSlideshow?.title || "No deck open"}</span>
            <Icon icon={ArrowDown01Icon} className="size-3.5 shrink-0 text-muted-foreground" />
          </button>
        }
      >
        {activeSlideshow && (
          <form
            className="flex flex-col gap-1.5 p-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              commitTitle();
              close();
            }}
          >
            <label
              htmlFor="deck-title-input"
              className="text-xs font-medium text-muted-foreground"
            >
              Deck name
            </label>
            <Input
              id="deck-title-input"
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
              onBlur={commitTitle}
              autoFocus
            />
          </form>
        )}

        <div className="relative mx-1.5 mt-1.5">
          <Icon
            icon={Search01Icon}
            className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={`Search ${slideshows.length} decks`}
            spellCheck={false}
            autoCorrect="off"
            autoCapitalize="off"
            className="pl-8"
          />
        </div>

        <div className="mt-1.5 flex max-h-[360px] flex-col gap-0.5 overflow-y-auto overscroll-contain">
          {filtered.map((deck) => {
            const isActive = deck.id === activeSlideshow?.id;
            const cover = deckCover(deck, renderBust);
            const confirming = confirmDeleteId === deck.id;
            return (
              <div
                key={deck.id}
                className={cn(
                  "group flex items-center gap-2.5 rounded-lg p-1.5",
                  isActive ? "bg-[var(--tint-active)]" : "hover:bg-[var(--tint-hover)]",
                )}
              >
                <button
                  type="button"
                  onClick={() => {
                    commitTitle();
                    onSelect(deck.id);
                    close();
                  }}
                  className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                >
                  <div className="h-11 w-[26px] shrink-0 overflow-hidden rounded-md bg-muted shadow-[0_0_0_1px_var(--border)]">
                    {cover ? (
                      <img
                        src={cover}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        draggable={false}
                        className="size-full object-cover"
                      />
                    ) : (
                      <div className="flex size-full items-center justify-center text-muted-foreground">
                        <Icon icon={SparklesIcon} className="size-3.5" />
                      </div>
                    )}
                  </div>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-[13px] font-medium">
                      {deck.title || "Untitled deck"}
                    </span>
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {deck.slides.length} slides{deck.videoPath ? " · MP4" : ""}
                    </span>
                  </span>
                  {isActive && <Icon icon={Tick02Icon} className="size-4 shrink-0" />}
                </button>
                {confirming ? (
                  <Button
                    size="sm"
                    variant="destructive"
                    className="h-7 px-2.5 text-xs"
                    onClick={() => {
                      setConfirmDeleteId(null);
                      onDelete(deck.id);
                    }}
                  >
                    Delete?
                  </Button>
                ) : (
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={`Delete ${deck.title || "deck"}`}
                    className="size-7 opacity-0 transition-opacity hover:text-red-500 focus-visible:opacity-100 group-hover:opacity-100"
                    onClick={() => setConfirmDeleteId(deck.id)}
                  >
                    <Icon icon={Delete02Icon} className="size-3.5" />
                  </Button>
                )}
              </div>
            );
          })}
          {filtered.length === 0 && (
            <p className="px-2.5 py-4 text-center text-xs text-muted-foreground">
              No decks match "{search}"
            </p>
          )}
        </div>

        <div className="mt-1.5 border-t border-border pt-1.5">
          <MenuItem
            icon={Add01Icon}
            label="New deck…"
            shortcut={formatShortcut("Mod+N")}
            onSelect={() => {
              commitTitle();
              close();
              onNew();
            }}
          />
        </div>
      </Popover>

      <Button
        size="icon-sm"
        variant="ghost"
        className="size-7"
        aria-label="New deck"
        title={`New deck (${formatShortcut("Mod+N")})`}
        onClick={onNew}
      >
        <Icon icon={Add01Icon} className="size-4" />
      </Button>
    </div>
  );
}

/** One primary Export button that covers every output format. */
export function ExportMenu({
  onExportVideo,
  onExportImages,
  onExportPublishPack,
  onOpenExportHub,
  onPolishDeck,
}: {
  onExportVideo: () => void;
  onExportImages: () => void;
  onExportPublishPack: () => void;
  onOpenExportHub: () => void;
  onPolishDeck: () => void;
}) {
  const [open, setOpen] = React.useState(false);
  const close = React.useCallback(() => setOpen(false), []);
  const pick = (fn: () => void) => () => {
    close();
    fn();
  };

  return (
    <Popover
      open={open}
      onClose={close}
      align="end"
      className="w-[310px]"
      trigger={
        <Button size="sm" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open}>
          Export
          <Icon icon={ArrowDown01Icon} className="size-3.5" />
        </Button>
      }
    >
      <MenuItem
        icon={SmartPhone01Icon}
        label="Send to Phone (Wi-Fi QR)…"
        hint="Instant camera-roll transfer over local Wi-Fi"
        shortcut={formatShortcut("Mod+Shift+E")}
        onSelect={pick(onOpenExportHub)}
      />
      <MenuItem
        icon={SparklesIcon}
        label="1-Click Polish & Bundle"
        hint="Auto-Layout + 1080×1920 JPEGs + Beat-Sync MP4 + Pack"
        onSelect={pick(onPolishDeck)}
      />
      <div className="my-1 border-t border-border" />
      <MenuItem
        icon={Film01Icon}
        label="MP4 video…"
        hint="Beat-synced, with sound"
        shortcut={formatShortcut("Mod+E")}
        onSelect={pick(onExportVideo)}
      />
      <MenuItem
        icon={Image02Icon}
        label="Images"
        hint="1080×1920 JPEGs for Photo Mode"
        onSelect={pick(onExportImages)}
      />
      <MenuItem
        icon={PackageIcon}
        label="Publish pack"
        hint="Images, caption and Android handoff script"
        onSelect={pick(onExportPublishPack)}
      />
    </Popover>
  );
}

const SHORTCUTS: Array<[string, string]> = [
  [formatShortcut("Mod+Z"), "Undo"],
  [formatShortcut("Mod+Shift+Z"), "Redo"],
  ["2× click", "Edit text directly on canvas"],
  [formatShortcut("Mod+D"), "Duplicate slide"],
  ["⌫", "Delete selected text"],
  ["← →", "Previous / next slide"],
  ["Space", "Play / pause phone preview"],
  [formatShortcut("Mod+P"), "Toggle phone preview"],
  [formatShortcut("Mod+Shift+E"), "Send to Phone (Wi-Fi QR)"],
  [formatShortcut("Mod+E"), "Export MP4"],
  [formatShortcut("Mod+N"), "New deck"],
  [formatShortcut("Mod+1–4"), "Switch workspace"],
  [formatShortcut("Mod+,"), "Settings"],
];

/** App menu behind the logo: theme, settings, and keyboard shortcuts. */
export function AppMenu({
  themePreference,
  onChangeTheme,
  onOpenSettings,
  onOpenOnboarding,
}: {
  themePreference: ThemePreference;
  onChangeTheme: (t: ThemePreference) => void;
  onOpenSettings: () => void;
  onOpenOnboarding: () => void;
}) {
  const [open, setOpen] = React.useState(false);
  const close = React.useCallback(() => setOpen(false), []);
  const themes: Array<{ id: ThemePreference; label: string; icon: typeof Sun02Icon }> = [
    { id: "system", label: "System", icon: ComputerIcon },
    { id: "light", label: "Light", icon: Sun02Icon },
    { id: "dark", label: "Dark", icon: Moon02Icon },
  ];

  return (
    <Popover
      open={open}
      onClose={close}
      className="w-[290px]"
      trigger={
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          title="Viraliz menu"
          className="flex items-center gap-2 rounded-lg pr-1.5 hover:opacity-85"
        >
          <img
            src="/logo-mark.png"
            alt=""
            draggable={false}
            className="size-7 rounded-lg object-contain shadow-[0_2px_10px_rgba(0,0,0,0.6),0_0_0_1px_rgba(255,255,255,0.08)]"
          />
          <span className="text-[14px] font-semibold tracking-tight">Viraliz</span>
        </button>
      }
    >
      <div className="flex flex-col gap-2 p-1.5">
        <span className="text-xs font-medium text-muted-foreground">Appearance</span>
        <div className="grid grid-cols-3 gap-1 rounded-lg bg-[var(--tint-subtle)] p-1">
          {themes.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => onChangeTheme(t.id)}
              aria-pressed={themePreference === t.id}
              className={cn(
                "flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-medium",
                themePreference === t.id
                  ? "surface-card text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon icon={t.icon} className="size-3.5" />
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-1 border-t border-border pt-1">
        <MenuItem
          icon={SparklesIcon}
          label="Quick Setup Wizard…"
          hint="3-step onboarding: product, style & first deck"
          onSelect={() => {
            close();
            onOpenOnboarding();
          }}
        />
        <MenuItem
          icon={Settings02Icon}
          label="Settings…"
          hint="AI providers, TikTok auth, MCP config"
          shortcut={formatShortcut("Mod+,")}
          onSelect={() => {
            close();
            onOpenSettings();
          }}
        />
      </div>

      <div className="mt-1 flex flex-col gap-1.5 border-t border-border p-1.5 pt-2.5">
        <span className="text-xs font-medium text-muted-foreground">Keyboard shortcuts</span>
        {SHORTCUTS.map(([keys, label]) => (
          <div key={label} className="flex items-center justify-between text-xs">
            <span>{label}</span>
            <kbd className="rounded bg-[var(--tint-subtle)] px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">
              {keys}
            </kbd>
          </div>
        ))}
      </div>
    </Popover>
  );
}
