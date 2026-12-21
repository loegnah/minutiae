import { ATLAS_VIEW_TYPE } from "@minutiae/shared/atlasApi";

export const MARKDOWN_VIEW_TYPE = "markdown";
export const OUTLINE_VIEW_TYPE = "outline";

const OUTLINE_SYNC_VIEW_TYPES: ReadonlySet<string> = new Set([MARKDOWN_VIEW_TYPE, ATLAS_VIEW_TYPE]);

export interface SidebarSyncContainerEl {
  ownerDocument?: { activeElement: Element | null } | null;
  contains?: (node: Element | null) => boolean;
  isShown?: () => boolean;
}

export interface SidebarSyncView {
  getViewType(): string;
  containerEl?: SidebarSyncContainerEl;
}

export interface SidebarSyncLeaf {
  view: SidebarSyncView;
  parent: object | null;
  isDeferred?: boolean;
  getRoot(): unknown;
  setViewState(viewState: { type: string; active?: boolean }): Promise<void>;
  detach(): void;
}

export interface SidebarSyncSplit {
  collapsed: boolean;
}

export interface SidebarSyncWorkspace<TLeaf extends SidebarSyncLeaf = SidebarSyncLeaf> {
  leftSplit: SidebarSyncSplit;
  rightSplit: SidebarSyncSplit;
  getLeavesOfType(viewType: string): TLeaf[];
  getRightLeaf(split: boolean): TLeaf | null;
  revealLeaf(leaf: TLeaf): Promise<void>;
  setActiveLeaf(leaf: TLeaf, params?: { focus?: boolean }): void;
}

export type SidebarSyncAction<TLeaf extends SidebarSyncLeaf = SidebarSyncLeaf> =
  | { kind: "reveal-tracker-sidebar" }
  | { kind: "reveal-outline"; trackerSidebarLeaf: TLeaf }
  | { kind: "noop" };

interface TabGroupLike {
  children?: unknown[];
  currentTab?: number;
}

function isElementInside(
  container: SidebarSyncContainerEl | undefined,
  node: Element | null,
): boolean {
  if (!container || !node || typeof container.contains !== "function") return false;
  return container.contains(node);
}

export function isLeafShownInRightSidebar(
  leaf: SidebarSyncLeaf,
  rightSplit: SidebarSyncSplit | null | undefined,
): boolean {
  if (!rightSplit || rightSplit.collapsed) return false;
  if (leaf.getRoot() !== rightSplit) return false;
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

export function resolveSidebarSyncAction<TLeaf extends SidebarSyncLeaf>(
  workspace: SidebarSyncWorkspace<TLeaf>,
  activeLeaf: TLeaf | null | undefined,
  trackerViewType: string,
  trackerSidebarViewType: string,
): SidebarSyncAction<TLeaf> {
  if (!activeLeaf) return { kind: "noop" };

  const viewType = activeLeaf.view.getViewType();
  if (viewType === trackerViewType) {
    return { kind: "reveal-tracker-sidebar" };
  }

  if (!OUTLINE_SYNC_VIEW_TYPES.has(viewType)) {
    return { kind: "noop" };
  }

  const root = activeLeaf.getRoot();
  if (root === workspace.rightSplit || root === workspace.leftSplit) {
    return { kind: "noop" };
  }

  const shownTrackerSidebar = workspace
    .getLeavesOfType(trackerSidebarViewType)
    .find((leaf) => isLeafShownInRightSidebar(leaf, workspace.rightSplit));
  if (!shownTrackerSidebar) {
    return { kind: "noop" };
  }

  return { kind: "reveal-outline", trackerSidebarLeaf: shownTrackerSidebar };
}

export function findRightSidebarOutlineLeaf<TLeaf extends SidebarSyncLeaf>(
  workspace: SidebarSyncWorkspace<TLeaf>,
  preferredParent?: object | null,
): TLeaf | null {
  const rightOutlineLeaves = workspace
    .getLeavesOfType(OUTLINE_VIEW_TYPE)
    .filter((leaf) => leaf.getRoot() === workspace.rightSplit);
  if (rightOutlineLeaves.length === 0) return null;
  if (preferredParent) {
    const sameGroup = rightOutlineLeaves.find((leaf) => leaf.parent === preferredParent);
    if (sameGroup) return sameGroup;
  }
  return rightOutlineLeaves[0] ?? null;
}

export async function revealOutlineInRightSidebar<TLeaf extends SidebarSyncLeaf>(
  workspace: SidebarSyncWorkspace<TLeaf>,
  noteLeaf: TLeaf,
  preferredParent?: object | null,
): Promise<boolean> {
  const doc = noteLeaf.view.containerEl?.ownerDocument;
  const hadFocusInNote = isElementInside(noteLeaf.view.containerEl, doc?.activeElement ?? null);

  let outlineLeaf = findRightSidebarOutlineLeaf(workspace, preferredParent);
  if (!outlineLeaf) {
    const created = workspace.getRightLeaf(false);
    if (!created) return false;
    await created.setViewState({ type: OUTLINE_VIEW_TYPE, active: true });
    if (created.view.getViewType() !== OUTLINE_VIEW_TYPE) {
      const createdStoleFocus = isElementInside(
        created.view.containerEl,
        doc?.activeElement ?? null,
      );
      created.detach();
      workspace.setActiveLeaf(noteLeaf, { focus: hadFocusInNote || createdStoleFocus });
      return false;
    }
    outlineLeaf = created;
  }

  await workspace.revealLeaf(outlineLeaf);
  const outlineStoleFocus = isElementInside(
    outlineLeaf.view.containerEl,
    doc?.activeElement ?? null,
  );
  workspace.setActiveLeaf(noteLeaf, { focus: hadFocusInNote || outlineStoleFocus });
  return true;
}
