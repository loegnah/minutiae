import { describe, expect, it } from "bun:test";

import { ATLAS_VIEW_TYPE } from "@minutiae/shared/atlasApi";

import {
  MARKDOWN_VIEW_TYPE,
  OUTLINE_VIEW_TYPE,
  type SidebarSyncContainer,
  type SidebarSyncLeaf,
  type SidebarSyncSplit,
  type SidebarSyncWorkspace,
  pickPreferredTrackerLeaf,
  resolveSidebarSyncAction,
  revealAndFocusLeaf,
  revealOutlineInRightSidebar,
} from "../src/sidebarSync";

const TRACKER_VIEW = "minutiae-tracker-view";
const TRACKER_SIDEBAR_VIEW = "minutiae-tracker-sidebar-view";

interface FakeDoc {
  activeElement: Element | null;
}

interface FakeTabGroup {
  children: FakeLeaf[];
  currentTab: number;
  container?: SidebarSyncContainer;
  selectTab?: (leaf: unknown) => void;
  getContainer?: () => SidebarSyncContainer | undefined;
}

class FakeLeaf implements SidebarSyncLeaf {
  viewType: string;
  parent: FakeTabGroup | null;
  isDeferred: boolean;
  shown: boolean;
  detached = false;
  deferredLoaded = 0;
  readonly root: unknown;
  readonly container?: SidebarSyncContainer;
  readonly doc: FakeDoc;
  readonly elementToken = {} as Element;
  private readonly outlinePluginEnabled: boolean;

  constructor(options: {
    viewType: string;
    root: unknown;
    parent?: FakeTabGroup | null;
    container?: SidebarSyncContainer;
    isDeferred?: boolean;
    shown?: boolean;
    doc?: FakeDoc;
    outlinePluginEnabled?: boolean;
  }) {
    this.viewType = options.viewType;
    this.root = options.root;
    this.parent = options.parent ?? null;
    this.container = options.container;
    this.isDeferred = options.isDeferred ?? false;
    this.shown = options.shown ?? true;
    this.doc = options.doc ?? { activeElement: null };
    this.outlinePluginEnabled = options.outlinePluginEnabled ?? true;
  }

  get view() {
    return {
      getViewType: () => this.viewType,
      containerEl: {
        ownerDocument: this.doc,
        contains: (node: Element | null) => node === this.elementToken,
        isShown: () => this.shown,
      },
    };
  }

  getRoot(): unknown {
    return this.root;
  }

  getContainer(): SidebarSyncContainer | undefined {
    return this.container;
  }

  async loadIfDeferred(): Promise<void> {
    this.deferredLoaded += 1;
    this.isDeferred = false;
  }

  async setViewState(viewState: { type: string; active?: boolean }): Promise<void> {
    if (viewState.type === OUTLINE_VIEW_TYPE && !this.outlinePluginEnabled) {
      this.viewType = "empty";
      return;
    }
    this.viewType = viewState.type;
  }

  detach(): void {
    this.detached = true;
  }
}

class FakeWorkspace implements SidebarSyncWorkspace<FakeLeaf> {
  readonly rootSplit = { kind: "root" };
  readonly leftSplit: SidebarSyncSplit = { collapsed: false };
  readonly rightSplit: SidebarSyncSplit = { collapsed: false };
  activeTabGroup: FakeTabGroup | null = null;
  readonly leaves: FakeLeaf[] = [];
  readonly revealed: FakeLeaf[] = [];
  readonly activeLeafCalls: Array<{ leaf: FakeLeaf; focus?: boolean }> = [];
  readonly doc: FakeDoc = { activeElement: null };
  outlinePluginEnabled = true;
  revealStealsFocus = false;
  revealSwitchesTab = true;

  addLeaf(leaf: FakeLeaf): FakeLeaf {
    this.leaves.push(leaf);
    return leaf;
  }

  getLeavesOfType(viewType: string): FakeLeaf[] {
    return this.leaves.filter((leaf) => !leaf.detached && leaf.view.getViewType() === viewType);
  }

  getRightLeaf(_split: boolean): FakeLeaf | null {
    const created = new FakeLeaf({
      viewType: "empty",
      root: this.rightSplit,
      doc: this.doc,
      outlinePluginEnabled: this.outlinePluginEnabled,
    });
    this.leaves.push(created);
    return created;
  }

