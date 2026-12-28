import {
  type KeyboardEventLike,
  type TabShortcut,
  isEditableTarget,
  resolveTabShortcut,
} from "@minutiae/shared/keyboard";

import type { AtlasTabs } from "./tabs";

export interface ModTabKeysDeps {
  tabs: AtlasTabs;
  /** Picks Cmd (macOS) or Ctrl as the Mod key. */
  isMacOS: boolean;
  isViewPinned(): boolean;
}

export interface TabKeysDeps extends ModTabKeysDeps {
  /** Takes the focus out of the search box. */
  leaveSearch(): void;
}

function runTabShortcut(action: TabShortcut, deps: ModTabKeysDeps): boolean {
  const { tabs } = deps;
  if (typeof action === "number") {
    tabs.activateNumber(action);
    return true;
  }
  switch (action) {
    case "close-tab":
      return tabs.closeActive(deps.isViewPinned());
    case "tab-back":
    case "tab-forward":
      tabs.step(action === "tab-back" ? "back" : "forward");
      return true;
    case "tab-next":
    case "tab-prev":
      tabs.cycle(action === "tab-next" ? 1 : -1);
      return true;
  }
}

/** Runs the tab keys that are safe while the user types in a note; false leaves the key to Obsidian. */
export function handleModTabKeys(event: KeyboardEventLike, deps: ModTabKeysDeps): boolean {
  const action = resolveTabShortcut(event, deps.isMacOS);
  return action !== null && runTabShortcut(action, deps);
}

/** Runs the tab keys of the Atlas view, the same ones as the tracker; false leaves the key to Obsidian. */
export function handleTabKeys(event: KeyboardEventLike, deps: TabKeysDeps): boolean {
  const action = resolveTabShortcut(event, deps.isMacOS);
  if (action) return runTabShortcut(action, deps);

  if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return false;
  if (event.isComposing || event.repeat) return false;
  const isEscape = event.key === "Escape";
  if (isEditableTarget(event.target)) {
    // The search box clears its own text on the first Escape.
    if (!isEscape || (event.target as { value?: string }).value) return false;
    deps.leaveSearch();
    return true;
  }
  if (isEscape) return deps.tabs.step("back");
  // The code is the same under a Korean input method, the key is not.
  const bracket = event.code || event.key;
  if (bracket === "BracketLeft" || bracket === "[") return runTabShortcut("tab-prev", deps);
  if (bracket === "BracketRight" || bracket === "]") return runTabShortcut("tab-next", deps);
  return false;
}
