import { MarkdownView, Notice } from "obsidian";
import type { App, Plugin } from "obsidian";

import { isOwnScreenType } from "./home/types";
import { createFromPlan, setObjectType } from "./objectCreator";
import type { ObjectIndex } from "./objectIndex";
import type { PageActions } from "./page/context";
import { OBJECT_TYPES, type ObjectType } from "./schema";

/** The editor the user types in, or null in reading mode and when no note is open. */
function activeSourceEditor(
  app: App,
): { view: MarkdownView; editor: MarkdownView["editor"] } | null {
  const view = app.workspace.getActiveViewOfType(MarkdownView);
  return view && view.getMode() === "source" ? { view, editor: view.editor } : null;
}

/** With an editor the link goes in at the cursor; without one the new note opens. */
async function runNewObject(
  app: App,
  type: ObjectType,
  openObject: PageActions["openObject"],
): Promise<void> {
  const target = activeSourceEditor(app);
  const created = await createFromPlan(app, { type, prefill: {} });
  if (!created) return;
  const file = app.vault.getFileByPath(created.path);
  if (!file) return;
  if (!target) {
    openObject(file.path, false);
    return;
  }
  const linktext = app.metadataCache.fileToLinktext(file, target.view.file?.path ?? "");
  target.editor.replaceSelection(`[[${linktext}|${created.title}]]`);
}

export function registerObjectCommands(
  plugin: Plugin,
  objects: ObjectIndex,
  openObject: PageActions["openObject"],
  compose: { memo(): void; log(): void },
): void {
  const { app } = plugin;
  plugin.addCommand({ id: "new-memo", name: "New memo", callback: () => compose.memo() });
  plugin.addCommand({ id: "new-log", name: "New log", callback: () => compose.log() });
  for (const type of OBJECT_TYPES.filter((candidate) => !isOwnScreenType(candidate))) {
    plugin.addCommand({
      id: `new-${type}`,
      name: `New ${type}`,
      callback: () => void runNewObject(app, type, openObject),
    });
  }
  plugin.addCommand({
    id: "set-object-type",
    name: "Set object type",
    callback: () => {
      const file = app.workspace.getActiveFile();
      if (file?.extension !== "md") {
        new Notice("Open a note to set its type.");
        return;
      }
      void setObjectType(app, objects, file);
    },
  });
}
