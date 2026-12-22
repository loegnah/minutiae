export type GlobalCommandId =
  | "open-tracker"
  | "open-tracker-sidebar"
  | "create-issue"
  | "create-project"
  | "create-initiative"
  | "create-area"
  | "create-view"
  | "open-all-issues"
  | "open-projects"
  | "open-initiatives";

export interface GlobalCommandSpec {
  id: GlobalCommandId;
  name: string;
  description: string;
}

export const TRACKER_GLOBAL_COMMANDS: readonly GlobalCommandSpec[] = [
  {
    id: "open-tracker",
    name: "Open Minutiae Tracker",
    description: "Open or focus the Tracker workspace",
  },
  {
    id: "create-issue",
    name: "Create tracker issue",
    description: "Create a new issue from anywhere",
  },
  {
    id: "create-project",
    name: "Create tracker project",
    description: "Create a new project from anywhere",
  },
  {
    id: "create-initiative",
    name: "Create tracker initiative",
    description: "Create a new initiative from anywhere",
  },
  {
    id: "create-area",
    name: "Create tracker area",
    description: "Create a new area that groups initiatives",
  },
  {
    id: "create-view",
    name: "Create tracker view",
    description: "Create a new custom view from anywhere",
  },
  {
    id: "open-tracker-sidebar",
    name: "Open Minutiae Tracker sidebar",
    description: "Reveal the Tracker navigation sidebar",
  },
  {
    id: "open-all-issues",
    name: "Open Tracker: All Issues",
    description: "Open Tracker switched to All Issues",
  },
  {
    id: "open-projects",
    name: "Open Tracker: Projects",
    description: "Open Tracker switched to Projects",
  },
  {
    id: "open-initiatives",
    name: "Open Tracker: Initiatives",
    description: "Open Tracker switched to Initiatives",
  },
];

export type WorkspaceShortcutAction =
  | "create-issue"
  | "create-project"
  | "create-initiative"
  | "create-view"
  | "toggle-view-mode"
  | "focus-search"
  | "toggle-filter"
  | "toggle-display"
  | "clear-filters"
  | "scope-all"
  | "scope-projects"
  | "scope-initiatives"
  | "next-tab"
  | "prev-tab"
  | "select-next"
  | "select-prev"
  | "select-left"
  | "select-right"
  | "open-selected"
  | "edit-selected"
  | "open-selected-note"
  | "change-selected-status"
  | "change-selected-priority"
  | "delete-selected-issue"
  | "escape"
  | "show-help";

export type WorkspaceShortcutCategory = "create" | "view" | "scope" | "navigation" | "item";

export interface WorkspaceShortcutHelpEntry {
  keys: string;
  description: string;
  category: WorkspaceShortcutCategory;
}

export const WORKSPACE_SHORTCUT_HELP: readonly WorkspaceShortcutHelpEntry[] = [
  { keys: "C", description: "New issue", category: "create" },
  { keys: "Shift+P", description: "New project", category: "create" },
  { keys: "Shift+I", description: "New initiative", category: "create" },
  { keys: "Shift+V", description: "New custom view", category: "create" },
  { keys: "V", description: "Toggle Kanban / List layout", category: "view" },
  { keys: "/", description: "Focus search input", category: "view" },
  { keys: "F", description: "Toggle Filter popover", category: "view" },
  { keys: "D", description: "Toggle Display popover", category: "view" },
  { keys: "Shift+X", description: "Clear active filters", category: "view" },
  { keys: "?", description: "Show keyboard shortcuts", category: "view" },
  { keys: "1", description: "Go to All Issues", category: "scope" },
  { keys: "2", description: "Go to Projects", category: "scope" },
  { keys: "3", description: "Go to Initiatives", category: "scope" },
  { keys: "]", description: "Next tab", category: "scope" },
  { keys: "[", description: "Previous tab", category: "scope" },
  { keys: "Cmd/Ctrl+Shift+]", description: "Next tab, even from a text field", category: "scope" },
  {
    keys: "Cmd/Ctrl+Shift+[",
    description: "Previous tab, even from a text field",
    category: "scope",
  },
  { keys: "Cmd/Ctrl+W", description: "Close tab", category: "scope" },
  { keys: "Cmd/Ctrl+[", description: "Back in tab history", category: "scope" },
  { keys: "Cmd/Ctrl+]", description: "Forward in tab history", category: "scope" },
  { keys: "J / ↓", description: "Select next card or row", category: "navigation" },
  { keys: "K / ↑", description: "Select previous card or row", category: "navigation" },
  { keys: "H / ←", description: "Select previous column or card", category: "navigation" },
  { keys: "L / →", description: "Select next column or card", category: "navigation" },
  {
    keys: "Esc",
    description: "Close popover, blur search, clear selection, then go back in tab history",
    category: "navigation",
  },
  { keys: "Enter", description: "Open or edit selected item", category: "item" },
  { keys: "E", description: "Edit selected item", category: "item" },
  { keys: "O", description: "Open selected item's markdown note", category: "item" },
  { keys: "S", description: "Change selected item's status", category: "item" },
  { keys: "P", description: "Change selected issue's priority", category: "item" },
  { keys: "Middle-click", description: "Move card or row to its next status", category: "item" },
  { keys: "Ctrl+Shift+Backspace", description: "Delete selected issue", category: "item" },
];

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

