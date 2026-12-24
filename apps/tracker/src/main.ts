import { connectExplorerPanel } from "@minutiae/shared/explorerApi";
import { OBJECT_ROOT_FOLDER } from "@minutiae/shared/objectFolders";
import { nextObjectId } from "@minutiae/shared/objectIds";
import { SingleTabController } from "@minutiae/shared/singleTab";
import { type TabsController, createLocalTabs } from "@minutiae/shared/tabs";
import type { TrackerApi } from "@minutiae/shared/trackerApi";
import { Platform, Plugin, TAbstractFile, TFile } from "obsidian";

import { createTrackerApi } from "./api";
import {
  type BoardViewSource,
  isDefaultBoardView,
  parseBoardViewState,
  replaceBoardView,
} from "./boardView";
import { pickPreferredTrackerLeaf, revealAndFocusLeaf } from "./leafFocus";
import {
  TeamModal,
  CustomViewModal,
  InitiativeModal,
  IssueModal,
  ProjectModal,
  ShortcutHelpModal,
} from "./modal";
import type { BoardView } from "./model";
import { type TrackerScope, cloneIssueFilters, cloneProjectFilters } from "./query";
import { DEFAULT_SETTINGS, TrackerSettingTab, type TrackerSettings } from "./settings";
import { type GlobalCommandId, TRACKER_GLOBAL_COMMANDS } from "./shortcuts";
import type { TrackerSidebar } from "./sidebar";
import {
  TrackerStore,
  createObsidianVaultAdapter,
  isFileInFolder,
  whenMetadataCacheSettled,
} from "./store";
import { isScopeAvailable, trackerScopes } from "./tabs";
import { TRACKER_VIEW_TYPE, TrackerView, createTrackerSidebar } from "./view";

const REPLACED_SIDEBAR_VIEW_TYPE = "minutiae-tracker-sidebar-view";
const TABS_STORAGE_KEY = "minutiae-tracker-tabs";
const DEFAULT_VIEWS_STORAGE_KEY = "minutiae-tracker-default-views";

export default class MinutiaeTrackerPlugin extends Plugin {
  settings: TrackerSettings = { ...DEFAULT_SETTINGS };
  store!: TrackerStore;
  /** Read by other plugins through `app.plugins.getPlugin(TRACKER_PLUGIN_ID)`. */
  api!: TrackerApi;
  tabs!: TabsController<TrackerScope>;
  private refreshTimer: number | null = null;
  private vaultRead = false;
  sidebarPanel!: ReturnType<typeof connectExplorerPanel>;
  private readonly sidebars = new Set<TrackerSidebar>();
  private activation: Promise<void> = Promise.resolve();

