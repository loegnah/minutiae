import { describe, expect, it } from "bun:test";

import type { BoardView, TrackerSnapshot } from "../src/model";
import type { TrackerScope } from "../src/query";
import {
  TAB_HISTORY_LIMIT,
  type TrackerTabsState,
  TrackerTabsController,
  activateTab,
  closeOtherTabs,
  closeTab,
  createTabsState,
  cycleTab,
  getActiveTab,
  isScopeAvailable,
  keepScopes,
  keepTabs,
  navigateActiveTab,
  openTab,
  parseTabsState,
  resolveScopeTitle,
  setTabPinned,
  stepActiveTabHistory,
} from "../src/tabs";

const snapshot = {
  areas: [],
  initiatives: [{ id: "INI-1", title: "Core" }],
  projects: [{ id: "PRJ-1", title: "Board" }],
  issues: [],
} as unknown as TrackerSnapshot;

const views = [{ id: "VIEW-1", name: "High Priority" }] as unknown as BoardView[];

function threeTabs(): TrackerTabsState {
  let state = createTabsState();
  state = openTab(state, { kind: "project", projectId: "PRJ-1" });
  state = openTab(state, { kind: "initiative", initiativeId: "INI-1" });
  return state;
}

function scopeKinds(state: TrackerTabsState): string[] {
  return state.tabs.map((tab) => tab.scope.kind);
}

describe("tracker tab model", () => {
  it("starts with one active All Issues tab", () => {
    const state = createTabsState();
    expect(state.tabs).toHaveLength(1);
    expect(getActiveTab(state).scope).toEqual({ kind: "all" });
  });

  it("opens a new tab right after the active one and activates it", () => {
    let state = threeTabs();
    expect(scopeKinds(state)).toEqual(["all", "project", "initiative"]);
    expect(getActiveTab(state).scope).toEqual({ kind: "initiative", initiativeId: "INI-1" });

    state = activateTab(state, state.tabs[0].id);
    state = openTab(state, { kind: "projects" });
    expect(scopeKinds(state)).toEqual(["all", "projects", "project", "initiative"]);
    expect(getActiveTab(state).scope).toEqual({ kind: "projects" });
    expect(new Set(state.tabs.map((tab) => tab.id)).size).toBe(4);
  });

  it("focuses an existing tab with the same scope instead of duplicating it", () => {
    const state = activateTab(threeTabs(), threeTabs().tabs[0].id);
    const reopened = openTab(state, { kind: "project", projectId: "PRJ-1" });
    expect(reopened.tabs).toEqual(state.tabs);
    expect(getActiveTab(reopened).scope).toEqual({ kind: "project", projectId: "PRJ-1" });
  });

  it("navigates within the active tab without touching the others", () => {
    const state = threeTabs();
    const next = navigateActiveTab(state, { kind: "view", viewId: "VIEW-1" });
    expect(scopeKinds(next)).toEqual(["all", "project", "view"]);
    expect(next.activeTabId).toBe(state.activeTabId);
    expect(navigateActiveTab(next, { kind: "view", viewId: "VIEW-1" })).toBe(next);
  });

  it("activates the right neighbor when the active tab closes, else the left one", () => {
    let state = activateTab(threeTabs(), threeTabs().tabs[1].id);
    state = closeTab(state, state.activeTabId);
    expect(scopeKinds(state)).toEqual(["all", "initiative"]);
    expect(getActiveTab(state).scope.kind).toBe("initiative");

    state = closeTab(state, state.activeTabId);
    expect(scopeKinds(state)).toEqual(["all"]);
    expect(getActiveTab(state).scope.kind).toBe("all");
  });

  it("keeps the active tab when an inactive tab closes", () => {
    const state = threeTabs();
    const next = closeTab(state, state.tabs[0].id);
    expect(next.activeTabId).toBe(state.activeTabId);
    expect(closeTab(state, "TAB-404")).toBe(state);
  });

  it("leaves one All Issues tab after closing the last tab", () => {
    let state = navigateActiveTab(createTabsState(), { kind: "projects" });
    state = closeTab(state, state.activeTabId);
    expect(state.tabs).toHaveLength(1);
    expect(getActiveTab(state).scope).toEqual({ kind: "all" });
  });

  it("cycles through tabs in both directions with wrap-around", () => {
    const state = threeTabs();
    expect(getActiveTab(cycleTab(state, 1)).scope.kind).toBe("all");
    expect(getActiveTab(cycleTab(state, -1)).scope.kind).toBe("project");
  });

  it("hands focus to the next surviving tab when several tabs drop at once", () => {
    let state = threeTabs();
    state = openTab(state, { kind: "projects" });
    state = activateTab(state, state.tabs[1].id);
    const next = keepTabs(
      state,
      (tab) => tab.scope.kind === "all" || tab.scope.kind === "projects",
    );
    expect(scopeKinds(next)).toEqual(["all", "projects"]);
    expect(getActiveTab(next).scope.kind).toBe("projects");
  });
});

