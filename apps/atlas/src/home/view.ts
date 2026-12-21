import { ATLAS_VIEW_TYPE } from "@minutiae/shared/atlasApi";
import { ItemView } from "obsidian";
import type { App, ViewStateResult, WorkspaceLeaf } from "obsidian";

import { resolveAtlasTargetLeaf } from "../atlasNavigation";
import type { ObjectGraph } from "../objectGraph";
import type { ObjectIndex } from "../objectIndex";
import type { PageActions } from "../page/context";
import type { NoteLines } from "../page/noteLines";
import { activateAtlasLeaf } from "../sidebarSync";
import { AtlasScreens } from "./atlasScreens";
import { type AtlasScreen, HOME_SCREEN, isAtlasScreen } from "./types";

export { ATLAS_VIEW_TYPE };
export const OPEN_ATLAS_COMMAND = "open-atlas";

/** Events come in bursts (a vault scan, a rename); one draw handles them all. */
const REDRAW_DELAY_MS = 150;

export interface AtlasViewDeps {
  objects: ObjectIndex;
  graph: ObjectGraph;
  noteLines: NoteLines;
  actions: PageActions;
  /** The tab shows another screen; the explorer nav follows it. */
  onScreenChange(): void;
}

/** The Atlas tab. Its state is the screen it shows: home or the index of a type. */
export class AtlasHomeView extends ItemView {
  private screens: AtlasScreens | null = null;
  /** The screen asked for before the view is built. */
  private requested: AtlasScreen = HOME_SCREEN;
  private redrawTimer: number | null = null;

  constructor(
    leaf: WorkspaceLeaf,
    private readonly deps: AtlasViewDeps,
  ) {
    super(leaf);
  }

  getViewType(): string {
    return ATLAS_VIEW_TYPE;
  }

  getDisplayText(): string {
    return "Atlas";
  }

  getIcon(): string {
    return "map";
  }

  getState(): Record<string, unknown> {
    return { screen: this.current() };
  }

  current(): AtlasScreen {
    return this.screens?.current() ?? this.requested;
  }

  async setState(state: unknown, result: ViewStateResult): Promise<void> {
    const screen = (state as { screen?: unknown } | null)?.screen;
    if (isAtlasScreen(screen)) this.show(screen);
    await super.setState(state, result);
  }

  show(screen: AtlasScreen): void {
    this.requested = screen;
    this.screens?.show(screen);
    this.deps.onScreenChange();
  }

  async onOpen(): Promise<void> {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.tabIndex = -1;
    contentEl.addClasses(["minutiae-atlas-page", "minutiae-atlas-home-view"]);
    const { objects, graph, noteLines, actions } = this.deps;
    const { vault, workspace } = this.app;
    this.screens = new AtlasScreens(contentEl.createDiv({ cls: "atlas-home" }), {
      env: () => ({
        graph,
        modifiedAt: (path) => vault.getFileByPath(path)?.stat.mtime ?? 0,
        lines: (path) => noteLines.get(path),
        now: Date.now(),
      }),
      actions,
      vaultName: vault.getName(),
      onScreenChange: () => {
        workspace.requestSaveLayout();
        this.deps.onScreenChange();
      },
    });
    this.screens.show(this.requested);

    const redraw = () => this.scheduleRedraw();
    this.register(objects.subscribe(redraw));
    this.register(graph.subscribe(redraw));
    this.register(noteLines.subscribe(redraw));
  }

  async onClose(): Promise<void> {
    if (this.redrawTimer !== null) window.clearTimeout(this.redrawTimer);
    this.redrawTimer = null;
    this.screens = null;
  }

  focusView(): void {
    this.contentEl.focus({ preventScroll: true });
  }

  private scheduleRedraw(): void {
    if (this.redrawTimer !== null) return;
    this.redrawTimer = window.setTimeout(() => {
      this.redrawTimer = null;
      this.screens?.refresh();
    }, REDRAW_DELAY_MS);
  }
}

export interface OpenAtlasOptions {
  newTab?: boolean;
  reuseObjectLeaf?: (leaf: WorkspaceLeaf) => boolean;
}

/** Opens the Atlas tab the user saw last, reuses an unpinned object leaf when requested, or opens a new tab. */
export async function openAtlas(
  app: App,
  screen?: AtlasScreen,
  options?: OpenAtlasOptions,
): Promise<WorkspaceLeaf> {
  const { workspace } = app;
  const target = resolveAtlasTargetLeaf({
    newTab: options?.newTab ?? false,
    recent: workspace.getMostRecentLeaf(),
    existingAtlasLeaf: workspace.getLeavesOfType(ATLAS_VIEW_TYPE)[0] ?? null,
    isAtlasLeaf: (leaf) => leaf.view.getViewType() === ATLAS_VIEW_TYPE,
    isReusableObjectLeaf: options?.reuseObjectLeaf,
    isPinned: (leaf) => Boolean(leaf.getViewState().pinned),
  });
  const leaf = target ?? workspace.getLeaf("tab");
  const isAlreadyAtlas = leaf.view.getViewType() === ATLAS_VIEW_TYPE;
  if (!isAlreadyAtlas || screen) {
    await leaf.setViewState({
      type: ATLAS_VIEW_TYPE,
      active: true,
      state: screen ? { screen } : {},
    });
  }
  await activateAtlasLeaf(workspace, leaf);
  if (leaf.view instanceof AtlasHomeView) {
    leaf.view.focusView();
  }
  return leaf;
}
