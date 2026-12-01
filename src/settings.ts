import { App, PluginSettingTab, Setting } from "obsidian";

import type MinutiaePlugin from "./main";

export interface MinutiaeSettings {
  exampleToggle: boolean;
  codeBlockSelectAll: boolean;
  noteTypeBadge: boolean;
  wideTables: boolean;
  splitExplorer: boolean;
  followActiveFile: boolean;
}

export const DEFAULT_SETTINGS: MinutiaeSettings = {
  exampleToggle: false,
  codeBlockSelectAll: true,
  noteTypeBadge: true,
  wideTables: true,
  splitExplorer: true,
  followActiveFile: true,
};

export class MinutiaeSettingTab extends PluginSettingTab {
  plugin: MinutiaePlugin;

  constructor(app: App, plugin: MinutiaePlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl)
      .setName("Example toggle")
      .setDesc("Toggle an example minor tweak.")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.exampleToggle).onChange(async (value) => {
          this.plugin.settings.exampleToggle = value;
          await this.plugin.saveSettings();
        }),
      );

    new Setting(containerEl)
      .setName("Code block select all")
      .setDesc("Scope Cmd/Ctrl+A to select code block contents first.")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.codeBlockSelectAll).onChange(async (value) => {
          this.plugin.settings.codeBlockSelectAll = value;
          await this.plugin.saveSettings();
        }),
      );

    new Setting(containerEl)
      .setName("Note type badge")
      .setDesc("Show frontmatter type as a badge in explorer, search and quick switcher.")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.noteTypeBadge).onChange(async (value) => {
          this.plugin.settings.noteTypeBadge = value;
          await this.plugin.saveSettings();
        }),
      );

    new Setting(containerEl)
      .setName("Wide tables")
      .setDesc(
        "Let tables use the full note pane width, scrolling horizontally when wider than the pane.",
      )
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.wideTables).onChange(async (value) => {
          this.plugin.settings.wideTables = value;
          this.plugin.applyWideTables();
          await this.plugin.saveSettings();
        }),
      );

    new Setting(containerEl)
      .setName("Split file explorer")
      .setDesc("Show folders on top and files of the selected folder (or root) on the bottom.")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.splitExplorer).onChange(async (value) => {
          this.plugin.settings.splitExplorer = value;
          this.plugin.refreshSplitExplorer();
          this.plugin.followActiveFile();
          await this.plugin.saveSettings();
        }),
      );

    new Setting(containerEl)
      .setName("Follow active file")
      .setDesc("Reveal the active file in the file explorer whenever it changes.")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.followActiveFile).onChange(async (value) => {
          this.plugin.settings.followActiveFile = value;
          this.plugin.followActiveFile();
          await this.plugin.saveSettings();
        }),
      );
  }
}