describe("tracker tab history", () => {
  const project: TrackerScope = { kind: "project", projectId: "PRJ-1" };
  const initiative: TrackerScope = { kind: "initiative", initiativeId: "INI-1" };

  it("pushes the previous scope on navigation and ignores a same-scope navigation", () => {
    let state = navigateActiveTab(createTabsState(), { kind: "projects" });
    state = navigateActiveTab(state, project);
    expect(getActiveTab(state).back).toEqual([{ kind: "all" }, { kind: "projects" }]);
    expect(getActiveTab(state).forward).toBeUndefined();
    expect(navigateActiveTab(state, project)).toBe(state);
  });

  it("moves scopes between the back and forward stacks", () => {
    let state = navigateActiveTab(
      navigateActiveTab(createTabsState(), { kind: "projects" }),
      project,
    );
    state = stepActiveTabHistory(state, "back");
    expect(getActiveTab(state)).toMatchObject({
      scope: { kind: "projects" },
      back: [{ kind: "all" }],
      forward: [project],
    });
    state = stepActiveTabHistory(state, "back");
    expect(getActiveTab(state)).toEqual({
      id: state.activeTabId,
      scope: { kind: "all" },
      forward: [project, { kind: "projects" }],
    });
    expect(stepActiveTabHistory(state, "back")).toBe(state);

    state = stepActiveTabHistory(state, "forward");
    expect(getActiveTab(state).scope).toEqual({ kind: "projects" });
    expect(getActiveTab(state).back).toEqual([{ kind: "all" }]);
    expect(getActiveTab(state).forward).toEqual([project]);
  });

  it("clears the forward stack on a new navigation", () => {
    let state = navigateActiveTab(createTabsState(), project);
    state = stepActiveTabHistory(state, "back");
    state = navigateActiveTab(state, initiative);
    expect(getActiveTab(state).back).toEqual([{ kind: "all" }]);
    expect(getActiveTab(state).forward).toBeUndefined();
  });

  it("keeps history per tab and starts a new tab with none", () => {
    let state = navigateActiveTab(createTabsState(), { kind: "projects" });
    state = openTab(state, project);
    expect(getActiveTab(state).back).toBeUndefined();

    state = navigateActiveTab(state, initiative);
    state = activateTab(state, state.tabs[0].id);
    state = stepActiveTabHistory(state, "back");
    expect(state.tabs.map((tab) => tab.scope)).toEqual([{ kind: "all" }, initiative]);
    expect(state.tabs[1].back).toEqual([project]);
  });

  it("caps each stack at the history limit, dropping the oldest entries", () => {
    let state = createTabsState();
    for (let index = 0; index <= TAB_HISTORY_LIMIT + 5; index += 1) {
      state = navigateActiveTab(state, { kind: "view", viewId: `VIEW-${index}` });
    }
    const back = getActiveTab(state).back!;
    expect(back).toHaveLength(TAB_HISTORY_LIMIT);
    expect(back[0]).toEqual({ kind: "view", viewId: "VIEW-5" });

    for (let index = 0; index < TAB_HISTORY_LIMIT + 5; index += 1) {
      state = stepActiveTabHistory(state, "back");
    }
    expect(getActiveTab(state).back).toBeUndefined();
    expect(getActiveTab(state).forward).toHaveLength(TAB_HISTORY_LIMIT);
  });
});

