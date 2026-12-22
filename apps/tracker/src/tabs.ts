import { nextObjectId } from "@minutiae/shared/objectIds";

import type { BoardView, TrackerSnapshot } from "./model";
import type { TrackerScope } from "./query";

export interface TrackerTab {
  id: string;
  scope: TrackerScope;
  /** Oldest first; Back returns to the last entry. Omitted while empty. */
  back?: TrackerScope[];
  /** Farthest first; Forward returns to the last entry. Omitted while empty. */
  forward?: TrackerScope[];
  /** Pinned tabs lead the bar, keep their scope, and refuse to close. Omitted while unpinned. */
  pinned?: true;
}

export type TabHistoryDirection = "back" | "forward";

export interface TrackerTabsState {
  tabs: TrackerTab[];
  activeTabId: string;
}

const TAB_ID_PREFIX = "TAB";
/** Bounds each stack so the tabs saved in settings stay small. */
export const TAB_HISTORY_LIMIT = 50;

export function trackerScopeKey(scope: TrackerScope): string {
  if (scope.kind === "initiative") return `initiative:${scope.initiativeId}`;
  if (scope.kind === "project") return `project:${scope.projectId}`;
  if (scope.kind === "view") return `view:${scope.viewId}`;
  return scope.kind;
}

function createTab(
  id: string,
  scope: TrackerScope,
  back: readonly TrackerScope[] = [],
  forward: readonly TrackerScope[] = [],
  pinned = false,
): TrackerTab {
  const tab: TrackerTab = { id, scope };
  if (back.length > 0) tab.back = back.slice(-TAB_HISTORY_LIMIT);
  if (forward.length > 0) tab.forward = forward.slice(-TAB_HISTORY_LIMIT);
  if (pinned) tab.pinned = true;
  return tab;
}

function countPinned(tabs: readonly TrackerTab[]): number {
  return tabs.filter((tab) => tab.pinned).length;
}

function replaceTab(state: TrackerTabsState, tab: TrackerTab): TrackerTabsState {
  return {
    tabs: state.tabs.map((item) => (item.id === tab.id ? tab : item)),
    activeTabId: state.activeTabId,
  };
}

export function createTabsState(scope: TrackerScope = { kind: "all" }): TrackerTabsState {
  const id = nextObjectId(TAB_ID_PREFIX, []);
  return { tabs: [{ id, scope }], activeTabId: id };
}

export function getActiveTab(state: TrackerTabsState): TrackerTab {
  return state.tabs.find((tab) => tab.id === state.activeTabId) ?? state.tabs[0];
}

export function activateTab(state: TrackerTabsState, tabId: string): TrackerTabsState {
  if (state.activeTabId === tabId || !state.tabs.some((tab) => tab.id === tabId)) return state;
  return { tabs: state.tabs, activeTabId: tabId };
}

/** Focuses a tab already showing the scope instead of opening a duplicate. */
export function openTab(state: TrackerTabsState, scope: TrackerScope): TrackerTabsState {
  const key = trackerScopeKey(scope);
  const existing = state.tabs.find((tab) => trackerScopeKey(tab.scope) === key);
  if (existing) return activateTab(state, existing.id);

  const tab = createTab(
    nextObjectId(
      TAB_ID_PREFIX,
      state.tabs.map((item) => item.id),
    ),
    scope,
  );
  const tabs = [...state.tabs];
  const index = Math.max(tabs.indexOf(getActiveTab(state)) + 1, countPinned(tabs));
  tabs.splice(index, 0, tab);
  return { tabs, activeTabId: tab.id };
}

/** A pinned tab keeps its scope, so navigating from it opens or focuses another tab. */
export function navigateActiveTab(state: TrackerTabsState, scope: TrackerScope): TrackerTabsState {
  const active = getActiveTab(state);
  if (trackerScopeKey(active.scope) === trackerScopeKey(scope)) return state;
  if (active.pinned) return openTab(state, scope);
  return replaceTab(state, createTab(active.id, scope, [...(active.back ?? []), active.scope]));
}

/** Pinning moves the tab to the end of the pinned group; unpinning, to the start of the rest. */
export function setTabPinned(
  state: TrackerTabsState,
  tabId: string,
  pinned: boolean,
): TrackerTabsState {
  const tab = state.tabs.find((item) => item.id === tabId);
  if (!tab || Boolean(tab.pinned) === pinned) return state;
  const others = state.tabs.filter((item) => item.id !== tabId);
  const tabs = [...others];
  tabs.splice(countPinned(others), 0, createTab(tab.id, tab.scope, tab.back, tab.forward, pinned));
  return { tabs, activeTabId: state.activeTabId };
}

