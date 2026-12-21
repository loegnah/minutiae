import type { TrackerApi } from "@minutiae/shared/trackerApi";
import { Notice, Plugin, TAbstractFile, TFile, WorkspaceLeaf } from "obsidian";

import { createTrackerApi } from "./api";
import { type BoardViewSource, parseBoardViewState, replaceBoardView } from "./boardView";
import { describeFrontmatterMigration } from "./frontmatterMigration";
import {
  AreaModal,
  CustomViewModal,
  InitiativeModal,
  IssueModal,
  ProjectModal,
  ShortcutHelpModal,
} from "./modal";
import { type BoardView, nextEntityId } from "./model";
import { type TrackerScope, cloneIssueFilters, cloneProjectFilters } from "./query";
import { DEFAULT_SETTINGS, TrackerSettingTab, type TrackerSettings } from "./settings";
import { type GlobalCommandId, TRACKER_GLOBAL_COMMANDS } from "./shortcuts";
import { resolveSidebarSyncAction, revealOutlineInRightSidebar } from "./sidebarSync";
import {
  TrackerStore,
  createObsidianVaultAdapter,
  isFileInRootFolder,
  whenMetadataCacheSettled,
} from "./store";
import { TrackerTabsController, isScopeAvailable, parseTabsState } from "./tabs";
import {
  TRACKER_SIDEBAR_VIEW_TYPE,
  TRACKER_VIEW_TYPE,
  TrackerSidebarView,
  TrackerView,
} from "./view";

export default class MinutiaeTrackerPlugin extends Plugin {
  settings: TrackerSettings = { ...DEFAULT_SETTINGS };
  store!: TrackerStore;
  /** Read by other plugins through `app.plugins.getPlugin(TRACKER_PLUGIN_ID)`. */
  api!: TrackerApi;
  tabs!: TrackerTabsController;
  private refreshTimer: number | null = null;
  private syncingSidebar = false;
  private sidebarSyncPromise: Promise<void> | null = null;
  private sidebarSyncKind: "tracker" | "outline" | "focus" | null = null;

  async onload(): Promise<void> {
    await this.loadSettings();
    this.tabs = new TrackerTabsController(this.settings.tabs, (state) => {
      this.settings.tabs = state;
      void this.saveSettings();
    });

    this.store = new TrackerStore(createObsidianVaultAdapter(this.app), {
      rootFolder: this.settings.rootFolder,
      issuePrefix: this.settings.issuePrefix,
    });
    this.api = createTrackerApi(this.store);

    this.registerView(TRACKER_VIEW_TYPE, (leaf) => new TrackerView(leaf, this));
    this.registerView(TRACKER_SIDEBAR_VIEW_TYPE, (leaf) => new TrackerSidebarView(leaf, this));
    this.addSettingTab(new TrackerSettingTab(this.app, this));

    this.addRibbonIcon("list-todo", "Open Minutiae Tracker", () => {
      void this.activateView();
    });

    const commandHandlers: Record<GlobalCommandId, () => void> = {
      "open-tracker": () => void this.activateView(),
      "open-tracker-sidebar": () => void this.ensureSidebarRevealed(),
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
        new InitiativeModal(this.app, this.store).open();
      },
      "create-area": () => {
        new AreaModal(this.app, this.store).open();
      },
      "open-all-issues": () => void this.openScope({ kind: "all" }),
      "open-projects": () => void this.openScope({ kind: "projects" }),
      "open-initiatives": () => void this.openScope({ kind: "initiatives" }),
    };

    for (const spec of TRACKER_GLOBAL_COMMANDS) {
      this.addCommand({
        id: spec.id,
        name: spec.name,
        hotkeys: spec.hotkeys,
        callback: commandHandlers[spec.id],
      });
    }

    this.addCommand({
      id: "migrate-frontmatter-keys",
      name: "Migrate frontmatter keys to mnt_tracker_*",
      callback: () => void this.migrateFrontmatterKeys(),
    });

    const onVaultChange = (file: TAbstractFile, oldPath?: string) => {
      if (file instanceof TFile && file.extension !== "md") return;
      const relevant =
        isFileInRootFolder(file.path, this.settings.rootFolder) ||
        (oldPath !== undefined && isFileInRootFolder(oldPath, this.settings.rootFolder));
      if (!relevant) return;
      this.scheduleRefresh();
    };

