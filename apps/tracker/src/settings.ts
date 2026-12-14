import { App, PluginSettingTab, Setting } from "obsidian";

import type MinutiaeTrackerPlugin from "./main";
import {
  type IssueStatus,
  type ProjectStatus,
  type SavedView,
  VIEW_MODES,
  type ViewMode,
  normalizePrefix,
} from "./model";
import { normalizeVaultPath } from "./store";

export interface TrackerSettings {
  rootFolder: string;
  issuePrefix: string;
  defaultViewMode: ViewMode;
  labelColors: Record<string, string>;
  hiddenIssueStatuses: IssueStatus[];
  hiddenProjectStatuses: ProjectStatus[];
  groupIssuesByProject: boolean;
  views: SavedView[];
}

export const DEFAULT_SETTINGS: TrackerSettings = {
  rootFolder: "Tracker",
  issuePrefix: "ISS",
  defaultViewMode: "kanban",
  labelColors: {},
  hiddenIssueStatuses: [],
  hiddenProjectStatuses: [],
  groupIssuesByProject: true,
  views: [],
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

function isViewMode(value: string): value is ViewMode {
  return (VIEW_MODES as readonly string[]).includes(value);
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
      .setName("Root folder")
      .setDesc(
        "Vault folder that holds tracker notes (Initiatives, Projects, Issues). Leave empty to scan the entire vault.",
      )
      .addText((text) =>
        text
          .setPlaceholder("Tracker")
          .setValue(this.plugin.settings.rootFolder)
          .onChange(async (value) => {
            this.plugin.settings.rootFolder = normalizeVaultPath(value);
            await this.plugin.applySettings();
          }),
      );

    new Setting(containerEl)
      .setName("Issue ID prefix")
      .setDesc("Prefix used when generating new issue IDs (for example ISS -> ISS-1).")
      .addText((text) =>
        text
          .setPlaceholder("ISS")
          .setValue(this.plugin.settings.issuePrefix)
          .onChange(async (value) => {
            this.plugin.settings.issuePrefix = normalizePrefix(value, "ISS");
            await this.plugin.applySettings();
          }),
      );

    new Setting(containerEl)
      .setName("Default view")
      .setDesc("Initial layout when opening the tracker workspace.")
      .addDropdown((dropdown) =>
        dropdown
          .addOption("kanban", "Kanban")
          .addOption("list", "List")
          .setValue(this.plugin.settings.defaultViewMode)
          .onChange(async (value) => {
            if (!isViewMode(value)) return;
            this.plugin.settings.defaultViewMode = value;
            await this.plugin.applySettings();
          }),
      );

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
