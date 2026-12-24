import { describe, expect, it } from "bun:test";

import type { ExplorerPanel } from "@minutiae/shared/explorerApi";

import { PanelController } from "../src/panels";
import { EXPLORER_VIEW_TYPE, type PanelLeaf, type PanelWorkspace } from "../src/panelSync";

interface TabGroup {
  children: FakeLeaf[];
  currentTab: number;
}

class FakeLeaf implements PanelLeaf {
  parent: TabGroup | null = null;
  readonly element = {} as Element;

  constructor(
    public viewType: string,
    private readonly root: unknown,
    private readonly doc: { activeElement: Element | null },
  ) {}

  get view() {
    return {
      getViewType: () => this.viewType,
      containerEl: {
        ownerDocument: this.doc,
        contains: (node: Element | null) => node === this.element,
      },
    };
  }

  getRoot(): unknown {
    return this.root;
  }

  async setViewState({ type }: { type: string }): Promise<void> {
    this.viewType = type;
  }
}

function setup(leftTabs: string[], options: { isPhone?: boolean; collapsed?: boolean } = {}) {
  const doc: { activeElement: Element | null } = { activeElement: null };
  const mainSplit = {};
  const leftSplit = { collapsed: options.collapsed ?? false };
  const leftGroup: TabGroup = { children: [], currentTab: 0 };
  const addLeftTab = (viewType: string) => {
    const leaf = new FakeLeaf(viewType, leftSplit, doc);
    leaf.parent = leftGroup;
    leftGroup.children.push(leaf);
    return leaf;
  };
  leftTabs.forEach(addLeftTab);

  let mainLeaf = new FakeLeaf("markdown", mainSplit, doc);
  let revealGate: Promise<void> = Promise.resolve();
  const workspace: PanelWorkspace<FakeLeaf> = {
    layoutReady: true,
    leftSplit,
    rightSplit: { collapsed: false },
    getMostRecentLeaf: () => mainLeaf,
    getLeftLeaves: () => leftGroup.children,
    getLeftLeaf: () => addLeftTab("empty"),
    revealLeaf: async (leaf) => {
      leftSplit.collapsed = false;
      leftGroup.currentTab = leftGroup.children.indexOf(leaf);
      doc.activeElement = leaf.element;
      await revealGate;
    },
    setActiveLeaf: (leaf, params) => {
      if (params?.focus) doc.activeElement = leaf.element;
    },
  };

  const controller = new PanelController(workspace, !options.isPhone);
  let shownPanel: string | null = null;
  controller.addSurface({
    update: (_panels, activePanelId) => {
      shownPanel = activePanelId;
    },
  });
  const panel = (id: string, viewType: string, expandsSidebar: boolean) =>
    controller.addPanel({
      id,
      label: id,
      icon: id,
      expandsSidebar,
      claims: (leaf) => leaf.viewType === viewType,
      mount: () => () => {},
    } satisfies ExplorerPanel<FakeLeaf>);

  return {
    controller,
    atlas: panel("atlas", "atlas-view", false),
    tracker: panel("tracker", "tracker-view", true),
    leftSplit,
    leftGroup,
    doc,
    holdReveal: () => {
      let release = () => {};
      revealGate = new Promise((resolve) => {
        release = resolve;
      });
      return () => release();
    },
    focus: (viewType: string) => {
      mainLeaf = new FakeLeaf(viewType, mainSplit, doc);
      doc.activeElement = mainLeaf.element;
      return controller.followLeaf(mainLeaf);
    },
    clickLeftTab: (index: number) => {
      leftGroup.currentTab = index;
    },
    mainHasFocus: () => doc.activeElement === mainLeaf.element,
    shown: () => {
      if (leftSplit.collapsed) return "collapsed";
      const tab = leftGroup.children[leftGroup.currentTab]!;
      return tab.viewType === EXPLORER_VIEW_TYPE ? (shownPanel ?? "files") : tab.viewType;
    },
  };
}

describe("PanelController", () => {
  it("shows the panel of the focused page and goes back to the files", async () => {
    const h = setup([EXPLORER_VIEW_TYPE]);
    await h.focus("atlas-view");
    expect(h.shown()).toBe("atlas");
    await h.focus("tracker-view");
    expect(h.shown()).toBe("tracker");
    await h.focus("atlas-view");
    expect(h.shown()).toBe("atlas");
    await h.focus("markdown");
    expect(h.shown()).toBe("files");
  });

  it("goes back to the tab that the panel covered, also after a visit to another panel", async () => {
    const h = setup(["search", EXPLORER_VIEW_TYPE]);
    await h.focus("atlas-view");
    expect(h.shown()).toBe("atlas");
    expect(h.mainHasFocus()).toBe(true);
    await h.focus("tracker-view");
    await h.focus("markdown");
    expect(h.shown()).toBe("search");
    expect(h.mainHasFocus()).toBe(true);
    h.clickLeftTab(1);
    expect(h.shown()).toBe("files");
  });

  it("leaves a tab alone that the user put over the panel, but shows the files under it", async () => {
    const h = setup([EXPLORER_VIEW_TYPE, "search"]);
    await h.focus("atlas-view");
    h.clickLeftTab(1);
    await h.focus("markdown");
    expect(h.shown()).toBe("search");
    h.clickLeftTab(0);
    expect(h.shown()).toBe("files");
  });

  it("opens an Explorer tab when the user closed it", async () => {
    const h = setup(["search"]);
    await h.focus("atlas-view");
    expect(h.shown()).toBe("atlas");
    await h.focus("markdown");
    expect(h.shown()).toBe("search");
  });

  it("opens a collapsed sidebar only for a panel that asks for it", async () => {
    const h = setup([EXPLORER_VIEW_TYPE], { collapsed: true });
    await h.focus("atlas-view");
    expect(h.shown()).toBe("collapsed");
    await h.focus("tracker-view");
    expect(h.shown()).toBe("tracker");
  });

  it("keeps the files that the user picked until the page changes or its panel syncs", async () => {
    const h = setup([EXPLORER_VIEW_TYPE]);
    await h.focus("tracker-view");
    h.controller.select(null);
    await h.atlas.sync();
    expect(h.shown()).toBe("files");
    await h.tracker.sync();
    expect(h.shown()).toBe("tracker");
  });

  it("keeps a panel opened over a note when another plugin syncs", async () => {
    const h = setup([EXPLORER_VIEW_TYPE]);
    await h.focus("markdown");
    await h.tracker.open();
    await h.atlas.sync();
    expect(h.shown()).toBe("tracker");
    await h.focus("markdown");
    expect(h.shown()).toBe("files");
  });

  it("ends on the last page when the focus moves during a reveal", async () => {
    const h = setup(["search", EXPLORER_VIEW_TYPE]);
    const release = h.holdReveal();
    const first = h.focus("atlas-view");
    await Promise.resolve();
    await Promise.resolve();
    const second = h.focus("tracker-view");
    release();
    await Promise.all([first, second]);
    expect(h.shown()).toBe("tracker");
  });

  it("opens on a phone only when the user asks", async () => {
    const h = setup([EXPLORER_VIEW_TYPE], { isPhone: true, collapsed: true });
    await h.focus("tracker-view");
    await h.tracker.sync();
    expect(h.shown()).toBe("collapsed");
    await h.tracker.open();
    expect(h.shown()).toBe("tracker");
  });

  it("shows the files when the plugin of the open panel unloads", async () => {
    const h = setup([EXPLORER_VIEW_TYPE]);
    await h.focus("atlas-view");
    h.atlas.remove();
    expect(h.shown()).toBe("files");
  });
});
