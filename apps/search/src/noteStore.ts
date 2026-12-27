import { SHARED_FRONTMATTER_KEYS } from "@minutiae/shared/frontmatterKeys";
import { extractNoteBody } from "@minutiae/shared/noteBody";
import { MINUTIAE_ROOT_FOLDER, isInObjectTypeFolder } from "@minutiae/shared/objectFolders";
import { parseObjectFileName } from "@minutiae/shared/objectIds";
import { type MinutiaeObjectType, isMinutiaeObjectType } from "@minutiae/shared/objectTypes";
import type { App, TFile } from "obsidian";

import type { SearchNote } from "./engine";

/** The closest parent first: an issue names its project, which names its initiative. */
const PARENT_KEYS = ["mnt_project", "mnt_initiative", "mnt_team"];
const LINK_TARGET = /^\[\[([^\]|#]+)/;

/** Returns the searchable text for a note; Key bodies hold secrets and are never indexed. */
export function searchableBodyOf(
  type: MinutiaeObjectType | null,
  description: unknown,
  body: string,
): string {
  const safeBody = type === "key" ? "" : body;
  return (typeof description === "string" ? `${description}\n${safeBody}` : safeBody).normalize(
    "NFC",
  );
}

/** Reads everything under `minutiae/`, `secrets/` included: results are only shown to the user. */
export class NoteStore {
  private readonly bodies = new Map<string, { mtime: number; body: string }>();

  constructor(private readonly app: App) {}

  /** The notes as they are now; a body that was not read yet is empty. */
  notes(): SearchNote[] {
    return this.files().map((file) => this.toNote(file));
  }

  /** Reads the bodies that changed since the last call; false when none did. */
  async loadBodies(): Promise<boolean> {
    const files = this.files().filter((file) => !isInObjectTypeFolder(file.path, "key"));
    const paths = new Set(files.map((file) => file.path));
    for (const path of this.bodies.keys()) if (!paths.has(path)) this.bodies.delete(path);
    const changed = files.filter((file) => this.bodies.get(file.path)?.mtime !== file.stat.mtime);
    // One unreadable note must not hide the others; it is tried again on the next call.
    await Promise.allSettled(
      changed.map(async (file) => {
        const { mtime } = file.stat;
        const body = extractNoteBody(await this.app.vault.cachedRead(file));
        this.bodies.set(file.path, { mtime, body });
      }),
    );
    return changed.length > 0;
  }

  private files(): TFile[] {
    return this.app.vault
      .getMarkdownFiles()
      .filter((file) => file.path.startsWith(`${MINUTIAE_ROOT_FOLDER}/`));
  }

  private toNote(file: TFile): SearchNote {
    const { metadataCache } = this.app;
    const frontmatter = metadataCache.getFileCache(file)?.frontmatter;
    const type: unknown = frontmatter?.[SHARED_FRONTMATTER_KEYS.object];
    const description: unknown = frontmatter?.[SHARED_FRONTMATTER_KEYS.description];
    const link = PARENT_KEYS.map((key) => LINK_TARGET.exec(String(frontmatter?.[key]))).find(
      Boolean,
    );
    const resolvedType =
      isMinutiaeObjectType(type) && isInObjectTypeFolder(file.path, type) ? type : null;
    const body = this.bodies.get(file.path)?.body ?? "";
    return {
      path: file.path,
      ...parseObjectFileName(file.basename.normalize("NFC")),
      type: resolvedType,
      parentPath: link
        ? (metadataCache.getFirstLinkpathDest(link[1], file.path)?.path ?? null)
        : null,
      mtime: file.stat.mtime,
      // Excerpt offsets come from the folded text, which is NFC too.
      body: searchableBodyOf(resolvedType, description, body),
    };
  }
}
