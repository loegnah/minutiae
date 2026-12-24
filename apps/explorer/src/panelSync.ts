export const EXPLORER_VIEW_TYPE = "minutiae-explorer";

export interface PanelContainerEl {
  ownerDocument?: { activeElement: Element | null } | null;
  contains?: (node: Element | null) => boolean;
  isShown?: () => boolean;
}

export interface PanelLeaf {
  view: { getViewType(): string; containerEl?: PanelContainerEl };
  parent: object | null;
  isDeferred?: boolean;
  getRoot(): unknown;
  setViewState(viewState: { type: string; active?: boolean }): Promise<void>;
}

export interface SidebarSplit {
  collapsed: boolean;
}

export interface PanelWorkspace<TLeaf extends PanelLeaf> {
  readonly layoutReady: boolean;
  readonly leftSplit: SidebarSplit;
  readonly rightSplit: SidebarSplit;
  getMostRecentLeaf(): TLeaf | null;
  getLeftLeaves(): TLeaf[];
  getLeftLeaf(split: boolean): TLeaf | null;
  revealLeaf(leaf: TLeaf): Promise<void>;
  setActiveLeaf(leaf: TLeaf, params?: { focus?: boolean }): void;
}

export type PanelSyncAction<TLeaf> =
  | { kind: "show-panel"; panelId: string }
  | { kind: "show-files"; leaf: TLeaf }
  /** Another tab covers the Explorer, so only its hidden content goes back to the files. */
  | { kind: "clear-panel" }
  | { kind: "noop" };

interface TabGroupLike {
  children?: unknown[];
  currentTab?: number;
}

function isElementInside(container: PanelContainerEl | undefined, node: Element | null): boolean {
  if (!container || !node || typeof container.contains !== "function") return false;
  return container.contains(node);
}

export function isInSidebar<TLeaf extends PanelLeaf>(
  workspace: Pick<PanelWorkspace<TLeaf>, "leftSplit" | "rightSplit">,
  leaf: TLeaf,
): boolean {
  const root = leaf.getRoot();
  return root === workspace.leftSplit || root === workspace.rightSplit;
}

export function isLeafShownInLeftSidebar(leaf: PanelLeaf, leftSplit: SidebarSplit): boolean {
  if (leftSplit.collapsed) return false;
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

export function findShownLeftLeaf<TLeaf extends PanelLeaf>(
  workspace: Pick<PanelWorkspace<TLeaf>, "leftSplit" | "getLeftLeaves">,
  preferredParent: object | null,
): TLeaf | null {
  const shown = workspace
    .getLeftLeaves()
    .filter((leaf) => isLeafShownInLeftSidebar(leaf, workspace.leftSplit));
  return shown.find((leaf) => leaf.parent === preferredParent) ?? shown[0] ?? null;
}

export function resolvePanelSync<TLeaf extends PanelLeaf>(options: {
  workspace: Pick<PanelWorkspace<TLeaf>, "leftSplit" | "rightSplit" | "getLeftLeaves">;
  explorerLeaf: TLeaf | null;
  activePanelId: string | null;
  mainLeaf: TLeaf | null;
  claimant: { id: string; expandsSidebar: boolean } | null;
  rememberedLeaf: TLeaf | null;
}): PanelSyncAction<TLeaf> {
  const { workspace, explorerLeaf, activePanelId, mainLeaf, claimant, rememberedLeaf } = options;
  if (!mainLeaf || isInSidebar(workspace, mainLeaf)) return { kind: "noop" };
  if (workspace.leftSplit.collapsed && !claimant?.expandsSidebar) return { kind: "noop" };

  const isExplorerShown =
    explorerLeaf !== null && isLeafShownInLeftSidebar(explorerLeaf, workspace.leftSplit);
  if (claimant) {
    return isExplorerShown && activePanelId === claimant.id
      ? { kind: "noop" }
      : { kind: "show-panel", panelId: claimant.id };
  }

  if (activePanelId === null) return { kind: "noop" };
  if (!isExplorerShown) return { kind: "clear-panel" };
  const canRestore =
    rememberedLeaf !== null &&
    rememberedLeaf.parent === explorerLeaf.parent &&
    workspace.getLeftLeaves().includes(rememberedLeaf);
  return { kind: "show-files", leaf: canRestore ? rememberedLeaf : explorerLeaf };
}

export async function revealSidebarLeaf<TLeaf extends PanelLeaf>(
  workspace: Pick<PanelWorkspace<TLeaf>, "revealLeaf" | "setActiveLeaf">,
  targetLeaf: TLeaf,
  mainLeaf: TLeaf,
  shouldRestoreMain: () => boolean = () => true,
): Promise<void> {
  const doc = mainLeaf.view.containerEl?.ownerDocument;
  const hadFocusInMain = isElementInside(mainLeaf.view.containerEl, doc?.activeElement ?? null);

  await workspace.revealLeaf(targetLeaf);

  if (!shouldRestoreMain()) return;
  const sidebarStoleFocus = isElementInside(
    targetLeaf.view.containerEl,
    doc?.activeElement ?? null,
  );
  workspace.setActiveLeaf(mainLeaf, { focus: hadFocusInMain || sidebarStoleFocus });
}
