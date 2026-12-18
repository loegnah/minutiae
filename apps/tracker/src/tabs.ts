import { type BoardView, type TrackerSnapshot, nextEntityId } from "./model";
import type { TrackerScope } from "./query";

export interface TrackerTab {
  id: string;
  scope: TrackerScope;
}

export interface TrackerTabsState {
  tabs: TrackerTab[];
  activeTabId: string;
}

const TAB_ID_PREFIX = "TAB";

export function trackerScopeKey(scope: TrackerScope): string {
  if (scope.kind === "initiative") return `initiative:${scope.initiativeId}`;
  if (scope.kind === "project") return `project:${scope.projectId}`;
  if (scope.kind === "view") return `view:${scope.viewId}`;
  return scope.kind;
}

export function createTabsState(scope: TrackerScope = { kind: "all" }): TrackerTabsState {
  const id = nextEntityId(TAB_ID_PREFIX, []);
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

  const tab: TrackerTab = {
    id: nextEntityId(
      TAB_ID_PREFIX,
      state.tabs.map((item) => item.id),
    ),
    scope,
  };
  const tabs = [...state.tabs];
  tabs.splice(tabs.indexOf(getActiveTab(state)) + 1, 0, tab);
  return { tabs, activeTabId: tab.id };
}

export function navigateActiveTab(state: TrackerTabsState, scope: TrackerScope): TrackerTabsState {
  const active = getActiveTab(state);
  if (trackerScopeKey(active.scope) === trackerScopeKey(scope)) return state;
  return {
    tabs: state.tabs.map((tab) => (tab.id === active.id ? { id: tab.id, scope } : tab)),
    activeTabId: active.id,
  };
}

export function closeTab(state: TrackerTabsState, tabId: string): TrackerTabsState {
  return keepTabs(state, (tab) => tab.id !== tabId);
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

/** Reads persisted tabs; anything malformed falls back to a single All Issues tab. */
export function parseTabsState(raw: unknown): TrackerTabsState {
  if (!raw || typeof raw !== "object") return createTabsState();
  const value = raw as Record<string, unknown>;
  const tabs: TrackerTab[] = [];
  const seenIds = new Set<string>();
  for (const item of Array.isArray(value.tabs) ? value.tabs : []) {
    if (!item || typeof item !== "object") continue;
    const id = (item as Record<string, unknown>).id;
    const scope = parseScope((item as Record<string, unknown>).scope);
    // Navigating a tab can leave two tabs on one scope, so only ids must be unique.
    if (typeof id !== "string" || !id || !scope || seenIds.has(id)) continue;
    seenIds.add(id);
    tabs.push({ id, scope });
  }
  if (tabs.length === 0) return createTabsState();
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

  /** Refuses the last tab so Mod+W falls through and closes the whole view, like a browser. */
  closeActive(): boolean {
    if (this.state.tabs.length < 2) return false;
    this.close(this.state.activeTabId);
    return true;
  }

  cycle(offset: number): void {
    this.apply(cycleTab(this.state, offset));
  }

  keep(predicate: (tab: TrackerTab) => boolean): void {
    this.apply(keepTabs(this.state, predicate));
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
