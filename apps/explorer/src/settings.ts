import { addToggleSetting } from "@minutiae/shared";
import { App, PluginSettingTab } from "obsidian";

import type MinutiaeExplorerPlugin from "./main";

export interface MinutiaeSettings {
  followActiveFile: boolean;
  hasAddedTab: boolean;
}

export const DEFAULT_SETTINGS: MinutiaeSettings = {
  followActiveFile: true,
  hasAddedTab: false,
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
      name: "Follow active file",
      desc: "Reveal the active file in the Minutiae Explorer tab whenever it changes.",
      value: this.plugin.settings.followActiveFile,
      onChange: async (value) => {
        this.plugin.settings.followActiveFile = value;
        this.plugin.followActiveFile();
        await this.plugin.saveSettings();
      },
    });
  }
}
