import { addToggleSetting } from "@minutiae/shared";
import { App, PluginSettingTab } from "obsidian";

import type MinutiaePackPlugin from "./main";

export interface MinutiaeSettings {
  codeBlockSelectAll: boolean;
  noteTypeBadge: boolean;
  wideTables: boolean;
}

export const DEFAULT_SETTINGS: MinutiaeSettings = {
  codeBlockSelectAll: true,
  noteTypeBadge: true,
  wideTables: true,
};

export class MinutiaeSettingTab extends PluginSettingTab {
  plugin: MinutiaePackPlugin;

  constructor(app: App, plugin: MinutiaePackPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    addToggleSetting(containerEl, {
      name: "Code block select all",
      desc: "Scope Cmd/Ctrl+A to select code block contents first.",
      value: this.plugin.settings.codeBlockSelectAll,
      onChange: async (value) => {
        this.plugin.settings.codeBlockSelectAll = value;
        await this.plugin.saveSettings();
      },
    });

    addToggleSetting(containerEl, {
      name: "Note type badge",
      desc: "Show frontmatter type as a badge in explorer, search and quick switcher.",
      value: this.plugin.settings.noteTypeBadge,
      onChange: async (value) => {
        this.plugin.settings.noteTypeBadge = value;
        await this.plugin.saveSettings();
      },
    });

    addToggleSetting(containerEl, {
      name: "Wide tables",
      desc: "Let tables use the full note pane width, scrolling horizontally when wider than the pane.",
      value: this.plugin.settings.wideTables,
      onChange: async (value) => {
        this.plugin.settings.wideTables = value;
        this.plugin.applyWideTables();
        await this.plugin.saveSettings();
      },
    });
  }
}
