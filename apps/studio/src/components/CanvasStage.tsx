import {
  ArrowLeft01Icon,
  ArrowRight01Icon,
  Film01Icon,
  Image01Icon,
  Layers01Icon,
  MoveIcon,
  Shield01Icon,
  SmartPhone01Icon,
} from "@hugeicons/core-free-icons";
import * as React from "react";
import { TikTokPhonePreview } from "@/components/TikTokPhonePreview";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { studioApi } from "@/lib/api";
import { isModKey } from "@/lib/platform";
import type { ImageOverlay, Product, Slide, Slideshow, TextBlock } from "@/lib/types";
import { cn } from "@/lib/utils";

interface CanvasStageProps {
  slideshow: Slideshow;
  product?: Product | null;
  slideIndex: number;
  selectedBlockId: string | null;
  selectedOverlayId: string | null;
  showSafeZones: boolean;
  viewMode: "canvas" | "tiktok" | "video";
  renderBust: number;
  onSelectSlide: (idx: number) => void;
  onSelectBlock: (id: string | null) => void;
  onSelectOverlay: (id: string | null) => void;
  onMoveBlock: (blockId: string, x: number, y: number) => void;
  onUpdateBlockText: (blockId: string, text: string) => void;
  onMoveOverlay: (overlayId: string, x: number, y: number) => void;
  onDropImageFile: (file: File) => void;
  onToggleSafeZones: () => void;
  onChangeViewMode: (mode: "canvas" | "tiktok" | "video") => void;
  onEditSlide: (idx: number) => void;
  onEditCaption: () => void;
}

const DIMS = {
  "tiktok-9x16": { width: 1080, height: 1920 },
  "instagram-4x5": { width: 1080, height: 1350 },
  "square-1x1": { width: 1080, height: 1080 },
};

type MeasuredBox = { leftPct: number; topPct: number; widthPct: number; heightPct: number };

