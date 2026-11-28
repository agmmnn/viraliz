export const isElectron =
  typeof window !== "undefined" && Boolean(window.__viralizDesktop?.isElectron);

export const isMac = (() => {
  if (typeof window !== "undefined" && window.__viralizDesktop?.platform) {
    return window.__viralizDesktop.platform === "darwin";
  }
  if (typeof navigator !== "undefined") {
    return /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  }
  return false;
})();

export const MOD_KEY = isMac ? "⌘" : "Ctrl+";

export function isModKey(e: Pick<KeyboardEvent, "metaKey" | "ctrlKey">): boolean {
  return isMac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
}

/**
 * Formats canonical shortcuts like "Mod+N", "Mod+Shift+E", "Mod+,"
 * into platform-native strings ("⌘N", "⇧⌘E", "⌘," on macOS;
 * "Ctrl+N", "Ctrl+Shift+E", "Ctrl+," on Windows/Linux).
 */
export function formatShortcut(spec: string): string {
  const parts = spec.split("+").map((p) => p.trim());
  const modifiers: string[] = [];
  let key = "";

  for (const part of parts) {
    const lower = part.toLowerCase();
    if (lower === "mod" || lower === "cmdorctrl") {
      modifiers.push("mod");
    } else if (lower === "shift") {
      modifiers.push("shift");
    } else if (lower === "alt" || lower === "option") {
      modifiers.push("alt");
    } else if (lower === "ctrl" || lower === "control") {
      modifiers.push("ctrl");
    } else {
      key = part;
    }
  }

  if (isMac) {
    // macOS HIG modifier symbol order: ⌃ ⌥ ⇧ ⌘
    let out = "";
    if (modifiers.includes("ctrl")) out += "⌃";
    if (modifiers.includes("alt")) out += "⌥";
    if (modifiers.includes("shift")) out += "⇧";
    if (modifiers.includes("mod")) out += "⌘";
    return `${out}${key}`;
  }

  const out: string[] = [];
  if (modifiers.includes("mod") || modifiers.includes("ctrl")) out.push("Ctrl");
  if (modifiers.includes("alt")) out.push("Alt");
  if (modifiers.includes("shift")) out.push("Shift");
  if (key) out.push(key);
  return out.join("+");
}

export function isEditableElement(el: EventTarget | Element | null): boolean {
  if (!el || !(el instanceof Element)) return false;
  const tag = el.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if ((el as HTMLElement).isContentEditable) return true;
  return Boolean(el.closest("[contenteditable='true']"));
}

export function hasOpenDialog(): boolean {
  if (typeof document === "undefined") return false;
  return Boolean(document.querySelector('[role="dialog"], [role="alertdialog"]'));
}
