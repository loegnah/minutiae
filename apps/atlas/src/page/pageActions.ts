import { extractNoteBody } from "@minutiae/shared/noteBody";
import { secretTogglePath } from "@minutiae/shared/objectFolders";
import { TRACKER_PLUGIN_ID } from "@minutiae/shared/trackerApi";
import { Component, Keymap, MarkdownRenderer, Notice, getLinkpath } from "obsidian";
import type { App } from "obsidian";

import { chooseObjectRef, createFromPlan } from "../objectCreator";
import type { ObjectIndex } from "../objectIndex";
import { ensureVaultFolder } from "../obsidianVault";
import type { PageActions } from "./context";
import { titleRenamePath } from "./fieldEditors";
import { applyGuardedBodyUpdate, collectAccountSuggestions, parseKeyBody } from "./keyDocument";
import { ObjectPicker } from "./linkPicker";

/** The tracker registers its commands as `<plugin id>:<command id>`; `open-tracker` focuses its board. */
const OPEN_TRACKER_COMMAND = `${TRACKER_PLUGIN_ID}:open-tracker`;

/** Obsidian runs commands for plugins but does not type its command registry. */
interface AppWithCommands {
  commands: { executeCommandById(id: string): boolean };
}

export function createPageActions(
  app: App,
  objects: ObjectIndex,
  openTypeIndex: PageActions["openTypeIndex"],
  openObject: PageActions["openObject"],
): PageActions {
  const { vault, workspace, metadataCache, fileManager } = app;
  let bodyWriteChain: Promise<void> = Promise.resolve();
  const openLink: PageActions["openLink"] = (linktext, sourcePath, newLeaf) => {
    const target = metadataCache.getFirstLinkpathDest(getLinkpath(linktext), sourcePath);
    const hasSubpath = getLinkpath(linktext) !== linktext;
    if (target && !hasSubpath && objects.get(target.path)) {
      openObject(target.path, newLeaf);
      return;
    }
    void workspace.openLinkText(linktext, sourcePath, newLeaf);
  };
  return {
    openObject,
    openLink,

    async renameTitle(object, title) {
      const nextPath = titleRenamePath(object, title);
      const file = vault.getFileByPath(object.path);
      if (!nextPath || !file) return false;
      if (vault.getAbstractFileByPath(nextPath)) {
        new Notice(`"${nextPath}" already exists.`);
        return false;
      }
      await fileManager.renameFile(file, nextPath);
      return true;
    },

    async setSecret(object, secret) {
      const nextPath = secretTogglePath(object.path, object.type, secret);
      const file = vault.getFileByPath(object.path);
      if (!nextPath || !file) return null;
      if (vault.getAbstractFileByPath(nextPath)) {
        new Notice(`"${nextPath}" already exists.`);
        return null;
      }
      try {
        const folder = nextPath.slice(0, nextPath.lastIndexOf("/"));
        if (folder) await ensureVaultFolder(vault, folder);
        await fileManager.renameFile(file, nextPath);
        return nextPath;
      } catch (error) {
        console.error("Minutiae Atlas: could not move the note.", error);
        new Notice(error instanceof Error ? error.message : "Could not move the note.");
        return null;
      }
    },

    async writeField(object, key, change) {
      const file = vault.getFileByPath(object.path);
      if (!file || change.kind === "invalid") return;
      await fileManager.processFrontMatter(file, (frontmatter: Record<string, unknown>) => {
        if (change.kind === "clear") delete frontmatter[key];
        else frontmatter[key] = change.value;
      });
    },

    writeBody(object, body, expectedBase) {
      const next = bodyWriteChain.then(async (): Promise<boolean> => {
        const file = vault.getFileByPath(object.path);
        if (!file) {
          new Notice("노트를 찾을 수 없어 저장하지 못했다.");
          return false;
        }
        let conflicted = false;
        try {
          await vault.process(file, (content) => {
            const applied = applyGuardedBodyUpdate(content, body, expectedBase);
            if (!applied.ok) {
              conflicted = true;
              return content;
            }
            return applied.content;
          });
        } catch (error) {
          console.error("Minutiae Atlas: could not save the note body.", error);
          new Notice(error instanceof Error ? error.message : "노트 본문을 저장하지 못했다.");
          return false;
        }
        if (conflicted) {
          new Notice("노트가 외부에서 변경되어 저장하지 못했다. 다시 확인해 달라.");
          return false;
        }
        return true;
      });
      bodyWriteChain = next.then(
        () => {},
        () => {},
      );
      return next;
    },

    async listKeyAccounts(excludePath) {
      const keys = objects.list("key").filter((item) => item.path !== excludePath);
      const sources = await Promise.all(
        keys.map(async (item) => {
          const file = vault.getFileByPath(item.path);
          if (!file) return null;
          try {
            const text = await vault.cachedRead(file);
            const doc = parseKeyBody(extractNoteBody(text));
            return { path: item.path, id: item.id, title: item.title, accounts: doc.accounts };
          } catch {
            return null;
          }
        }),
      );
      return collectAccountSuggestions(
        sources.filter((source): source is NonNullable<typeof source> => source !== null),
        excludePath,
      );
    },

    renderMarkdown(target, markdown, sourcePath) {
      const component = new Component();
      component.load();
      target.addEventListener("click", (event) => {
        const anchor = (event.target as HTMLElement | null)?.closest("a.internal-link");
        const href = anchor?.getAttribute("data-href");
        if (!href) return;
        event.preventDefault();
        event.stopPropagation();
        openLink(href, sourcePath, Boolean(Keymap.isModEvent(event)));
      });
      void MarkdownRenderer.render(app, markdown, target, sourcePath, component).catch((error) => {
        console.error("Minutiae Atlas: could not render markdown.", error);
      });
      return () => component.unload();
    },

    async copyText(text) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        return false;
      }
    },

    openTypeIndex,

    openInTracker() {
      const { commands } = app as unknown as AppWithCommands;
      if (!commands.executeCommandById(OPEN_TRACKER_COMMAND)) {
        new Notice("Minutiae Tracker is not available. Turn the plugin on to open its board.");
      }
    },

    linktextFor(path, sourcePath) {
      const file = vault.getFileByPath(path);
      return file ? metadataCache.fileToLinktext(file, sourcePath) : path.replace(/\.md$/, "");
    },

    resolveObject(linktext, sourcePath) {
      const file = metadataCache.getFirstLinkpathDest(linktext, sourcePath);
      return file ? objects.get(file.path) : null;
    },

    async createObject(plan) {
      const created = await createFromPlan(app, plan);
      if (created) openObject(created.path, false);
      return created;
    },

    chooseObject: (choices, placeholder) => chooseObjectRef(app, choices, placeholder),

    attachObjectPicker(input, target, onPick) {
      const picker = new ObjectPicker(app, input, objects, target, onPick);
      return () => picker.close();
    },
  };
}