  async revealLeaf(leaf: FakeLeaf): Promise<void> {
    this.revealed.push(leaf);
    if (this.revealSwitchesTab && leaf.parent) {
      const idx = leaf.parent.children.indexOf(leaf);
      if (idx !== -1) leaf.parent.currentTab = idx;
    }
    if (this.revealStealsFocus) {
      this.doc.activeElement = leaf.elementToken;
    }
  }

  setActiveLeaf(leaf: FakeLeaf, params?: { focus?: boolean }): void {
    this.activeLeafCalls.push({ leaf, focus: params?.focus });
    if (params?.focus) {
      this.doc.activeElement = leaf.elementToken;
    }
  }
}

function makeRightGroup(
  workspace: FakeWorkspace,
  viewTypes: string[],
  currentTab: number,
): { group: FakeTabGroup; leaves: FakeLeaf[] } {
  const group: FakeTabGroup = { children: [], currentTab };
  const leaves = viewTypes.map((viewType, idx) => {
    const leaf = new FakeLeaf({
      viewType,
      root: workspace.rightSplit,
      parent: group,
      shown: idx === currentTab,
      doc: workspace.doc,
    });
    group.children.push(leaf);
    workspace.addLeaf(leaf);
    return leaf;
  });
  return { group, leaves };
}

