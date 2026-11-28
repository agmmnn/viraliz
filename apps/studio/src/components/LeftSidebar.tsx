import {
  Add01Icon,
  Copy01Icon,
  Delete02Icon,
  DragDropVerticalIcon,
  FolderLibraryIcon,
  Image01Icon,
  NewsIcon,
} from "@hugeicons/core-free-icons";
import * as React from "react";
import { MenuItem, Popover } from "@/components/HeaderMenus";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Separator } from "@/components/ui/separator";
import { studioApi } from "@/lib/api";
import { formatShortcut } from "@/lib/platform";
import type { Slide, Slideshow } from "@/lib/types";
import { cn } from "@/lib/utils";

interface LeftSidebarProps {
  activeSlideshow: Slideshow | null;
  slideIndex: number;
  renderBust: number;
  onSelectSlide: (idx: number) => void;
  /** Adds a photo slide at `atIndex` (defaults to the end of the deck). */
  onAddPhotoSlide: (atIndex?: number) => void;
  onMoveSlide: (fromIdx: number, toIdx: number) => void;
  onDuplicateSlide: (idx: number) => void;
  onDeleteSlide: (idx: number) => void;
  onOpenNewDeck: () => void;
  onOpenIosFolder: () => void;
  onOpenEditorialCard: () => void;
}

/** Human name for what a slide is, e.g. "iOS Folder" instead of "graphic". */
export function slideFormatLabel(slide: Slide): string {
  if (slide.kind === "graphic") {
    const path = slide.imagePath ?? "";
    if (path.includes("ios-folder")) return "iOS Folder";
    if (path.includes("editorial-card")) return "Editorial card";
    return "Graphic";
  }
  if (slide.kind === "text-card") return "Text card";
  if (slide.kind === "collage") return "Collage";
  return "Photo";
}

/** Thin "+" target between two slides that inserts a photo slide there. */
function InsertGap({ onInsert }: { onInsert: () => void }) {
  return (
    <div className="group/gap relative h-2 shrink-0">
      <button
        type="button"
        onClick={onInsert}
        aria-label="Insert photo slide here"
        title="Insert photo slide here"
        className="absolute inset-x-2 top-1/2 flex h-5 -translate-y-1/2 items-center opacity-0 transition-opacity duration-150 focus-visible:opacity-100 group-hover/gap:opacity-100"
      >
        <span className="h-px flex-1 bg-sky-400/70" />
        <span className="flex size-5 items-center justify-center rounded-full bg-sky-500 text-white shadow-sm">
          <Icon icon={Add01Icon} className="size-3" />
        </span>
        <span className="h-px flex-1 bg-sky-400/70" />
      </button>
    </div>
  );
}

