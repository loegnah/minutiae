import { normalizePath } from "obsidian";
import type { App, CachedMetadata, TFile } from "obsidian";

import type { AtlasApiVault } from "./api";
import type { ObjectVault } from "./create";
import type { GraphFile, LinkResolver } from "./objectGraph";
import type { IndexedFile } from "./objectIndex";
import type { ManifestStore } from "./objectManifest";
import type { NoteSource } from "./page/noteLines";

/** `oldPath`: during a rename the cache can still sit under the old path, so it is read from there. */
function cacheOf(app: App, file: TFile, oldPath?: string): CachedMetadata | null {
  const { metadataCache } = app;
  return metadataCache.getFileCache(file) ?? (oldPath ? metadataCache.getCache(oldPath) : null);
}

export function toIndexedFile(app: App, file: TFile, oldPath?: string): IndexedFile {
  return {
    path: file.path,
    basename: file.basename,
    frontmatter:
      (cacheOf(app, file, oldPath)?.frontmatter as Record<string, unknown> | undefined) ?? null,
  };
}

export function listIndexedFiles(app: App): IndexedFile[] {
  return app.vault.getMarkdownFiles().map((file) => toIndexedFile(app, file));
}

export function toGraphFile(app: App, file: TFile, oldPath?: string): GraphFile {
  const cache = cacheOf(app, file, oldPath);
  return {
    ...toIndexedFile(app, file, oldPath),
    frontmatterLinks: (cache?.frontmatterLinks ?? []).map(({ key, link }) => ({ key, link })),
    links: (cache?.links ?? []).map(({ link }) => ({ link })),
    listItems: (cache?.listItems ?? []).map((item) => ({
      line: item.position.start.line,
      task: item.task,
    })),
  };
}

export function createLinkResolver(app: App): LinkResolver {
  return (linkpath, sourcePath) =>
    app.metadataCache.getFirstLinkpathDest(linkpath, sourcePath)?.path ?? null;
}

export function createNoteSource(app: App): NoteSource {
  const { vault } = app;
  return {
    version(path) {
      const file = vault.getFileByPath(path);
      return file ? `${file.stat.mtime}:${file.stat.size}` : null;
    },
    async read(path) {
      const file = vault.getFileByPath(path);
      return file ? vault.cachedRead(file) : null;
    },
  };
}

export function createManifestStore(app: App): ManifestStore {
  const { adapter } = app.vault;
  return {
    exists: (path) => adapter.exists(normalizePath(path)),
    read: (path) => adapter.read(normalizePath(path)),
    write: (path, content) => adapter.write(normalizePath(path), content),
  };
}

export async function ensureVaultFolder(vault: App["vault"], path: string): Promise<void> {
  let current = "";
  for (const segment of path.split("/")) {
    current = current ? `${current}/${segment}` : segment;
    if (vault.getAbstractFileByPath(current) || (await vault.adapter.exists(current))) continue;
    await vault.createFolder(current);
  }
}

export function createObjectVault(app: App): ObjectVault {
  const { vault } = app;
  return {
    ...createManifestStore(app),
    ensureFolder: (path) => ensureVaultFolder(vault, path),
    basenamesUnder: (folder) =>
      vault
        .getMarkdownFiles()
        .filter((file) => file.path.startsWith(`${folder}/`))
        .map((file) => file.basename),
    hasPath: (path) => vault.getAbstractFileByPath(path) !== null,
    async createNote(path, content) {
      await vault.create(path, content);
    },
  };
}

export function createAtlasApiVault(app: App): AtlasApiVault {
  const { vault, fileManager, metadataCache } = app;
  const requireFile = (path: string): TFile => {
    const file = vault.getFileByPath(path);
    if (!file) throw new Error(`"${path}" no longer exists.`);
    return file;
  };
  return {
    ...createObjectVault(app),
    readNote: (path) => vault.read(requireFile(path)),
    async processNote(path, update) {
      await vault.process(requireFile(path), update);
    },
    updateFrontmatter: (path, update) => fileManager.processFrontMatter(requireFile(path), update),
    renameNote: (path, newPath) => fileManager.renameFile(requireFile(path), newPath),
    trashNote: (path) => fileManager.trashFile(requireFile(path)),
    linktext: (targetPath, sourcePath) =>
      metadataCache.fileToLinktext(requireFile(targetPath), sourcePath),
  };
}