describe("resolveSidebarSyncAction", () => {
  it("reveals Tracker Navigation when the active leaf is the tracker workspace", () => {
    const workspace = new FakeWorkspace();
    const trackerLeaf = workspace.addLeaf(
      new FakeLeaf({ viewType: TRACKER_VIEW, root: workspace.rootSplit, doc: workspace.doc }),
    );

    expect(
      resolveSidebarSyncAction(workspace, trackerLeaf, TRACKER_VIEW, TRACKER_SIDEBAR_VIEW),
    ).toEqual({ kind: "reveal-tracker-sidebar" });
  });

  it("switches to Outline when a main-area markdown note is active and Tracker Navigation is shown in the right sidebar", () => {
    const workspace = new FakeWorkspace();
    const { leaves } = makeRightGroup(workspace, [OUTLINE_VIEW_TYPE, TRACKER_SIDEBAR_VIEW], 1);
    const noteLeaf = workspace.addLeaf(
      new FakeLeaf({ viewType: MARKDOWN_VIEW_TYPE, root: workspace.rootSplit, doc: workspace.doc }),
    );

    expect(
      resolveSidebarSyncAction(workspace, noteLeaf, TRACKER_VIEW, TRACKER_SIDEBAR_VIEW),
    ).toEqual({
      kind: "reveal-outline",
      trackerSidebarLeaf: leaves[1]!,
    });
  });

  it("switches to Outline when a main-area Atlas tab is active and Tracker Navigation is shown in the right sidebar", () => {
    const workspace = new FakeWorkspace();
    const { leaves } = makeRightGroup(workspace, [OUTLINE_VIEW_TYPE, TRACKER_SIDEBAR_VIEW], 1);
    const atlasLeaf = workspace.addLeaf(
      new FakeLeaf({ viewType: ATLAS_VIEW_TYPE, root: workspace.rootSplit, doc: workspace.doc }),
    );

    expect(
      resolveSidebarSyncAction(workspace, atlasLeaf, TRACKER_VIEW, TRACKER_SIDEBAR_VIEW),
    ).toEqual({
      kind: "reveal-outline",
      trackerSidebarLeaf: leaves[1]!,
    });
  });

  it("does nothing for an Atlas tab when the right sidebar is collapsed or showing another tab", () => {
    const collapsed = new FakeWorkspace();
    collapsed.rightSplit.collapsed = true;
    makeRightGroup(collapsed, [OUTLINE_VIEW_TYPE, TRACKER_SIDEBAR_VIEW], 1);
    const collapsedAtlasLeaf = collapsed.addLeaf(
      new FakeLeaf({ viewType: ATLAS_VIEW_TYPE, root: collapsed.rootSplit, doc: collapsed.doc }),
    );
    expect(
      resolveSidebarSyncAction(collapsed, collapsedAtlasLeaf, TRACKER_VIEW, TRACKER_SIDEBAR_VIEW),
    ).toEqual({ kind: "noop" });

    const otherTab = new FakeWorkspace();
    makeRightGroup(otherTab, ["backlink", OUTLINE_VIEW_TYPE, TRACKER_SIDEBAR_VIEW], 0);
    const otherTabAtlasLeaf = otherTab.addLeaf(
      new FakeLeaf({ viewType: ATLAS_VIEW_TYPE, root: otherTab.rootSplit, doc: otherTab.doc }),
    );
    expect(
      resolveSidebarSyncAction(otherTab, otherTabAtlasLeaf, TRACKER_VIEW, TRACKER_SIDEBAR_VIEW),
    ).toEqual({ kind: "noop" });
  });

  it("does nothing when the right sidebar is collapsed", () => {
    const workspace = new FakeWorkspace();
    workspace.rightSplit.collapsed = true;
    makeRightGroup(workspace, [OUTLINE_VIEW_TYPE, TRACKER_SIDEBAR_VIEW], 1);
    const noteLeaf = workspace.addLeaf(
      new FakeLeaf({ viewType: MARKDOWN_VIEW_TYPE, root: workspace.rootSplit, doc: workspace.doc }),
    );

    expect(
      resolveSidebarSyncAction(workspace, noteLeaf, TRACKER_VIEW, TRACKER_SIDEBAR_VIEW),
    ).toEqual({ kind: "noop" });
  });

  it("does nothing when another right sidebar tab is active instead of Tracker Navigation", () => {
    const workspace = new FakeWorkspace();
    makeRightGroup(workspace, ["backlink", OUTLINE_VIEW_TYPE, TRACKER_SIDEBAR_VIEW], 0);
    const noteLeaf = workspace.addLeaf(
      new FakeLeaf({ viewType: MARKDOWN_VIEW_TYPE, root: workspace.rootSplit, doc: workspace.doc }),
    );

    expect(
      resolveSidebarSyncAction(workspace, noteLeaf, TRACKER_VIEW, TRACKER_SIDEBAR_VIEW),
    ).toEqual({ kind: "noop" });
  });

  it("does nothing when Tracker Navigation is deferred or hidden in DOM", () => {
    const workspace = new FakeWorkspace();
    const { leaves } = makeRightGroup(workspace, [TRACKER_SIDEBAR_VIEW], 0);
    leaves[0]!.isDeferred = true;
    const noteLeaf = workspace.addLeaf(
      new FakeLeaf({ viewType: MARKDOWN_VIEW_TYPE, root: workspace.rootSplit, doc: workspace.doc }),
    );

    expect(
      resolveSidebarSyncAction(workspace, noteLeaf, TRACKER_VIEW, TRACKER_SIDEBAR_VIEW),
    ).toEqual({ kind: "noop" });

    leaves[0]!.isDeferred = false;
    leaves[0]!.shown = false;
    expect(
      resolveSidebarSyncAction(workspace, noteLeaf, TRACKER_VIEW, TRACKER_SIDEBAR_VIEW),
    ).toEqual({ kind: "noop" });
  });

  it("does nothing when the user focuses Tracker Navigation itself, a sidebar note, or a non-note view", () => {
    const workspace = new FakeWorkspace();
    const { leaves } = makeRightGroup(workspace, [OUTLINE_VIEW_TYPE, TRACKER_SIDEBAR_VIEW], 1);
    const sidebarNote = workspace.addLeaf(
      new FakeLeaf({ viewType: MARKDOWN_VIEW_TYPE, root: workspace.rightSplit }),
    );
    const canvasLeaf = workspace.addLeaf(
      new FakeLeaf({ viewType: "canvas", root: workspace.rootSplit }),
    );

    expect(
      resolveSidebarSyncAction(workspace, leaves[1]!, TRACKER_VIEW, TRACKER_SIDEBAR_VIEW),
    ).toEqual({ kind: "noop" });
    expect(
      resolveSidebarSyncAction(workspace, sidebarNote, TRACKER_VIEW, TRACKER_SIDEBAR_VIEW),
    ).toEqual({ kind: "noop" });
    expect(
      resolveSidebarSyncAction(workspace, canvasLeaf, TRACKER_VIEW, TRACKER_SIDEBAR_VIEW),
    ).toEqual({ kind: "noop" });
  });

  it("ignores Tracker Navigation when docked outside the right sidebar", () => {
    const workspace = new FakeWorkspace();
    workspace.addLeaf(
      new FakeLeaf({ viewType: TRACKER_SIDEBAR_VIEW, root: workspace.leftSplit, shown: true }),
    );
    const noteLeaf = workspace.addLeaf(
      new FakeLeaf({ viewType: MARKDOWN_VIEW_TYPE, root: workspace.rootSplit }),
    );

    expect(
      resolveSidebarSyncAction(workspace, noteLeaf, TRACKER_VIEW, TRACKER_SIDEBAR_VIEW),
    ).toEqual({ kind: "noop" });
  });
});

