import { describe, expect, it } from "bun:test";

import {
  type ActivatableLeaf,
  type ActivationWorkspace,
  activateAtlasLeaf,
} from "../src/activateLeaf";

interface FakeTabGroup {
  children: FakeLeaf[];
  currentTab: number;
  selectTab?: (leaf: unknown) => void;
}

class FakeLeaf implements ActivatableLeaf {
  readonly viewType: string;
  readonly parent: FakeTabGroup | null;
  isDeferred: boolean;
  deferredLoaded = 0;
  private readonly root: unknown;
  private readonly container: ReturnType<NonNullable<ActivatableLeaf["getContainer"]>>;

  constructor(options: {
    viewType: string;
    root: unknown;
    parent?: FakeTabGroup;
    container?: ReturnType<NonNullable<ActivatableLeaf["getContainer"]>>;
    isDeferred?: boolean;
  }) {
    this.viewType = options.viewType;
    this.root = options.root;
    this.parent = options.parent ?? null;
    this.container = options.container;
    this.isDeferred = options.isDeferred ?? false;
  }

  getRoot(): unknown {
    return this.root;
  }

  getContainer() {
    return this.container;
  }

  async loadIfDeferred(): Promise<void> {
    this.deferredLoaded += 1;
    this.isDeferred = false;
  }
}

function makeWorkspace() {
  const calls: string[] = [];
  const leftSplit = { collapsed: false };
  const workspace: ActivationWorkspace<FakeLeaf> = {
    leftSplit,
    rightSplit: { collapsed: false },
    revealLeaf: async (leaf) => {
      calls.push(`reveal:${leaf.viewType}`);
    },
    setActiveLeaf: (leaf, params) => {
      calls.push(`active:${leaf.viewType}:focus=${Boolean(params?.focus)}`);
    },
  };
  return { rootSplit: { kind: "root" }, leftSplit, calls, workspace };
}

describe("activateAtlasLeaf", () => {
  it("loads a deferred main-area leaf, switches its tab, focuses its window, and activates it without revealLeaf flash", async () => {
    const ws = makeWorkspace();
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
    const atlasLeaf = new FakeLeaf({
      viewType: "minutiae-atlas-home",
      root: ws.rootSplit,
      parent: group,
      container,
      isDeferred: true,
    });
    const noteLeaf = new FakeLeaf({
      viewType: "markdown",
      root: ws.rootSplit,
      parent: group,
      container,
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
    });

    await activateAtlasLeaf(ws.workspace, sidebarAtlas);

    expect(ws.calls).toEqual([
      "reveal:minutiae-atlas-home",
      "active:minutiae-atlas-home:focus=true",
    ]);
  });
});
