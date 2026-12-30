import { type LocalStore, loadLocalState } from "./localState";
import { nextObjectId } from "./objectIds";

/** What a tab shows is up to the app: it names its scopes, compares them by key, and reads saved ones. */
export interface TabScopes<Scope> {
  /** The scope of the tab that is left when every other tab is gone. */
  initial: Scope;
  key(scope: Scope): string;
  /** Null for saved data that is not a scope. */
  parse(raw: unknown): Scope | null;
}

export interface Tab<Scope> {
  id: string;
  scope: Scope;
  /** Oldest first; Back returns to the last entry. Omitted while empty. */
  back?: Scope[];
  /** Farthest first; Forward returns to the last entry. Omitted while empty. */
  forward?: Scope[];
  /** Pinned tabs lead the bar, keep their scope, and refuse to close. Omitted while unpinned. */
  pinned?: true;
}

export type TabHistoryDirection = "back" | "forward";

export interface TabsState<Scope> {
  tabs: Tab<Scope>[];
  activeTabId: string;
}

const TAB_ID_PREFIX = "TAB";
/** Bounds each stack so the saved tabs stay small. */
export const TAB_HISTORY_LIMIT = 50;

function createTab<Scope>(
  id: string,
  scope: Scope,
  back: readonly Scope[] = [],
  forward: readonly Scope[] = [],
  pinned = false,
): Tab<Scope> {
  const tab: Tab<Scope> = { id, scope };
  if (back.length > 0) tab.back = back.slice(-TAB_HISTORY_LIMIT);
  if (forward.length > 0) tab.forward = forward.slice(-TAB_HISTORY_LIMIT);
  if (pinned) tab.pinned = true;
  return tab;
}

function countPinned<Scope>(tabs: readonly Tab<Scope>[]): number {
  return tabs.filter((tab) => tab.pinned).length;
}

function replaceTab<Scope>(state: TabsState<Scope>, tab: Tab<Scope>): TabsState<Scope> {
  return {
    tabs: state.tabs.map((item) => (item.id === tab.id ? tab : item)),
    activeTabId: state.activeTabId,
  };
}

/** A new tab reuses the id of a closed one, so what was kept by id must go with the tab. */
export function forgetClosedTabs<Scope>(
  kept: Map<string, unknown>,
  { tabs }: TabsState<Scope>,
): void {
  for (const id of kept.keys()) if (!tabs.some((tab) => tab.id === id)) kept.delete(id);
}

export function createTabsState<Scope>({ initial }: TabScopes<Scope>): TabsState<Scope> {
  const id = nextObjectId(TAB_ID_PREFIX, []);
  return { tabs: [{ id, scope: initial }], activeTabId: id };
}

export function getActiveTab<Scope>(state: TabsState<Scope>): Tab<Scope> {
  return state.tabs.find((tab) => tab.id === state.activeTabId) ?? state.tabs[0];
}

export function activateTab<Scope>(state: TabsState<Scope>, tabId: string): TabsState<Scope> {
  if (state.activeTabId === tabId || !state.tabs.some((tab) => tab.id === tabId)) return state;
  return { tabs: state.tabs, activeTabId: tabId };
}

