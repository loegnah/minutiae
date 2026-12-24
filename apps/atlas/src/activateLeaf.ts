interface SidebarSplit {
  collapsed: boolean;
}

export interface ActivatableLeaf {
  parent: object | null;
  isDeferred?: boolean;
  loadIfDeferred?: () => Promise<void>;
  getRoot(): unknown;
  getContainer?: () => { win?: { focus?: () => void } | null } | null | undefined;
}

export interface ActivationWorkspace<TLeaf extends ActivatableLeaf> {
  leftSplit: SidebarSplit;
  rightSplit: SidebarSplit;
  revealLeaf(leaf: TLeaf): Promise<void>;
  setActiveLeaf(leaf: TLeaf, params?: { focus?: boolean }): void;
}

interface TabGroupLike {
  children?: unknown[];
  currentTab?: number;
  selectTab?: (leaf: unknown) => void;
  selectTabIndex?: (index: number) => void;
}

export async function activateAtlasLeaf<TLeaf extends ActivatableLeaf>(
  workspace: ActivationWorkspace<TLeaf>,
  leaf: TLeaf,
): Promise<void> {
  const root = leaf.getRoot();
  const inSidebar = root === workspace.leftSplit || root === workspace.rightSplit;
  if (inSidebar) {
    await workspace.revealLeaf(leaf);
  }
  if (leaf.isDeferred) {
    if (typeof leaf.loadIfDeferred === "function") {
      await leaf.loadIfDeferred();
    } else if (!inSidebar) {
      await workspace.revealLeaf(leaf);
    }
  }

  const parent = leaf.parent as TabGroupLike | null;
  if (parent && Array.isArray(parent.children)) {
    const index = parent.children.indexOf(leaf);
    if (index !== -1 && parent.currentTab !== index) {
      if (typeof parent.selectTab === "function") {
        parent.selectTab(leaf);
      } else if (typeof parent.selectTabIndex === "function") {
        parent.selectTabIndex(index);
      }
    }
  }

  leaf.getContainer?.()?.win?.focus?.();
  workspace.setActiveLeaf(leaf, { focus: true });
}
