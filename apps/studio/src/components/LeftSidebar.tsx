import {
  Add01Icon,
  ArrowDown02Icon,
  ArrowUp02Icon,
  Copy01Icon,
  Delete02Icon,
  FolderLibraryIcon,
  Image01Icon,
  NewsIcon,
  Search01Icon,
  SparklesIcon,
} from "@hugeicons/core-free-icons";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";
import * as React from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { studioApi } from "@/lib/api";
import type { Slideshow } from "@/lib/types";
import { cn } from "@/lib/utils";

interface LeftSidebarProps {
  slideshows: Slideshow[];
  activeSlideshow: Slideshow | null;
  slideIndex: number;
  renderBust: number;
  onSelectSlideshow: (id: string) => void;
  onSelectSlide: (idx: number) => void;
  onDeleteSlideshow: (id: string) => void;
  onAddPhotoSlide: () => void;
  onMoveSlide: (fromIdx: number, toIdx: number) => void;
  onDuplicateSlide: (idx: number) => void;
  onDeleteSlide: (idx: number) => void;
  onOpenNewDeck: () => void;
  onOpenIosFolder: () => void;
  onOpenEditorialCard: () => void;
}

export const LeftSidebar = React.memo(function LeftSidebar({
  slideshows,
  activeSlideshow,
  slideIndex,
  renderBust,
  onSelectSlideshow,
  onSelectSlide,
  onDeleteSlideshow,
  onAddPhotoSlide,
  onMoveSlide,
  onDuplicateSlide,
  onDeleteSlide,
  onOpenNewDeck,
  onOpenIosFolder,
  onOpenEditorialCard,
}: LeftSidebarProps) {
  const [pane, setPane] = React.useState<"slides" | "decks">("slides");
  const [search, setSearch] = React.useState("");

  const filteredDecks = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return slideshows;
    return slideshows.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.caption.toLowerCase().includes(q) ||
        s.id.toLowerCase().includes(q),
    );
  }, [slideshows, search]);

  return (
    <aside className="surface-panel flex h-full w-[296px] shrink-0 flex-col border-r border-border">
      {/* @ui-sdk/react SegmentedControl */}
      <div className="flex items-center justify-between gap-2 p-3.5">
        <SegmentedControl
          value={pane}
          onValueChange={(v) => {
            if (v === "slides" || v === "decks") setPane(v);
          }}
          className="uisdk-segmented flex-1"
        >
          <SegmentedControlIndicator className="uisdk-segmented-indicator" />
          <SegmentedControlItem value="slides" className="uisdk-segmented-item flex-1">
            Slides
            {activeSlideshow && (
              <span className="text-xs text-muted-foreground tabular-nums">
                {activeSlideshow.slides.length}
              </span>
            )}
          </SegmentedControlItem>
          <SegmentedControlItem value="decks" className="uisdk-segmented-item flex-1">
            Decks
            <span className="text-xs text-muted-foreground tabular-nums">
              {slideshows.length}
            </span>
          </SegmentedControlItem>
        </SegmentedControl>
      </div>

      <Separator />

      {pane === "decks" ? (
        <div className="flex flex-1 flex-col gap-3 overflow-hidden p-3.5">
          <div className="relative">
            <Icon
              icon={Search01Icon}
              className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground"
            />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter decks..."
              className="pl-9"
            />
          </div>

          <div className="flex flex-1 flex-col gap-2 overflow-y-auto pr-0.5">
            {filteredDecks.map((deck) => {
              const isActive = deck.id === activeSlideshow?.id;
              const firstSlide = deck.slides[0];
              const coverSrc = firstSlide?.imageAssetId
                ? studioApi.assetFileUrl(firstSlide.imageAssetId)
                : firstSlide?.imagePath
                  ? studioApi.localFileUrl(firstSlide.imagePath)
                  : deck.renderedFiles[0]
                    ? studioApi.localFileUrl(deck.renderedFiles[0], renderBust)
                    : null;
              return (
                <div
                  key={deck.id}
                  onClick={() => {
                    onSelectSlideshow(deck.id);
                    setPane("slides");
                  }}
                  className={cn(
                    "tactile-press group relative flex cursor-pointer items-center gap-3 rounded-xl p-2.5",
                    isActive
                      ? "surface-card text-foreground"
                      : "hover:bg-[var(--tint-subtle)] text-muted-foreground hover:text-foreground",
                  )}
                >
                  <div className="size-13 shrink-0 overflow-hidden rounded-lg bg-muted shadow-[0_0_0_1px_var(--border)]">
                    {coverSrc ? (
                      <img
                        src={coverSrc}
                        alt={deck.title}
                        loading="lazy"
                        decoding="async"
                        className="size-full object-cover"
                      />
                    ) : (
                      <div className="flex size-full items-center justify-center text-muted-foreground">
                        <Icon icon={SparklesIcon} className="size-5" />
                      </div>
                    )}
                  </div>
                  <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <span className="truncate text-sm font-medium text-foreground">
                      {deck.title || "Untitled deck"}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Badge variant="secondary" className="px-2 py-0.5 text-[11px]">
                        {deck.slides.length}s
                      </Badge>
                      {deck.videoPath && (
                        <Badge variant="success" className="px-2 py-0.5 text-[11px]">
                          MP4
                        </Badge>
                      )}
                    </div>
                  </div>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label="Delete deck"
                    className="size-7 opacity-0 transition-opacity hover:text-red-400 group-hover:opacity-100"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteSlideshow(deck.id);
                    }}
                  >
                    <Icon icon={Delete02Icon} />
                  </Button>
                </div>
              );
            })}
          </div>

          <Button onClick={onOpenNewDeck} className="w-full">
            <Icon icon={Add01Icon} />
            New Deck
          </Button>
        </div>
      ) : (
        <div className="flex flex-1 flex-col gap-3 overflow-hidden p-3.5">
          {activeSlideshow ? (
            <>
              <div className="flex flex-1 flex-col gap-2 overflow-y-auto pr-0.5">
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
                  const headline = slide.texts[0]?.text || `${slide.kind} slide`;

                  return (
                    <div
                      key={slide.id}
                      onClick={() => onSelectSlide(idx)}
                      className={cn(
                        "tactile-press group flex cursor-pointer items-center gap-3 rounded-xl p-2.5",
                        isActive
                          ? "surface-card ring-1 ring-ring"
                          : "hover:bg-[var(--tint-subtle)]",
                      )}
                    >
                      <div className="relative h-[68px] w-[42px] shrink-0 overflow-hidden rounded-lg bg-muted shadow-[0_0_0_1px_var(--border)]">
                        {thumbSrc ? (
                          <img
                            src={thumbSrc}
                            alt={`Slide ${idx + 1}`}
                            loading="lazy"
                            decoding="async"
                            className="size-full object-cover"
                          />
                        ) : (
                          <div
                            className="size-full"
                            style={{ backgroundColor: slide.backgroundColor }}
                          />
                        )}
                        <span className="absolute left-1 top-1 rounded bg-black/80 px-1.5 py-0.5 text-[11px] font-mono font-semibold text-white tabular-nums leading-none">
                          {idx + 1}
                        </span>
                      </div>

                      <div className="flex min-w-0 flex-1 flex-col gap-1">
                        <span className="truncate text-sm font-medium text-foreground">
                          {headline}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {slide.texts.length} text · {slide.kind}
                        </span>
                      </div>

                      <div className="flex flex-col gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                        <div className="flex items-center gap-0.5">
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            className="size-6"
                            disabled={idx === 0}
                            onClick={(e) => {
                              e.stopPropagation();
                              onMoveSlide(idx, idx - 1);
                            }}
                          >
                            <Icon icon={ArrowUp02Icon} className="size-3.5" />
                          </Button>
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            className="size-6"
                            disabled={idx === activeSlideshow.slides.length - 1}
                            onClick={(e) => {
                              e.stopPropagation();
                              onMoveSlide(idx, idx + 1);
                            }}
                          >
                            <Icon icon={ArrowDown02Icon} className="size-3.5" />
                          </Button>
                        </div>
                        <div className="flex items-center gap-0.5">
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            className="size-6"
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
                            className="size-6 hover:text-red-400"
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
                    </div>
                  );
                })}
              </div>

              <Separator />

              <div className="flex flex-col gap-2">
                <Button variant="secondary" size="sm" className="w-full justify-start" onClick={onAddPhotoSlide}>
                  <Icon icon={Image01Icon} />
                  Add Photo Slide
                </Button>
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="outline" size="sm" onClick={onOpenIosFolder}>
                    <Icon icon={FolderLibraryIcon} />
                    iOS Folder
                  </Button>
                  <Button variant="outline" size="sm" onClick={onOpenEditorialCard}>
                    <Icon icon={NewsIcon} />
                    Editorial
                  </Button>
                </div>
              </div>
            </>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
              <p className="text-sm text-muted-foreground">No deck selected</p>
              <Button size="sm" onClick={onOpenNewDeck}>
                <Icon icon={Add01Icon} />
                Create First Deck
              </Button>
            </div>
          )}
        </div>
      )}
    </aside>
  );
});
