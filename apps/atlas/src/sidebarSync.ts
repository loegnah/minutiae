export const ATLAS_SIDEBAR_VIEW_TYPE = "minutiae-atlas-sidebar";
export const MINUTIAE_EXPLORER_VIEW_TYPE = "minutiae-explorer";
export const CORE_EXPLORER_VIEW_TYPE = "file-explorer";

export interface AtlasSidebarContainerEl {
  ownerDocument?: { activeElement: Element | null } | null;
  contains?: (node: Element | null) => boolean;
  isShown?: () => boolean;
}

export interface AtlasSidebarViewLike {
  getViewType(): string;
  containerEl?: AtlasSidebarContainerEl;
}

export interface AtlasSidebarContainer {
  win?: { focus?: () => void } | null;
}

export interface AtlasSidebarLeaf {
  view: AtlasSidebarViewLike;
  parent: object | null;
  isDeferred?: boolean;
  loadIfDeferred?: () => Promise<void>;
  getRoot(): unknown;
  getContainer?: () => AtlasSidebarContainer | null | undefined;
  setViewState(viewState: { type: string; active?: boolean }): Promise<void>;
}

export interface AtlasSidebarSplit {
  collapsed: boolean;
}

export interface AtlasSidebarWorkspace<TLeaf extends AtlasSidebarLeaf = AtlasSidebarLeaf> {
  leftSplit: AtlasSidebarSplit;
  rightSplit: AtlasSidebarSplit;
  getLeavesOfType(viewType: string): TLeaf[];
  getLeftLeaves(): TLeaf[];
  getLeftLeaf(split: boolean): TLeaf | null;
  revealLeaf(leaf: TLeaf): Promise<void>;
  setActiveLeaf(leaf: TLeaf, params?: { focus?: boolean }): void;
}

export type AtlasSidebarAction<TLeaf extends AtlasSidebarLeaf = AtlasSidebarLeaf> =
  | { kind: "reveal-atlas"; rememberLeaf: TLeaf | null }
  | { kind: "restore"; leaf: TLeaf }
  | { kind: "noop" };

interface TabGroupLike {
  children?: unknown[];
  currentTab?: number;
  selectTab?: (leaf: unknown) => void;
  selectTabIndex?: (index: number) => void;
}

function isElementInside(
  container: AtlasSidebarContainerEl | undefined,
  node: Element | null,
): boolean {
  if (!container || !node || typeof container.contains !== "function") return false;
  return container.contains(node);
}

export function isLeafShownInLeftSidebar(
  leaf: AtlasSidebarLeaf,
  leftSplit: AtlasSidebarSplit | null | undefined,
): boolean {
  if (!leftSplit || leftSplit.collapsed) return false;
  if (leaf.getRoot() !== leftSplit) return false;
  if (leaf.isDeferred) return false;

  const parent = leaf.parent as TabGroupLike | null;
  if (parent && Array.isArray(parent.children) && typeof parent.currentTab === "number") {
    if (parent.children[parent.currentTab] !== leaf) return false;
  }

  if (typeof leaf.view.containerEl?.isShown === "function") {
    return leaf.view.containerEl.isShown();
  }

  return true;
}

function pickByParent<TLeaf extends AtlasSidebarLeaf>(
  candidates: readonly TLeaf[],
  preferredParent: object | null | undefined,
): TLeaf | null {
  if (candidates.length === 0) return null;
  if (preferredParent) {
    const sameGroup = candidates.find((leaf) => leaf.parent === preferredParent);
    if (sameGroup) return sameGroup;
  }
  return candidates[0] ?? null;
}

export function findShownLeftSidebarLeaf<TLeaf extends AtlasSidebarLeaf>(
  leftLeaves: readonly TLeaf[],
  leftSplit: AtlasSidebarSplit,
  excludedViewType: string,
  preferredParent?: object | null,
): TLeaf | null {
  const shown = leftLeaves.filter(
    (leaf) =>
      leaf.view.getViewType() !== excludedViewType && isLeafShownInLeftSidebar(leaf, leftSplit),
  );
  return pickByParent(shown, preferredParent);
}