/** Focuses a tab already showing the scope instead of opening a duplicate. */
export function openTab<Scope>(
  scopes: TabScopes<Scope>,
  state: TabsState<Scope>,
  scope: Scope,
): TabsState<Scope> {
  const key = scopes.key(scope);
  const existing = state.tabs.find((tab) => scopes.key(tab.scope) === key);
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
export function navigateActiveTab<Scope>(
  scopes: TabScopes<Scope>,
  state: TabsState<Scope>,
  scope: Scope,
): TabsState<Scope> {
  const active = getActiveTab(state);
  if (scopes.key(active.scope) === scopes.key(scope)) return state;
  if (active.pinned) return openTab(scopes, state, scope);
  return replaceTab(state, createTab(active.id, scope, [...(active.back ?? []), active.scope]));
}

/** Pinning moves the tab to the end of the pinned group; unpinning, to the start of the rest. */
export function setTabPinned<Scope>(
  state: TabsState<Scope>,
  tabId: string,
  pinned: boolean,
): TabsState<Scope> {
  const tab = state.tabs.find((item) => item.id === tabId);
  if (!tab || Boolean(tab.pinned) === pinned) return state;
  const others = state.tabs.filter((item) => item.id !== tabId);
  const tabs = [...others];
  tabs.splice(countPinned(others), 0, createTab(tab.id, tab.scope, tab.back, tab.forward, pinned));
  return { tabs, activeTabId: state.activeTabId };
}

/** Where a tab may land among the other tabs: pinned tabs stay ahead of the rest. */
export function clampTabIndex<Scope>(
  state: TabsState<Scope>,
  tabId: string,
  index: number,
): number {
  const others = state.tabs.filter((tab) => tab.id !== tabId);
  const pinnedCount = countPinned(others);
  const isPinned = state.tabs.some((tab) => tab.id === tabId && tab.pinned);
  return isPinned
    ? Math.max(0, Math.min(index, pinnedCount))
    : Math.max(pinnedCount, Math.min(index, others.length));
}

/** `index` counts the other tabs only, as if the moved tab were already gone. */
export function moveTab<Scope>(
  state: TabsState<Scope>,
  tabId: string,
  index: number,
): TabsState<Scope> {
  const from = state.tabs.findIndex((tab) => tab.id === tabId);
  const to = clampTabIndex(state, tabId, index);
  if (from === -1 || from === to) return state;
  const tabs = [...state.tabs];
  const [tab] = tabs.splice(from, 1);
  tabs.splice(to, 0, tab);
  return { tabs, activeTabId: state.activeTabId };
}

export function stepActiveTabHistory<Scope>(
  state: TabsState<Scope>,
  direction: TabHistoryDirection,
): TabsState<Scope> {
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

export function closeTab<Scope>(
  scopes: TabScopes<Scope>,
  state: TabsState<Scope>,
  tabId: string,
): TabsState<Scope> {
  return keepTabs(scopes, state, (tab) => tab.id !== tabId || Boolean(tab.pinned));
}

export function closeOtherTabs<Scope>(
  scopes: TabScopes<Scope>,
  state: TabsState<Scope>,
  tabId: string,
): TabsState<Scope> {
  if (!state.tabs.some((tab) => tab.id === tabId)) return state;
  return activateTab(
    keepTabs(scopes, state, (tab) => tab.id === tabId || Boolean(tab.pinned)),
    tabId,
  );
}

/** Removed tabs hand focus to the tab that slides into their place, like a browser. */
export function keepTabs<Scope>(
  scopes: TabScopes<Scope>,
  state: TabsState<Scope>,
  keep: (tab: Tab<Scope>) => boolean,
): TabsState<Scope> {
  const tabs = state.tabs.filter(keep);
  if (tabs.length === state.tabs.length) return state;
  if (tabs.length === 0) return createTabsState(scopes);
  if (tabs.some((tab) => tab.id === state.activeTabId)) {
    return { tabs, activeTabId: state.activeTabId };
  }
  const activeIndex = state.tabs.findIndex((tab) => tab.id === state.activeTabId);
  const keptBeforeActive = state.tabs.slice(0, Math.max(0, activeIndex)).filter(keep).length;
  return { tabs, activeTabId: tabs[Math.min(keptBeforeActive, tabs.length - 1)].id };
}

/** Pruning can leave neighbors equal, such as A, B, A losing B, so those collapse into one step. */
function pruneHistory<Scope>(
  scopes: TabScopes<Scope>,
  history: readonly Scope[] | undefined,
  current: Scope,
  keepScope: (scope: Scope) => boolean,
): Scope[] {
  const kept: Scope[] = [];
  for (const scope of [...(history ?? []).filter(keepScope), current]) {
    if (kept.length === 0 || scopes.key(kept[kept.length - 1]) !== scopes.key(scope)) {
      kept.push(scope);
    }
  }
  return kept.slice(0, -1);
}

/** Drops tabs on a missing scope and the same scopes from the history of the tabs that stay. */
export function keepScopes<Scope>(
  scopes: TabScopes<Scope>,
  state: TabsState<Scope>,
  keepScope: (scope: Scope) => boolean,
): TabsState<Scope> {
  const kept = keepTabs(scopes, state, (tab) => keepScope(tab.scope));
  let changed = kept !== state;
  const tabs = kept.tabs.map((tab) => {
    const back = pruneHistory(scopes, tab.back, tab.scope, keepScope);
    const forward = pruneHistory(scopes, tab.forward, tab.scope, keepScope);
    if (back.length === (tab.back?.length ?? 0) && forward.length === (tab.forward?.length ?? 0)) {
      return tab;
    }
    changed = true;
    return createTab(tab.id, tab.scope, back, forward, tab.pinned);
  });
  return changed ? { tabs, activeTabId: kept.activeTabId } : state;
}

export function cycleTab<Scope>(state: TabsState<Scope>, offset: number): TabsState<Scope> {
  const count = state.tabs.length;
  const index = state.tabs.indexOf(getActiveTab(state));
  return activateTab(state, state.tabs[(((index + offset) % count) + count) % count].id);
}

/** Renames scopes everywhere, history included; `rename` returns the scope it got when nothing changes. */
export function mapScopes<Scope>(
  state: TabsState<Scope>,
  rename: (scope: Scope) => Scope,
): TabsState<Scope> {
  let changed = false;
  const map = (scope: Scope): Scope => {
    const next = rename(scope);
    if (next !== scope) changed = true;
    return next;
  };
  const tabs = state.tabs.map((tab) =>
    createTab(tab.id, map(tab.scope), tab.back?.map(map), tab.forward?.map(map), tab.pinned),
  );
  return changed ? { tabs, activeTabId: state.activeTabId } : state;
}

/** The view already moved to the scope by itself; a neighbor in the history counts as a step, not as a new visit. */
export function followScope<Scope>(
  scopes: TabScopes<Scope>,
  state: TabsState<Scope>,
  scope: Scope,
): TabsState<Scope> {
  const { back, forward, pinned } = getActiveTab(state);
  const isNext = (history: readonly Scope[] | undefined) =>
    !pinned && !!history?.length && scopes.key(history[history.length - 1]) === scopes.key(scope);
  if (isNext(back)) return stepActiveTabHistory(state, "back");
  if (isNext(forward)) return stepActiveTabHistory(state, "forward");
  return navigateActiveTab(scopes, state, scope);
}

function parseHistory<Scope>(scopes: TabScopes<Scope>, raw: unknown): Scope[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => scopes.parse(item)).filter((scope): scope is Scope => scope !== null);
}

/** Reads persisted tabs; anything malformed falls back to a single tab on the initial scope. */
export function parseTabsState<Scope>(scopes: TabScopes<Scope>, raw: unknown): TabsState<Scope> {
  if (!raw || typeof raw !== "object") return createTabsState(scopes);
  const value = raw as Record<string, unknown>;
  const tabs: Tab<Scope>[] = [];
  const seenIds = new Set<string>();
  for (const item of Array.isArray(value.tabs) ? value.tabs : []) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const id = record.id;
    const scope = scopes.parse(record.scope);
    // Navigating a tab can leave two tabs on one scope, so only ids must be unique.
    if (typeof id !== "string" || !id || scope === null || seenIds.has(id)) continue;
    seenIds.add(id);
    tabs.push(
      createTab(
        id,
        scope,
        parseHistory(scopes, record.back),
        parseHistory(scopes, record.forward),
        record.pinned === true,
      ),
    );
  }
  if (tabs.length === 0) return createTabsState(scopes);
  tabs.sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));
  const activeTabId =
    typeof value.activeTabId === "string" && seenIds.has(value.activeTabId)
      ? value.activeTabId
      : tabs[0].id;
  return { tabs, activeTabId };
}

