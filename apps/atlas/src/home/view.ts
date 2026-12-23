import { ATLAS_VIEW_TYPE } from "@minutiae/shared/atlasApi";
import type { TabBar } from "@minutiae/shared/tabBar";
import { ItemView, Platform, Scope } from "obsidian";
import type { WorkspaceLeaf } from "obsidian";

import { ATLAS_LEAF_ICON, ATLAS_LEAF_TITLE } from "../leafHeader";
import type { ObjectGraph } from "../objectGraph";
import type { ObjectIndex } from "../objectIndex";
import type { PageActions } from "../page/context";
import type { NoteLines } from "../page/noteLines";
import { handleTabKeys } from "../tabKeys";
import { type AtlasScope, type AtlasTabs, currentScreen } from "../tabs";
import { createAtlasTabBar } from "../tabStrip";
import { AtlasScreens, type ScreenSnapshot } from "./atlasScreens";

export { ATLAS_VIEW_TYPE };
export const OPEN_ATLAS_COMMAND = "open-atlas";

/** Events come in bursts (a vault scan, a rename); one draw handles them all. */
const REDRAW_DELAY_MS = 150;

export interface AtlasViewDeps {
  objects: ObjectIndex;
  graph: ObjectGraph;
  noteLines: NoteLines;
  actions: PageActions;
  /** Shared by every Atlas view, and saved with the plugin's data. */
  tabs: AtlasTabs;
  /** Lets a view that comes back after a note continue where the last one stopped. */
  resume: { snapshot: ScreenSnapshot | null };
}

/** The Atlas view: a tab bar over the screen of the active tab, home or the index of a type. */
export class AtlasHomeView extends ItemView {
  private screens: AtlasScreens | null = null;
  private tabBar: TabBar<AtlasScope> | null = null;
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
    return ATLAS_LEAF_TITLE;
  }

  getIcon(): string {
    return ATLAS_LEAF_ICON;
  }

  async onOpen(): Promise<void> {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.tabIndex = -1;
    contentEl.addClasses(["minutiae-atlas-page", "minutiae-atlas-home-view"]);
    const { objects, graph, noteLines, actions, tabs, resume } = this.deps;
    const { vault } = this.app;
    this.tabBar = createAtlasTabBar(
      contentEl.createDiv({ cls: "atlas-tabbar-host" }),
      tabs,
      objects,
    );
    this.tabBar.mount();

    const screens = new AtlasScreens(contentEl.createDiv({ cls: "atlas-home" }), {
      env: () => ({
        graph,
        modifiedAt: (path) => vault.getFileByPath(path)?.stat.mtime ?? 0,
        lines: (path) => noteLines.get(path),
        now: Date.now(),
      }),
      actions,
      vaultName: vault.getName(),
      go: (screen, newTab) => (newTab ? tabs.open(screen) : tabs.navigate(screen)),
    });
    this.screens = screens;
    const screen = currentScreen(tabs.getState());
    if (resume.snapshot?.screen === screen) screens.restore(resume.snapshot);
    else screens.show(screen);
    resume.snapshot = null;
    this.register(
      tabs.subscribe(() => {
        const scope = tabs.getScope();
        // The note of an object replaces this view, so its screen stays as it is until then.
        if (typeof scope === "string") screens.show(scope);
        else resume.snapshot = screens.snapshot();
      }),
    );

    // View.scope keeps the tab keys to the active Atlas leaf and yields to modals and menus.
    this.scope = new Scope(this.app.scope);
    this.scope.register(null, null, (event) => {
      const handled = handleTabKeys(event, {
        tabs,
        isMacOS: Platform.isMacOS,
        isViewPinned: () => Boolean(this.leaf.getViewState().pinned),
        leaveSearch: () => this.focusView(),
      });
      return handled ? false : undefined;
    });

    const redraw = () => this.scheduleRedraw();
    this.register(objects.subscribe(redraw));
    this.register(graph.subscribe(redraw));
    this.register(noteLines.subscribe(redraw));
  }

  async onClose(): Promise<void> {
    if (this.redrawTimer !== null) window.clearTimeout(this.redrawTimer);
    this.redrawTimer = null;
    this.scope = null;
    this.tabBar?.destroy();
    this.tabBar = null;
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