describe("revealOutlineInRightSidebar", () => {
  it("prefers the Outline tab in the same tab group and preserves note focus", async () => {
    const workspace = new FakeWorkspace();
    const otherGroup = makeRightGroup(workspace, [OUTLINE_VIEW_TYPE], 0);
    const mainGroup = makeRightGroup(workspace, [OUTLINE_VIEW_TYPE, TRACKER_SIDEBAR_VIEW], 1);
    const noteLeaf = workspace.addLeaf(
      new FakeLeaf({ viewType: MARKDOWN_VIEW_TYPE, root: workspace.rootSplit, doc: workspace.doc }),
    );
    workspace.doc.activeElement = noteLeaf.elementToken;

    const switched = await revealOutlineInRightSidebar(workspace, noteLeaf, mainGroup.group);

    expect(switched).toBe(true);
    expect(workspace.revealed).toEqual([mainGroup.leaves[0]!]);
    expect(workspace.revealed[0]).not.toBe(otherGroup.leaves[0]);
    expect(workspace.activeLeafCalls).toEqual([{ leaf: noteLeaf, focus: true }]);
  });

  it("restores note focus if revealLeaf moves focus into Outline, and leaves focus alone otherwise", async () => {
    const workspace = new FakeWorkspace();
    const { group } = makeRightGroup(workspace, [OUTLINE_VIEW_TYPE, TRACKER_SIDEBAR_VIEW], 1);
    const noteLeaf = workspace.addLeaf(
      new FakeLeaf({ viewType: MARKDOWN_VIEW_TYPE, root: workspace.rootSplit, doc: workspace.doc }),
    );

    workspace.revealStealsFocus = false;
    await revealOutlineInRightSidebar(workspace, noteLeaf, group);
    expect(workspace.activeLeafCalls[0]).toEqual({ leaf: noteLeaf, focus: false });

    workspace.revealStealsFocus = true;
    await revealOutlineInRightSidebar(workspace, noteLeaf, group);
    expect(workspace.activeLeafCalls[1]).toEqual({ leaf: noteLeaf, focus: true });
  });

  it("creates an Outline leaf in the right sidebar when none exists yet", async () => {
    const workspace = new FakeWorkspace();
    const { group } = makeRightGroup(workspace, [TRACKER_SIDEBAR_VIEW], 0);
    const noteLeaf = workspace.addLeaf(
      new FakeLeaf({ viewType: MARKDOWN_VIEW_TYPE, root: workspace.rootSplit, doc: workspace.doc }),
    );

    const switched = await revealOutlineInRightSidebar(workspace, noteLeaf, group);

    expect(switched).toBe(true);
    expect(workspace.getLeavesOfType(OUTLINE_VIEW_TYPE)).toHaveLength(1);
    expect(workspace.revealed).toHaveLength(1);
    expect(workspace.revealed[0]!.view.getViewType()).toBe(OUTLINE_VIEW_TYPE);
    expect(workspace.activeLeafCalls).toEqual([{ leaf: noteLeaf, focus: false }]);
  });

  it("detaches the temporary leaf cleanly when the core Outline plugin is disabled", async () => {
    const workspace = new FakeWorkspace();
    workspace.outlinePluginEnabled = false;
    const { group } = makeRightGroup(workspace, [TRACKER_SIDEBAR_VIEW], 0);
    const noteLeaf = workspace.addLeaf(
      new FakeLeaf({ viewType: MARKDOWN_VIEW_TYPE, root: workspace.rootSplit, doc: workspace.doc }),
    );
    workspace.doc.activeElement = noteLeaf.elementToken;

    const switched = await revealOutlineInRightSidebar(workspace, noteLeaf, group);

    expect(switched).toBe(false);
    expect(workspace.getLeavesOfType(OUTLINE_VIEW_TYPE)).toHaveLength(0);
    expect(workspace.getLeavesOfType("empty")).toHaveLength(0);
    expect(workspace.revealed).toHaveLength(0);
    expect(workspace.activeLeafCalls).toEqual([{ leaf: noteLeaf, focus: true }]);
  });
});