/** Keeps open tabs on this device; `legacy` is the tabs older versions left in data.json. */
export function createLocalTabs<Scope>(
  store: LocalStore,
  key: string,
  scopes: TabScopes<Scope>,
  legacy: unknown,
): TabsController<Scope> {
  const save = (state: TabsState<Scope>) => store.saveLocalStorage(key, state);
  const initial = parseTabsState(scopes, loadLocalState(store, key, legacy));
  return new TabsController(scopes, initial, save);
}

/** Owns the open tabs; scope readers see the active tab's scope. */
export class TabsController<Scope> {
  private state: TabsState<Scope>;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly scopes: TabScopes<Scope>,
    initial: TabsState<Scope>,
    private readonly onChange?: (state: TabsState<Scope>) => void,
  ) {
    this.state = initial;
  }

  getState(): TabsState<Scope> {
    return this.state;
  }

  getScope(): Scope {
    return getActiveTab(this.state).scope;
  }

  navigate(scope: Scope): void {
    this.apply(navigateActiveTab(this.scopes, this.state, scope));
  }

  open(scope: Scope): void {
    this.apply(openTab(this.scopes, this.state, scope));
  }

  activate(tabId: string): void {
    this.apply(activateTab(this.state, tabId));
  }

  close(tabId: string): void {
    this.apply(closeTab(this.scopes, this.state, tabId));
  }

  closeOthers(tabId: string): void {
    this.apply(closeOtherTabs(this.scopes, this.state, tabId));
  }

  setPinned(tabId: string, pinned: boolean): void {
    this.apply(setTabPinned(this.state, tabId, pinned));
  }

  move(tabId: string, index: number): void {
    this.apply(moveTab(this.state, tabId, index));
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

  /** Counts from 1 like Obsidian's own tab hotkeys: 9 is the last tab, a missing tab changes nothing. */
  activateNumber(number: number): void {
    const { tabs } = this.state;
    const tab = number === 9 ? tabs[tabs.length - 1] : tabs[number - 1];
    if (tab) this.activate(tab.id);
  }

  /** Returns false when the active tab has nowhere to go in that direction. */
  step(direction: TabHistoryDirection): boolean {
    const before = this.state;
    this.apply(stepActiveTabHistory(this.state, direction));
    return this.state !== before;
  }

  keepScopes(keepScope: (scope: Scope) => boolean): void {
    this.apply(keepScopes(this.scopes, this.state, keepScope));
  }

  mapScopes(rename: (scope: Scope) => Scope): void {
    this.apply(mapScopes(this.state, rename));
  }

  follow(scope: Scope): void {
    this.apply(followScope(this.scopes, this.state, scope));
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Listeners hear every call, unchanged or not, so open popovers still close on re-select. */
  private apply(next: TabsState<Scope>): void {
    if (next !== this.state) {
      this.state = next;
      this.onChange?.(next);
    }
    for (const listener of this.listeners) listener();
  }
}
