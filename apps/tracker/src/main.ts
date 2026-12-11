import { loadSettings } from "@minutiae/shared";
import { Plugin, TAbstractFile, TFile, WorkspaceLeaf } from "obsidian";

import { CustomViewModal, InitiativeModal, IssueModal, ProjectModal } from "./modal";
import { type IssueStatus, type ProjectStatus, type SavedView, nextEntityId } from "./model";
import { type TrackerScope, cloneIssueFilters, cloneProjectFilters } from "./query";
import { DEFAULT_SETTINGS, TrackerSettingTab, type TrackerSettings } from "./settings";
import { resolveSidebarSyncAction, revealOutlineInRightSidebar } from "./sidebarSync";
import { TrackerStore, createObsidianVaultAdapter, isFileInRootFolder } from "./store";
import {
  TRACKER_SIDEBAR_VIEW_TYPE,
  TRACKER_VIEW_TYPE,
  TrackerSidebarView,
  TrackerView,
} from "./view";

export default class MinutiaeTrackerPlugin extends Plugin {
  settings: TrackerSettings = { ...DEFAULT_SETTINGS };
  store!: TrackerStore;
  private scope: TrackerScope = { kind: "all" };
  private readonly scopeListeners = new Set<() => void>();
  private refreshTimer: number | null = null;
  private syncingSidebar = false;

  async onload(): Promise<void> {
    await this.loadSettings();

    this.store = new TrackerStore(createObsidianVaultAdapter(this.app), {
      rootFolder: this.settings.rootFolder,
      issuePrefix: this.settings.issuePrefix,
    });

    this.registerView(TRACKER_VIEW_TYPE, (leaf) => new TrackerView(leaf, this));
    this.registerView(TRACKER_SIDEBAR_VIEW_TYPE, (leaf) => new TrackerSidebarView(leaf, this));
    this.addSettingTab(new TrackerSettingTab(this.app, this));

    this.addRibbonIcon("list-todo", "Open Minutiae Tracker", () => {
      void this.activateView();
    });

    this.addCommand({
      id: "open-tracker",
      name: "Open Minutiae Tracker",
      callback: () => void this.activateView(),
    });

    this.addCommand({
      id: "open-tracker-sidebar",
      name: "Open Minutiae Tracker sidebar",
      callback: () => void this.ensureSidebarRevealed(),
    });

    this.addCommand({
      id: "create-view",
      name: "Create tracker view",
      callback: () => {
        this.openCustomViewModal();
      },
    });

    this.addCommand({
      id: "create-issue",
      name: "Create tracker issue",
      callback: () => {
        new IssueModal(this.app, this.store, {
          labelColors: this.settings.labelColors,
        }).open();
      },
    });

    this.addCommand({
      id: "create-project",
      name: "Create tracker project",
      callback: () => {
        new ProjectModal(this.app, this.store).open();
      },
    });

    this.addCommand({
      id: "create-initiative",
      name: "Create tracker initiative",
      callback: () => {
        new InitiativeModal(this.app, this.store).open();
      },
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
    return this.scope;
  }

  setScope(scope: TrackerScope): void {
    this.scope = scope;
    for (const listener of this.scopeListeners) {
      listener();
    }
  }

  subscribeScope(listener: () => void): () => void {
    this.scopeListeners.add(listener);
    return () => {
      this.scopeListeners.delete(listener);
    };
  }

  getViews(): readonly SavedView[] {
    return this.settings.views;
  }

  getHiddenIssueStatuses(): readonly IssueStatus[] {
    return this.settings.hiddenIssueStatuses;
  }

  getHiddenProjectStatuses(): readonly ProjectStatus[] {
    return this.settings.hiddenProjectStatuses;
  }

  async setHiddenIssueStatuses(statuses: IssueStatus[]): Promise<void> {
    this.settings.hiddenIssueStatuses = [...statuses];
    await this.saveSettings();
    this.refreshOpenViews();
  }

  async setHiddenProjectStatuses(statuses: ProjectStatus[]): Promise<void> {
    this.settings.hiddenProjectStatuses = [...statuses];
    await this.saveSettings();
    this.refreshOpenViews();
  }

  async saveCustomView(viewInput: Omit<SavedView, "id">, existingId?: string): Promise<SavedView> {
    if (existingId) {
      const updated: SavedView = { ...viewInput, id: existingId };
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
    const created: SavedView = { ...viewInput, id };
    this.settings.views = [...this.settings.views, created];
    await this.saveSettings();
    this.refreshOpenViews();
    await this.selectScopeFromSidebar({ kind: "view", viewId: created.id });
    return created;
  }

  async updateCustomViewInPlace(updated: SavedView): Promise<void> {
    this.settings.views = this.settings.views.map((view) =>
      view.id === updated.id ? updated : view,
    );
    await this.saveSettings();
    for (const leaf of this.app.workspace.getLeavesOfType(TRACKER_SIDEBAR_VIEW_TYPE)) {
      if (leaf.view instanceof TrackerSidebarView) {
        leaf.view.refresh();
      }
    }
  }

  async duplicateCustomView(viewId: string): Promise<SavedView | null> {
    const source = this.settings.views.find((view) => view.id === viewId);
    if (!source) return null;
    return this.saveCustomView({
      name: `${source.name} (copy)`,
      target: source.target,
      viewMode: source.viewMode,
      sortField: source.sortField,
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
    if (this.scope.kind === "view" && this.scope.viewId === viewId) {
      this.scope = { kind: "all" };
    }
    await this.saveSettings();
    for (const listener of this.scopeListeners) {
      listener();
    }
    this.refreshOpenViews();
    return true;
  }

  openCustomViewModal(options?: {
    existing?: SavedView | null;
    draft?: Partial<Omit<SavedView, "id">>;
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

  async selectScopeFromSidebar(scope: TrackerScope): Promise<void> {
    this.setScope(scope);
    const existing = this.app.workspace.getLeavesOfType(TRACKER_VIEW_TYPE);
    const leaf = existing[0] ?? this.app.workspace.getLeaf("tab");
    if (existing.length === 0) {
      await leaf.setViewState({ type: TRACKER_VIEW_TYPE, active: true });
    }
    void this.app.workspace.revealLeaf(leaf);
  }

  async loadSettings(): Promise<void> {
    const loaded = await loadSettings(this, DEFAULT_SETTINGS);
    this.settings = {
      ...DEFAULT_SETTINGS,
      ...loaded,
      labelColors:
        loaded.labelColors && typeof loaded.labelColors === "object"
          ? { ...loaded.labelColors }
          : {},
      hiddenIssueStatuses: Array.isArray(loaded.hiddenIssueStatuses)
        ? [...loaded.hiddenIssueStatuses]
        : [],
      hiddenProjectStatuses: Array.isArray(loaded.hiddenProjectStatuses)
        ? [...loaded.hiddenProjectStatuses]
        : [],
      views: Array.isArray(loaded.views) ? loaded.views : [],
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
    void this.app.workspace.revealLeaf(leaf);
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
      this.syncingSidebar = true;
      try {
        await revealOutlineInRightSidebar(
          this.app.workspace,
          leaf,
          action.trackerSidebarLeaf.parent,
        );
      } finally {
        this.syncingSidebar = false;
      }
    }
  }

  async ensureSidebarRevealed(keepActiveLeaf?: WorkspaceLeaf): Promise<void> {
    if (this.syncingSidebar) return;
    this.syncingSidebar = true;
    try {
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
    } finally {
      this.syncingSidebar = false;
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