describe("pickPreferredTrackerLeaf", () => {
  it("prefers a main-area tracker leaf in the active window over popout or sidebar leaves", () => {
    const workspace = new FakeWorkspace();
    const mainWindow: SidebarSyncContainer = { win: { focus: () => {} } };
    const popoutWindow: SidebarSyncContainer = { win: { focus: () => {} } };
    workspace.activeTabGroup = {
      children: [],
      currentTab: 0,
      getContainer: () => mainWindow,
    };

    const sidebarLeaf = new FakeLeaf({
      viewType: TRACKER_VIEW,
      root: workspace.rightSplit,
      container: mainWindow,
    });
    const popoutLeaf = new FakeLeaf({
      viewType: TRACKER_VIEW,
      root: { kind: "popout" },
      container: popoutWindow,
    });
    const mainLeaf = new FakeLeaf({
      viewType: TRACKER_VIEW,
      root: workspace.rootSplit,
      container: mainWindow,
    });

    expect(pickPreferredTrackerLeaf(workspace, [sidebarLeaf, popoutLeaf, mainLeaf])).toBe(mainLeaf);
    expect(pickPreferredTrackerLeaf(workspace, [sidebarLeaf, popoutLeaf])).toBe(popoutLeaf);
    expect(pickPreferredTrackerLeaf(workspace, [sidebarLeaf])).toBe(sidebarLeaf);
    expect(pickPreferredTrackerLeaf(workspace, [])).toBeNull();
  });
});

describe("revealAndFocusLeaf", () => {
  it("loads a deferred main-area tab and switches to it without triggering revealLeaf tab flash", async () => {
    const workspace = new FakeWorkspace();
    let windowFocused = 0;
    const container: SidebarSyncContainer = {
      win: {
        focus: () => {
          windowFocused += 1;
        },
      },
    };

    const group: FakeTabGroup = {
      children: [],
      currentTab: 1,
      selectTab: (target) => {
        const idx = group.children.indexOf(target as FakeLeaf);
        if (idx !== -1) group.currentTab = idx;
      },
    };
    const trackerLeaf = new FakeLeaf({
      viewType: TRACKER_VIEW,
      root: workspace.rootSplit,
      parent: group,
      container,
      isDeferred: true,
      doc: workspace.doc,
    });
    const noteLeaf = new FakeLeaf({
      viewType: MARKDOWN_VIEW_TYPE,
      root: workspace.rootSplit,
      parent: group,
      container,
      doc: workspace.doc,
    });
    group.children.push(trackerLeaf, noteLeaf);
    workspace.addLeaf(trackerLeaf);
    workspace.addLeaf(noteLeaf);

    const focusedLeaves: FakeLeaf[] = [];
    await revealAndFocusLeaf(workspace, trackerLeaf, (leaf) => {
      focusedLeaves.push(leaf);
    });

    expect(workspace.revealed).toEqual([]);
    expect(trackerLeaf.deferredLoaded).toBe(1);
    expect(trackerLeaf.isDeferred).toBe(false);
    expect(group.currentTab).toBe(0);
    expect(windowFocused).toBe(1);
    expect(workspace.activeLeafCalls).toEqual([{ leaf: trackerLeaf, focus: true }]);
    expect(focusedLeaves).toEqual([trackerLeaf]);
  });

  it("reveals a sidebar-docked tracker leaf before focusing it", async () => {
    const workspace = new FakeWorkspace();
    const sidebarTracker = new FakeLeaf({
      viewType: TRACKER_VIEW,
      root: workspace.rightSplit,
      doc: workspace.doc,
    });
    workspace.addLeaf(sidebarTracker);

    await revealAndFocusLeaf(workspace, sidebarTracker);

    expect(workspace.revealed).toEqual([sidebarTracker]);
    expect(workspace.activeLeafCalls).toEqual([{ leaf: sidebarTracker, focus: true }]);
  });
});
