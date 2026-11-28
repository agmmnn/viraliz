import {
  Edit02Icon,
  PauseIcon,
  PlayIcon,
  RefreshIcon,
  VolumeHighIcon,
  VolumeMute01Icon,
} from "@hugeicons/core-free-icons";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { studioApi } from "@/lib/api";
import { hasOpenDialog, isEditableElement } from "@/lib/platform";
import type { Product, Slideshow } from "@/lib/types";
import { cn } from "@/lib/utils";

interface TikTokPhonePreviewProps {
  slideshow: Slideshow;
  product?: Product | null;
  slideIndex: number;
  onSelectSlide: (idx: number) => void;
  onEditSlide: (idx: number) => void;
  onEditCaption: () => void;
}

// Logical iPhone 18 Pro viewport matching /iphone-18-pro-frame.png cutout (808x1750 -> 393x852)
const PHONE_PNG_W = 878;
const PHONE_PNG_H = 1806;
const SCREEN_LOGICAL_W = 393;
const SCREEN_LOGICAL_H = 852;

const PLATFORM_DIMS = {
  "tiktok-9x16": { width: 1080, height: 1920 },
  "instagram-4x5": { width: 1080, height: 1350 },
  "square-1x1": { width: 1080, height: 1080 },
};

export const TikTokPhonePreview = React.memo(function TikTokPhonePreview({
  slideshow,
  product,
  slideIndex,
  onSelectSlide,
  onEditSlide,
  onEditCaption,
}: TikTokPhonePreviewProps) {
  const [surface, setSurface] = React.useState<"fyp" | "search">("fyp");
  const [playing, setPlaying] = React.useState(true);
  const [cadenceMs, setCadenceMs] = React.useState<2000 | 2600 | 3500>(2600);
  const [muted, setMuted] = React.useState(false);
  const [liked, setLiked] = React.useState(false);
  const [saved, setSaved] = React.useState(false);
  const [followed, setFollowed] = React.useState(false);
  const [showCounterPill, setShowCounterPill] = React.useState(false);
  const [slidesHtml, setSlidesHtml] = React.useState<Record<string, string>>({});

  // Swipe / drag state for real finger-tracking TikTok carousel physics (+ momentum & multi-touch guard)
  const [dragOffsetPx, setDragOffsetPx] = React.useState(0);
  const [tabHidden, setTabHidden] = React.useState(false);
  const dragRef = React.useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startTime: number;
    moved: boolean;
  } | null>(null);

  const wrapperRef = React.useRef<HTMLDivElement>(null);
  const audioRef = React.useRef<HTMLAudioElement>(null);
  const [phoneHeight, setPhoneHeight] = React.useState(680);

  const totalSlides = slideshow.slides.length;
  const dims = PLATFORM_DIMS[slideshow.platform] ?? PLATFORM_DIMS["tiktok-9x16"];
  const isFullBleed = slideshow.platform === "tiktok-9x16";

  // Responsive bezel sizing inside Center Stage
  React.useEffect(() => {
    const el = wrapperRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      const maxH = Math.max(460, rect.height - 138);
      const maxW = Math.max(240, rect.width - 64);
      const byH = maxH;
      const byW = maxW * (PHONE_PNG_H / PHONE_PNG_W);
      setPhoneHeight(Math.round(Math.min(byH, byW, 790)));
    };
    measure();
    const obs = new ResizeObserver(measure);
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const phoneWidth = Math.round(phoneHeight * (PHONE_PNG_W / PHONE_PNG_H));
  // Screen width in actual CSS px inside the bezel cutout (92.027% of bezel width)
  const actualScreenW = phoneWidth * 0.92027;
  const screenScale = actualScreenW / SCREEN_LOGICAL_W;

  // Fetch pixel-identical HTML for slides with AbortController + content fingerprint
  const slidesKey = React.useMemo(
    () => `${slideshow.id}|${slideshow.platform}|${JSON.stringify(slideshow.slides)}`,
    [slideshow.id, slideshow.platform, slideshow.slides],
  );
  const lastSlidesKeyRef = React.useRef<string>("");

  React.useEffect(() => {
    if (lastSlidesKeyRef.current === slidesKey) return;
    let cancelled = false;
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      studioApi
        .previewAllHtml(slideshow.id, slideshow.slides, ctrl.signal)
        .then((res) => {
          if (cancelled) return;
          lastSlidesKeyRef.current = slidesKey;
          const map: Record<string, string> = {};
          for (const item of res.slides) {
            map[item.id] = item.html;
          }
          setSlidesHtml(map);
        })
        .catch(() => {});
    }, 110);
    return () => {
      cancelled = true;
      clearTimeout(t);
      ctrl.abort();
    };
  }, [slidesKey]);

  // Sonner Principle #4: pause auto-slide & audio invisibly when the window/tab is hidden
  React.useEffect(() => {
    const onVis = () => setTabHidden(document.hidden);
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  // Real TikTok Photo Mode auto-advance timer (pauses while dragging, hidden tab, or 1-slide decks)
  React.useEffect(() => {
    if (!playing || tabHidden || totalSlides <= 1 || dragOffsetPx !== 0) return;
    const timer = setInterval(() => {
      onSelectSlide((slideIndex + 1) % totalSlides);
    }, cadenceMs);
    return () => clearInterval(timer);
  }, [playing, tabHidden, totalSlides, slideIndex, cadenceMs, dragOffsetPx, onSelectSlide]);

  // Show TikTok's top-right `2 / 6` badge briefly on slide changes or always on Search mode (matches user screenshots!)
  React.useEffect(() => {
    setShowCounterPill(true);
    if (surface === "search") return;
    const t = setTimeout(() => {
      if (slideIndex === 0) setShowCounterPill(false);
    }, 1800);
    return () => clearTimeout(t);
  }, [slideIndex, surface]);

  // Sync optional attached TikTok sound playback
  const audioSrc = slideshow.music?.localPath
    ? studioApi.localFileUrl(slideshow.music.localPath)
    : null;

  React.useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !audioSrc) return;
    audio.muted = muted;
    if (playing) {
      void audio.play().catch(() => {});
    } else {
      audio.pause();
    }
  }, [playing, muted, audioSrc]);

  // Spacebar toggles play/pause while previewing (only when no dialog or interactive control owns focus)
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Space") return;
      if (hasOpenDialog()) return;
      const target = e.target as Element | null;
      if (isEditableElement(target)) return;
      if (
        target?.closest(
          "button, a, [role='button'], [role='radio'], [role='tab'], [role='switch'], [role='menuitem'], [role='option']",
        )
      ) {
        return;
      }
      e.preventDefault();
      setPlaying((p) => !p);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Touch / Mouse horizontal swipe handlers with multi-touch guard & momentum flick detection
  const handleCarouselPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (dragRef.current) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startTime: performance.now(),
      moved: false,
    };
  };

  const handleCarouselPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const dx = (e.clientX - d.startX) / screenScale;
    if (Math.abs(dx) > 6) d.moved = true;
    // Progressive damping at first/last slide boundaries
    if ((slideIndex === 0 && dx > 0) || (slideIndex === totalSlides - 1 && dx < 0)) {
      const sign = Math.sign(dx);
      const abs = Math.abs(dx);
      setDragOffsetPx(sign * (abs / (1 + abs / 110)) * 0.45);
    } else {
      setDragOffsetPx(dx);
    }
  };

  const handleCarouselPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {}
    const dx = (e.clientX - d.startX) / screenScale;
    const elapsed = Math.max(16, performance.now() - d.startTime);
    const velocity = Math.abs(dx) / elapsed; // px/ms
    const wasTap = !d.moved && Math.abs(dx) < 8;
    dragRef.current = null;
    setDragOffsetPx(0);

    if (wasTap) {
      setPlaying((p) => !p);
      return;
    }

    // Commit swipe either by distance (>52px) OR quick momentum flick (velocity > 0.14 px/ms)
    const shouldAdvance = Math.abs(dx) >= 52 || (Math.abs(dx) >= 16 && velocity > 0.14);
    if (shouldAdvance && dx < 0 && slideIndex < totalSlides - 1) {
      onSelectSlide(slideIndex + 1);
    } else if (shouldAdvance && dx > 0 && slideIndex > 0) {
      onSelectSlide(slideIndex - 1);
    }
  };

  // Derive realistic creator handle, search query, and time
  const creatorHandle = React.useMemo(() => {
    if (product?.name) return product.name.replace(/\s+/g, "");
    return "viraliz";
  }, [product?.name]);

  const relatedSearchQuery = React.useMemo(() => {
    const tag = slideshow.hashtags[0];
    if (tag) return tag.replace(/^#/, "");
    return (slideshow.title || "trending").split(/\s+/).slice(0, 4).join(" ");
  }, [slideshow.hashtags, slideshow.title]);

  const clockStr = React.useMemo(() => {
    const now = new Date();
    return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  }, []);

  const dateBadge = React.useMemo(() => {
    const d = new Date(slideshow.updatedAt || Date.now());
    return `${d.getMonth() + 1}-${d.getDate()}`;
  }, [slideshow.updatedAt]);

  // Slide viewport area inside the 393x852 logical iPhone screen:
  // Matches real TikTok iOS screenshots:
  // - FYP: full-bleed from top status bar down to above bottom search+tab bar (height ~730px)
  // - Search: starts below status+search bar (top ~106px) to above bottom search+comment bar (height ~624px)
  // For 9:16 decks we scale width=393 -> height=699px (native 9:16 fits cleanly right above the search/tab bars, matching real TikTok!)
  const slideFrameW = SCREEN_LOGICAL_W;
  const slideFrameH = Math.round((SCREEN_LOGICAL_W * dims.height) / dims.width);
  const iframeScale = slideFrameW / dims.width;

  // Compute pagination dot window (TikTok shows up to 7 dots cleanly)
  const dotIndices = React.useMemo(() => {
    if (totalSlides <= 7) return Array.from({ length: totalSlides }, (_, i) => i);
    const start = Math.max(0, Math.min(totalSlides - 7, slideIndex - 3));
    return Array.from({ length: 7 }, (_, i) => start + i);
  }, [totalSlides, slideIndex]);

  const firstSlide = slideshow.slides[0];
  const firstSlideThumb = firstSlide?.imageAssetId
    ? studioApi.assetFileUrl(firstSlide.imageAssetId)
    : firstSlide?.imagePath
      ? studioApi.localFileUrl(firstSlide.imagePath)
      : slideshow.renderedFiles[0]
        ? studioApi.localFileUrl(slideshow.renderedFiles[0])
        : null;

  return (
    <div
      ref={wrapperRef}
      className="relative flex size-full flex-col items-center justify-center overflow-hidden overscroll-none select-none"
      onClick={(e) => e.stopPropagation()}
    >
      {audioSrc && <audio ref={audioRef} src={audioSrc} loop preload="auto" />}

      {/* ---- PHYSICAL IPHONE 18 PRO MOCKUP + PIXEL-ACCURATE TIKTOK UI ---- */}
      <div
        className="relative shrink-0 drop-shadow-[0_32px_70px_rgba(0,0,0,0.85)]"
        style={{ width: phoneWidth, height: phoneHeight }}
      >
        {/* Clipped Screen Region aligned to exact flood-filled bezel cutout */}
        <div
          className="absolute overflow-hidden bg-black"
          style={{
            left: "4.100%",
            top: "1.550%",
            width: "92.027%",
            height: "96.899%",
            borderRadius: "13.2% / 6.1%",
          }}
        >
          {/* Fixed 393×852 Logical iPhone 18 Pro Screen scaled smoothly */}
          <div
            className="relative origin-top-left overflow-hidden bg-black text-white"
            style={{
              width: SCREEN_LOGICAL_W,
              height: SCREEN_LOGICAL_H,
              transform: `scale(${screenScale})`,
              fontFamily:
                '"TikTok Sans", -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", sans-serif',
            }}
          >
            {/* ---- 1. PHOTO MODE HORIZONTAL CAROUSEL STAGE ---- */}
            <div
              className="absolute inset-x-0 top-0 bottom-[88px] flex items-center justify-center overflow-hidden bg-black cursor-grab active:cursor-grabbing"
              onPointerDown={handleCarouselPointerDown}
              onPointerMove={handleCarouselPointerMove}
              onPointerUp={handleCarouselPointerUp}
              onDoubleClick={() => onEditSlide(slideIndex)}
              title="Click to pause, double-click to edit this slide"
            >
              <div
                className="flex h-full w-full items-center"
                style={{
                  transform: `translate3d(${-slideIndex * SCREEN_LOGICAL_W + dragOffsetPx}px, 0, 0)`,
                  transition:
                    dragOffsetPx === 0
                      ? "transform 280ms var(--ease-drawer)"
                      : "none",
                  willChange: "transform",
                }}
              >
                {slideshow.slides.map((slide, idx) => {
                  // Windowed virtualization: only mount heavy 1080x1920 Chromium iframes for active ±1 neighbors
                  const isNearActive = Math.abs(idx - slideIndex) <= 1;
                  const html = isNearActive ? slidesHtml[slide.id] : undefined;
                  const renderedPath = slideshow.renderedFiles[idx];
                  const fallbackImg = slide.imageAssetId
                    ? studioApi.assetFileUrl(slide.imageAssetId)
                    : slide.imagePath
                      ? studioApi.localFileUrl(slide.imagePath)
                      : renderedPath
                        ? studioApi.localFileUrl(renderedPath)
                        : null;

                  return (
                    <div
                      key={slide.id}
                      className={cn(
                        "relative flex h-full shrink-0 items-center justify-center overflow-hidden bg-black",
                        isFullBleed && surface === "fyp" ? "items-start pt-[44px]" : "items-center",
                      )}
                      style={{ width: SCREEN_LOGICAL_W }}
                    >
                      <div
                        className="relative overflow-hidden bg-black"
                        style={{ width: slideFrameW, height: slideFrameH }}
                      >
                        {html ? (
                          <iframe
                            title={`TikTok slide ${idx + 1}`}
                            srcDoc={html}
                            sandbox="allow-same-origin"
                            className="pointer-events-none origin-top-left border-0 bg-black"
                            style={{
                              width: dims.width,
                              height: dims.height,
                              transform: `scale(${iframeScale})`,
                            }}
                          />
                        ) : fallbackImg ? (
                          <img
                            src={fallbackImg}
                            alt={`Slide ${idx + 1}`}
                            draggable={false}
                            className="pointer-events-none size-full object-cover"
                          />
                        ) : (
                          <div
                            className="size-full"
                            style={{ backgroundColor: slide.backgroundColor || "#141418" }}
                          />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Subtle center Play icon when paused (exact TikTok tap-to-pause cue) */}
              {!playing && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div className="flex size-16 items-center justify-center rounded-full bg-black/35 backdrop-blur-[2px]">
                    <svg viewBox="0 0 24 24" className="ml-1 size-9 fill-white/85 drop-shadow">
                      <path d="M6 4.5v15l13-7.5L6 4.5z" />
                    </svg>
                  </div>
                </div>
              )}
            </div>

            {/* ---- 2. TOP GRADIENT + iOS STATUS BAR (clears Dynamic Island) ---- */}
            <div
              className="pointer-events-none absolute inset-x-0 top-0 z-10 h-[126px]"
              style={{
                background:
                  surface === "search"
                    ? "linear-gradient(180deg, rgba(0,0,0,0.92) 0%, rgba(0,0,0,0.72) 72%, rgba(0,0,0,0) 100%)"
                    : "linear-gradient(180deg, rgba(0,0,0,0.58) 0%, rgba(0,0,0,0.22) 65%, rgba(0,0,0,0) 100%)",
              }}
            />

            <div className="pointer-events-none absolute inset-x-0 top-[14px] z-20 flex h-[30px] items-center justify-between px-[26px] text-[15px] font-semibold tracking-tight text-white">
              <span className="tabular-nums">{clockStr}</span>
              <div className="flex items-center gap-[6px]">
                {/* Signal bars */}
                <svg viewBox="0 0 18 12" className="h-[11px] w-[16px] fill-white">
                  <rect x="0" y="7.5" width="3" height="4.5" rx="0.8" />
                  <rect x="4.5" y="5" width="3" height="7" rx="0.8" />
                  <rect x="9" y="2.5" width="3" height="9.5" rx="0.8" />
                  <rect x="13.5" y="0" width="3" height="12" rx="0.8" opacity="0.35" />
                </svg>
                {/* Wi-Fi */}
                <svg viewBox="0 0 16 12" className="h-[11px] w-[15px] fill-white">
                  <path d="M8 9.6a1.4 1.4 0 1 1 0 2.8 1.4 1.4 0 0 1 0-2.8zm-3.6-2a5.5 5.5 0 0 1 7.2 0 .75.75 0 0 1-1 1.1 4 4 0 0 0-5.2 0 .75.75 0 0 1-1-1.1zm-2.6-2.7a9.2 9.2 0 0 1 12.4 0 .75.75 0 1 1-1 1.1 7.7 7.7 0 0 0-10.4 0 .75.75 0 0 1-1-1.1z" />
                </svg>
                {/* Battery pill */}
                <div className="flex items-center gap-[1.5px]">
                  <div className="flex h-[13px] w-[25px] items-center justify-center rounded-[4px] bg-white/95 text-[9.5px] font-bold text-black leading-none tabular-nums">
                    84
                  </div>
                  <div className="h-[4.5px] w-[1.8px] rounded-r-full bg-white/60" />
                </div>
              </div>
            </div>

            {/* ---- 3. TIKTOK TOP CHROME: FOR YOU vs SEARCH ---- */}
            {surface === "fyp" ? (
              <div className="pointer-events-none absolute inset-x-0 top-[56px] z-20 flex items-center justify-between px-[16px]">
                {/* LIVE icon */}
                <div className="flex flex-col items-center justify-center">
                  <svg viewBox="0 0 26 24" className="h-[22px] w-[24px] fill-none stroke-white stroke-[1.9]">
                    <path d="M9 3.5l4 3.5 4-3.5" strokeLinecap="round" strokeLinejoin="round" />
                    <rect x="2.5" y="7" width="21" height="14" rx="3.5" />
                    <text
                      x="13"
                      y="16.5"
                      textAnchor="middle"
                      className="fill-white stroke-none text-[7px] font-extrabold tracking-tighter"
                    >
                      LIVE
                    </text>
                  </svg>
                </div>

                {/* Center Tabs */}
                <div className="flex items-center gap-[15px] text-[15.5px] font-semibold tracking-tight drop-shadow-[0_1px_4px_rgba(0,0,0,0.65)]">
                  <span className="text-white/65">Community</span>
                  <span className="text-white/65">Following</span>
                  <div className="relative flex flex-col items-center">
                    <span className="text-white">For You</span>
                    <span className="mt-[4px] h-[2.5px] w-[28px] rounded-full bg-white shadow-sm" />
                  </div>
                </div>

                {/* Search icon */}
                <svg viewBox="0 0 24 24" className="size-[22px] fill-none stroke-white stroke-[2.2] drop-shadow">
                  <circle cx="11" cy="11" r="7" />
                  <path d="M20 20l-3.8-3.8" strokeLinecap="round" />
                </svg>
              </div>
            ) : (
              <div className="absolute inset-x-0 top-[54px] z-20 flex items-center gap-[10px] px-[14px]">
                {/* Back Chevron */}
                <svg viewBox="0 0 24 24" className="size-[24px] shrink-0 fill-none stroke-white stroke-[2.4]">
                  <path d="M15 5l-7 7 7 7" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                {/* Search Box Pill matching user screenshots 1-3 */}
                <div className="flex h-[36px] flex-1 items-center justify-between rounded-[9px] border border-white/45 bg-black/55 px-[10px] backdrop-blur-sm">
                  <div className="flex min-w-0 items-center gap-[7px]">
                    <svg viewBox="0 0 24 24" className="size-[16px] shrink-0 fill-none stroke-white/80 stroke-[2.2]">
                      <circle cx="11" cy="11" r="7" />
                      <path d="M20 20l-3.8-3.8" strokeLinecap="round" />
                    </svg>
                    <span className="truncate text-[14px] text-white/90">{relatedSearchQuery}</span>
                  </div>
                  <div className="ml-2 flex shrink-0 items-center gap-[10px]">
                    <span className="h-[16px] w-px bg-white/25" />
                    <span className="text-[14px] font-semibold text-white">Search</span>
                  </div>
                </div>
              </div>
            )}

            {/* Top-right `2 / 5` Slide Counter Pill (matches screenshots 2, 3, 5!) */}
            {totalSlides > 1 && (showCounterPill || surface === "search") && (
              <div
                className="pointer-events-none absolute right-[14px] z-20 rounded-full bg-black/45 px-[10px] py-[3px] text-[12px] font-semibold text-white/95 backdrop-blur-md tabular-nums"
                style={{ top: surface === "search" ? 104 : 96 }}
              >
                {slideIndex + 1} / {totalSlides}
              </div>
            )}

            {/* ---- 4. BOTTOM GRADIENT OVERLAY + PAGINATION DOTS + METADATA + RIGHT RAIL ---- */}
            <div
              className="pointer-events-none absolute inset-x-0 bottom-[88px] z-10 h-[230px]"
              style={{
                background:
                  "linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(0,0,0,0.45) 45%, rgba(0,0,0,0.88) 82%, #000000 100%)",
              }}
            />

            {/* Right Engagement Rail (exact order from user screenshots 1-5) */}
            <div className="absolute right-[10px] bottom-[102px] z-20 flex flex-col items-center gap-[15px]">
              {/* Creator Avatar + Red Follow Plus */}
              <button
                type="button"
                onClick={() => setFollowed((f) => !f)}
                className="relative mb-[4px] flex size-[46px] items-center justify-center rounded-full border-[1.5px] border-white bg-zinc-800 shadow-[0_2px_8px_rgba(0,0,0,0.5)]"
              >
                {firstSlideThumb ? (
                  <img
                    src={firstSlideThumb}
                    alt={creatorHandle}
                    draggable={false}
                    className="size-full rounded-full object-cover"
                  />
                ) : (
                  <span className="text-[15px] font-bold uppercase text-white">
                    {creatorHandle.slice(0, 2)}
                  </span>
                )}
                {!followed && (
                  <span className="absolute -bottom-[8px] flex size-[20px] items-center justify-center rounded-full bg-[#fe2c55] text-[14px] font-bold leading-none text-white shadow">
                    +
                  </span>
                )}
              </button>

              {/* Heart / Like */}
              <button
                type="button"
                onClick={() => setLiked((v) => !v)}
                className="flex flex-col items-center gap-[2px] drop-shadow-[0_1px_4px_rgba(0,0,0,0.65)]"
              >
                <svg
                  viewBox="0 0 32 32"
                  className={cn(
                    "size-[32px] transition-transform active:scale-90",
                    liked ? "fill-[#fe2c55]" : "fill-white",
                  )}
                >
                  <path d="M16 28.2s-11-6.8-11-14.6C5 9 8.5 5.8 12.4 5.8c2.3 0 3.6 1.2 3.6 1.2s1.3-1.2 3.6-1.2C23.5 5.8 27 9 27 13.6c0 7.8-11 14.6-11 14.6z" />
                </svg>
                <span className="text-[11.5px] font-semibold tabular-nums">
                  {liked ? "38.0K" : "37.9K"}
                </span>
              </button>

              {/* Comment */}
              <div className="flex flex-col items-center gap-[2px] drop-shadow-[0_1px_4px_rgba(0,0,0,0.65)]">
                <svg viewBox="0 0 32 32" className="size-[30px] fill-white">
                  <path d="M16 5C9.4 5 4 9.6 4 15.3c0 2.8 1.3 5.4 3.4 7.2L6.2 27l5-1.8c1.5.5 3.1.8 4.8.8 6.6 0 12-4.6 12-10.3S22.6 5 16 5z" />
                  <circle cx="11.2" cy="15.3" r="1.6" className="fill-zinc-900/75" />
                  <circle cx="16" cy="15.3" r="1.6" className="fill-zinc-900/75" />
                  <circle cx="20.8" cy="15.3" r="1.6" className="fill-zinc-900/75" />
                </svg>
                <span className="text-[11.5px] font-semibold tabular-nums">228</span>
              </div>

              {/* Bookmark / Favorite */}
              <button
                type="button"
                onClick={() => setSaved((v) => !v)}
                className="flex flex-col items-center gap-[2px] drop-shadow-[0_1px_4px_rgba(0,0,0,0.65)]"
              >
                <svg
                  viewBox="0 0 32 32"
                  className={cn(
                    "size-[30px] transition-transform active:scale-90",
                    saved ? "fill-[#face15]" : "fill-white",
                  )}
                >
                  <path d="M8.5 5h15A2.5 2.5 0 0 1 26 7.5V27l-10-5.4L6 27V7.5A2.5 2.5 0 0 1 8.5 5z" />
                </svg>
                <span className="text-[11.5px] font-semibold tabular-nums">
                  {saved ? "29.9K" : "29.8K"}
                </span>
              </button>

              {/* Share */}
              <div className="flex flex-col items-center gap-[2px] drop-shadow-[0_1px_4px_rgba(0,0,0,0.65)]">
                <svg viewBox="0 0 32 32" className="size-[30px] fill-white">
                  <path d="M18.2 6.5L28 15.2l-9.8 8.6v-5.1c-6.8 0-11 2.2-13.7 6.8 1.2-7.1 5.3-13.1 13.7-14V6.5z" />
                </svg>
                <span className="text-[11.5px] font-semibold tabular-nums">2,170</span>
              </div>

              {/* Spinning Audio Vinyl Disc */}
              <div
                className={cn(
                  "mt-[2px] flex size-[40px] items-center justify-center rounded-full bg-gradient-to-tr from-zinc-900 via-zinc-700 to-zinc-900 p-[7px] ring-1 ring-white/15 shadow-md",
                  playing && "animate-tiktok-disc",
                )}
              >
                {firstSlideThumb ? (
                  <img
                    src={firstSlideThumb}
                    alt="Sound"
                    draggable={false}
                    className="size-full rounded-full object-cover"
                  />
                ) : (
                  <div className="size-full rounded-full bg-zinc-600" />
                )}
              </div>
            </div>

            {/* Pagination Dots centered directly above creator metadata (exact match to screenshots 1,3,4,5) */}
            {totalSlides > 1 && (
              <div className="pointer-events-none absolute inset-x-0 bottom-[210px] z-20 flex items-center justify-center gap-[6px]">
                {dotIndices.map((idx) => {
                  const isCurrent = idx === slideIndex;
                  const dist = Math.abs(idx - slideIndex);
                  const dotScale = isCurrent ? 1 : dist >= 3 ? 0.68 : 0.84;
                  return (
                    <span
                      key={idx}
                      className="size-[6.5px] rounded-full transition-[transform,opacity,background-color] duration-150 shadow-[0_1px_3px_rgba(0,0,0,0.65)]"
                      style={{
                        transform: `scale(${dotScale})`,
                        backgroundColor: isCurrent ? "#ffffff" : "rgba(255,255,255,0.45)",
                      }}
                    />
                  );
                })}
              </div>
            )}

            {/* Bottom-Left Creator + [Photo] Pill + Title + Caption + See translation */}
            <div className="absolute right-[74px] bottom-[98px] left-[14px] z-20 flex flex-col gap-[5px] text-left">
              <div className="flex items-center gap-[7px]">
                <span className="text-[15.5px] font-bold tracking-tight text-white drop-shadow">
                  {creatorHandle}
                </span>
                {/* Iconic TikTok `[Photo]` pill badge */}
                <span className="inline-flex items-center gap-[4px] rounded-[5px] bg-white/18 px-[6px] py-[2px] text-[11px] font-semibold text-white/95 backdrop-blur-sm">
                  <svg viewBox="0 0 16 16" className="size-[11px] fill-white">
                    <rect x="2" y="3" width="9" height="10" rx="1.8" />
                    <path d="M12.5 4.8v7.6a1.6 1.6 0 0 1-1.6 1.6H5" fill="none" stroke="white" strokeWidth="1.4" strokeLinecap="round" />
                  </svg>
                  Photo
                </span>
                {surface === "search" && (
                  <span className="text-[13px] font-medium text-white/60">· {dateBadge}</span>
                )}
              </div>

              {/* Bold Deck Title */}
              {slideshow.title && (
                <p className="line-clamp-1 text-[14px] font-bold leading-snug text-white drop-shadow-sm">
                  {slideshow.title}
                </p>
              )}

              {/* Caption + Hashtags */}
              <div
                onClick={onEditCaption}
                title="Edit caption and hashtags"
                className="-mx-1 rounded-md px-1 text-[13.5px] leading-[1.32] text-white/92 drop-shadow-sm hover:bg-white/10"
              >
                <p className="line-clamp-2">
                  {slideshow.caption || "Swipe through to save this for later."}{" "}
                  {slideshow.hashtags.length > 0 && (
                    <span className="font-semibold text-white/95">
                      {slideshow.hashtags.map((h) => (h.startsWith("#") ? h : `#${h}`)).join(" ")}
                    </span>
                  )}
                </p>
              </div>

              <span className="text-[12px] font-medium text-white/65">See translation</span>
            </div>

            {/* ---- 5. RELATED SEARCH STRIP (`Search · <query> >`) ---- */}
            <div className="absolute inset-x-0 bottom-[54px] z-20 flex h-[34px] items-center justify-between border-t border-white/[0.06] bg-[#161618] px-[14px]">
              <div className="flex min-w-0 items-center gap-[7px]">
                <svg viewBox="0 0 24 24" className="size-[14px] shrink-0 fill-none stroke-white/85 stroke-[2.3]">
                  <circle cx="11" cy="11" r="7" />
                  <path d="M20 20l-3.8-3.8" strokeLinecap="round" />
                </svg>
                <span className="truncate text-[12.5px] font-semibold text-white/90">
                  Search · {relatedSearchQuery}
                </span>
              </div>
              <svg viewBox="0 0 24 24" className="size-[15px] shrink-0 fill-none stroke-white/65 stroke-[2.2]">
                <path d="M9 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>

            {/* ---- 6. BOTTOM BAR: FYP TAB BAR vs SEARCH COMMENT BAR ---- */}
            {surface === "fyp" ? (
              <div className="absolute inset-x-0 bottom-0 z-20 flex h-[54px] flex-col justify-between bg-black px-[10px] pt-[5px] pb-[6px]">
                <div className="grid grid-cols-5 items-center text-center">
                  {/* Home */}
                  <div className="flex flex-col items-center gap-[2px]">
                    <svg viewBox="0 0 24 24" className="size-[21px] fill-white">
                      <path d="M12 3l9 7.8V21h-6.2v-5.6h-5.6V21H3V10.8L12 3z" />
                    </svg>
                    <span className="text-[10px] font-semibold text-white">Home</span>
                  </div>

                  {/* Friends + red dot */}
                  <div className="flex flex-col items-center gap-[2px] text-white/65">
                    <div className="relative">
                      <svg viewBox="0 0 24 24" className="size-[21px] fill-none stroke-current stroke-[1.9]">
                        <circle cx="9" cy="8.5" r="3.2" />
                        <path d="M3.5 19.5c0-3 2.5-5 5.5-5s5.5 2 5.5 5" strokeLinecap="round" />
                        <circle cx="16.5" cy="9.5" r="2.5" />
                        <path d="M16.5 14.5c2.2 0 4 1.5 4 4" strokeLinecap="round" />
                      </svg>
                      <span className="absolute -top-[1px] -right-[3px] size-[7px] rounded-full bg-[#fe2c55]" />
                    </div>
                    <span className="text-[10px] font-medium">Friends</span>
                  </div>

                  {/* Iconic TikTok Center [+] Button */}
                  <div className="flex items-center justify-center">
                    <div className="relative flex h-[28px] w-[42px] items-center justify-center">
                      <span className="absolute inset-y-0 left-0 w-[34px] rounded-[8px] bg-[#25f4ee]" />
                      <span className="absolute inset-y-0 right-0 w-[34px] rounded-[8px] bg-[#fe2c55]" />
                      <span className="relative flex h-full w-[34px] items-center justify-center rounded-[8px] bg-white text-[20px] font-bold leading-none text-black">
                        +
                      </span>
                    </div>
                  </div>

                  {/* Inbox */}
                  <div className="flex flex-col items-center gap-[2px] text-white/65">
                    <svg viewBox="0 0 24 24" className="size-[21px] fill-none stroke-current stroke-[1.9]">
                      <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v9A2.5 2.5 0 0 1 17.5 17H13l-4.5 3.5V17H6.5A2.5 2.5 0 0 1 4 14.5v-9z" />
                      <path d="M9.5 10h5" strokeLinecap="round" />
                    </svg>
                    <span className="text-[10px] font-medium">Inbox</span>
                  </div>

                  {/* Profile */}
                  <div className="flex flex-col items-center gap-[2px] text-white/65">
                    <svg viewBox="0 0 24 24" className="size-[21px] fill-none stroke-current stroke-[1.9]">
                      <circle cx="12" cy="8.5" r="3.5" />
                      <path d="M5.5 20c0-3.3 2.9-5.5 6.5-5.5s6.5 2.2 6.5 5.5" strokeLinecap="round" />
                    </svg>
                    <span className="text-[10px] font-medium">Profile</span>
                  </div>
                </div>

                {/* iOS Home Indicator */}
                <div className="mx-auto h-[4px] w-[124px] rounded-full bg-white/85" />
              </div>
            ) : (
              <div className="absolute inset-x-0 bottom-0 z-20 flex h-[54px] flex-col justify-between bg-black px-[14px] pt-[7px] pb-[6px]">
                <div className="flex h-[34px] items-center justify-between rounded-full bg-[#1e1e22] px-[14px]">
                  <span className="text-[13.5px] text-white/50">Add comment...</span>
                  <div className="flex items-center gap-[12px] text-white/75">
                    {/* Image icon */}
                    <svg viewBox="0 0 24 24" className="size-[18px] fill-none stroke-current stroke-[1.8]">
                      <rect x="3" y="4" width="18" height="16" rx="2.5" />
                      <circle cx="8.5" cy="9.5" r="1.5" className="fill-current stroke-none" />
                      <path d="M4 17l5-5 4 4 3-3 4 4" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                    {/* Emoji */}
                    <svg viewBox="0 0 24 24" className="size-[18px] fill-none stroke-current stroke-[1.8]">
                      <circle cx="12" cy="12" r="9" />
                      <circle cx="9" cy="10" r="1" className="fill-current stroke-none" />
                      <circle cx="15" cy="10" r="1" className="fill-current stroke-none" />
                      <path d="M8.5 14.5c1 1.5 2.2 2 3.5 2s2.5-.5 3.5-2" strokeLinecap="round" />
                    </svg>
                    {/* @ */}
                    <span className="text-[16px] font-semibold leading-none">@</span>
                  </div>
                </div>
                <div className="mx-auto h-[4px] w-[124px] rounded-full bg-white/85" />
              </div>
            )}
          </div>
        </div>

        {/* Physical Titanium iPhone 18 Pro Bezel + Dynamic Island Lens Overlay */}
        <img
          src="/iphone-18-pro-frame.png"
          alt="iPhone 18 Pro Frame"
          draggable={false}
          className="pointer-events-none absolute inset-0 z-30 size-full object-contain"
        />
      </div>

      {/* ---- BOTTOM TACTILE PLAYBACK & SURFACE CONTROLS ---- */}
      <div className="absolute bottom-3.5 flex flex-wrap items-center justify-center gap-2.5">
        {/* FYP vs Search surface switcher */}
        <SegmentedControl
          value={surface}
          onValueChange={(v) => {
            if (v === "fyp" || v === "search") setSurface(v);
          }}
          className="uisdk-segmented uisdk-segmented-floating"
        >
          <SegmentedControlIndicator className="uisdk-segmented-indicator" />
          <SegmentedControlItem value="fyp" className="uisdk-segmented-item">
            For You
          </SegmentedControlItem>
          <SegmentedControlItem value="search" className="uisdk-segmented-item">
            Search
          </SegmentedControlItem>
        </SegmentedControl>

        {/* Playback Controls */}
        <div className="surface-card flex items-center gap-1 rounded-full px-2 py-1">
          <Button
            size="icon-sm"
            variant="ghost"
            className="size-8 rounded-full"
            aria-label={playing ? "Pause" : "Play"}
            title={playing ? "Pause auto-slide (Space)" : "Play auto-slide (Space)"}
            onClick={() => setPlaying((p) => !p)}
          >
            <Icon icon={playing ? PauseIcon : PlayIcon} />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            className="size-8 rounded-full"
            aria-label="Restart"
            title="Restart from slide 1"
            onClick={() => {
              onSelectSlide(0);
              setPlaying(true);
            }}
          >
            <Icon icon={RefreshIcon} />
          </Button>
          <span className="px-2 text-[13px] font-medium text-muted-foreground tabular-nums">
            <span className="text-foreground">{slideIndex + 1}</span> / {totalSlides}
          </span>
          <button
            type="button"
            title="Time on each slide. Click to change."
            aria-label={`Time per slide: ${(cadenceMs / 1000).toFixed(1)} seconds`}
            onClick={() =>
              setCadenceMs((c) => (c === 2600 ? 2000 : c === 2000 ? 3500 : 2600))
            }
            className="rounded-full bg-[var(--tint-hover)] px-2.5 py-1 text-xs font-mono text-foreground hover:bg-[var(--tint-active)] tabular-nums"
          >
            {(cadenceMs / 1000).toFixed(1)}s / slide
          </button>
          {audioSrc && (
            <Button
              size="icon-sm"
              variant="ghost"
              className="size-8 rounded-full"
              aria-label={muted ? "Unmute" : "Mute"}
              title={muted ? "Unmute sound" : "Mute sound"}
              onClick={() => setMuted((m) => !m)}
            >
              <Icon icon={muted ? VolumeMute01Icon : VolumeHighIcon} />
            </Button>
          )}
        </div>

        <Button
          size="sm"
          variant="secondary"
          className="h-9 rounded-full px-3.5 text-[13px]"
          title="Edit this slide on the canvas (or double-click the phone)"
          onClick={() => onEditSlide(slideIndex)}
        >
          <Icon icon={Edit02Icon} />
          Edit slide
        </Button>
      </div>
    </div>
  );
});