describe("tracker tab persistence", () => {
  it("round-trips open tabs and the active tab through saved data", () => {
    const state = activateTab(threeTabs(), threeTabs().tabs[1].id);
    const restored = parseTabsState(JSON.parse(JSON.stringify(state)));
    expect(restored).toEqual(state);
    expect(getActiveTab(restored).scope).toEqual({ kind: "project", projectId: "PRJ-1" });
  });

  it("restores two tabs on the same scope with the second one active", () => {
    let state = openTab(createTabsState(), { kind: "projects" });
    state = navigateActiveTab(state, { kind: "all" });
    expect(scopeKinds(state)).toEqual(["all", "all"]);

    const restored = parseTabsState(JSON.parse(JSON.stringify(state)));
    expect(restored).toEqual(state);
    expect(getActiveTab(restored).id).toBe(state.tabs[1].id);
  });

  it("drops malformed tabs and duplicate ids and repairs a missing active tab", () => {
    const restored = parseTabsState({
      tabs: [
        { id: "TAB-1", scope: { kind: "projects" } },
        { id: "TAB-1", scope: { kind: "all" } },
        { id: "TAB-2", scope: { kind: "projects" } },
        { id: "TAB-3", scope: { kind: "project" } },
        { id: "TAB-4", scope: { kind: "bogus" } },
        { id: "TAB-5", scope: { kind: "view", viewId: "VIEW-1" } },
        null,
      ],
      activeTabId: "TAB-9",
    });
    expect(restored).toEqual({
      tabs: [
        { id: "TAB-1", scope: { kind: "projects" } },
        { id: "TAB-2", scope: { kind: "projects" } },
        { id: "TAB-5", scope: { kind: "view", viewId: "VIEW-1" } },
      ],
      activeTabId: "TAB-1",
    });
    expect(parseTabsState(undefined)).toEqual(createTabsState());
    expect(parseTabsState({ tabs: [] })).toEqual(createTabsState());
  });

  it("round-trips tab history and drops malformed history entries", () => {
    let state = navigateActiveTab(createTabsState(), { kind: "projects" });
    state = stepActiveTabHistory(
      navigateActiveTab(state, { kind: "view", viewId: "VIEW-1" }),
      "back",
    );
    expect(parseTabsState(JSON.parse(JSON.stringify(state)))).toEqual(state);

    expect(
      parseTabsState({
        tabs: [
          {
            id: "TAB-1",
            scope: { kind: "all" },
            back: [{ kind: "bogus" }, { kind: "projects" }],
            forward: "x",
          },
        ],
        activeTabId: "TAB-1",
      }),
    ).toEqual({
      tabs: [{ id: "TAB-1", scope: { kind: "all" }, back: [{ kind: "projects" }] }],
      activeTabId: "TAB-1",
    });
  });

  it("prunes history entries whose entity is gone and merges the neighbors they leave", () => {
    const missingProject: TrackerScope = { kind: "project", projectId: "PRJ-9" };
    const missingView: TrackerScope = { kind: "view", viewId: "VIEW-9" };
    let state = createTabsState();
    for (const scope of [
      { kind: "project", projectId: "PRJ-1" },
      missingProject,
      { kind: "project", projectId: "PRJ-1" },
      { kind: "initiatives" },
      missingView,
      { kind: "initiatives" },
      missingView,
      { kind: "projects" },
    ] as TrackerScope[]) {
      state = navigateActiveTab(state, scope);
    }
    state = stepActiveTabHistory(stepActiveTabHistory(state, "back"), "back");
    expect(getActiveTab(state).forward).toEqual([{ kind: "projects" }, missingView]);

    const pruned = keepScopes(state, (scope) => isScopeAvailable(scope, snapshot, views));
    expect(pruned.tabs).toEqual([
      {
        id: state.activeTabId,
        scope: { kind: "initiatives" },
        back: [{ kind: "all" }, { kind: "project", projectId: "PRJ-1" }],
        forward: [{ kind: "projects" }],
      },
    ]);
    expect(keepScopes(pruned, () => true)).toBe(pruned);
  });

  it("drops tabs whose entity or view no longer exists", () => {
    let state = threeTabs();
    state = openTab(state, { kind: "project", projectId: "PRJ-9" });
    state = openTab(state, { kind: "view", viewId: "VIEW-9" });
    const pruned = keepTabs(state, (tab) => isScopeAvailable(tab.scope, snapshot, views));
    expect(pruned.tabs.map((tab) => tab.scope)).toEqual([
      { kind: "all" },
      { kind: "project", projectId: "PRJ-1" },
      { kind: "initiative", initiativeId: "INI-1" },
    ]);
    expect(getActiveTab(pruned).scope).toEqual({ kind: "initiative", initiativeId: "INI-1" });
  });
});