export function stepActiveTabHistory(
  state: TrackerTabsState,
  direction: TabHistoryDirection,
): TrackerTabsState {
  const active = getActiveTab(state);
  const from = (direction === "back" ? active.back : active.forward) ?? [];
  if (from.length === 0 || active.pinned) return state;
  const target = from[from.length - 1];
  const rest = from.slice(0, -1);
  const to = [...((direction === "back" ? active.forward : active.back) ?? []), active.scope];
  return replaceTab(
    state,
    direction === "back"
      ? createTab(active.id, target, rest, to)
      : createTab(active.id, target, to, rest),
  );
}

export function closeTab(state: TrackerTabsState, tabId: string): TrackerTabsState {
  return keepTabs(state, (tab) => tab.id !== tabId || Boolean(tab.pinned));
}

export function closeOtherTabs(state: TrackerTabsState, tabId: string): TrackerTabsState {
  if (!state.tabs.some((tab) => tab.id === tabId)) return state;
  return activateTab(
    keepTabs(state, (tab) => tab.id === tabId || Boolean(tab.pinned)),
    tabId,
  );
}

/** Removed tabs hand focus to the tab that slides into their place, like a browser. */
export function keepTabs(
  state: TrackerTabsState,
  keep: (tab: TrackerTab) => boolean,
): TrackerTabsState {
  const tabs = state.tabs.filter(keep);
  if (tabs.length === state.tabs.length) return state;
  if (tabs.length === 0) return createTabsState();
  if (tabs.some((tab) => tab.id === state.activeTabId)) {
    return { tabs, activeTabId: state.activeTabId };
  }
  const activeIndex = state.tabs.findIndex((tab) => tab.id === state.activeTabId);
  const keptBeforeActive = state.tabs.slice(0, Math.max(0, activeIndex)).filter(keep).length;
  return { tabs, activeTabId: tabs[Math.min(keptBeforeActive, tabs.length - 1)].id };
}

/** Pruning can leave neighbors equal, such as A, B, A losing B, so those collapse into one step. */
function pruneHistory(
  history: readonly TrackerScope[] | undefined,
  current: TrackerScope,
  keepScope: (scope: TrackerScope) => boolean,
): TrackerScope[] {
  const kept: TrackerScope[] = [];
  for (const scope of [...(history ?? []).filter(keepScope), current]) {
    if (kept.length === 0 || trackerScopeKey(kept[kept.length - 1]) !== trackerScopeKey(scope)) {
      kept.push(scope);
    }
  }
  return kept.slice(0, -1);
}

/** Drops tabs on a missing scope and the same scopes from the history of the tabs that stay. */
export function keepScopes(
  state: TrackerTabsState,
  keepScope: (scope: TrackerScope) => boolean,
): TrackerTabsState {
  const kept = keepTabs(state, (tab) => keepScope(tab.scope));
  let changed = kept !== state;
  const tabs = kept.tabs.map((tab) => {
    const back = pruneHistory(tab.back, tab.scope, keepScope);
    const forward = pruneHistory(tab.forward, tab.scope, keepScope);
    if (back.length === (tab.back?.length ?? 0) && forward.length === (tab.forward?.length ?? 0)) {
      return tab;
    }
    changed = true;
    return createTab(tab.id, tab.scope, back, forward, tab.pinned);
  });
  return changed ? { tabs, activeTabId: kept.activeTabId } : state;
}

export function cycleTab(state: TrackerTabsState, offset: number): TrackerTabsState {
  const count = state.tabs.length;
  const index = state.tabs.indexOf(getActiveTab(state));
  return activateTab(state, state.tabs[(((index + offset) % count) + count) % count].id);
}

function parseScope(raw: unknown): TrackerScope | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  switch (value.kind) {
    case "all":
    case "initiatives":
    case "projects":
      return { kind: value.kind };
    case "initiative":
      return typeof value.initiativeId === "string"
        ? { kind: "initiative", initiativeId: value.initiativeId }
        : null;
    case "project":
      return typeof value.projectId === "string"
        ? { kind: "project", projectId: value.projectId }
        : null;
    case "view":
      return typeof value.viewId === "string" ? { kind: "view", viewId: value.viewId } : null;
    default:
      return null;
  }
}

function parseHistory(raw: unknown): TrackerScope[] {
  if (!Array.isArray(raw)) return [];
  return raw.map(parseScope).filter((scope): scope is TrackerScope => scope !== null);
}

