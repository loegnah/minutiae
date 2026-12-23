export interface KeyboardEventLike {
  key: string;
  code?: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  isComposing?: boolean;
  repeat?: boolean;
  target?: unknown;
}

export type TabShortcutAction = "close-tab" | "tab-back" | "tab-forward" | "tab-next" | "tab-prev";

interface TabShortcutBinding {
  action: TabShortcutAction;
  codes: readonly string[];
  keys: readonly string[];
  shift: boolean;
}

// Shift turns the bracket keys into braces, so the key fallback lists those too.
const TAB_BINDINGS: readonly TabShortcutBinding[] = [
  { action: "close-tab", codes: ["KeyW"], keys: ["w"], shift: false },
  { action: "tab-back", codes: ["BracketLeft"], keys: ["["], shift: false },
  { action: "tab-forward", codes: ["BracketRight"], keys: ["]"], shift: false },
  { action: "tab-prev", codes: ["BracketLeft"], keys: ["{"], shift: true },
  { action: "tab-next", codes: ["BracketRight"], keys: ["}"], shift: true },
];

/** Mod is Cmd on macOS and Ctrl elsewhere, matching Obsidian's own hotkeys. */
export function resolveTabShortcut(
  event: KeyboardEventLike,
  isMacOS: boolean,
): TabShortcutAction | null {
  const mod = isMacOS ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  if (!mod || event.altKey || event.isComposing) return null;
  const shift = Boolean(event.shiftKey);
  const code = event.code ?? "";
  const lowerKey = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  const binding = TAB_BINDINGS.find(
    (item) =>
      item.shift === shift &&
      (code.length > 0 ? item.codes.includes(code) : item.keys.includes(lowerKey)),
  );
  return binding?.action ?? null;
}

export function isEditableTarget(target: unknown): boolean {
  if (!target || typeof target !== "object") return false;
  const el = target as {
    tagName?: unknown;
    isContentEditable?: unknown;
    getAttribute?: (name: string) => string | null;
  };
  const tag = typeof el.tagName === "string" ? el.tagName.toUpperCase() : "";
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (el.isContentEditable === true) return true;
  if (typeof el.getAttribute === "function") {
    const attr = el.getAttribute("contenteditable");
    if (attr !== null && attr.toLowerCase() !== "false") return true;
  }
  return false;
}
