import { FRONTMATTER_KEYS } from "../src/model";
import {
  type TrackerVaultAdapter,
  type VaultFileEntry,
  normalizeVaultPath,
  serializeFrontmatterNote,
} from "../src/store";

const KEY_BY_FIELD: ReadonlyMap<string, string> = new Map(Object.entries(FRONTMATTER_KEYS));

/** Fixtures name tracker fields without the prefix; other keys pass through as written. */
export function trackerFrontmatter(fields: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(fields).map(([field, value]) => [KEY_BY_FIELD.get(field) ?? field, value]),
  );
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
  readonly folders = new Set<string>();
  readonly opened: { path: string; newLeaf: boolean }[] = [];
  private clock = 1000;

  private basenameOf(path: string): string {
    const name = path.split("/").pop() ?? path;
    return name.endsWith(".md") ? name.slice(0, -3) : name;
  }

  seedFile(path: string, frontmatter: Record<string, unknown>, body = ""): void {
    const normalized = normalizeVaultPath(path);
    this.files.set(normalized, {
      path: normalized,
      content: serializeFrontmatterNote(frontmatter, body),
      frontmatter: { ...frontmatter },
      body,
      mtime: ++this.clock,
    });
  }

  renameFile(oldPath: string, newPath: string): void {
    const from = normalizeVaultPath(oldPath);
    const to = normalizeVaultPath(newPath);
    const entry = this.files.get(from);
    if (!entry) throw new Error(`Missing file ${from}`);
    this.files.delete(from);
    this.files.set(to, { ...entry, path: to, mtime: ++this.clock });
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
    return this.files.has(normalizeVaultPath(path));
  }

  async ensureFolder(folderPath: string): Promise<void> {
    this.folders.add(normalizeVaultPath(folderPath));
  }

  async createFile(path: string, content: string): Promise<VaultFileEntry> {
    const normalized = normalizeVaultPath(path);
    const parsed = parseSimpleYamlFrontmatter(content);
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
}
