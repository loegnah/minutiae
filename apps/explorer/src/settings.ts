import { addToggleSetting } from "@minutiae/shared";
import { App, PluginSettingTab } from "obsidian";

import type MinutiaeExplorerPlugin from "./main";

export interface MinutiaeSettings {
  splitExplorer: boolean;
  followActiveFile: boolean;
}

export const DEFAULT_SETTINGS: MinutiaeSettings = {
  splitExplorer: true,
  followActiveFile: true,
};

export class MinutiaeSettingTab extends PluginSettingTab {
  plugin: MinutiaeExplorerPlugin;

  constructor(app: App, plugin: MinutiaeExplorerPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    addToggleSetting(containerEl, {
      name: "Split file explorer",
      desc: "Show folders on top and files of the selected folder (or root) on the bottom.",
      value: this.plugin.settings.splitExplorer,
      onChange: async (value) => {
        this.plugin.settings.splitExplorer = value;
        this.plugin.refreshSplitExplorer();
        this.plugin.followActiveFile();
        await this.plugin.saveSettings();
      },
    });

    addToggleSetting(containerEl, {
      name: "Follow active file",
      desc: "Reveal the active file in the file explorer whenever it changes.",
      value: this.plugin.settings.followActiveFile,
      onChange: async (value) => {
        this.plugin.settings.followActiveFile = value;
        this.plugin.followActiveFile();
        await this.plugin.saveSettings();
      },
    });
  }
}