    this.registerEvent(this.app.metadataCache.on("changed", (file) => onVaultChange(file)));
    this.registerEvent(this.app.vault.on("delete", (file) => onVaultChange(file)));
    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => onVaultChange(file, oldPath)),
    );

    this.registerEvent(
      this.app.workspace.on("active-leaf-change", (leaf) => {
        if (!leaf || this.syncingSidebar || !this.app.workspace.layoutReady) return;
        void this.syncSidebarForLeaf(leaf);
      }),
    );

    this.app.workspace.onLayoutReady(() => {
      this.store.refresh();
      whenMetadataCacheSettled(this.app.metadataCache, () => {
        const snapshot = this.store.refresh();
        this.tabs.keepScopes((scope) => isScopeAvailable(scope, snapshot, this.settings.views));
      });
      const activeLeaf = this.app.workspace.getMostRecentLeaf();
      if (activeLeaf) {
        void this.syncSidebarForLeaf(activeLeaf);
      }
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

  private async migrateFrontmatterKeys(): Promise<void> {
    try {
      const summary = await this.store.migrateLegacyFrontmatterKeys();
      new Notice(describeFrontmatterMigration(summary));
    } catch (error) {
      new Notice(error instanceof Error ? error.message : "Frontmatter migration failed.");
    }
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

    const id = nextEntityId(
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
    await this.saveSettings();
    for (const leaf of this.app.workspace.getLeavesOfType(TRACKER_SIDEBAR_VIEW_TYPE)) {
      if (leaf.view instanceof TrackerSidebarView) {
        leaf.view.refresh();
      }
    }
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
      rootFolder: typeof raw.rootFolder === "string" ? raw.rootFolder : DEFAULT_SETTINGS.rootFolder,
      issuePrefix:
        typeof raw.issuePrefix === "string" ? raw.issuePrefix : DEFAULT_SETTINGS.issuePrefix,
      labelColors:
        raw.labelColors && typeof raw.labelColors === "object"
          ? { ...(raw.labelColors as Record<string, string>) }
          : {},
      ...parseBoardViewState(raw),
      tabs: parseTabsState(raw.tabs),
    };
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  async applySettings(): Promise<void> {
    await this.saveSettings();
    this.store.setConfig({
      rootFolder: this.settings.rootFolder,
      issuePrefix: this.settings.issuePrefix,
    });
    this.refreshOpenViews();
  }

  refreshOpenViews(): void {
    for (const leaf of this.app.workspace.getLeavesOfType(TRACKER_VIEW_TYPE)) {
      if (leaf.view instanceof TrackerView) {
        leaf.view.refresh();
      }
    }
    for (const leaf of this.app.workspace.getLeavesOfType(TRACKER_SIDEBAR_VIEW_TYPE)) {
      if (leaf.view instanceof TrackerSidebarView) {
        leaf.view.refresh();
      }
    }
  }

  async activateView(): Promise<void> {
    const existing = this.app.workspace.getLeavesOfType(TRACKER_VIEW_TYPE);
    const leaf = existing[0] ?? this.app.workspace.getLeaf("tab");
    if (existing.length === 0) {
      await leaf.setViewState({ type: TRACKER_VIEW_TYPE, active: true });
    }
    await this.ensureSidebarRevealed(leaf);
    await this.focusTrackerLeaf(leaf);
  }

  private async focusTrackerLeaf(leaf: WorkspaceLeaf): Promise<void> {
    await this.waitForPendingSidebarSync();
    await this.runSidebarSync("focus", async () => {
      await this.app.workspace.revealLeaf(leaf);
      this.app.workspace.setActiveLeaf(leaf, { focus: true });
      if (leaf.view instanceof TrackerView) {
        leaf.view.focusWorkspace();
      }
    });
  }

  async syncSidebarForLeaf(leaf: WorkspaceLeaf): Promise<void> {
    if (this.syncingSidebar) return;
    const action = resolveSidebarSyncAction(
      this.app.workspace,
      leaf,
      TRACKER_VIEW_TYPE,
      TRACKER_SIDEBAR_VIEW_TYPE,
    );
    if (action.kind === "reveal-tracker-sidebar") {
      await this.ensureSidebarRevealed(leaf);
      return;
    }
    if (action.kind === "reveal-outline") {
      await this.runSidebarSync("outline", () =>
        revealOutlineInRightSidebar(this.app.workspace, leaf, action.trackerSidebarLeaf.parent),
      );
    }
  }

  async ensureSidebarRevealed(keepActiveLeaf?: WorkspaceLeaf): Promise<void> {
    if (this.sidebarSyncPromise) {
      const wasTrackerReveal = this.sidebarSyncKind === "tracker";
      await this.waitForPendingSidebarSync();
      if (wasTrackerReveal) return;
    }
    await this.runSidebarSync("tracker", async () => {
      const existing = this.app.workspace.getLeavesOfType(TRACKER_SIDEBAR_VIEW_TYPE);
      const sidebarLeaf = existing[0] ?? this.app.workspace.getRightLeaf(false);
      if (!sidebarLeaf) return;
      if (existing.length === 0) {
        await sidebarLeaf.setViewState({ type: TRACKER_SIDEBAR_VIEW_TYPE, active: true });
      }
      await this.app.workspace.revealLeaf(sidebarLeaf);
      if (keepActiveLeaf) {
        this.app.workspace.setActiveLeaf(keepActiveLeaf, { focus: false });
      }
    });
  }

  private async waitForPendingSidebarSync(): Promise<void> {
    while (this.sidebarSyncPromise) {
      await this.sidebarSyncPromise.catch(() => {});
    }
  }

  private async runSidebarSync(
    kind: "tracker" | "outline" | "focus",
    fn: () => Promise<unknown>,
  ): Promise<void> {
    this.syncingSidebar = true;
    this.sidebarSyncKind = kind;
    const task = (async () => {
      await fn();
    })();
    this.sidebarSyncPromise = task;
    try {
      await task;
    } finally {
      if (this.sidebarSyncPromise === task) {
        this.sidebarSyncPromise = null;
        this.sidebarSyncKind = null;
        this.syncingSidebar = false;
      }
    }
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
