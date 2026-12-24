import { describe, expect, it } from "bun:test";

import {
  type FocusWorkspace,
  type FocusableLeaf,
  pickPreferredTrackerLeaf,
  revealAndFocusLeaf,
} from "../src/leafFocus";

const TRACKER_VIEW = "minutiae-tracker-view";

type FakeContainer = ReturnType<NonNullable<FocusableLeaf["getContainer"]>>;

interface FakeTabGroup {
  children: FakeLeaf[];
  currentTab: number;
  selectTab?: (leaf: unknown) => void;
  getContainer?: () => FakeContainer;
}

class FakeLeaf implements FocusableLeaf {
  readonly parent: FakeTabGroup | null;
  isDeferred: boolean;
  deferredLoaded = 0;
  private readonly root: unknown;
  private readonly container: FakeContainer;

  constructor(options: {
    viewType: string;
    root: unknown;
    parent?: FakeTabGroup;
    container?: FakeContainer;
    isDeferred?: boolean;
  }) {
    this.root = options.root;
    this.parent = options.parent ?? null;
    this.container = options.container;
    this.isDeferred = options.isDeferred ?? false;
  }

  getRoot(): unknown {
    return this.root;
  }

  getContainer(): FakeContainer {
    return this.container;
  }

  async loadIfDeferred(): Promise<void> {
    this.deferredLoaded += 1;
    this.isDeferred = false;
  }
}

class FakeWorkspace implements FocusWorkspace<FakeLeaf> {
  readonly rootSplit = { kind: "root" };
  readonly leftSplit = { kind: "left" };
  readonly rightSplit = { kind: "right" };
  activeTabGroup: FakeTabGroup | null = null;
  readonly revealed: FakeLeaf[] = [];
  readonly activeLeafCalls: Array<{ leaf: FakeLeaf; focus?: boolean }> = [];

  async revealLeaf(leaf: FakeLeaf): Promise<void> {
    this.revealed.push(leaf);
  }

  setActiveLeaf(leaf: FakeLeaf, params?: { focus?: boolean }): void {
    this.activeLeafCalls.push({ leaf, focus: params?.focus });
  }
}

describe("pickPreferredTrackerLeaf", () => {
  it("prefers a main-area tracker leaf in the active window over popout or sidebar leaves", () => {
    const workspace = new FakeWorkspace();
    const mainWindow = { win: { focus: () => {} } };
    const popoutWindow = { win: { focus: () => {} } };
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
    const container = {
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
    });
    const noteLeaf = new FakeLeaf({
      viewType: "markdown",
      root: workspace.rootSplit,
      parent: group,
      container,
    });
    group.children.push(trackerLeaf, noteLeaf);

    await revealAndFocusLeaf(workspace, trackerLeaf);

    expect(workspace.revealed).toEqual([]);
    expect(trackerLeaf.deferredLoaded).toBe(1);
    expect(trackerLeaf.isDeferred).toBe(false);
    expect(group.currentTab).toBe(0);
    expect(windowFocused).toBe(1);
    expect(workspace.activeLeafCalls).toEqual([{ leaf: trackerLeaf, focus: true }]);
  });

  it("reveals a sidebar-docked tracker leaf before focusing it", async () => {
    const workspace = new FakeWorkspace();
    const sidebarTracker = new FakeLeaf({
      viewType: TRACKER_VIEW,
      root: workspace.rightSplit,
    });

    await revealAndFocusLeaf(workspace, sidebarTracker);

    expect(workspace.revealed).toEqual([sidebarTracker]);
    expect(workspace.activeLeafCalls).toEqual([{ leaf: sidebarTracker, focus: true }]);
  });
});