interface ShortcutBinding {
  action: WorkspaceShortcutAction;
  codes: readonly string[];
  keys: readonly string[];
  ctrl?: boolean;
  shift?: boolean;
  repeatable?: boolean;
}

const WORKSPACE_BINDINGS: readonly ShortcutBinding[] = [
  { action: "escape", codes: ["Escape"], keys: ["Escape"] },
  { action: "create-issue", codes: ["KeyC"], keys: ["c"], shift: false },
  { action: "create-project", codes: ["KeyP"], keys: ["p"], shift: true },
  { action: "create-initiative", codes: ["KeyI"], keys: ["i"], shift: true },
  { action: "create-view", codes: ["KeyV"], keys: ["v"], shift: true },
  { action: "toggle-view-mode", codes: ["KeyV"], keys: ["v"], shift: false },
  { action: "focus-search", codes: ["Slash"], keys: ["/"], shift: false },
  { action: "show-help", codes: ["Slash"], keys: ["?"], shift: true },
  { action: "toggle-filter", codes: ["KeyF"], keys: ["f"], shift: false },
  { action: "toggle-display", codes: ["KeyD"], keys: ["d"], shift: false },
  { action: "clear-filters", codes: ["KeyX"], keys: ["x"], shift: true },
  { action: "scope-all", codes: ["Digit1"], keys: ["1"], shift: false },
  { action: "scope-projects", codes: ["Digit2"], keys: ["2"], shift: false },
  { action: "scope-initiatives", codes: ["Digit3"], keys: ["3"], shift: false },
  { action: "next-tab", codes: ["BracketRight"], keys: ["]"], shift: false },
  { action: "prev-tab", codes: ["BracketLeft"], keys: ["["], shift: false },
  {
    action: "select-next",
    codes: ["KeyJ", "ArrowDown"],
    keys: ["j", "ArrowDown"],
    shift: false,
    repeatable: true,
  },
  {
    action: "select-prev",
    codes: ["KeyK", "ArrowUp"],
    keys: ["k", "ArrowUp"],
    shift: false,
    repeatable: true,
  },
  {
    action: "select-left",
    codes: ["KeyH", "ArrowLeft"],
    keys: ["h", "ArrowLeft"],
    shift: false,
    repeatable: true,
  },
  {
    action: "select-right",
    codes: ["KeyL", "ArrowRight"],
    keys: ["l", "ArrowRight"],
    shift: false,
    repeatable: true,
  },
  { action: "open-selected", codes: ["Enter", "NumpadEnter"], keys: ["Enter"], shift: false },
  { action: "edit-selected", codes: ["KeyE"], keys: ["e"], shift: false },
  { action: "open-selected-note", codes: ["KeyO"], keys: ["o"], shift: false },
  { action: "change-selected-status", codes: ["KeyS"], keys: ["s"], shift: false },
  { action: "change-selected-priority", codes: ["KeyP"], keys: ["p"], shift: false },
  {
    action: "delete-selected-issue",
    codes: ["Backspace"],
    keys: ["Backspace"],
    ctrl: true,
    shift: true,
  },
];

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

/** Focus moves onto an option only while its select's picker is open. */
function isOpenPickerTarget(target: unknown): boolean {
  return (target as { tagName?: unknown } | null)?.tagName === "OPTION";
}

/** Obsidian focuses another leaf on any Escape that reaches it, but preventDefault would keep the picker open. */
export function leaveKeyToOpenPicker(event: {
  key: string;
  target?: unknown;
  stopPropagation?: () => void;
}): boolean {
  if (!isOpenPickerTarget(event.target)) return false;
  if (event.key === "Escape") event.stopPropagation?.();
  return true;
}

export function isInteractiveControlTarget(target: unknown): boolean {
  if (!target || typeof target !== "object") return false;
  const el = target as { tagName?: unknown };
  const tag = typeof el.tagName === "string" ? el.tagName.toUpperCase() : "";
  return tag === "BUTTON" || tag === "A" || isEditableTarget(target);
}

export function resolveWorkspaceShortcut(event: KeyboardEventLike): WorkspaceShortcutAction | null {
  if (event.metaKey || event.altKey) return null;

  const ctrl = Boolean(event.ctrlKey);
  const shift = Boolean(event.shiftKey);
  const code = event.code ?? "";
  const key = event.key;
  const lowerKey = key.length === 1 ? key.toLowerCase() : key;

  // Physical code matching keeps shortcuts responsive under non-Latin IME layouts.
  for (const binding of WORKSPACE_BINDINGS) {
    const expectCtrl = Boolean(binding.ctrl);
    if (expectCtrl !== ctrl) continue;
    if (binding.shift !== undefined && binding.shift !== shift) continue;
    const matched =
      code.length > 0 ? binding.codes.includes(code) : binding.keys.includes(lowerKey);
    if (!matched) continue;
    if (event.repeat && !binding.repeatable) return null;
    return binding.action;
  }

  // Fallback for keyboard layouts where `?` is not on Shift+Slash.
  if (!ctrl && key === "?" && !event.repeat) {
    return "show-help";
  }

  return null;
}

