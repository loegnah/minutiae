interface FocusContainer {
  win?: { focus?: () => void } | null;
}

export interface FocusableLeaf {
  parent: object | null;
  isDeferred?: boolean;
  loadIfDeferred?: () => Promise<void>;
  getRoot(): unknown;
  getContainer?: () => FocusContainer | null | undefined;
}

export interface FocusWorkspace<TLeaf extends FocusableLeaf = FocusableLeaf> {
  leftSplit: unknown;
  rightSplit: unknown;
  activeTabGroup?: { getContainer?: () => FocusContainer | null | undefined } | null;
  revealLeaf(leaf: TLeaf): Promise<void>;
  setActiveLeaf(leaf: TLeaf, params?: { focus?: boolean }): void;
}

interface TabGroupLike {
  children?: unknown[];
  currentTab?: number;
  selectTab?: (leaf: unknown) => void;
  selectTabIndex?: (index: number) => void;
}

function isMainAreaLeaf<TLeaf extends FocusableLeaf>(
  workspace: FocusWorkspace<TLeaf>,
  leaf: TLeaf,
): boolean {
  const root = leaf.getRoot();
  return root !== workspace.leftSplit && root !== workspace.rightSplit;
}

export function pickPreferredTrackerLeaf<TLeaf extends FocusableLeaf>(
  workspace: FocusWorkspace<TLeaf>,
  leaves: readonly TLeaf[],
): TLeaf | null {
  if (leaves.length === 0) return null;
  const activeContainer = workspace.activeTabGroup?.getContainer?.() ?? null;
  if (activeContainer) {
    const inActiveWindow = leaves.find(
      (leaf) => isMainAreaLeaf(workspace, leaf) && leaf.getContainer?.() === activeContainer,
    );
    if (inActiveWindow) return inActiveWindow;
  }
  const inMainArea = leaves.find((leaf) => isMainAreaLeaf(workspace, leaf));
  return inMainArea ?? leaves[0] ?? null;
}

export async function revealAndFocusLeaf<TLeaf extends FocusableLeaf>(
  workspace: FocusWorkspace<TLeaf>,
  leaf: TLeaf,
): Promise<void> {
  const needsSidebarReveal = !isMainAreaLeaf(workspace, leaf);
  if (needsSidebarReveal) {
    await workspace.revealLeaf(leaf);
  }
  if (leaf.isDeferred) {
    if (typeof leaf.loadIfDeferred === "function") {
      await leaf.loadIfDeferred();
    } else if (!needsSidebarReveal) {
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
