import { describe, expect, it } from "bun:test";

import {
  ATLAS_SIDEBAR_VIEW_TYPE,
  type AtlasSidebarContainer,
  type AtlasSidebarLeaf,
  type AtlasSidebarSplit,
  type AtlasSidebarWorkspace,
  CORE_EXPLORER_VIEW_TYPE,
  MINUTIAE_EXPLORER_VIEW_TYPE,
  activateAtlasLeaf,
  isLeafShownInLeftSidebar,
  resolveAtlasSidebarAction,
  revealSidebarLeaf,
} from "../src/sidebarSync";

interface FakeDoc {
  activeElement: Element | null;
}

interface FakeTabGroup {
  children: FakeLeaf[];
  currentTab: number;
  selectTab?: (leaf: unknown) => void;
}

class FakeLeaf implements AtlasSidebarLeaf {
  viewType: string;
  parent: FakeTabGroup | null;
  isDeferred: boolean;
  shown: boolean;
  deferredLoaded = 0;
  readonly root: unknown;
  readonly container?: AtlasSidebarContainer;
  readonly doc: FakeDoc;
  readonly elementToken = {} as Element;

  constructor(options: {
    viewType: string;
    root: unknown;
    parent?: FakeTabGroup | null;
    container?: AtlasSidebarContainer;
    isDeferred?: boolean;
    shown?: boolean;
    doc?: FakeDoc;
  }) {
    this.viewType = options.viewType;
    this.root = options.root;
    this.parent = options.parent ?? null;
    this.container = options.container;
    this.isDeferred = options.isDeferred ?? false;
    this.shown = options.shown ?? true;
    this.doc = options.doc ?? { activeElement: null };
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

  getContainer(): AtlasSidebarContainer | undefined {
    return this.container;
  }

  async loadIfDeferred(): Promise<void> {
    this.deferredLoaded += 1;
    this.isDeferred = false;
  }

  async setViewState(viewState: { type: string; active?: boolean }): Promise<void> {
    this.viewType = viewState.type;
  }
}

function makeWorkspace(options?: { leftCollapsed?: boolean }) {
  const doc: FakeDoc = { activeElement: null };
  const rootSplit = { kind: "root" };
  const leftSplit: AtlasSidebarSplit = { collapsed: options?.leftCollapsed ?? false };
  const rightSplit: AtlasSidebarSplit = { collapsed: false };
  const leaves: FakeLeaf[] = [];
  const calls: string[] = [];
  let stealFocusOnReveal = false;

  const workspace: AtlasSidebarWorkspace<FakeLeaf> = {
    leftSplit,
    rightSplit,
    getLeavesOfType: (type) => leaves.filter((leaf) => leaf.viewType === type),
    getLeftLeaves: () => leaves.filter((leaf) => leaf.root === leftSplit),
    getLeftLeaf: () => {
      const leaf = new FakeLeaf({ viewType: "empty", root: leftSplit, doc });
      leaves.push(leaf);
      calls.push("getLeftLeaf");
      return leaf;
    },
    revealLeaf: async (leaf) => {
      calls.push(`reveal:${leaf.viewType}`);
      if (leaf.parent) {
        const idx = leaf.parent.children.indexOf(leaf);
        if (idx !== -1) {
          leaf.parent.currentTab = idx;
          leaf.parent.children.forEach((child, childIdx) => {
            child.shown = childIdx === idx;
          });
        }
      } else {
        leaf.shown = true;
      }
      if (stealFocusOnReveal) doc.activeElement = leaf.elementToken;
    },
    setActiveLeaf: (leaf, params) => {
      calls.push(`active:${leaf.viewType}:focus=${Boolean(params?.focus)}`);
      if (params?.focus) doc.activeElement = leaf.elementToken;
    },
  };

  const addGroup = (groupLeaves: FakeLeaf[], currentTab = 0): FakeTabGroup => {
    const group: FakeTabGroup = { children: groupLeaves, currentTab };
    groupLeaves.forEach((leaf, idx) => {
      leaf.parent = group;
      leaf.shown = idx === currentTab;
      leaves.push(leaf);
    });
    return group;
  };

  return {
    doc,
    rootSplit,
    leftSplit,
    rightSplit,
    leaves,
    calls,
    workspace,
    addGroup,
    setStealFocusOnReveal: (value: boolean) => {
      stealFocusOnReveal = value;
    },
  };
}

describe("isLeafShownInLeftSidebar", () => {
  it("returns false when left split is collapsed, root differs, deferred, or inactive tab", () => {
    const ws = makeWorkspace({ leftCollapsed: true });
    const leaf = new FakeLeaf({ viewType: ATLAS_SIDEBAR_VIEW_TYPE, root: ws.leftSplit });
    expect(isLeafShownInLeftSidebar(leaf, ws.leftSplit)).toBe(false);

    ws.leftSplit.collapsed = false;
    const otherRootLeaf = new FakeLeaf({ viewType: ATLAS_SIDEBAR_VIEW_TYPE, root: ws.rightSplit });
    expect(isLeafShownInLeftSidebar(otherRootLeaf, ws.leftSplit)).toBe(false);

    const deferred = new FakeLeaf({
      viewType: ATLAS_SIDEBAR_VIEW_TYPE,
      root: ws.leftSplit,
      isDeferred: true,
    });
    expect(isLeafShownInLeftSidebar(deferred, ws.leftSplit)).toBe(false);

    const otherTab = new FakeLeaf({ viewType: CORE_EXPLORER_VIEW_TYPE, root: ws.leftSplit });
    ws.addGroup([leaf, otherTab], 1);
    expect(isLeafShownInLeftSidebar(leaf, ws.leftSplit)).toBe(false);
    expect(isLeafShownInLeftSidebar(otherTab, ws.leftSplit)).toBe(true);
  });
});

describe("resolveAtlasSidebarAction", () => {
  it("returns noop when left sidebar is collapsed or main leaf is in a sidebar", () => {
    const collapsed = makeWorkspace({ leftCollapsed: true });
    const atlasMain = new FakeLeaf({ viewType: "minutiae-atlas-home", root: collapsed.rootSplit });
    expect(
      resolveAtlasSidebarAction({
        workspace: collapsed.workspace,
        mainLeaf: atlasMain,
        isAtlasLeaf: () => true,
        rememberedLeaf: null,
      }),
    ).toEqual({ kind: "noop" });

    const ws = makeWorkspace();
    const sidebarLeaf = new FakeLeaf({ viewType: ATLAS_SIDEBAR_VIEW_TYPE, root: ws.leftSplit });
    ws.addGroup([sidebarLeaf]);
    expect(
      resolveAtlasSidebarAction({
        workspace: ws.workspace,
        mainLeaf: sidebarLeaf,
        isAtlasLeaf: () => true,
        rememberedLeaf: null,
      }),
    ).toEqual({ kind: "noop" });
  });

  it("reveals atlas sidebar and remembers the shown non-atlas left tab when focusing Atlas", () => {
    const ws = makeWorkspace();
    const searchTab = new FakeLeaf({ viewType: "search", root: ws.leftSplit, doc: ws.doc });
    const atlasSidebar = new FakeLeaf({
      viewType: ATLAS_SIDEBAR_VIEW_TYPE,
      root: ws.leftSplit,
      doc: ws.doc,
    });
    ws.addGroup([searchTab, atlasSidebar], 0);
    const atlasMain = new FakeLeaf({ viewType: "minutiae-atlas-home", root: ws.rootSplit });

    expect(
      resolveAtlasSidebarAction({
        workspace: ws.workspace,
        mainLeaf: atlasMain,
        isAtlasLeaf: () => true,
        rememberedLeaf: null,
      }),
    ).toEqual({ kind: "reveal-atlas", rememberLeaf: searchTab });
  });

  it("returns noop when focusing Atlas while the Atlas sidebar is already shown", () => {
    const ws = makeWorkspace();
    const explorer = new FakeLeaf({ viewType: MINUTIAE_EXPLORER_VIEW_TYPE, root: ws.leftSplit });
    const atlasSidebar = new FakeLeaf({ viewType: ATLAS_SIDEBAR_VIEW_TYPE, root: ws.leftSplit });
    ws.addGroup([explorer, atlasSidebar], 1);
    const atlasMain = new FakeLeaf({ viewType: "markdown", root: ws.rootSplit });

    expect(
      resolveAtlasSidebarAction({
        workspace: ws.workspace,
        mainLeaf: atlasMain,
        isAtlasLeaf: () => true,
        rememberedLeaf: explorer,
      }),
    ).toEqual({ kind: "noop" });
  });

  it("restores remembered leaf, then minutiae-explorer, then core file-explorer when leaving Atlas", () => {
    const ws = makeWorkspace();
    const searchTab = new FakeLeaf({ viewType: "search", root: ws.leftSplit });
    const minutiaeExplorer = new FakeLeaf({
      viewType: MINUTIAE_EXPLORER_VIEW_TYPE,
      root: ws.leftSplit,
    });
    const coreExplorer = new FakeLeaf({ viewType: CORE_EXPLORER_VIEW_TYPE, root: ws.leftSplit });
    const atlasSidebar = new FakeLeaf({ viewType: ATLAS_SIDEBAR_VIEW_TYPE, root: ws.leftSplit });
    ws.addGroup([searchTab, minutiaeExplorer, coreExplorer, atlasSidebar], 3);
    const regularNote = new FakeLeaf({ viewType: "markdown", root: ws.rootSplit });

    expect(
      resolveAtlasSidebarAction({
        workspace: ws.workspace,
        mainLeaf: regularNote,
        isAtlasLeaf: () => false,
        rememberedLeaf: searchTab,
      }),
    ).toEqual({ kind: "restore", leaf: searchTab });

    const detached = new FakeLeaf({ viewType: "search", root: ws.leftSplit });
    expect(
      resolveAtlasSidebarAction({
        workspace: ws.workspace,
        mainLeaf: regularNote,
        isAtlasLeaf: () => false,
        rememberedLeaf: detached,
      }),
    ).toEqual({ kind: "restore", leaf: minutiaeExplorer });

    const wsCoreOnly = makeWorkspace();
    const onlyCore = new FakeLeaf({
      viewType: CORE_EXPLORER_VIEW_TYPE,
      root: wsCoreOnly.leftSplit,
    });
    const onlyAtlas = new FakeLeaf({
      viewType: ATLAS_SIDEBAR_VIEW_TYPE,
      root: wsCoreOnly.leftSplit,
    });
    wsCoreOnly.addGroup([onlyCore, onlyAtlas], 1);
    expect(
      resolveAtlasSidebarAction({
        workspace: wsCoreOnly.workspace,
        mainLeaf: regularNote,
        isAtlasLeaf: () => false,
        rememberedLeaf: null,
      }),
    ).toEqual({ kind: "restore", leaf: onlyCore });
  });

  it("prefers the same tab group when picking a shown tab to remember or restore", () => {
    const ws = makeWorkspace();
    const otherGroupSearch = new FakeLeaf({ viewType: "search", root: ws.leftSplit });
    ws.addGroup([otherGroupSearch], 0);
    const groupExplorer = new FakeLeaf({
      viewType: MINUTIAE_EXPLORER_VIEW_TYPE,
      root: ws.leftSplit,
    });
    const atlasSidebar = new FakeLeaf({ viewType: ATLAS_SIDEBAR_VIEW_TYPE, root: ws.leftSplit });
    ws.addGroup([groupExplorer, atlasSidebar], 0);
    const atlasMain = new FakeLeaf({ viewType: "minutiae-atlas-home", root: ws.rootSplit });

    expect(
      resolveAtlasSidebarAction({
        workspace: ws.workspace,
        mainLeaf: atlasMain,
        isAtlasLeaf: () => true,
        rememberedLeaf: null,
      }),
    ).toEqual({ kind: "reveal-atlas", rememberLeaf: groupExplorer });

    groupExplorer.shown = false;
    atlasSidebar.shown = true;
    atlasSidebar.parent!.currentTab = 1;
    const otherGroupExplorer = new FakeLeaf({
      viewType: MINUTIAE_EXPLORER_VIEW_TYPE,
      root: ws.leftSplit,
    });
    ws.addGroup([otherGroupExplorer], 0);
    expect(
      resolveAtlasSidebarAction({
        workspace: ws.workspace,
        mainLeaf: atlasMain,
        isAtlasLeaf: () => false,
        rememberedLeaf: null,
      }),
    ).toEqual({ kind: "restore", leaf: groupExplorer });
  });

  it("returns noop when leaving Atlas and no restore candidate exists in the same tab group", () => {
    const ws = makeWorkspace();
    const otherGroupExplorer = new FakeLeaf({
      viewType: MINUTIAE_EXPLORER_VIEW_TYPE,
      root: ws.leftSplit,
    });
    ws.addGroup([otherGroupExplorer], 0);
    const atlasSidebar = new FakeLeaf({ viewType: ATLAS_SIDEBAR_VIEW_TYPE, root: ws.leftSplit });
    ws.addGroup([atlasSidebar], 0);
    const regularNote = new FakeLeaf({ viewType: "markdown", root: ws.rootSplit });

    expect(
      resolveAtlasSidebarAction({
        workspace: ws.workspace,
        mainLeaf: regularNote,
        isAtlasLeaf: () => false,
        rememberedLeaf: otherGroupExplorer,
      }),
    ).toEqual({ kind: "noop" });
  });

  it("returns noop when leaving Atlas while another left sidebar tab is already shown", () => {
    const ws = makeWorkspace();
    const searchTab = new FakeLeaf({ viewType: "search", root: ws.leftSplit });
    const atlasSidebar = new FakeLeaf({ viewType: ATLAS_SIDEBAR_VIEW_TYPE, root: ws.leftSplit });
    ws.addGroup([searchTab, atlasSidebar], 0);
    const regularNote = new FakeLeaf({ viewType: "markdown", root: ws.rootSplit });

    expect(
      resolveAtlasSidebarAction({
        workspace: ws.workspace,
        mainLeaf: regularNote,
        isAtlasLeaf: () => false,
        rememberedLeaf: null,
      }),
    ).toEqual({ kind: "noop" });
  });
});

describe("revealSidebarLeaf", () => {
  it("keeps the main leaf active and preserves focus when reveal steals it", async () => {
    const ws = makeWorkspace();
    ws.setStealFocusOnReveal(true);
    const atlasSidebar = new FakeLeaf({
      viewType: ATLAS_SIDEBAR_VIEW_TYPE,
      root: ws.leftSplit,
      doc: ws.doc,
    });
    const mainLeaf = new FakeLeaf({
      viewType: "markdown",
      root: ws.rootSplit,
      doc: ws.doc,
    });
    ws.addGroup([atlasSidebar], 0);

    await revealSidebarLeaf(ws.workspace, atlasSidebar, mainLeaf);
    expect(ws.calls).toEqual([`reveal:${ATLAS_SIDEBAR_VIEW_TYPE}`, "active:markdown:focus=true"]);
    expect(ws.doc.activeElement).toBe(mainLeaf.elementToken);
  });

  it("keeps active leaf on main without forcing focus when neither had focus", async () => {
    const ws = makeWorkspace();
    const atlasSidebar = new FakeLeaf({
      viewType: ATLAS_SIDEBAR_VIEW_TYPE,
      root: ws.leftSplit,
      doc: ws.doc,
    });
    const mainLeaf = new FakeLeaf({
      viewType: "markdown",
      root: ws.rootSplit,
      doc: ws.doc,
    });
    ws.addGroup([atlasSidebar], 0);

    await revealSidebarLeaf(ws.workspace, atlasSidebar, mainLeaf);
    expect(ws.calls).toEqual([`reveal:${ATLAS_SIDEBAR_VIEW_TYPE}`, "active:markdown:focus=false"]);
  });

  it("does not restore focus to a stale main leaf when superseded during reveal", async () => {
    const ws = makeWorkspace();
    ws.setStealFocusOnReveal(true);
    const atlasSidebar = new FakeLeaf({
      viewType: ATLAS_SIDEBAR_VIEW_TYPE,
      root: ws.leftSplit,
      doc: ws.doc,
    });
    const staleMainLeaf = new FakeLeaf({
      viewType: "markdown",
      root: ws.rootSplit,
      doc: ws.doc,
    });
    ws.addGroup([atlasSidebar], 0);

    await revealSidebarLeaf(ws.workspace, atlasSidebar, staleMainLeaf, () => false);
    expect(ws.calls).toEqual([`reveal:${ATLAS_SIDEBAR_VIEW_TYPE}`]);
  });
});

describe("activateAtlasLeaf", () => {
  it("loads a deferred main-area leaf, switches its tab, focuses its window, and activates it without revealLeaf flash", async () => {
    const ws = makeWorkspace();
    let windowFocused = 0;
    const container: AtlasSidebarContainer = {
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
    const atlasLeaf = new FakeLeaf({
      viewType: "minutiae-atlas-home",
      root: ws.rootSplit,
      parent: group,
      container,
      isDeferred: true,
      doc: ws.doc,
    });
    const noteLeaf = new FakeLeaf({
      viewType: "markdown",
      root: ws.rootSplit,
      parent: group,
      container,
      doc: ws.doc,
    });
    group.children.push(atlasLeaf, noteLeaf);

    await activateAtlasLeaf(ws.workspace, atlasLeaf);

    expect(atlasLeaf.deferredLoaded).toBe(1);
    expect(atlasLeaf.isDeferred).toBe(false);
    expect(group.currentTab).toBe(0);
    expect(windowFocused).toBe(1);
    expect(ws.calls).toEqual(["active:minutiae-atlas-home:focus=true"]);
  });

  it("reveals a sidebar-docked atlas leaf before activating it", async () => {
    const ws = makeWorkspace();
    const sidebarAtlas = new FakeLeaf({
      viewType: "minutiae-atlas-home",
      root: ws.leftSplit,
      doc: ws.doc,
    });

    await activateAtlasLeaf(ws.workspace, sidebarAtlas);

    expect(ws.calls).toEqual([
      "reveal:minutiae-atlas-home",
      "active:minutiae-atlas-home:focus=true",
    ]);
  });
});