export function isDeleteIssueShortcut(event: KeyboardEventLike): boolean {
  if (event.isComposing) return false;
  return resolveWorkspaceShortcut(event) === "delete-selected-issue";
}

export type SelectedTrackerItem =
  | { kind: "issue"; id: string }
  | { kind: "project"; id: string }
  | { kind: "initiative"; id: string };

type SelectionColumns = readonly (readonly SelectedTrackerItem[])[];

export type SelectionLayout =
  | { kind: "columns"; columns: SelectionColumns }
  /** Kanban lanes: left/right stays in a lane, up/down walks a status column across lanes. */
  | { kind: "lanes"; lanes: readonly SelectionColumns[] }
  | { kind: "list"; items: readonly SelectedTrackerItem[] }
  | { kind: "grid"; items: readonly SelectedTrackerItem[] };

export type NavigationDirection = "up" | "down" | "left" | "right";

export function isSameSelectedItem(
  a: SelectedTrackerItem | null,
  b: SelectedTrackerItem | null,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.kind === b.kind && a.id === b.id;
}

export function isItemInLayout(layout: SelectionLayout, item: SelectedTrackerItem | null): boolean {
  if (!item) return false;
  if (layout.kind === "lanes") {
    return layout.lanes.some((lane) => isItemInLayout({ kind: "columns", columns: lane }, item));
  }
  if (layout.kind === "columns") {
    return layout.columns.some((col) => col.some((entry) => isSameSelectedItem(entry, item)));
  }
  return layout.items.some((entry) => isSameSelectedItem(entry, item));
}

export function moveSelection(
  layout: SelectionLayout,
  current: SelectedTrackerItem | null,
  direction: NavigationDirection,
): SelectedTrackerItem | null {
  if (layout.kind === "lanes") {
    const lane = current
      ? layout.lanes.find((columns) => isItemInLayout({ kind: "columns", columns }, current))
      : undefined;
    if (lane && (direction === "left" || direction === "right")) {
      return moveSelection({ kind: "columns", columns: lane }, current, direction);
    }
    const columnCount = Math.max(0, ...layout.lanes.map((columns) => columns.length));
    const statusColumns = Array.from({ length: columnCount }, (_, index) =>
      layout.lanes.flatMap((columns) => columns[index] ?? []),
    );
    return moveSelection({ kind: "columns", columns: statusColumns }, current, direction);
  }
  if (layout.kind === "columns") {
    const nonEmptyColumns = layout.columns.filter((col) => col.length > 0);
    if (nonEmptyColumns.length === 0) return null;

    let colIdx = -1;
    let rowIdx = -1;
    if (current) {
      for (let c = 0; c < nonEmptyColumns.length; c += 1) {
        const r = nonEmptyColumns[c].findIndex((entry) => isSameSelectedItem(entry, current));
        if (r !== -1) {
          colIdx = c;
          rowIdx = r;
          break;
        }
      }
    }

    if (colIdx === -1) {
      if (direction === "up") {
        const firstCol = nonEmptyColumns[0];
        return firstCol[firstCol.length - 1];
      }
      return nonEmptyColumns[0][0];
    }

    if (direction === "down") {
      const col = nonEmptyColumns[colIdx];
      return col[Math.min(col.length - 1, rowIdx + 1)];
    }
    if (direction === "up") {
      const col = nonEmptyColumns[colIdx];
      return col[Math.max(0, rowIdx - 1)];
    }
    if (direction === "right") {
      const nextColIdx = Math.min(nonEmptyColumns.length - 1, colIdx + 1);
      const nextCol = nonEmptyColumns[nextColIdx];
      return nextCol[Math.min(nextCol.length - 1, rowIdx)];
    }
    const prevColIdx = Math.max(0, colIdx - 1);
    const prevCol = nonEmptyColumns[prevColIdx];
    return prevCol[Math.min(prevCol.length - 1, rowIdx)];
  }

  const items = layout.items;
  if (items.length === 0) return null;

  const currentIdx = current ? items.findIndex((entry) => isSameSelectedItem(entry, current)) : -1;

  if (currentIdx === -1) {
    return direction === "up" || (layout.kind === "grid" && direction === "left")
      ? items[items.length - 1]
      : items[0];
  }

  if (layout.kind === "list") {
    if (direction === "down") return items[Math.min(items.length - 1, currentIdx + 1)];
    if (direction === "up") return items[Math.max(0, currentIdx - 1)];
    return items[currentIdx];
  }

  if (direction === "down" || direction === "right") {
    return items[Math.min(items.length - 1, currentIdx + 1)];
  }
  return items[Math.max(0, currentIdx - 1)];
}