function findRestoreLeaf<TLeaf extends AtlasSidebarLeaf>(
  leftLeaves: readonly TLeaf[],
  atlasSidebarLeaf: TLeaf,
  rememberedLeaf: TLeaf | null,
): TLeaf | null {
  const candidates = leftLeaves.filter(
    (leaf) =>
      leaf !== atlasSidebarLeaf &&
      (atlasSidebarLeaf.parent === null || leaf.parent === atlasSidebarLeaf.parent),
  );
  if (rememberedLeaf && candidates.includes(rememberedLeaf)) {
    return rememberedLeaf;
  }

  return (
    candidates.find((leaf) => leaf.view.getViewType() === MINUTIAE_EXPLORER_VIEW_TYPE) ??
    candidates.find((leaf) => leaf.view.getViewType() === CORE_EXPLORER_VIEW_TYPE) ??
    null
  );
}

export function resolveAtlasSidebarAction<TLeaf extends AtlasSidebarLeaf>(options: {
  workspace: AtlasSidebarWorkspace<TLeaf>;
  mainLeaf: TLeaf | null | undefined;
  isAtlasLeaf: (leaf: TLeaf) => boolean;
  rememberedLeaf: TLeaf | null;
}): AtlasSidebarAction<TLeaf> {
  const { workspace, mainLeaf, isAtlasLeaf, rememberedLeaf } = options;
  if (!mainLeaf || workspace.leftSplit.collapsed) return { kind: "noop" };

  const root = mainLeaf.getRoot();
  if (root === workspace.leftSplit || root === workspace.rightSplit) {
    return { kind: "noop" };
  }

  const leftLeaves = workspace.getLeftLeaves();
  const atlasSidebarLeaves = workspace
    .getLeavesOfType(ATLAS_SIDEBAR_VIEW_TYPE)
    .filter((leaf) => leaf.getRoot() === workspace.leftSplit);
  const shownAtlasSidebar = atlasSidebarLeaves.find((leaf) =>
    isLeafShownInLeftSidebar(leaf, workspace.leftSplit),
  );

  if (isAtlasLeaf(mainLeaf)) {
    if (shownAtlasSidebar) return { kind: "noop" };
    const preferredParent = atlasSidebarLeaves[0]?.parent ?? null;
    const rememberLeaf = findShownLeftSidebarLeaf(
      leftLeaves,
      workspace.leftSplit,
      ATLAS_SIDEBAR_VIEW_TYPE,
      preferredParent,
    );
    return { kind: "reveal-atlas", rememberLeaf };
  }

  if (!shownAtlasSidebar) return { kind: "noop" };
  const restoreLeaf = findRestoreLeaf(leftLeaves, shownAtlasSidebar, rememberedLeaf);
  return restoreLeaf ? { kind: "restore", leaf: restoreLeaf } : { kind: "noop" };
}

export async function revealSidebarLeaf<TLeaf extends AtlasSidebarLeaf>(
  workspace: AtlasSidebarWorkspace<TLeaf>,
  targetLeaf: TLeaf,
  mainLeaf: TLeaf | null,
  shouldRestoreMain: () => boolean = () => true,
): Promise<void> {
  const doc = mainLeaf?.view.containerEl?.ownerDocument;
  const hadFocusInMain = isElementInside(mainLeaf?.view.containerEl, doc?.activeElement ?? null);

  await workspace.revealLeaf(targetLeaf);

  if (!mainLeaf || !shouldRestoreMain()) return;
  const sidebarStoleFocus = isElementInside(
    targetLeaf.view.containerEl,
    doc?.activeElement ?? null,
  );
  workspace.setActiveLeaf(mainLeaf, { focus: hadFocusInMain || sidebarStoleFocus });
}

export async function activateAtlasLeaf<
  TLeaf extends Pick<
    AtlasSidebarLeaf,
    "parent" | "isDeferred" | "loadIfDeferred" | "getRoot" | "getContainer"
  >,
>(
  workspace: Pick<AtlasSidebarWorkspace<AtlasSidebarLeaf>, "leftSplit" | "rightSplit"> & {
    revealLeaf(leaf: TLeaf): Promise<void>;
    setActiveLeaf(leaf: TLeaf, params?: { focus?: boolean }): void;
  },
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
