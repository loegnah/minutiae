import { ATLAS_VIEW_TYPE } from "@minutiae/shared/atlasApi";
import { LeafScopeHistory } from "@minutiae/shared/singleTab";
import type { TabBar } from "@minutiae/shared/tabBar";
import { forgetClosedTabs } from "@minutiae/shared/tabs";
import { ItemView, Platform, Scope } from "obsidian";
import type { ViewStateResult, WorkspaceLeaf } from "obsidian";

import { ATLAS_LEAF_ICON, ATLAS_LEAF_TITLE } from "../leafHeader";
import { LogScreen } from "../log/logScreen";
import type { MemoBoard } from "../memo/memoBoard";
import type { MemoDesk } from "../memo/memoDesk";
import { MemoScreen, type MemoViewState } from "../memo/memoScreen";
import type { ObjectGraph } from "../objectGraph";
import type { ObjectIndex } from "../objectIndex";
import type { PageActions } from "../page/context";
import type { NoteLines } from "../page/noteLines";
import { addSidebarButton } from "../sidebarButton";
import { handleTabKeys } from "../tabKeys";
import {
  type AtlasScope,
  type AtlasTabs,
  atlasScopes,
  currentScreen,
  describeScope,
} from "../tabs";
import { createAtlasTabBar } from "../tabStrip";
import { AtlasScreens, type ScreenSnapshot } from "./atlasScreens";
import type { OwnScreen, RenderMarkdown } from "./ownScreen";
import { type AtlasScreen, HOME_SCREEN, type OwnScreenType, isAtlasScreen } from "./types";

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
  /** By tab id; outlives the view, which a note replaces. */
  resume: Map<string, ScreenSnapshot>;
  memos: {
    desk: MemoDesk;
    board: MemoBoard;
    view: MemoViewState;
    saveView(showsBoard: boolean): void;
  };
  renderMarkdown: RenderMarkdown;
  /** Opens the note of a log, which `actions.openObject` shows on the log screen. */
  openLogDocument(path: string): void;
  composeLog(): void;
  openSidebar(): void;
}

/** The Atlas view: the screen of the active tab, home or the index of a type, under a tab bar except on a phone. */
export class AtlasHomeView extends ItemView {
  private screens: AtlasScreens | null = null;
  private tabBar: TabBar<AtlasScope> | null = null;
  private redrawTimer: number | null = null;
  private readonly phoneHistory: LeafScopeHistory<AtlasScope, AtlasScreen> | null;

  constructor(
    leaf: WorkspaceLeaf,
    private readonly deps: AtlasViewDeps,
  ) {
    super(leaf);
    this.navigation = Platform.isPhone;
    this.phoneHistory = Platform.isPhone ? this.createPhoneHistory() : null;
  }

  private createPhoneHistory(): LeafScopeHistory<AtlasScope, AtlasScreen> {
    const { tabs } = this.deps;
    return new LeafScopeHistory<AtlasScope, AtlasScreen>({
      scopes: atlasScopes,
      tabs,
      initial: currentScreen(tabs.getState()),
      isShown: isAtlasScreen,
      setLeafState: (state) => void this.leaf.setViewState({ type: ATLAS_VIEW_TYPE, state }),
    });
  }

  getState(): Record<string, unknown> {
    return { ...super.getState(), ...this.phoneHistory?.getState() };
  }

  async setState(state: unknown, result: ViewStateResult): Promise<void> {
    if (this.phoneHistory?.restore(state)) result.history = true;
    await super.setState(state, result);
  }

  getViewType(): string {
    return ATLAS_VIEW_TYPE;
  }

  getDisplayText(): string {
    return this.phoneHistory ? this.screenTitle(this.phoneHistory.current()) : ATLAS_LEAF_TITLE;
  }

  private screenTitle(screen: AtlasScreen): string {
    if (screen === HOME_SCREEN) return ATLAS_LEAF_TITLE;
    return describeScope(screen, this.deps.objects).title;
  }

