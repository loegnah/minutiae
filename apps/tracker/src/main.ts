import { loadSettings } from "@minutiae/shared";
import { Plugin, TAbstractFile, TFile } from "obsidian";

import { InitiativeModal, IssueModal, ProjectModal } from "./modal";
import { DEFAULT_SETTINGS, TrackerSettingTab, type TrackerSettings } from "./settings";
import { TrackerStore, createObsidianVaultAdapter, isFileInRootFolder } from "./store";
import { TRACKER_VIEW_TYPE, TrackerView } from "./view";

export default class MinutiaeTrackerPlugin extends Plugin {
  settings: TrackerSettings = DEFAULT_SETTINGS;
  store!: TrackerStore;
  private refreshTimer: number | null = null;

  async onload(): Promise<void> {
    await this.loadSettings();

    this.store = new TrackerStore(createObsidianVaultAdapter(this.app), {
      rootFolder: this.settings.rootFolder,
      issuePrefix: this.settings.issuePrefix,
    });

    this.registerView(TRACKER_VIEW_TYPE, (leaf) => new TrackerView(leaf, this));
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

    this.app.workspace.onLayoutReady(() => {
      this.store.refresh();
    });
  }

  onunload(): void {
    if (this.refreshTimer !== null) {
      window.clearTimeout(this.refreshTimer);
      this.refreshTimer = null;
    }
  }

  async loadSettings(): Promise<void> {
    this.settings = await loadSettings(this, DEFAULT_SETTINGS);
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
    for (const leaf of this.app.workspace.getLeavesOfType(TRACKER_VIEW_TYPE)) {
      if (leaf.view instanceof TrackerView) {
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
    this.app.workspace.revealLeaf(leaf);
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
