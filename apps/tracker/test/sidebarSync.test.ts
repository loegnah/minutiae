import { describe, expect, it } from "bun:test";

import { ATLAS_VIEW_TYPE } from "@minutiae/shared/atlasApi";

import {
  MARKDOWN_VIEW_TYPE,
  OUTLINE_VIEW_TYPE,
  type SidebarSyncLeaf,
  type SidebarSyncSplit,
  type SidebarSyncWorkspace,
  resolveSidebarSyncAction,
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
}

class FakeLeaf implements SidebarSyncLeaf {
  viewType: string;
  parent: FakeTabGroup | null;
  isDeferred: boolean;
  shown: boolean;
  detached = false;
  readonly root: unknown;
  readonly doc: FakeDoc;
  readonly elementToken = {} as Element;
  private readonly outlinePluginEnabled: boolean;

  constructor(options: {
    viewType: string;
    root: unknown;
    parent?: FakeTabGroup | null;
    isDeferred?: boolean;
    shown?: boolean;
    doc?: FakeDoc;
    outlinePluginEnabled?: boolean;
  }) {
    this.viewType = options.viewType;
    this.root = options.root;
    this.parent = options.parent ?? null;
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
  readonly leaves: FakeLeaf[] = [];
  readonly revealed: FakeLeaf[] = [];
  readonly activeLeafCalls: Array<{ leaf: FakeLeaf; focus?: boolean }> = [];
  readonly doc: FakeDoc = { activeElement: null };
  outlinePluginEnabled = true;
  revealStealsFocus = false;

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
    if (leaf.parent) {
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