  async onload(): Promise<void> {
    await this.loadSettings();

    this.store = new TrackerStore(createObsidianVaultAdapter(this.app));
    this.api = createTrackerApi(this.store);

    this.registerView(TRACKER_VIEW_TYPE, (leaf) => new TrackerView(leaf, this));
    this.sidebarPanel = connectExplorerPanel(
      this,
      {
        id: "tracker",
        label: "Tracker",
        icon: "list-todo",
        expandsSidebar: !Platform.isMobile,
        claims: (leaf) => leaf.view.getViewType() === TRACKER_VIEW_TYPE,
        mount: (container) => this.mountSidebar(container),
      },
      REPLACED_SIDEBAR_VIEW_TYPE,
    );
    this.addSettingTab(new TrackerSettingTab(this.app, this));

    this.addRibbonIcon("list-todo", "Open Minutiae Tracker", () => {
      void this.activateView();
    });

    const commandHandlers: Record<GlobalCommandId, () => void> = {
      "open-tracker": () => void this.activateView(),
      "open-tracker-sidebar": () => void this.sidebarPanel.open(),
      "create-view": () => this.openCustomViewModal(),
      "create-issue": () => {
        const scope = this.getScope();
        const defaultProjectId =
          this.isTrackerViewActive() && scope.kind === "project" ? scope.projectId : null;
        new IssueModal(this.app, this.store, {
          defaultProjectId,
          labelColors: this.settings.labelColors,
        }).open();
      },
      "create-project": () => {
        const scope = this.getScope();
        const defaultInitiativeId =
          this.isTrackerViewActive() && scope.kind === "initiative" ? scope.initiativeId : null;
        new ProjectModal(this.app, this.store, { defaultInitiativeId }).open();
      },
      "create-initiative": () => {
        const scope = this.getScope();
        const defaultTeamId =
          this.isTrackerViewActive() && scope.kind === "team" ? scope.teamId : null;
        new InitiativeModal(this.app, this.store, null, defaultTeamId).open();
      },
      "create-team": () => {
        new TeamModal(this.app, this.store).open();
      },
      "open-all-issues": () => void this.openScope({ kind: "all" }),
      "open-projects": () => void this.openScope({ kind: "projects" }),
      "open-initiatives": () => void this.openScope({ kind: "initiatives" }),
    };

    for (const spec of TRACKER_GLOBAL_COMMANDS) {
      this.addCommand({
        id: spec.id,
        name: spec.name,
        callback: commandHandlers[spec.id],
      });
    }

    const onVaultChange = (file: TAbstractFile, oldPath?: string) => {
      if (file instanceof TFile && file.extension !== "md") return;
      const relevant =
        isFileInFolder(file.path, OBJECT_ROOT_FOLDER) ||
        (oldPath !== undefined && isFileInFolder(oldPath, OBJECT_ROOT_FOLDER));
      if (!relevant) return;
      this.scheduleRefresh();
    };

    this.registerEvent(this.app.metadataCache.on("changed", (file) => onVaultChange(file)));
    this.registerEvent(this.app.vault.on("delete", (file) => onVaultChange(file)));
    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => onVaultChange(file, oldPath)),
    );

    this.app.workspace.onLayoutReady(() => {
      this.store.refresh();
      whenMetadataCacheSettled(this.app.metadataCache, () => {
        const snapshot = this.store.refresh();
        this.vaultRead = true;
        this.tabs.keepScopes((scope) => isScopeAvailable(scope, snapshot, this.settings.views));
      });
    });
  }

  onunload(): void {
    if (this.refreshTimer !== null) {
      window.clearTimeout(this.refreshTimer);
      this.refreshTimer = null;
    }
  }

  getScope(): TrackerScope {
    return this.tabs.getScope();
  }

  /** Until the vault is read, a scope restored with the workspace gets the benefit of the doubt. */
  canShowScope(scope: TrackerScope): boolean {
    return (
      !this.vaultRead || isScopeAvailable(scope, this.store.getSnapshot(), this.settings.views)
    );
  }

  setScope(scope: TrackerScope): void {
    this.tabs.navigate(scope);
  }

  subscribeScope(listener: () => void): () => void {
    return this.tabs.subscribe(listener);
  }

  getViews(): readonly BoardView[] {
    return this.settings.views;
  }

  readonly viewSource: BoardViewSource = {
    getDefaultViews: () => this.settings.defaultViews,
    getSavedViews: () => this.settings.views,
    saveView: (view) => void this.saveViewInPlace(view),
  };

  async saveCustomView(viewInput: Omit<BoardView, "id">, existingId?: string): Promise<BoardView> {
    if (existingId) {
      const updated: BoardView = { ...viewInput, id: existingId };
      this.settings.views = this.settings.views.map((view) =>
        view.id === existingId ? updated : view,
      );
      await this.saveSettings();
      this.refreshOpenViews();
      return updated;
    }

    const id = nextObjectId(
      "VIEW",
      this.settings.views.map((view) => view.id),
    );
    const created: BoardView = { ...viewInput, id };
    this.settings.views = [...this.settings.views, created];
    await this.saveSettings();
    this.refreshOpenViews();
    await this.selectScopeFromSidebar({ kind: "view", viewId: created.id });
    return created;
  }

  /** The calling workspace re-renders itself; only the sidebar counts need a refresh. */
  async saveViewInPlace(updated: BoardView): Promise<void> {
    Object.assign(this.settings, replaceBoardView(this.settings, updated));
    if (isDefaultBoardView(updated)) this.saveDefaultViews();
    else await this.saveSettings();
    this.refreshSidebars();
  }

  async duplicateCustomView(viewId: string): Promise<BoardView | null> {
    const source = this.settings.views.find((view) => view.id === viewId);
    if (!source) return null;
    return this.saveCustomView({
      ...source,
      name: `${source.name} (copy)`,
      hiddenStatuses: [...source.hiddenStatuses],
      issueFilters: source.issueFilters ? cloneIssueFilters(source.issueFilters) : undefined,
      projectFilters: source.projectFilters
        ? cloneProjectFilters(source.projectFilters)
        : undefined,
    });
  }

  async deleteCustomView(viewId: string): Promise<boolean> {
    const exists = this.settings.views.some((view) => view.id === viewId);
    if (!exists) return false;
    this.settings.views = this.settings.views.filter((view) => view.id !== viewId);
    this.tabs.keepScopes((scope) => !(scope.kind === "view" && scope.viewId === viewId));
    await this.saveSettings();
    this.refreshOpenViews();
    return true;
  }

  openCustomViewModal(options?: {
    existing?: BoardView | null;
    draft?: Partial<Omit<BoardView, "id">>;
  }): void {
    new CustomViewModal(this.app, this.store, {
      existing: options?.existing ?? null,
      draft: options?.draft,
      onSave: async (viewInput, existingId) => {
        await this.saveCustomView(viewInput, existingId);
      },
      onDelete: async (viewId) => {
        await this.deleteCustomView(viewId);
      },
    }).open();
  }

  openShortcutHelpModal(): void {
    new ShortcutHelpModal(this.app).open();
  }

  async openScope(scope: TrackerScope): Promise<void> {
    this.setScope(scope);
    await this.activateView();
  }

  private isTrackerViewActive(): boolean {
    return this.app.workspace.getActiveViewOfType(TrackerView) !== null;
  }

  async selectScopeFromSidebar(scope: TrackerScope): Promise<void> {
    this.setScope(scope);
    await this.activateView();
  }

  async openScopeInNewTab(scope: TrackerScope): Promise<void> {
    this.tabs.open(scope);
    await this.activateView();
  }

  async loadSettings(): Promise<void> {
    const raw = ((await this.loadData()) ?? {}) as Record<string, unknown>;
    this.settings = {
      labelColors:
        raw.labelColors && typeof raw.labelColors === "object"
          ? { ...(raw.labelColors as Record<string, string>) }
          : {},
      ...parseBoardViewState({
        ...raw,
        defaultViews: this.app.loadLocalStorage(DEFAULT_VIEWS_STORAGE_KEY) ?? raw.defaultViews,
      }),
    };
    this.saveDefaultViews();
    this.tabs = Platform.isPhone
      ? new SingleTabController(trackerScopes)
      : createLocalTabs(this.app, TABS_STORAGE_KEY, trackerScopes, raw.tabs);
    if ("tabs" in raw || "defaultViews" in raw) await this.saveSettings();
  }

  /** Layout and filters of the built-in boards change all the time, so they stay out of the synced data.json. */
  private saveDefaultViews(): void {
    this.app.saveLocalStorage(DEFAULT_VIEWS_STORAGE_KEY, this.settings.defaultViews);
  }

  async saveSettings(): Promise<void> {
    const { labelColors, views } = this.settings;
    await this.saveData({ labelColors, views });
  }

  async applySettings(): Promise<void> {
    await this.saveSettings();
    this.refreshOpenViews();
  }

  refreshOpenViews(): void {
    for (const leaf of this.app.workspace.getLeavesOfType(TRACKER_VIEW_TYPE)) {
      if (leaf.view instanceof TrackerView) {
        leaf.view.refresh();
      }
    }
    this.refreshSidebars();
  }

  private mountSidebar(container: HTMLElement): () => void {
    const sidebar = createTrackerSidebar(this, container);
    this.sidebars.add(sidebar);
    return () => {
      this.sidebars.delete(sidebar);
      sidebar.destroy();
    };
  }

  private refreshSidebars(): void {
    for (const sidebar of this.sidebars) sidebar.render();
  }

  /** One at a time, so a second call finds the tab that the first one opens. */
  activateView(): Promise<void> {
    const activation = this.activation.then(() => this.focusTrackerLeaf());
    this.activation = activation.catch(() => {});
    return activation;
  }

  private async focusTrackerLeaf(): Promise<void> {
    const { workspace } = this.app;
    const existing = workspace.getLeavesOfType(TRACKER_VIEW_TYPE);
    const leaf = pickPreferredTrackerLeaf(workspace, existing) ?? workspace.getLeaf("tab");
    if (existing.length === 0) await leaf.setViewState({ type: TRACKER_VIEW_TYPE, active: true });
    if (Platform.isPhone) workspace.leftSplit.collapse();
    await revealAndFocusLeaf(workspace, leaf);
    try {
      await this.sidebarPanel.sync();
    } catch {
      // Focusing the tracker tab must still succeed even if the sidebar cannot open.
    }
    if (leaf.view instanceof TrackerView) leaf.view.focusWorkspace();
  }

  private scheduleRefresh(): void {
    if (this.refreshTimer !== null) {
      window.clearTimeout(this.refreshTimer);
    }
    this.refreshTimer = window.setTimeout(() => {
      this.refreshTimer = null;
      this.store.refresh();
    }, 120);
  }
}
