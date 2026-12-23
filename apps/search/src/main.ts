import { ATLAS_PLUGIN_ID, type AtlasPlugin } from "@minutiae/shared/atlasApi";
import { isAtlasObjectType } from "@minutiae/shared/objectTypes";
import { type App, Plugin } from "obsidian";

import type { SearchNote } from "./engine";
import { SearchModal } from "./modal";
import { NoteStore } from "./noteStore";
import { type PickRecord, parsePicks, recordPick, renamePicks } from "./picks";

/** Kept per device: a synced file would conflict on every pick. */
const PICKS_KEY = "minutiae-search-picks";

function findAtlas(app: App): AtlasPlugin | null {
  const { plugins } = app as unknown as { plugins?: { getPlugin(id: string): unknown } };
  const atlas = plugins?.getPlugin(ATLAS_PLUGIN_ID) as Partial<AtlasPlugin> | null | undefined;
  return atlas?.openObject ? (atlas as AtlasPlugin) : null;
}

export default class MinutiaeSearchPlugin extends Plugin {
  onload(): void {
    const store = new NoteStore(this.app);
    this.addCommand({
      id: "open",
      name: "Open search",
      callback: () =>
        new SearchModal(this.app, {
          store,
          picks: this.loadPicks(),
          onPick: (note, query, newTab) => {
            this.savePicks(recordPick(this.loadPicks(), note.path, query, Date.now()));
            this.openNote(note, newTab);
          },
        }).open(),
    });
    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        const picks = this.loadPicks();
        if (picks.some((pick) => pick.path === oldPath)) {
          this.savePicks(renamePicks(picks, oldPath, file.path));
        }
      }),
    );
    this.app.workspace.onLayoutReady(() => void store.loadBodies());
  }

  private loadPicks(): PickRecord[] {
    return parsePicks(this.app.loadLocalStorage(PICKS_KEY));
  }

  private savePicks(picks: PickRecord[]): void {
    this.app.saveLocalStorage(PICKS_KEY, picks);
  }

  /** Atlas decides whether an object belongs in its tabs; everything else opens like a link. */
  private openNote({ path, type }: SearchNote, newTab: boolean): void {
    const atlas = isAtlasObjectType(type) ? findAtlas(this.app) : null;
    if (atlas) {
      atlas.openObject(path, newTab);
      return;
    }
    const file = this.app.vault.getFileByPath(path);
    if (file) void this.app.workspace.getLeaf(newTab ? "tab" : false).openFile(file);
  }
}