export const CanvasStage = React.memo(function CanvasStage({
  slideshow,
  product,
  slideIndex,
  selectedBlockId,
  selectedOverlayId,
  showSafeZones,
  viewMode,
  renderBust,
  onSelectSlide,
  onSelectBlock,
  onSelectOverlay,
  onMoveBlock,
  onUpdateBlockText,
  onMoveOverlay,
  onDropImageFile,
  onToggleSafeZones,
  onChangeViewMode,
  onEditSlide,
  onEditCaption,
}: CanvasStageProps) {
  const slide: Slide | undefined = slideshow.slides[slideIndex];
  const dims = DIMS[slideshow.platform] ?? DIMS["tiktok-9x16"];

  const stageRef = React.useRef<HTMLDivElement>(null);
  const iframeRef = React.useRef<HTMLIFrameElement>(null);
  const [scale, setScale] = React.useState(0.32);
  const [htmlDoc, setHtmlDoc] = React.useState<string>("");
  const [loadingHtml, setLoadingHtml] = React.useState(false);
  const [measuredBoxes, setMeasuredBoxes] = React.useState<Record<string, MeasuredBox>>({});
  const [measuredOverlays, setMeasuredOverlays] = React.useState<Record<string, MeasuredBox>>({});

  // Double-click inline text editing on canvas
  const [editingBlockId, setEditingBlockId] = React.useState<string | null>(null);
  const [inlineDraft, setInlineDraft] = React.useState("");

  // External Finder image drag-and-drop highlight
  const [fileDragActive, setFileDragActive] = React.useState(false);
  const fileDragDepthRef = React.useRef(0);

  // Dragging state for tactile direct manipulation (supports both text blocks & image overlays)
  const [dragState, setDragState] = React.useState<{
    kind: "text" | "overlay";
    itemId: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    liveX: number;
    liveY: number;
  } | null>(null);

  // Exit inline edit cleanly when switching slide/deck/mode
  React.useEffect(() => {
    setEditingBlockId(null);
  }, [slideshow.id, slideIndex, viewMode]);

  // Escape cancels an active canvas drag and restores the original iframe element coordinates
  React.useEffect(() => {
    if (!dragState) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      const selector =
        dragState.kind === "text"
          ? `.text-block[data-block-id="${CSS.escape(dragState.itemId)}"]`
          : `.img-overlay[data-overlay-id="${CSS.escape(dragState.itemId)}"]`;
      const liveEl = iframeRef.current?.contentDocument?.querySelector<HTMLElement>(selector);
      if (liveEl) {
        liveEl.style.left = `${dragState.origX}%`;
        liveEl.style.top = `${dragState.origY}%`;
      }
      setDragState(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [dragState]);

  React.useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const updateScale = () => {
      const rect = el.getBoundingClientRect();
      const padX = 48;
      const padY = 128;
      const availW = Math.max(200, rect.width - padX);
      const availH = Math.max(260, rect.height - padY);
      const next = Math.min(availW / dims.width, availH / dims.height, 0.58);
      setScale(Number(next.toFixed(4)));
    };
    updateScale();
    const obs = new ResizeObserver(updateScale);
    obs.observe(el);
    return () => obs.disconnect();
  }, [dims.width, dims.height]);

  // Debounced pixel-identical preview HTML from @viraliz/renderer's buildSlideHtml()
  // Uses in-place DOM morphing inside the live iframe when the slide/background/fonts are unchanged
  // so dragging text, moving sliders, or editing copy causes ZERO background flash or iframe reload!
  const shellKey = React.useMemo(
    () =>
      slide
        ? `${slideshow.id}|${slide.id}|${slideshow.platform}|${slide.imageAssetId ?? ""}|${slide.imagePath ?? ""}|${slide.backgroundColor}|${slide.backgroundGradient ?? ""}|${slide.texts.map((t) => t.fontFamily).join(",")}`
        : "",
    [slideshow.id, slideshow.platform, slide],
  );
  const slideContentKey = React.useMemo(
    () => (slide ? `${slideshow.id}|${slideshow.platform}|${showSafeZones}|${JSON.stringify(slide)}` : ""),
    [slideshow.id, slideshow.platform, showSafeZones, slide],
  );
  const lastFetchedKeyRef = React.useRef<string>("");
  const loadedShellKeyRef = React.useRef<string>("");
  const measureRef = React.useRef<() => void>(() => {});

  const patchIframeInPlace = React.useCallback((nextHtml: string): boolean => {
    const doc = iframeRef.current?.contentDocument;
    const liveCanvas = doc?.querySelector<HTMLElement>(".canvas");
    if (!doc || !liveCanvas) return false;

    const parsed = new DOMParser().parseFromString(nextHtml, "text/html");
    const nextCanvas = parsed.querySelector<HTMLElement>(".canvas");
    if (!nextCanvas) return false;

    // Preserve the existing <img class="bg-img"> node in GPU memory (zero flash!), only sync style (fit/exposure)
    const liveBg = liveCanvas.querySelector<HTMLImageElement>(":scope > img.bg-img");
    const nextBg = nextCanvas.querySelector<HTMLImageElement>(":scope > img.bg-img");
    if (Boolean(liveBg) !== Boolean(nextBg)) return false;
    if (liveBg && nextBg) {
      const nextStyle = nextBg.getAttribute("style") ?? "";
      if (liveBg.getAttribute("style") !== nextStyle) {
        liveBg.setAttribute("style", nextStyle);
      }
    }

    // Morph all non-background overlay layers (.scrim, .img-overlay, .text-block, .safe-zone-debug)
    for (const child of Array.from(liveCanvas.children)) {
      if (child !== liveBg) child.remove();
    }
    for (const child of Array.from(nextCanvas.children)) {
      if (child.classList.contains("bg-img")) continue;
      liveCanvas.appendChild(doc.importNode(child, true));
    }

    requestAnimationFrame(() => measureRef.current());
    return true;
  }, []);

  React.useEffect(() => {
    if (viewMode !== "canvas") {
      loadedShellKeyRef.current = "";
      return;
    }
    if (!slide) return;
    if (lastFetchedKeyRef.current === slideContentKey && htmlDoc) return;
    let cancelled = false;
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      setLoadingHtml(true);
      studioApi
        .previewHtml(slideshow.id, slide, showSafeZones, ctrl.signal)
        .then((res) => {
          if (cancelled) return;
          lastFetchedKeyRef.current = slideContentKey;
          const canPatch =
            loadedShellKeyRef.current === shellKey && Boolean(htmlDoc) && patchIframeInPlace(res.html);
          if (!canPatch) {
            loadedShellKeyRef.current = shellKey;
            setHtmlDoc(res.html);
          }
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setLoadingHtml(false);
        });
    }, 95);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [slideContentKey, shellKey, viewMode, patchIframeInPlace]);

  const measureIframeBlocks = React.useCallback(() => {
    const iframe = iframeRef.current;
    const doc = iframe?.contentDocument;
    if (!doc) return;

    // 1. Measure text blocks
    const nodes = doc.querySelectorAll<HTMLElement>(".text-block");
    const nextText: Record<string, MeasuredBox> = {};

    nodes.forEach((el, idx) => {
      const id = el.getAttribute("data-block-id") || slide?.texts[idx]?.id;
      if (!id) return;

      const innerSpan = el.querySelector<HTMLElement>(":scope > span");
      let minX = Number.POSITIVE_INFINITY;
      let minY = Number.POSITIVE_INFINITY;
      let maxX = Number.NEGATIVE_INFINITY;
      let maxY = Number.NEGATIVE_INFINITY;

      if (innerSpan) {
        const rects = innerSpan.getClientRects();
        for (let i = 0; i < rects.length; i++) {
          const r = rects[i];
          if (r.width === 0 && r.height === 0) continue;
          if (r.left < minX) minX = r.left;
          if (r.top < minY) minY = r.top;
          if (r.right > maxX) maxX = r.right;
          if (r.bottom > maxY) maxY = r.bottom;
        }
      } else {
        const range = doc.createRange();
        range.selectNodeContents(el);
        const rects = range.getClientRects();
        for (let i = 0; i < rects.length; i++) {
          const r = rects[i];
          if (r.width === 0 && r.height === 0) continue;
          if (r.left < minX) minX = r.left;
          if (r.top < minY) minY = r.top;
          if (r.right > maxX) maxX = r.right;
          if (r.bottom > maxY) maxY = r.bottom;
        }
      }

      if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
        const r = el.getBoundingClientRect();
        minX = r.left;
        minY = r.top;
        maxX = r.right;
        maxY = r.bottom;
      }

      const pad = 14;
      const left = Math.max(0, minX - pad);
      const top = Math.max(0, minY - pad);
      const right = Math.min(dims.width, maxX + pad);
      const bottom = Math.min(dims.height, maxY + pad);

      nextText[id] = {
        leftPct: (left / dims.width) * 100,
        topPct: (top / dims.height) * 100,
        widthPct: Math.max(8, ((right - left) / dims.width) * 100),
        heightPct: Math.max(4, ((bottom - top) / dims.height) * 100),
      };
    });
    setMeasuredBoxes(nextText);

    // 2. Measure floating image overlays
    const ovNodes = doc.querySelectorAll<HTMLElement>(".img-overlay");
    const nextOv: Record<string, MeasuredBox> = {};
    ovNodes.forEach((el, idx) => {
      const id = el.getAttribute("data-overlay-id") || slide?.overlays?.[idx]?.id;
      if (!id) return;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return;
      nextOv[id] = {
        leftPct: (r.left / dims.width) * 100,
        topPct: (r.top / dims.height) * 100,
        widthPct: (r.width / dims.width) * 100,
        heightPct: (r.height / dims.height) * 100,
      };
    });
    setMeasuredOverlays(nextOv);
  }, [dims.width, dims.height, slide?.texts, slide?.overlays]);

  measureRef.current = measureIframeBlocks;

  const handleIframeLoad = React.useCallback(() => {
    measureIframeBlocks();
    const doc = iframeRef.current?.contentDocument;
    if (doc?.fonts?.ready) {
      void doc.fonts.ready.then(() => {
        measureIframeBlocks();
      });
    }
  }, [measureIframeBlocks]);

  const frameW = Math.round(dims.width * scale);
  const frameH = Math.round(dims.height * scale);

  const handleTextPointerDown = (e: React.PointerEvent, block: TextBlock) => {
    e.stopPropagation();
    if (editingBlockId === block.id || dragState) return;
    onSelectOverlay(null);
    onSelectBlock(block.id);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDragState({
      kind: "text",
      itemId: block.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: block.x,
      origY: block.y,
      liveX: block.x,
      liveY: block.y,
    });
  };

  const handleOverlayPointerDown = (e: React.PointerEvent, ov: ImageOverlay) => {
    e.stopPropagation();
    if (dragState) return;
    setEditingBlockId(null);
    onSelectBlock(null);
    onSelectOverlay(ov.id);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDragState({
      kind: "overlay",
      itemId: ov.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: ov.x,
      origY: ov.y,
      liveX: ov.x,
      liveY: ov.y,
    });
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragState) return;
    const dxPct = ((e.clientX - dragState.startClientX) / frameW) * 100;
    const dyPct = ((e.clientY - dragState.startClientY) / frameH) * 100;
    let nextX = Math.max(6, Math.min(94, dragState.origX + dxPct));
    const nextY = Math.max(6, Math.min(94, dragState.origY + dyPct));
    // Gentle center magnetic snap at x = 50%
    if (Math.abs(nextX - 50) < 1.8) nextX = 50;
    const roundedX = Math.round(nextX * 10) / 10;
    const roundedY = Math.round(nextY * 10) / 10;

    // Live 60fps DOM update inside iframe so the actual rendered element glides under your cursor!
    const selector =
      dragState.kind === "text"
        ? `.text-block[data-block-id="${CSS.escape(dragState.itemId)}"]`
        : `.img-overlay[data-overlay-id="${CSS.escape(dragState.itemId)}"]`;
    const liveEl = iframeRef.current?.contentDocument?.querySelector<HTMLElement>(selector);
    if (liveEl) {
      liveEl.style.left = `${roundedX}%`;
      liveEl.style.top = `${roundedY}%`;
    }

    setDragState((prev) =>
      prev
        ? {
            ...prev,
            liveX: roundedX,
            liveY: roundedY,
          }
        : null,
    );
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (!dragState) return;
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {}
    if (dragState.liveX !== dragState.origX || dragState.liveY !== dragState.origY) {
      measureIframeBlocks();
      if (dragState.kind === "text") {
        onMoveBlock(dragState.itemId, dragState.liveX, dragState.liveY);
      } else {
        onMoveOverlay(dragState.itemId, dragState.liveX, dragState.liveY);
      }
    }
    setDragState(null);
  };

  const isExternalFileDrag = (e: React.DragEvent) =>
    Array.from(e.dataTransfer?.types ?? []).includes("Files");

  const handleFileDragEnter = (e: React.DragEvent) => {
    if (!isExternalFileDrag(e)) return;
    e.preventDefault();
    fileDragDepthRef.current += 1;
    setFileDragActive(true);
  };

  const handleFileDragOver = (e: React.DragEvent) => {
    if (!isExternalFileDrag(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  };

  const handleFileDragLeave = (e: React.DragEvent) => {
    if (!isExternalFileDrag(e)) return;
    e.preventDefault();
    fileDragDepthRef.current = Math.max(0, fileDragDepthRef.current - 1);
    if (fileDragDepthRef.current === 0) setFileDragActive(false);
  };

  const handleFileDrop = (e: React.DragEvent) => {
    if (!isExternalFileDrag(e)) return;
    e.preventDefault();
    fileDragDepthRef.current = 0;
    setFileDragActive(false);
    const file = Array.from(e.dataTransfer.files).find((f) => f.type.startsWith("image/"));
    if (file) onDropImageFile(file);
  };

  const startInlineEdit = (block: TextBlock) => {
    setDragState(null);
    onSelectOverlay(null);
    onSelectBlock(block.id);
    setEditingBlockId(block.id);
    setInlineDraft(block.text);
  };

  const commitInlineEdit = () => {
    if (!editingBlockId) return;
    const target = slide?.texts.find((t) => t.id === editingBlockId);
    if (target && inlineDraft !== target.text) {
      onUpdateBlockText(editingBlockId, inlineDraft);
    }
    setEditingBlockId(null);
  };

  const hasVideo = Boolean(slideshow.videoPath);

  return (
    <div
      ref={stageRef}
      className="stage-ambient relative flex flex-1 flex-col items-center justify-center overflow-hidden overscroll-none select-none"
      onClick={() => {
        if (editingBlockId) commitInlineEdit();
        onSelectBlock(null);
        onSelectOverlay(null);
      }}
      onDragEnter={handleFileDragEnter}
      onDragOver={handleFileDragOver}
      onDragLeave={handleFileDragLeave}
      onDrop={handleFileDrop}
    >
      {/* Top subtle stage floating pill — fixed width across all 3 modes (zero layout shift!) */}
      <div className="absolute top-3.5 z-40 flex items-center">
        <div className="surface-card flex items-center gap-1 rounded-full p-1">
          <Button
            size="sm"
            variant={viewMode === "canvas" ? "secondary" : "ghost"}
            className="h-8 rounded-full px-3.5 text-[13px]"
            onClick={(e) => {
              e.stopPropagation();
              onChangeViewMode("canvas");
            }}
          >
            <Icon icon={Layers01Icon} />
            Canvas
          </Button>
          <Button
            size="sm"
            variant={viewMode === "tiktok" ? "secondary" : "ghost"}
            className="h-8 rounded-full px-3.5 text-[13px]"
            onClick={(e) => {
              e.stopPropagation();
              onChangeViewMode("tiktok");
            }}
          >
            <Icon icon={SmartPhone01Icon} />
            TikTok Phone
          </Button>
          <Button
            size="sm"
            variant={viewMode === "video" ? "secondary" : "ghost"}
            disabled={!hasVideo}
            title={hasVideo ? "Watch the exported MP4" : "Export an MP4 first to preview it here"}
            className="h-8 rounded-full px-3.5 text-[13px]"
            onClick={(e) => {
              e.stopPropagation();
              onChangeViewMode("video");
            }}
          >
            <Icon icon={Film01Icon} />
            MP4 Preview
          </Button>
        </div>
      </div>

      {viewMode === "tiktok" ? (
        <TikTokPhonePreview
          slideshow={slideshow}
          product={product}
          slideIndex={slideIndex}
          onSelectSlide={onSelectSlide}
          onEditSlide={onEditSlide}
          onEditCaption={onEditCaption}
        />
      ) : (
        <>
          {/* Tactile Bezel Frame */}
          <div
            className={cn(
              "phone-bezel relative overflow-hidden rounded-[26px] bg-black transition-shadow duration-150",
              fileDragActive && "ring-2 ring-sky-400 shadow-[0_0_32px_rgba(56,189,248,0.35)]",
            )}
            style={{ width: frameW, height: frameH }}
            onClick={(e) => e.stopPropagation()}
          >
            {viewMode === "video" && slideshow.videoPath ? (
              <video
                key={`${slideshow.videoPath}-${renderBust}`}
                src={studioApi.localFileUrl(slideshow.videoPath, renderBust)}
                controls
                autoPlay
                loop
                className="size-full object-cover"
              />
            ) : (
              <>
                <iframe
                  ref={iframeRef}
                  title={`Slide ${slideIndex + 1} preview`}
                  srcDoc={htmlDoc}
                  sandbox="allow-same-origin"
                  onLoad={handleIframeLoad}
                  className="pointer-events-none origin-top-left border-0 bg-black"
                  style={{
                    width: dims.width,
                    height: dims.height,
                    transform: `scale(${scale})`,
                  }}
                />

                {/* Direct-manipulation transparent handle layer over the pixel-exact Chromium iframe */}
                <div
                  className="absolute inset-0"
                  onClick={() => {
                    if (editingBlockId) commitInlineEdit();
                    onSelectBlock(null);
                    onSelectOverlay(null);
                  }}
                >
                  {/* Center snap hairline while dragging */}
                  {dragState && dragState.liveX === 50 && (
                    <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-sky-400/75" />
                  )}

                  {/* Image Overlays (Product Screenshots / Stickers) */}
                  {(slide?.overlays ?? []).map((ov) => {
                    const isSelected = ov.id === selectedOverlayId;
                    const isDragging = dragState?.kind === "overlay" && dragState.itemId === ov.id;
                    const x = isDragging ? dragState.liveX : ov.x;
                    const y = isDragging ? dragState.liveY : ov.y;
                    const box = measuredOverlays[ov.id];
                    const dragDxPx = isDragging ? ((dragState.liveX - ov.x) / 100) * frameW : 0;
                    const dragDyPx = isDragging ? ((dragState.liveY - ov.y) / 100) * frameH : 0;

                    const ovStyle: React.CSSProperties = box
                      ? {
                          left: `${box.leftPct}%`,
                          top: `${box.topPct}%`,
                          width: `${box.widthPct}%`,
                          height: `${box.heightPct}%`,
                          transform: `translate3d(${dragDxPx}px, ${dragDyPx}px, 0)`,
                          willChange: isDragging ? "transform" : undefined,
                        }
                      : {
                          left: `${ov.x}%`,
                          top: `${ov.y}%`,
                          width: `${ov.width}%`,
                          minHeight: `${Math.max(48, Math.round(frameH * 0.14))}px`,
                          transform: `translate3d(calc(-50% + ${dragDxPx}px), calc(-50% + ${dragDyPx}px), 0)`,
                          willChange: isDragging ? "transform" : undefined,
                        };

                    return (
                      <div
                        key={ov.id}
                        role="button"
                        tabIndex={0}
                        aria-label="Drag image overlay"
                        onPointerDown={(e) => handleOverlayPointerDown(e, ov)}
                        onPointerMove={handlePointerMove}
                        onPointerUp={handlePointerUp}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectBlock(null);
                          onSelectOverlay(ov.id);
                        }}
                        className={cn(
                          "group absolute rounded-xl transition-shadow duration-150 cursor-grab active:cursor-grabbing",
                          isSelected
                            ? "ring-2 ring-emerald-400 shadow-[0_0_0_1px_rgba(0,0,0,0.45),0_0_16px_rgba(52,211,153,0.28)]"
                            : "hover:ring-[1.5px] hover:ring-emerald-400/65",
                        )}
                        style={ovStyle}
                      >
                        <div
                          className={cn(
                            "pointer-events-none absolute -top-7 left-1/2 flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full bg-zinc-950/90 px-2.5 py-0.5 text-xs font-mono text-zinc-100 shadow-[0_2px_8px_rgba(0,0,0,0.45),0_0_0_1px_rgba(255,255,255,0.16)] transition-opacity duration-150 tabular-nums",
                            isSelected || isDragging ? "opacity-100" : "opacity-0 group-hover:opacity-90",
                          )}
                        >
                          <Icon icon={Image01Icon} className="size-3 text-emerald-400" />
                          Overlay · {Math.round(x)}%, {Math.round(y)}%
                        </div>
                      </div>
                    );
                  })}

                  {/* Text Blocks (Drag + Double-Click Inline Edit) */}
                  {slide?.texts.map((block) => {
                    const isSelected = block.id === selectedBlockId;
                    const isEditing = block.id === editingBlockId;
                    const isDragging = dragState?.kind === "text" && dragState.itemId === block.id;
                    const x = isDragging ? dragState.liveX : block.x;
                    const y = isDragging ? dragState.liveY : block.y;
                    const box = measuredBoxes[block.id];
                    const dragDxPx = isDragging ? ((dragState.liveX - block.x) / 100) * frameW : 0;
                    const dragDyPx = isDragging ? ((dragState.liveY - block.y) / 100) * frameH : 0;

                    const boxStyle: React.CSSProperties = box
                      ? {
                          left: `${box.leftPct}%`,
                          top: `${box.topPct}%`,
                          width: `${box.widthPct}%`,
                          height: `${box.heightPct}%`,
                          transform: `translate3d(${dragDxPx}px, ${dragDyPx}px, 0)`,
                          willChange: isDragging ? "transform" : undefined,
                        }
                      : {
                          left: `${block.x}%`,
                          top: `${block.y}%`,
                          width: `${Math.min(94, block.width + 4)}%`,
                          minHeight: `${Math.max(42, Math.round(frameH * 0.1))}px`,
                          transform: `translate3d(calc(-50% + ${dragDxPx}px), calc(-50% + ${dragDyPx}px), 0)`,
                          willChange: isDragging ? "transform" : undefined,
                        };

                    return (
                      <div
                        key={block.id}
                        role="button"
                        tabIndex={0}
                        aria-label={`Drag or double-click to edit text: ${block.text.slice(0, 32)}`}
                        onPointerDown={(e) => handleTextPointerDown(e, block)}
                        onPointerMove={handlePointerMove}
                        onPointerUp={handlePointerUp}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          startInlineEdit(block);
                        }}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectOverlay(null);
                          onSelectBlock(block.id);
                        }}
                        onKeyDown={(e) => {
                          if (isEditing) return;
                          if (e.key === "Enter") {
                            e.preventDefault();
                            e.stopPropagation();
                            startInlineEdit(block);
                          } else if (e.key === " ") {
                            e.preventDefault();
                            e.stopPropagation();
                            onSelectOverlay(null);
                            onSelectBlock(block.id);
                          }
                        }}
                        className={cn(
                          "group absolute rounded-xl transition-shadow duration-150",
                          isEditing ? "z-30 cursor-text" : "cursor-grab active:cursor-grabbing",
                          isSelected || isEditing
                            ? "ring-[1.5px] ring-sky-400 shadow-[0_0_0_1px_rgba(0,0,0,0.45),0_0_16px_rgba(56,189,248,0.2)]"
                            : "hover:ring-[1.5px] hover:ring-sky-400/55",
                        )}
                        style={boxStyle}
                      >
                        {isEditing ? (
                          <textarea
                            autoFocus
                            value={inlineDraft}
                            onChange={(e) => {
                              setInlineDraft(e.target.value);
                              onUpdateBlockText(block.id, e.target.value);
                            }}
                            onBlur={commitInlineEdit}
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => e.stopPropagation()}
                            onKeyDown={(e) => {
                              e.stopPropagation();
                              if (e.key === "Escape" || (isModKey(e) && e.key === "Enter")) {
                                e.preventDefault();
                                commitInlineEdit();
                              }
                            }}
                            style={{ textAlign: block.align }}
                            className="size-full min-h-[54px] resize-none rounded-xl bg-zinc-950/88 p-2 text-sm font-semibold leading-snug text-white selection:bg-sky-400/45 selection:text-white backdrop-blur-md focus:outline-none select-text"
                          />
                        ) : (
                          <div
                            className={cn(
                              "pointer-events-none absolute -top-7 left-1/2 flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full bg-zinc-950/90 px-2.5 py-0.5 text-xs font-mono text-zinc-100 shadow-[0_2px_8px_rgba(0,0,0,0.45),0_0_0_1px_rgba(255,255,255,0.16)] transition-opacity duration-150 tabular-nums",
                              isSelected || isDragging
                                ? "opacity-100"
                                : "opacity-0 group-hover:opacity-90",
                            )}
                          >
                            <Icon icon={MoveIcon} className="size-3 text-sky-400" />
                            {Math.round(x)}%, {Math.round(y)}%
                            <span className="text-[10px] text-zinc-400">· 2× edit</span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* External Finder photo drop overlay */}
                {fileDragActive && (
                  <div className="pointer-events-none absolute inset-0 z-40 flex flex-col items-center justify-center gap-2 bg-zinc-950/75 backdrop-blur-sm">
                    <div className="flex size-12 items-center justify-center rounded-2xl bg-sky-500/20 text-sky-300 ring-1 ring-sky-400/50">
                      <Icon icon={Image01Icon} className="size-6" />
                    </div>
                    <span className="text-sm font-semibold text-white">
                      Drop photo to apply to Slide {slideIndex + 1}
                    </span>
                    <span className="text-xs text-zinc-300">PNG, JPEG, WebP or GIF</span>
                  </div>
                )}

                {loadingHtml && (
                  <div className="pointer-events-none absolute bottom-3 right-3">
                    <Badge variant="secondary" className="bg-black/65 backdrop-blur-md text-xs">
                      Syncing
                    </Badge>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Bottom compact pager */}
          <div className="absolute bottom-3.5 flex items-center gap-2.5">
            <div className="surface-card flex items-center gap-1 rounded-full px-2 py-1">
              <Button
                size="icon-sm"
                variant="ghost"
                className="size-8 rounded-full"
                disabled={slideIndex <= 0}
                aria-label="Previous slide"
                title="Previous slide (←)"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectSlide(Math.max(0, slideIndex - 1));
                }}
              >
                <Icon icon={ArrowLeft01Icon} />
              </Button>
              <span className="px-2.5 text-[13px] font-medium text-muted-foreground tabular-nums">
                <span className="text-foreground">{slideIndex + 1}</span> / {slideshow.slides.length}
              </span>
              <Button
                size="icon-sm"
                variant="ghost"
                className="size-8 rounded-full"
                disabled={slideIndex >= slideshow.slides.length - 1}
                aria-label="Next slide"
                title="Next slide (→)"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectSlide(Math.min(slideshow.slides.length - 1, slideIndex + 1));
                }}
              >
                <Icon icon={ArrowRight01Icon} />
              </Button>
            </div>
            {viewMode === "canvas" && (
              <Button
                size="sm"
                variant={showSafeZones ? "secondary" : "outline"}
                title="Show where TikTok's buttons and caption cover the slide"
                className={cn(
                  "h-9 rounded-full px-3.5 text-[13px]",
                  showSafeZones &&
                    "text-amber-700 shadow-[0_0_0_1px_rgba(217,119,6,0.4)] dark:text-amber-300 dark:shadow-[0_0_0_1px_rgba(245,158,11,0.35)]",
                )}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleSafeZones();
                }}
              >
                <Icon icon={Shield01Icon} />
                Safe zones
              </Button>
            )}
            <Badge variant="secondary" className="font-mono text-xs">
              {dims.width}×{dims.height} · {Math.round(scale * 100)}%
            </Badge>
          </div>
        </>
      )}
    </div>
  );
});