  private mountPhoneHeader(history: LeafScopeHistory<AtlasScope, AtlasScreen>): void {
    const { tabs, openSidebar } = this.deps;
    this.register(history.followTabs());
    addSidebarButton(this, openSidebar);
    this.refreshPhoneTitle();
    this.register(tabs.subscribe(() => this.refreshPhoneTitle()));
  }

  private refreshPhoneTitle(): void {
    // Obsidian writes the title of an ItemView only once, when it loads.
    this.containerEl
      .querySelector(".view-header-title")
      ?.setText(this.screenTitle(currentScreen(this.deps.tabs.getState())));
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
    if (this.phoneHistory) {
      this.mountPhoneHeader(this.phoneHistory);
    } else {
      this.tabBar = createAtlasTabBar(
        contentEl.createDiv({ cls: "atlas-tabbar-host" }),
        tabs,
        objects,
      );
      this.tabBar.mount();
    }

    const screens = new AtlasScreens(contentEl.createDiv({ cls: "atlas-home" }), {
      env: () => ({
        graph,
        modifiedAt: (path) => vault.getFileByPath(path)?.stat.mtime ?? 0,
        lines: (path) => noteLines.get(path),
        now: Date.now(),
      }),
      actions,
      vaultName: vault.getName(),
      go: (screen, newTab) => this.go(screen, newTab),
      buildOwnScreen: (type, scroller) => this.buildOwnScreen(type, scroller),
    });
    this.screens = screens;
    const screen = currentScreen(tabs.getState());
    const { activeTabId } = tabs.getState();
    const saved = resume.get(activeTabId);
    if (saved?.screen === screen) screens.restore(saved);
    else screens.show(screen);
    /** The tab whose screen is drawn; null while a note is what the active tab shows. */
    let shownTabId = typeof tabs.getScope() === "string" ? activeTabId : null;
    this.register(
      tabs.subscribe(() => {
        const scope = tabs.getScope();
        const tabId = tabs.getState().activeTabId;
        if (shownTabId !== null) resume.set(shownTabId, screens.snapshot());
        forgetClosedTabs(resume, tabs.getState());
        // The note of an object replaces this view, so its screen stays as it is until then.
        if (typeof scope !== "string") shownTabId = null;
        else if (tabId === shownTabId) screens.show(scope);
        else {
          const kept = resume.get(tabId);
          screens.restore(
            kept?.screen === scope ? kept : { screen: scope, query: "", chips: [], scrollTop: 0 },
          );
          shownTabId = tabId;
        }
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

  private go(screen: AtlasScreen, newTab: boolean): void {
    const { tabs } = this.deps;
    if (newTab) tabs.open(screen);
    else tabs.navigate(screen);
  }

  private buildOwnScreen(type: OwnScreenType, scroller: HTMLElement): OwnScreen {
    const { actions, composeLog, memos, openLogDocument, renderMarkdown } = this.deps;
    const onHome = (newTab: boolean) => this.go(HOME_SCREEN, newTab);
    if (type === "log") {
      return new LogScreen(scroller, {
        onHome,
        openDocument: openLogDocument,
        compose: composeLog,
        openLink: actions.openLink,
        renderMarkdown,
      });
    }
    return new MemoScreen(scroller, {
      board: memos.board,
      view: memos.view,
      saveView: memos.saveView,
      actions,
      renderMarkdown,
      compose: (at) => memos.desk.compose(at),
      onHome,
      enterStage: (stage) => memos.desk.enterStage(stage),
      leaveStage: (stage) => memos.desk.leaveStage(stage),
    });
  }

  async onClose(): Promise<void> {
    if (this.redrawTimer !== null) window.clearTimeout(this.redrawTimer);
    this.redrawTimer = null;
    this.scope = null;
    this.tabBar?.destroy();
    this.tabBar = null;
    this.screens?.destroy();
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