describe("pinned tracker tabs", () => {
  function pinnedFlags(state: TrackerTabsState): boolean[] {
    return state.tabs.map((tab) => Boolean(tab.pinned));
  }

  it("moves a pinned tab to the end of the pinned group and an unpinned one to the start of the rest", () => {
    let state = openTab(threeTabs(), { kind: "projects" });
    expect(scopeKinds(state)).toEqual(["all", "project", "initiative", "projects"]);

    state = setTabPinned(state, state.tabs[2].id, true);
    expect(scopeKinds(state)).toEqual(["initiative", "all", "project", "projects"]);
    state = setTabPinned(state, state.tabs[3].id, true);
    expect(scopeKinds(state)).toEqual(["initiative", "projects", "all", "project"]);
    expect(pinnedFlags(state)).toEqual([true, true, false, false]);
    expect(getActiveTab(state).scope).toEqual({ kind: "projects" });
    expect(setTabPinned(state, state.tabs[0].id, true)).toBe(state);

    state = setTabPinned(state, state.tabs[0].id, false);
    expect(scopeKinds(state)).toEqual(["projects", "initiative", "all", "project"]);
    expect(pinnedFlags(state)).toEqual([true, false, false, false]);
    expect(state.tabs[1]).not.toHaveProperty("pinned");
  });

  it("opens new tabs after the pinned group", () => {
    let state = threeTabs();
    state = setTabPinned(state, state.tabs[1].id, true);
    state = setTabPinned(state, state.tabs[2].id, true);
    expect(scopeKinds(state)).toEqual(["project", "initiative", "all"]);
    state = openTab(activateTab(state, state.tabs[0].id), { kind: "projects" });
    expect(scopeKinds(state)).toEqual(["project", "initiative", "projects", "all"]);
  });

  it("refuses to close a pinned tab and keeps pinned tabs on close others", () => {
    let state = threeTabs();
    const pinnedId = state.tabs[1].id;
    state = setTabPinned(state, pinnedId, true);
    expect(closeTab(state, pinnedId)).toBe(state);

    const closed = closeOtherTabs(state, state.tabs[2].id);
    expect(scopeKinds(closed)).toEqual(["project", "initiative"]);
    expect(getActiveTab(closed).scope).toEqual({ kind: "initiative", initiativeId: "INI-1" });
    expect(closeOtherTabs(closed, "TAB-404")).toBe(closed);
  });

  it("opens or focuses another tab instead of navigating a pinned tab, and ignores its history", () => {
    let state = navigateActiveTab(createTabsState(), { kind: "projects" });
    state = setTabPinned(state, state.activeTabId, true);
    const pinnedId = state.activeTabId;
    expect(stepActiveTabHistory(state, "back")).toBe(state);
    expect(navigateActiveTab(state, { kind: "projects" })).toBe(state);

    state = navigateActiveTab(state, { kind: "initiatives" });
    expect(scopeKinds(state)).toEqual(["projects", "initiatives"]);
    expect(getActiveTab(state).scope).toEqual({ kind: "initiatives" });
    expect(state.tabs[0]).toEqual({
      id: pinnedId,
      scope: { kind: "projects" },
      back: [{ kind: "all" }],
      pinned: true,
    });

    const secondId = state.activeTabId;
    state = navigateActiveTab(activateTab(state, pinnedId), { kind: "initiatives" });
    expect(state.tabs).toHaveLength(2);
    expect(state.activeTabId).toBe(secondId);
  });

  it("round-trips the pinned flag, reads old data as unpinned, and puts pinned tabs first", () => {
    let state = threeTabs();
    state = setTabPinned(state, state.tabs[1].id, true);
    expect(parseTabsState(JSON.parse(JSON.stringify(state)))).toEqual(state);

    expect(
      parseTabsState({
        tabs: [
          { id: "TAB-1", scope: { kind: "all" } },
          { id: "TAB-2", scope: { kind: "projects" }, pinned: true },
          { id: "TAB-3", scope: { kind: "initiatives" }, pinned: "yes" },
        ],
        activeTabId: "TAB-1",
      }).tabs,
    ).toEqual([
      { id: "TAB-2", scope: { kind: "projects" }, pinned: true },
      { id: "TAB-1", scope: { kind: "all" } },
      { id: "TAB-3", scope: { kind: "initiatives" } },
    ]);
  });

  it("still drops a pinned tab whose entity is gone and keeps the flag on pruned survivors", () => {
    let state = createTabsState();
    state = navigateActiveTab(state, { kind: "project", projectId: "PRJ-9" });
    state = navigateActiveTab(state, { kind: "projects" });
    state = setTabPinned(state, state.activeTabId, true);
    state = openTab(state, { kind: "project", projectId: "PRJ-9" });
    state = setTabPinned(state, state.activeTabId, true);

    const pruned = keepScopes(state, (scope) => isScopeAvailable(scope, snapshot, views));
    expect(pruned.tabs).toEqual([
      { id: state.tabs[0].id, scope: { kind: "projects" }, back: [{ kind: "all" }], pinned: true },
    ]);
  });
});

