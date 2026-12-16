import { type App, ItemView, type View, type WorkspaceLeaf } from "obsidian";

import type { FileExplorerView } from "./splitExplorer";

export const EXPLORER_VIEW_TYPE = "minutiae-explorer";
const EXPLORER_VIEW_NAME = "Minutiae Explorer";
const EXPLORER_VIEW_ICON = "folder-tree";
const CORE_EXPLORER_VIEW_TYPE = "file-explorer";

type ViewRegistry = {
  getViewCreatorByType?: (type: string) => ((leaf: WorkspaceLeaf) => View) | undefined;
};

/** A second instance of the core Files view under our own type; null while that core plugin is off. */
export function createCoreExplorerView(leaf: WorkspaceLeaf, app: App): FileExplorerView | null {
  const { viewRegistry } = app as App & { viewRegistry?: ViewRegistry };
  const createView = viewRegistry?.getViewCreatorByType?.(CORE_EXPLORER_VIEW_TYPE);
  if (!createView) return null;

  const view = createView(leaf) as FileExplorerView;
  view.getViewType = () => EXPLORER_VIEW_TYPE;
  view.getDisplayText = () => EXPLORER_VIEW_NAME;
  view.icon = EXPLORER_VIEW_ICON;
  view.containerEl.setAttribute("data-type", EXPLORER_VIEW_TYPE);
  // The tree saves its folds under this id; sharing it would change the folds of the core explorer.
  if (view.tree) view.tree.id = EXPLORER_VIEW_TYPE;
  return view;
}

export class CoreExplorerMissingView extends ItemView {
  icon = EXPLORER_VIEW_ICON;

  getViewType(): string {
    return EXPLORER_VIEW_TYPE;
  }

  getDisplayText(): string {
    return EXPLORER_VIEW_NAME;
  }

  async onOpen(): Promise<void> {
    this.contentEl.createDiv({
      cls: "pane-empty",
      text: "Turn on the core plugin Files, then reopen this tab.",
    });
  }
}