/** Reads persisted tabs; anything malformed falls back to a single All Issues tab. */
export function parseTabsState(raw: unknown): TrackerTabsState {
  if (!raw || typeof raw !== "object") return createTabsState();
  const value = raw as Record<string, unknown>;
  const tabs: TrackerTab[] = [];
  const seenIds = new Set<string>();
  for (const item of Array.isArray(value.tabs) ? value.tabs : []) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const id = record.id;
    const scope = parseScope(record.scope);
    // Navigating a tab can leave two tabs on one scope, so only ids must be unique.
    if (typeof id !== "string" || !id || !scope || seenIds.has(id)) continue;
    seenIds.add(id);
    tabs.push(
      createTab(
        id,
        scope,
        parseHistory(record.back),
        parseHistory(record.forward),
        record.pinned === true,
      ),
    );
  }
  if (tabs.length === 0) return createTabsState();
  tabs.sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));
  const activeTabId =
    typeof value.activeTabId === "string" && seenIds.has(value.activeTabId)
      ? value.activeTabId
      : tabs[0].id;
  return { tabs, activeTabId };
}

export function isScopeAvailable(
  scope: TrackerScope,
  snapshot: TrackerSnapshot,
  views: readonly BoardView[],
): boolean {
  if (scope.kind === "initiative") {
    return snapshot.initiatives.some((item) => item.id === scope.initiativeId);
  }
  if (scope.kind === "project")
    return snapshot.projects.some((item) => item.id === scope.projectId);
  if (scope.kind === "view") return views.some((view) => view.id === scope.viewId);
  return true;
}

export function resolveScopeTitle(
  scope: TrackerScope,
  snapshot: TrackerSnapshot,
  views: readonly BoardView[],
): string {
  switch (scope.kind) {
    case "all":
      return "All Issues";
    case "projects":
      return "Projects";
    case "initiatives":
      return "Initiatives";
    case "initiative":
      return (
        snapshot.initiatives.find((item) => item.id === scope.initiativeId)?.title ??
        scope.initiativeId
      );
    case "project":
      return (
        snapshot.projects.find((item) => item.id === scope.projectId)?.title ?? scope.projectId
      );
    case "view":
      return views.find((view) => view.id === scope.viewId)?.name ?? scope.viewId;
  }
}

/** Owns the open tabs; scope readers see the active tab's scope. */
export class TrackerTabsController {
  private state: TrackerTabsState;
  private readonly listeners = new Set<() => void>();

  constructor(
    initial: TrackerTabsState,
    private readonly onChange?: (state: TrackerTabsState) => void,
  ) {
    this.state = initial;
  }

  getState(): TrackerTabsState {
    return this.state;
  }

  getScope(): TrackerScope {
    return getActiveTab(this.state).scope;
  }

  navigate(scope: TrackerScope): void {
    this.apply(navigateActiveTab(this.state, scope));
  }

  open(scope: TrackerScope): void {
    this.apply(openTab(this.state, scope));
  }

  activate(tabId: string): void {
    this.apply(activateTab(this.state, tabId));
  }

  close(tabId: string): void {
    this.apply(closeTab(this.state, tabId));
  }

  closeOthers(tabId: string): void {
    this.apply(closeOtherTabs(this.state, tabId));
  }

  setPinned(tabId: string, pinned: boolean): void {
    this.apply(setTabPinned(this.state, tabId, pinned));
  }

  /** Returns false when Obsidian should close the view; it would unpin a pinned view instead. */
  closeActive(isViewPinned: boolean): boolean {
    if (getActiveTab(this.state).pinned) return true;
    if (this.state.tabs.length < 2) return isViewPinned;
    this.close(this.state.activeTabId);
    return true;
  }

  cycle(offset: number): void {
    this.apply(cycleTab(this.state, offset));
  }

  /** Returns false when the active tab has nowhere to go in that direction. */
  step(direction: TabHistoryDirection): boolean {
    const before = this.state;
    this.apply(stepActiveTabHistory(this.state, direction));
    return this.state !== before;
  }

  keepScopes(keepScope: (scope: TrackerScope) => boolean): void {
    this.apply(keepScopes(this.state, keepScope));
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Listeners hear every call, unchanged or not, so open popovers still close on re-select. */
  private apply(next: TrackerTabsState): void {
    if (next !== this.state) {
      this.state = next;
      this.onChange?.(next);
    }
    for (const listener of this.listeners) listener();
  }
}
