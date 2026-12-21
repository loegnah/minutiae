import { FRONTMATTER_KEYS } from "../src/model";
import {
  type TrackerVaultAdapter,
  type VaultFileEntry,
  normalizeVaultPath,
  serializeFrontmatterNote,
} from "../src/store";

const KEY_BY_FIELD: ReadonlyMap<string, string> = new Map([
  ...Object.entries(FRONTMATTER_KEYS),
  ["type", FRONTMATTER_KEYS.object],
]);

/** Fixtures name fields without the `mnt_` prefix, and the object type as "type". */
export function trackerFrontmatter(fields: Record<string, unknown>): Record<string, unknown> {
  if ("id" in fields || "title" in fields) {
    throw new Error("A note's id and title live only in its file name; put them in the path.");
  }
  return Object.fromEntries(
    Object.entries(fields).map(([field, value]) => [KEY_BY_FIELD.get(field) ?? field, value]),
  );
}

function ancestorFolders(path: string): string[] {
  const segments = path.split("/").slice(0, -1);
  return segments.map((_, index) => segments.slice(0, index + 1).join("/"));
}

export interface MemoryFile {
  path: string;
  content: string;
  frontmatter: Record<string, unknown>;
  body: string;
  mtime: number;
}

function parseSimpleYamlFrontmatter(content: string): {
  frontmatter: Record<string, unknown>;
  body: string;
} {
  const match = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(content);
  if (!match) return { frontmatter: {}, body: content };
  const fm: Record<string, unknown> = {};
  const lines = match[1].split("\n");
  let activeArrayKey: string | null = null;
  for (const line of lines) {
    const arrayItem = /^\s+-\s+(.*)$/.exec(line);
    if (arrayItem && activeArrayKey) {
      const raw = arrayItem[1].trim();
      const val = raw.startsWith('"') ? (JSON.parse(raw) as string) : raw;
      (fm[activeArrayKey] as unknown[]).push(val);
      continue;
    }
    activeArrayKey = null;
    const kv = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (!kv) continue;
    const [, key, rawValue] = kv;
    if (rawValue === "") {
      fm[key] = [];
      activeArrayKey = key;
    } else if (rawValue === "[]") {
      fm[key] = [];
    } else if (rawValue.startsWith('"')) {
      fm[key] = JSON.parse(rawValue);
    } else if (/^-?\d+(\.\d+)?$/.test(rawValue)) {
      fm[key] = Number(rawValue);
    } else {
      fm[key] = rawValue;
    }
  }
  return { frontmatter: fm, body: match[2] };
}

export class MemoryVaultAdapter implements TrackerVaultAdapter {
  readonly files = new Map<string, MemoryFile>();
  /** Files that are not notes, such as object.json. */
  readonly textFiles = new Map<string, string>();
  readonly folders = new Set<string>();
  readonly opened: { path: string; newLeaf: boolean }[] = [];
  private clock = 1000;

  private basenameOf(path: string): string {
    const name = path.split("/").pop() ?? path;
    return name.endsWith(".md") ? name.slice(0, -3) : name;
  }

  private addFolders(path: string): void {
    for (const folder of ancestorFolders(path)) this.folders.add(folder);
  }

  seedTextFile(path: string, content: string): void {
    const normalized = normalizeVaultPath(path);
    this.addFolders(normalized);
    this.textFiles.set(normalized, content);
  }

  seedFile(path: string, frontmatter: Record<string, unknown>, body = ""): void {
    const normalized = normalizeVaultPath(path);
    this.addFolders(normalized);
    this.files.set(normalized, {
      path: normalized,
      content: serializeFrontmatterNote(frontmatter, body),
      frontmatter: { ...frontmatter },
      body,
      mtime: ++this.clock,
    });
  }

  /** Like Obsidian with "always update links": frontmatter `[[old name]]` values follow the file. */
  async renameFile(oldPath: string, newPath: string): Promise<void> {
    const from = normalizeVaultPath(oldPath);
    const to = normalizeVaultPath(newPath);
    const entry = this.files.get(from);
    if (!entry) throw new Error(`Missing file ${from}`);
    if (this.files.has(to)) throw new Error(`Destination file already exists: ${to}`);
    this.files.delete(from);
    this.addFolders(to);
    this.files.set(to, { ...entry, path: to, mtime: ++this.clock });
    const oldLink = `[[${this.basenameOf(from)}]]`;
    const newLink = `[[${this.basenameOf(to)}]]`;
    for (const file of this.files.values()) {
      for (const [key, value] of Object.entries(file.frontmatter)) {
        if (value === oldLink) file.frontmatter[key] = newLink;
      }
    }
  }

  /** Basenames are unique in fixtures, so the shortest link is the basename. */
  linktext(targetPath: string, _sourcePath: string): string {
    return this.basenameOf(normalizeVaultPath(targetPath));
  }

  listMarkdownFiles(): VaultFileEntry[] {
    return Array.from(this.files.values()).map((file) => ({
      path: file.path,
      basename: this.basenameOf(file.path),
      mtime: file.mtime,
      frontmatter: { ...file.frontmatter },
    }));
  }

  exists(path: string): boolean {
    const normalized = normalizeVaultPath(path);
    return (
      this.files.has(normalized) || this.textFiles.has(normalized) || this.folders.has(normalized)
    );
  }

  async ensureFolder(folderPath: string): Promise<void> {
    const normalized = normalizeVaultPath(folderPath);
    this.addFolders(`${normalized}/`);
  }

  async createFile(path: string, content: string): Promise<VaultFileEntry> {
    const normalized = normalizeVaultPath(path);
    const parsed = parseSimpleYamlFrontmatter(content);
    this.addFolders(normalized);
    const entry: MemoryFile = {
      path: normalized,
      content,
      frontmatter: parsed.frontmatter,
      body: parsed.body,
      mtime: ++this.clock,
    };
    this.files.set(normalized, entry);
    return {
      path: normalized,
      basename: this.basenameOf(normalized),
      mtime: entry.mtime,
      frontmatter: { ...entry.frontmatter },
    };
  }

  async updateFrontmatter(
    path: string,
    updater: (fm: Record<string, unknown>) => void,
  ): Promise<void> {
    const normalized = normalizeVaultPath(path);
    const file = this.files.get(normalized);
    if (!file) throw new Error(`File not found: ${normalized}`);
    updater(file.frontmatter);
    file.mtime = ++this.clock;
  }

  async readBody(path: string): Promise<string> {
    const file = this.files.get(normalizeVaultPath(path));
    if (!file) throw new Error(`File not found: ${path}`);
    return file.body;
  }

  async processBody(path: string, update: (body: string) => string): Promise<void> {
    const file = this.files.get(normalizeVaultPath(path));
    if (!file) throw new Error(`File not found: ${path}`);
    file.body = update(file.body);
    file.mtime = ++this.clock;
  }

  async deleteFile(path: string): Promise<void> {
    this.files.delete(normalizeVaultPath(path));
  }

  async openFile(path: string, newLeaf = true): Promise<void> {
    this.opened.push({ path: normalizeVaultPath(path), newLeaf });
  }

  async readTextFile(path: string): Promise<string | null> {
    return this.textFiles.get(normalizeVaultPath(path)) ?? null;
  }

  async writeTextFile(path: string, content: string): Promise<void> {
    this.seedTextFile(path, content);
  }
}
