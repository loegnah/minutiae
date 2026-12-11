import { loadSettings } from "@minutiae/shared";
import { Plugin, WorkspaceWindow } from "obsidian";

import { createCodeBlockSelectExtension } from "./codeBlockSelect";
import { registerNoteTypeBadges } from "./noteType";
import { DEFAULT_SETTINGS, MinutiaeSettingTab, type MinutiaeSettings } from "./settings";

const WIDE_TABLES_CLASS = "minutiae-wide-tables";

export default class MinutiaePackPlugin extends Plugin {
  settings: MinutiaeSettings = DEFAULT_SETTINGS;

  async onload() {
    await this.loadSettings();

    this.applyWideTables();
    this.registerEvent(
      this.app.workspace.on("window-open", (_workspaceWindow, win) => {
        win.document.body.classList.toggle(WIDE_TABLES_CLASS, this.settings.wideTables);
      }),
    );

    this.addSettingTab(new MinutiaeSettingTab(this.app, this));
    this.registerEditorExtension(
      createCodeBlockSelectExtension(() => this.settings.codeBlockSelectAll),
    );
    registerNoteTypeBadges(this, () => this.settings.noteTypeBadge);
  }

  onunload() {
    for (const doc of this.openDocuments()) doc.body.classList.remove(WIDE_TABLES_CLASS);
  }

  applyWideTables() {
    for (const doc of this.openDocuments()) {
      doc.body.classList.toggle(WIDE_TABLES_CLASS, this.settings.wideTables);
    }
  }

  private openDocuments(): Set<Document> {
    const docs = new Set<Document>([document]);
    this.app.workspace.iterateAllLeaves((leaf) => {
      const container = leaf.getContainer();
      if (container instanceof WorkspaceWindow) docs.add(container.doc);
    });
    return docs;
  }

  async loadSettings() {
    this.settings = await loadSettings(this, DEFAULT_SETTINGS);
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }
}