describe("resolveScopeTitle", () => {
  it("names tabs after the scope's entity, view, or board", () => {
    expect(resolveScopeTitle({ kind: "all" }, snapshot, views)).toBe("All Issues");
    expect(resolveScopeTitle({ kind: "projects" }, snapshot, views)).toBe("Projects");
    expect(resolveScopeTitle({ kind: "initiatives" }, snapshot, views)).toBe("Initiatives");
    expect(resolveScopeTitle({ kind: "project", projectId: "PRJ-1" }, snapshot, views)).toBe(
      "Board",
    );
    expect(resolveScopeTitle({ kind: "initiative", initiativeId: "INI-1" }, snapshot, views)).toBe(
      "Core",
    );
    expect(resolveScopeTitle({ kind: "view", viewId: "VIEW-1" }, snapshot, views)).toBe(
      "High Priority",
    );
  });
});

describe("TrackerTabsController", () => {
  it("persists only real changes but notifies listeners on every call", () => {
    const saved: TrackerTabsState[] = [];
    const controller = new TrackerTabsController(createTabsState(), (state) => saved.push(state));
    let notified = 0;
    const unsubscribe = controller.subscribe(() => {
      notified += 1;
    });

    controller.navigate({ kind: "all" });
    expect(saved).toHaveLength(0);
    expect(notified).toBe(1);

    controller.open({ kind: "projects" });
    expect(controller.getScope()).toEqual({ kind: "projects" });
    expect(saved.at(-1)).toBe(controller.getState());

    unsubscribe();
    controller.close(controller.getState().activeTabId);
    expect(controller.getScope()).toEqual({ kind: "all" });
    expect(notified).toBe(2);
    expect(saved).toHaveLength(2);
  });

  it("claims closeActive except for an unpinned last tab in an unpinned view", () => {
    const controller = new TrackerTabsController(createTabsState());
    const single = controller.getState();
    expect(controller.closeActive(false)).toBe(false);
    expect(controller.closeActive(true)).toBe(true);
    expect(controller.getState()).toBe(single);

    controller.setPinned(controller.getState().activeTabId, true);
    const pinned = controller.getState();
    controller.open({ kind: "projects" });
    expect(controller.closeActive(false)).toBe(true);
    const back = controller.getState();
    expect(back.tabs).toEqual(pinned.tabs);
    expect(controller.closeActive(false)).toBe(true);
    expect(controller.getState()).toBe(back);
  });
});
