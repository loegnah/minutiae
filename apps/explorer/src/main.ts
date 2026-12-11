import { loadSettings } from "@minutiae/shared";
import { Plugin } from "obsidian";

import { DEFAULT_SETTINGS, MinutiaeSettingTab, type MinutiaeSettings } from "./settings";
import { registerSplitExplorer } from "./splitExplorer";

export default class MinutiaeExplorerPlugin extends Plugin {
  settings: MinutiaeSettings = DEFAULT_SETTINGS;
  refreshSplitExplorer: () => void = () => {};
  followActiveFile: () => void = () => {};

  async onload() {
    await this.loadSettings();

    this.addSettingTab(new MinutiaeSettingTab(this.app, this));
    const splitExplorer = registerSplitExplorer(
      this,
      () => this.settings.splitExplorer,
      () => this.settings.followActiveFile,
    );
    this.refreshSplitExplorer = splitExplorer.refresh;
    this.followActiveFile = splitExplorer.followActiveFile;
  }

  async loadSettings() {
    this.settings = await loadSettings(this, DEFAULT_SETTINGS);
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }
}
