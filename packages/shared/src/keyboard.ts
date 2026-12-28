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

/** A number is the 1-9 of Mod+1 to Mod+9, for TabsController.activateNumber. */
export type TabShortcut = TabShortcutAction | number;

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

// The key covers the numpad, whose code would also match Ctrl+End while Num Lock is off.
function resolveTabNumber(code: string, key: string): number | null {
  const digit = /^Digit([1-9])$/.exec(code)?.[1] ?? /^[1-9]$/.exec(key)?.[0];
  return digit ? Number(digit) : null;
}

/** Mod is Cmd on macOS and Ctrl elsewhere, matching Obsidian's own hotkeys. */
export function resolveTabShortcut(event: KeyboardEventLike, isMacOS: boolean): TabShortcut | null {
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
  if (binding) return binding.action;
  return shift ? null : resolveTabNumber(code, event.key);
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
