import { extractNoteBody } from "@minutiae/shared/noteBody";
import { secretTogglePath } from "@minutiae/shared/objectFolders";
import { TRACKER_PLUGIN_ID } from "@minutiae/shared/trackerApi";
import { TYPE_LOOKS } from "@minutiae/shared/typeLooks";
import { Menu, Notice, Platform, getLinkpath } from "obsidian";
import type { App } from "obsidian";

import { promptRename } from "../dialogs";
import { chooseObjectRef, createFromPlan } from "../objectCreator";
import type { AtlasObject, ObjectIndex } from "../objectIndex";
import { buildObjectMenuItems } from "../objectMenu";
import { ensureVaultFolder } from "../obsidianVault";
import type { PageActions } from "./context";
import { titleRenamePath } from "./fieldEditors";
import {
  applyGuardedKeyCredentialsUpdate,
  collectAccountSuggestions,
  parseKeyBody,
} from "./keyDocument";
import { ObjectPicker } from "./linkPicker";
import { recentFirst } from "./objectQuery";

/** The tracker registers its commands as `<plugin id>:<command id>`; `open-tracker` focuses its board. */
const OPEN_TRACKER_COMMAND = `${TRACKER_PLUGIN_ID}:open-tracker`;

/** Obsidian runs commands for plugins but does not type its command registry. */
interface AppWithCommands {
  commands: { executeCommandById(id: string): boolean };
}

export interface FavoriteActions {
  has(path: string): boolean;
  toggle(path: string): void;
}

export function createPageActions(
  app: App,
  objects: ObjectIndex,
  openTypeIndex: PageActions["openTypeIndex"],
  openObject: PageActions["openObject"],
  favorites: FavoriteActions,
  recentObjects: () => readonly AtlasObject[] = () => [],
  composeMemo: () => void = () => {},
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
  const actions: PageActions = {
    openObject,
    showObjectMenu(path, event) {
      const object = objects.get(path);
      if (!object) return;
      const items = buildObjectMenuItems(object, {
        isPhone: Platform.isPhone,
        isFavorite: (targetPath) => favorites.has(targetPath),
        openObject,
        openInTracker: () => actions.openInTracker(),
        renameObject: (target) => {
          void promptRename(app, `Rename ${TYPE_LOOKS[target.type].label}`, target.title)
            .then(async (nextTitle) => {
              if (!nextTitle) return;
              await actions.renameTitle(objects.get(target.path) ?? target, nextTitle);
            })
            .catch((error) => {
              console.error("Minutiae Atlas: could not rename the note.", error);
              new Notice(error instanceof Error ? error.message : "Could not rename the note.");
            });
        },
        toggleFavorite: (targetPath) => favorites.toggle(targetPath),
        toggleSecret: (target, secret) => {
          const latest = objects.get(target.path) ?? target;
          void actions.setSecret(latest, secret).then((movedTo) => {
            if (!movedTo) return;
            new Notice(
              secret
                ? `Moved "${latest.title}" to Secret.`
                : `Removed "${latest.title}" from Secret.`,
            );
          });
        },
        deleteObject: (target) => {
          void actions.deleteObject(target.path);
        },
      });
      const menu = new Menu();
      for (const spec of items) {
        if (spec.separatorBefore) menu.addSeparator();
        menu.addItem((item) => {
          item.setTitle(spec.title).setIcon(spec.icon).onClick(spec.onClick);
          if (spec.warning) item.setWarning(true);
        });
      }
      menu.showAtMouseEvent(event);
    },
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

    async deleteObject(path) {
      const file = vault.getFileByPath(path);
      if (!file) return false;
      const label = objects.get(path)?.title ?? file.basename;
      try {
        await fileManager.trashFile(file);
        new Notice(`Deleted "${label}".`);
        return true;
      } catch (error) {
        console.error("Minutiae Atlas: could not delete the note.", error);
        new Notice(error instanceof Error ? error.message : "Could not delete the note.");
        return false;
      }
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

    writeKeyCredentials(object, credentials, expectedBase) {
      const next = bodyWriteChain.then(async (): Promise<boolean> => {
        const file = vault.getFileByPath(object.path);
        if (!file) {
          new Notice("노트를 찾을 수 없어 저장하지 못했다.");
          return false;
        }
        let conflicted = false;
        try {
          await vault.process(file, (content) => {
            const applied = applyGuardedKeyCredentialsUpdate(content, credentials, expectedBase);
            if (!applied.ok) {
              conflicted = true;
              return content;
            }
            return applied.content;
          });
        } catch (error) {
          console.error("Minutiae Atlas: could not save the key credentials.", error);
          new Notice(error instanceof Error ? error.message : "키 정보를 저장하지 못했다.");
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
      if (plan.type === "memo") {
        composeMemo();
        return null;
      }
      const created = await createFromPlan(app, plan);
      if (created) openObject(created.path, false);
      return created;
    },

    chooseObject: (choices, placeholder, byType) =>
      chooseObjectRef(app, recentFirst(choices, recentObjects()), placeholder, byType),

    attachObjectPicker(input, target, onPick, excludedPath) {
      const picker = new ObjectPicker(
        app,
        input,
        objects,
        target,
        onPick,
        recentObjects,
        excludedPath,
      );
      return () => picker.close();
    },
  };
  return actions;
}
