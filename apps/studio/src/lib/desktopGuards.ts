import { isEditableElement, isModKey } from "@/lib/platform";

let installed = false;

/**
 * Installs desktop-native browser guards at renderer boot:
 * - Bubbling-phase file drop guard so dropping files outside CanvasStage never navigates to file://.
 * - External http/https/mailto anchor routing via Electron shell.openExternal.
 * - Production Electron-only contextmenu suppression on chrome (while preserving inputs & selections)
 *   and suppression of browser-only shortcuts (Reload, Find, View Source, Page Zoom).
 *   Note: Mod+P is intentionally NEVER blocked because it toggles TikTok Phone Preview.
 */
export function installDesktopGuards(): void {
  if (installed || typeof window === "undefined" || typeof document === "undefined") return;
  installed = true;

  // 1. Bubbling-phase file drag/drop guard (runs AFTER CanvasStage's dropzone handlers)
  document.addEventListener("dragover", (e) => {
    if (e.defaultPrevented) return;
    if (e.dataTransfer?.types && Array.from(e.dataTransfer.types).includes("Files")) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "none";
    }
  });

  document.addEventListener("drop", (e) => {
    if (e.defaultPrevented) return;
    if (e.dataTransfer?.types && Array.from(e.dataTransfer.types).includes("Files")) {
      e.preventDefault();
    }
  });

  // 2. External link handler inside Electron so http/https/mailto open in OS default app
  if (window.__viralizDesktop?.isElectron && window.__viralizDesktop.openExternal) {
    document.addEventListener("click", (e) => {
      if (e.defaultPrevented) return;
      const target = e.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest("a[href]") as HTMLAnchorElement | null;
      if (!anchor) return;
      const href = anchor.getAttribute("href");
      if (!href) return;
      if (/^(https?:|mailto:)/i.test(href)) {
        try {
          const parsed = new URL(href, window.location.href);
          if (parsed.protocol === "mailto:" || parsed.origin !== window.location.origin) {
            e.preventDefault();
            void window.__viralizDesktop?.openExternal?.(parsed.toString());
          }
        } catch {}
      }
    });
  }

  // 3. Packaged Electron-only browser chrome guards (dev Electron `bun run desktop` keeps Cmd+R & DevTools)
  if (window.__viralizDesktop?.isElectron && window.__viralizDesktop.isPackaged) {
    document.addEventListener("contextmenu", (e) => {
      if (e.defaultPrevented) return;
      if (isEditableElement(e.target)) return;
      const selection = window.getSelection()?.toString().trim() ?? "";
      if (selection.length > 0) return;
      e.preventDefault();
    });

    window.addEventListener(
      "keydown",
      (e) => {
        if (e.key === "F5") {
          e.preventDefault();
          return;
        }
        if (!isModKey(e)) return;
        const k = e.key.toLowerCase();
        // Block browser reload, find-in-page, find-next, view-source, and page zoom
        if (
          k === "r" ||
          k === "f" ||
          k === "g" ||
          k === "u" ||
          k === "=" ||
          k === "+" ||
          k === "-" ||
          k === "0"
        ) {
          e.preventDefault();
        }
      },
      true,
    );
  }
}
