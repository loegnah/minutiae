import { loadSettings } from "@minutiae/shared";
import { Plugin, type View, type WorkspaceLeaf } from "obsidian";

import {
  CoreExplorerMissingView,
  EXPLORER_VIEW_TYPE,
  createCoreExplorerView,
} from "./explorerView";
import { DEFAULT_SETTINGS, MinutiaeSettingTab, type MinutiaeSettings } from "./settings";
import { type SplitExplorerHandle, attachSplitExplorer } from "./splitExplorer";

export default class MinutiaeExplorerPlugin extends Plugin {
  settings: MinutiaeSettings = DEFAULT_SETTINGS;
  private readonly openExplorers = new Set<SplitExplorerHandle>();

  async onload() {
    await this.loadSettings();

    this.addSettingTab(new MinutiaeSettingTab(this.app, this));
    this.registerView(EXPLORER_VIEW_TYPE, (leaf) => this.createExplorerView(leaf));
    this.addCommand({
      id: "open",
      name: "Open",
      callback: () =>
        void this.app.workspace.ensureSideLeaf(EXPLORER_VIEW_TYPE, "left", { active: true }),
    });
    this.app.workspace.onLayoutReady(() => void this.addTabOnFirstRun());
  }

  followActiveFile() {
    this.openExplorers.forEach((explorer) => explorer.followActiveFile());
  }

  async loadSettings() {
    this.settings = await loadSettings(this, DEFAULT_SETTINGS);
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }

  private createExplorerView(leaf: WorkspaceLeaf): View {
    const view = createCoreExplorerView(leaf, this.app);
    if (!view) return new CoreExplorerMissingView(leaf);

    const explorer = attachSplitExplorer(view, () => this.settings.followActiveFile);
    this.openExplorers.add(explorer);
    view.register(() => this.openExplorers.delete(explorer));
    return view;
  }

  // Runs once, so a tab that the user closed stays closed after a restart.
  private async addTabOnFirstRun() {
    if (this.settings.hasAddedTab) return;
    await this.app.workspace.ensureSideLeaf(EXPLORER_VIEW_TYPE, "left", { reveal: false });
    this.settings.hasAddedTab = true;
    await this.saveSettings();
  }
}