export const LeftSidebar = React.memo(function LeftSidebar({
  activeSlideshow,
  slideIndex,
  renderBust,
  onSelectSlide,
  onAddPhotoSlide,
  onMoveSlide,
  onDuplicateSlide,
  onDeleteSlide,
  onOpenNewDeck,
  onOpenIosFolder,
  onOpenEditorialCard,
}: LeftSidebarProps) {
  const [addOpen, setAddOpen] = React.useState(false);
  const closeAdd = React.useCallback(() => setAddOpen(false), []);
  const [dragFrom, setDragFrom] = React.useState<number | null>(null);
  // Index the dragged slide would land before (0..length)
  const [dropBefore, setDropBefore] = React.useState<number | null>(null);

  const endDrag = () => {
    setDragFrom(null);
    setDropBefore(null);
  };

  const commitDrop = () => {
    if (dragFrom === null || dropBefore === null) return endDrag();
    // Removing the dragged slide shifts later indices down by one
    const to = dropBefore > dragFrom ? dropBefore - 1 : dropBefore;
    if (to !== dragFrom) onMoveSlide(dragFrom, to);
    endDrag();
  };

  const listRef = React.useRef<HTMLDivElement>(null);

  const handleOptionKeyDown = (e: React.KeyboardEvent<HTMLDivElement>, idx: number) => {
    if (!activeSlideshow) return;
    const count = activeSlideshow.slides.length;
    let nextIdx: number | null = null;
    if (e.key === "ArrowDown") nextIdx = Math.min(count - 1, idx + 1);
    else if (e.key === "ArrowUp") nextIdx = Math.max(0, idx - 1);
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = count - 1;
    if (nextIdx === null) return;
    e.preventDefault();
    e.stopPropagation();
    onSelectSlide(nextIdx);
    requestAnimationFrame(() => {
      const options = listRef.current?.querySelectorAll<HTMLElement>('[role="option"]');
      options?.[nextIdx]?.focus();
    });
  };

  return (
    <aside className="surface-panel flex h-full w-[280px] shrink-0 flex-col border-r border-border">
      <div className="flex h-10 shrink-0 items-center justify-between px-3.5">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          Slides
        </span>
        {activeSlideshow && (
          <span className="text-xs text-muted-foreground tabular-nums">
            {activeSlideshow.slides.length}
          </span>
        )}
      </div>

      <Separator />

      <div className="flex flex-1 flex-col gap-2.5 overflow-hidden p-2.5">
        {activeSlideshow ? (
          <>
            <div
              ref={listRef}
              role="listbox"
              aria-label="Slides"
              className="flex flex-1 flex-col overflow-y-auto overscroll-contain pr-0.5"
            >
              {activeSlideshow.slides.map((slide, idx) => {
                const isActive = idx === slideIndex;
                const liveImg = slide.imageAssetId
                  ? studioApi.assetFileUrl(slide.imageAssetId)
                  : slide.imagePath
                    ? studioApi.localFileUrl(slide.imagePath)
                    : null;
                const renderedThumb = activeSlideshow.renderedFiles[idx];
                const thumbSrc =
                  liveImg ??
                  (renderedThumb ? studioApi.localFileUrl(renderedThumb, renderBust) : null);
                const format = slideFormatLabel(slide);
                const headline = slide.texts[0]?.text.trim() || format;
                const extraTexts = slide.texts.length > 1 ? ` · ${slide.texts.length} texts` : "";
                const showDropLine =
                  dragFrom !== null &&
                  dropBefore === idx &&
                  dropBefore !== dragFrom &&
                  dropBefore !== dragFrom + 1;

                return (
                  <React.Fragment key={slide.id}>
                    {idx > 0 && dragFrom === null && (
                      <InsertGap onInsert={() => onAddPhotoSlide(idx)} />
                    )}
                    {showDropLine && <div className="mx-2 my-0.5 h-0.5 rounded-full bg-sky-500" />}
                    <div
                      role="option"
                      aria-selected={isActive}
                      tabIndex={isActive ? 0 : -1}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.effectAllowed = "move";
                        setDragFrom(idx);
                      }}
                      onDragOver={(e) => {
                        if (dragFrom === null) return;
                        e.preventDefault();
                        const rect = e.currentTarget.getBoundingClientRect();
                        const after = e.clientY > rect.top + rect.height / 2;
                        setDropBefore(after ? idx + 1 : idx);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        commitDrop();
                      }}
                      onDragEnd={endDrag}
                      onClick={() => onSelectSlide(idx)}
                      onKeyDown={(e) => handleOptionKeyDown(e, idx)}
                      className={cn(
                        "tactile-press group relative flex items-center gap-2.5 rounded-lg p-1.5",
                        isActive
                          ? "bg-[var(--tint-active)] ring-[1.5px] ring-[var(--ring-active-slide)]"
                          : "hover:bg-[var(--tint-subtle)]",
                        dragFrom === idx && "opacity-40",
                      )}
                    >
                      <div className="relative h-[80px] w-[45px] shrink-0 overflow-hidden rounded-md bg-muted shadow-[0_0_0_1px_var(--border)]">
                        {thumbSrc ? (
                          <img
                            src={thumbSrc}
                            alt=""
                            loading="lazy"
                            decoding="async"
                            draggable={false}
                            className="size-full object-cover"
                          />
                        ) : (
                          <div
                            className="size-full"
                            style={{
                              background: slide.backgroundGradient ?? slide.backgroundColor,
                            }}
                          />
                        )}
                        <span className="absolute left-1 top-1 rounded bg-black/80 px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none text-white tabular-nums">
                          {idx + 1}
                        </span>
                      </div>

                      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="line-clamp-2 text-[13px] font-medium leading-snug text-foreground">
                          {headline}
                        </span>
                        <span className="text-xs tabular-nums text-muted-foreground">
                          {format}
                          {extraTexts}
                        </span>
                      </div>

                      <div className="flex flex-col items-center gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
                        <span
                          className="flex size-6 cursor-grab items-center justify-center text-muted-foreground active:cursor-grabbing"
                          title="Drag to reorder"
                        >
                          <Icon icon={DragDropVerticalIcon} className="size-3.5" />
                        </span>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          className="size-6"
                          aria-label="Duplicate slide"
                          title={`Duplicate (${formatShortcut("Mod+D")})`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onDuplicateSlide(idx);
                          }}
                        >
                          <Icon icon={Copy01Icon} className="size-3.5" />
                        </Button>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          className="size-6 hover:text-red-500"
                          aria-label="Delete slide"
                          title="Delete slide"
                          disabled={activeSlideshow.slides.length <= 1}
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteSlide(idx);
                          }}
                        >
                          <Icon icon={Delete02Icon} className="size-3.5" />
                        </Button>
                      </div>
                    </div>
                  </React.Fragment>
                );
              })}
              {/* Drop target after the last slide */}
              {dragFrom !== null && (
                <div
                  className="min-h-10 flex-1"
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDropBefore(activeSlideshow.slides.length);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    commitDrop();
                  }}
                >
                  {dropBefore === activeSlideshow.slides.length &&
                    dragFrom !== activeSlideshow.slides.length - 1 && (
                      <div className="mx-2 my-0.5 h-0.5 rounded-full bg-sky-500" />
                    )}
                </div>
              )}
            </div>

            <Popover
              open={addOpen}
              onClose={closeAdd}
              side="top"
              className="w-full"
              trigger={
                <Button
                  variant="secondary"
                  className="w-full"
                  onClick={() => setAddOpen((o) => !o)}
                  aria-haspopup="menu"
                  aria-expanded={addOpen}
                >
                  <Icon icon={Add01Icon} />
                  Add slide
                </Button>
              }
            >
              <MenuItem
                icon={Image01Icon}
                label="Photo slide"
                hint="Your photo with a TikTok text overlay"
                onSelect={() => {
                  closeAdd();
                  onAddPhotoSlide();
                }}
              />
              <MenuItem
                icon={FolderLibraryIcon}
                label="iOS Folder"
                hint="Home screen folder with your app marked fav"
                onSelect={() => {
                  closeAdd();
                  onOpenIosFolder();
                }}
              />
              <MenuItem
                icon={NewsIcon}
                label="Editorial card"
                hint="Magazine card with your screenshot"
                onSelect={() => {
                  closeAdd();
                  onOpenEditorialCard();
                }}
              />
            </Popover>
          </>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
            <p className="text-sm text-muted-foreground">No deck open yet</p>
            <Button size="sm" onClick={onOpenNewDeck}>
              <Icon icon={Add01Icon} />
              Create a deck
            </Button>
          </div>
        )}
      </div>
    </aside>
  );
});
