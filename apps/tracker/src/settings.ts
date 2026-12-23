import { type TabsState, createTabsState } from "@minutiae/shared/tabs";
import { App, PluginSettingTab, Setting } from "obsidian";

import { type DefaultBoardViews, createDefaultBoardViews } from "./boardView";
import type MinutiaeTrackerPlugin from "./main";
import type { BoardView } from "./model";
import type { TrackerScope } from "./query";
import { trackerScopes } from "./tabs";

export interface TrackerSettings {
  labelColors: Record<string, string>;
  defaultViews: DefaultBoardViews;
  views: BoardView[];
  tabs: TabsState<TrackerScope>;
}

export const DEFAULT_SETTINGS: TrackerSettings = {
  labelColors: {},
  defaultViews: createDefaultBoardViews(),
  views: [],
  tabs: createTabsState(trackerScopes),
};

export function parseLabelColorsText(input: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const rawLine of input.split("\n")) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const colonIndex = line.indexOf(":");
    if (colonIndex <= 0) continue;
    const label = line.slice(0, colonIndex).trim();
    const color = line.slice(colonIndex + 1).trim();
    if (!label || !color) continue;
    result[label] = color;
  }
  return result;
}

export function formatLabelColorsText(labelColors: Record<string, string>): string {
  return Object.entries(labelColors)
    .map(([label, color]) => `${label}: ${color}`)
    .join("\n");
}

export class TrackerSettingTab extends PluginSettingTab {
  plugin: MinutiaeTrackerPlugin;

  constructor(app: App, plugin: MinutiaeTrackerPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl)
      .setName("Custom label colors")
      .setDesc("Optional label color overrides, one per line as `label: #hex`.")
      .addTextArea((area) => {
        area
          .setPlaceholder("bug: #ef4444\nfrontend: #6366f1")
          .setValue(formatLabelColorsText(this.plugin.settings.labelColors))
          .onChange(async (value) => {
            this.plugin.settings.labelColors = parseLabelColorsText(value);
            await this.plugin.applySettings();
          });
        area.inputEl.rows = 4;
      });
  }
}
