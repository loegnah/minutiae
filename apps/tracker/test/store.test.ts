import { describe, expect, it } from "bun:test";

import { getIssuesInScope, groupIssuesByStatus, groupProjectsByStatus } from "../src/query";
import {
  TrackerStore,
  type TrackerVaultAdapter,
  type VaultFileEntry,
  isFileInRootFolder,
  normalizeVaultPath,
  ISSUE_BODY_CONFLICT_MESSAGE,
  serializeFrontmatterNote,
  whenMetadataCacheSettled,
} from "../src/store";

interface MemoryFile {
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

class MemoryVaultAdapter implements TrackerVaultAdapter {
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

describe("path helpers and YAML serialization", () => {
  it("scopes files strictly under rootFolder and allows whole vault when empty", () => {
    expect(isFileInRootFolder("Tracker/Issues/ISS-1.md", "Tracker")).toBe(true);
    expect(isFileInRootFolder("Tracker-Extra/ISS-2.md", "Tracker")).toBe(false);
    expect(isFileInRootFolder("Anywhere/ISS-3.md", "")).toBe(true);
  });

  it("quotes unsafe YAML strings and preserves arrays and body", () => {
    const note = serializeFrontmatterNote(
      {
        type: "issue",
        id: "ISS-1",
        title: "Fix: drag & drop",
        labels: ["frontend", "urgent:now"],
        order: 1000,
      },
      "## Details\nBody text",
    );
    expect(note).toContain('title: "Fix: drag & drop"');
    expect(note).toContain('  - "urgent:now"');
    expect(note).toContain("## Details\nBody text");
  });
});

describe("TrackerStore new issue status", () => {
  it("stores backlog when no status is given and keeps an explicit one", async () => {
    const vault = new MemoryVaultAdapter();
    const store = new TrackerStore(vault, { rootFolder: "Tracker", issuePrefix: "ISS" });
    store.refresh();

    const plain = await store.createIssue({ title: "No status" });
    const explicit = await store.createIssue({ title: "Planned", status: "todo" });

    expect(plain.status).toBe("backlog");
    expect(vault.files.get(plain.filePath)!.frontmatter.status).toBe("backlog");
    expect(explicit.status).toBe("todo");
  });
});

describe("TrackerStore completion time", () => {
  const STORED_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/;

  it("records `completed` on entering done and clears it on leaving", async () => {
    const vault = new MemoryVaultAdapter();
    const store = new TrackerStore(vault, { rootFolder: "Tracker", issuePrefix: "ISS" });
    store.refresh();
    const fmOf = (filePath: string) => vault.files.get(filePath)!.frontmatter;
    const issueOf = (id: string) => store.getSnapshot().issues.find((i) => i.id === id)!;

    const created = await store.createIssue({ title: "Born done", status: "done" });
    expect(fmOf(created.filePath).completed).toMatch(STORED_TIME);

    const issue = await store.createIssue({ title: "Work", status: "todo" });
    expect(fmOf(issue.filePath).completed).toBeUndefined();

    await store.moveIssue(issue.id, "done");
    const stored = fmOf(issue.filePath).completed as string;
    expect(stored).toMatch(STORED_TIME);
    expect(issueOf(issue.id).completedAt).toBe(Date.parse(stored));

    await store.updateIssue(issue.id, { priority: "high" });
    expect(fmOf(issue.filePath).completed).toBe(stored);

    await store.updateIssue(issue.id, { status: "todo" });
    expect(fmOf(issue.filePath).completed).toBeUndefined();
    expect(issueOf(issue.id).completedAt).toBeNull();

    await store.updateIssue(issue.id, { status: "done" });
    expect(fmOf(issue.filePath).completed).toMatch(STORED_TIME);
    expect(store.refresh().issues.find((i) => i.id === issue.id)!.completedAt).toBe(
      issueOf(issue.id).completedAt,
    );
  });

  it("records `created` once and `started` on the first move into progressing or done", async () => {
    const vault = new MemoryVaultAdapter();
    const store = new TrackerStore(vault, { rootFolder: "Tracker", issuePrefix: "ISS" });
    store.refresh();
    const fmOf = (filePath: string) => vault.files.get(filePath)!.frontmatter;
    const issueOf = (id: string) => store.getSnapshot().issues.find((i) => i.id === id)!;

    const issue = await store.createIssue({ title: "Work", status: "todo" });
    const created = fmOf(issue.filePath).created as string;
    expect(created).toMatch(STORED_TIME);
    expect(issueOf(issue.id).createdAt).toBe(Date.parse(created));
    expect(fmOf(issue.filePath).started).toBeUndefined();

    await store.updateIssue(issue.id, { status: "backlog" });
    expect(fmOf(issue.filePath).started).toBeUndefined();

    await store.moveIssue(issue.id, "progressing");
    const started = fmOf(issue.filePath).started as string;
    expect(started).toMatch(STORED_TIME);
    expect(issueOf(issue.id).startedAt).toBe(Date.parse(started));

    vault.files.get(issue.filePath)!.frontmatter.started = "2026-01-02T03:04:05";
    store.refresh();
    await store.moveIssue(issue.id, "todo");
    await store.updateIssue(issue.id, { status: "done" });
    expect(fmOf(issue.filePath).started).toBe("2026-01-02T03:04:05");
    expect(fmOf(issue.filePath).created).toBe(created);
    expect(store.refresh().issues.find((i) => i.id === issue.id)!.startedAt).toBe(
      Date.parse("2026-01-02T03:04:05"),
    );

    vault.seedFile("Tracker/Issues/ISS-9 Legacy.md", {
      type: "issue",
      id: "ISS-9",
      title: "Legacy",
      status: "progressing",
    });
    store.refresh();
    await store.updateIssue("ISS-9", { title: "Legacy renamed" });
    await store.moveIssue("ISS-9", "progressing", 0);
    expect(vault.files.get("Tracker/Issues/ISS-9 Legacy.md")!.frontmatter.started).toBeUndefined();

    const bornDone = await store.createIssue({ title: "Born done", status: "done" });
    expect(fmOf(bornDone.filePath).started).toMatch(STORED_TIME);
  });

  it("applies explicit dates over the automatic ones and ignores completion unless done", async () => {
    const vault = new MemoryVaultAdapter();
    const store = new TrackerStore(vault, { rootFolder: "Tracker", issuePrefix: "ISS" });
    store.refresh();
    const fmOf = (filePath: string) => vault.files.get(filePath)!.frontmatter;
    const at = (text: string) => Date.parse(text);

    const issue = await store.createIssue({ title: "Work", status: "todo" });
    await store.updateIssue(issue.id, {
      createdAt: at("2026-03-01T09:00:00"),
      completedAt: at("2026-03-09T09:00:00"),
    });
    expect(fmOf(issue.filePath).created).toBe("2026-03-01T09:00:00");
    expect(fmOf(issue.filePath).completed).toBeUndefined();

    const done = await store.updateIssue(issue.id, {
      status: "done",
      startedAt: at("2026-03-02T09:00:00"),
      completedAt: at("2026-03-05T09:00:00"),
    });
    expect(fmOf(issue.filePath).started).toBe("2026-03-02T09:00:00");
    expect(fmOf(issue.filePath).completed).toBe("2026-03-05T09:00:00");
    expect(done!.completedAt).toBe(at("2026-03-05T09:00:00"));

    await store.updateIssue(issue.id, { startedAt: null });
    expect(fmOf(issue.filePath).started).toBeUndefined();
    expect(fmOf(issue.filePath).completed).toBe("2026-03-05T09:00:00");
  });

  it("moves into done without renumbering other done notes", async () => {
    const vault = new MemoryVaultAdapter();
    vault.seedFile("Tracker/Issues/ISS-1 Manual.md", {
      type: "issue",
      id: "ISS-1",
      title: "Hand-made done note without order",
      status: "done",
    });
    const store = new TrackerStore(vault, { rootFolder: "Tracker", issuePrefix: "ISS" });
    store.refresh();
    const manual = vault.files.get("Tracker/Issues/ISS-1 Manual.md")!;
    const manualMtime = manual.mtime;

    const issue = await store.createIssue({ title: "Work", status: "todo" });
    await store.moveIssue(issue.id, "done", 0);

    expect(manual.mtime).toBe(manualMtime);
    expect(manual.frontmatter.order).toBeUndefined();
    expect(vault.files.get(issue.filePath)!.frontmatter.status).toBe("done");
  });

  it("keeps a hand-written `completed` value on edits that keep the status", async () => {
    const vault = new MemoryVaultAdapter();
    vault.seedFile("Tracker/Issues/ISS-1 Legacy.md", {
      type: "issue",
      id: "ISS-1",
      title: "Legacy",
      status: "done",
      completed: "2026-01-02",
    });
    const store = new TrackerStore(vault, { rootFolder: "Tracker", issuePrefix: "ISS" });
    store.refresh();

    await store.updateIssue("ISS-1", { title: "Legacy renamed" });
    expect(vault.files.get("Tracker/Issues/ISS-1 Legacy.md")!.frontmatter.completed).toBe(
      "2026-01-02",
    );
  });
});

describe("TrackerStore CRUD and Kanban moves", () => {
  it("creates initiative -> project -> issues, preserves body and custom frontmatter on update, and survives file renames", async () => {
    const vault = new MemoryVaultAdapter();
    vault.seedFile("Notes/Unrelated.md", { type: "issue", id: "EXT-1", title: "Outside root" });

    const store = new TrackerStore(vault, { rootFolder: "Tracker", issuePrefix: "ISS" });
    store.refresh();
    expect(store.getSnapshot().issues).toHaveLength(0);

    const ini = await store.createInitiative({ title: "Q2 Roadmap", status: "active" });
    const prj = await store.createProject({
      title: "Tracker Core",
      initiativeId: ini.id,
      status: "progressing",
    });
    const iss1 = await store.createIssue({
      title: "Build board",
      status: "todo",
      priority: "high",
      labels: ["ui", "kanban"],
      projectId: prj.id,
      body: "Original markdown body",
    });

    // Inject a custom frontmatter field to ensure updates do not clobber user fields.
    vault.files.get(iss1.filePath)!.frontmatter.customOwner = "loegnah";

    await store.updateIssue(iss1.id, {
      priority: "urgent",
      labels: ["ui", "kanban", "p0"],
    });

    const stored = vault.files.get(iss1.filePath)!;
    expect(stored.frontmatter.customOwner).toBe("loegnah");
    expect(stored.body).toBe("\nOriginal markdown body\n");
    expect(stored.frontmatter.priority).toBe("urgent");
    expect(stored.frontmatter.labels).toEqual(["ui", "kanban", "p0"]);

    // Rename the project file externally; ID-based link must stay intact after refresh.
    vault.renameFile(prj.filePath, "Tracker/Projects/Renamed Project File.md");
    const refreshed = store.refresh();
    expect(
      getIssuesInScope(refreshed, { kind: "project", projectId: prj.id }).map((i) => i.id),
    ).toEqual([iss1.id]);
    expect(
      getIssuesInScope(refreshed, { kind: "initiative", initiativeId: ini.id }).map((i) => i.id),
    ).toEqual([iss1.id]);
  });

  it("moves issues across statuses and reorders within a column", async () => {
    const vault = new MemoryVaultAdapter();
    const store = new TrackerStore(vault, { rootFolder: "Tracker", issuePrefix: "ISS" });
    store.refresh();

    const a = await store.createIssue({ title: "First", status: "todo" });
    const b = await store.createIssue({ title: "Second", status: "todo" });
    const c = await store.createIssue({ title: "Third", status: "backlog" });

    // Move c into todo between a and b.
    await store.moveIssue(c.id, "todo", 1);
    let grouped = groupIssuesByStatus(store.getSnapshot().issues);
    expect(grouped.todo.map((i) => i.id)).toEqual([a.id, c.id, b.id]);
    expect(grouped.backlog).toEqual([]);

    // Reorder b to top of todo.
    await store.moveIssue(b.id, "todo", 0);
    grouped = groupIssuesByStatus(store.getSnapshot().issues);
    expect(grouped.todo.map((i) => i.id)).toEqual([b.id, a.id, c.id]);

    // Move a to progressing and verify persistence via refresh from vault.
    await store.moveIssue(a.id, "progressing", 0);
    const reloaded = store.refresh();
    const reloadedGrouped = groupIssuesByStatus(reloaded.issues);
    expect(reloadedGrouped.progressing.map((i) => i.id)).toEqual([a.id]);
    expect(reloadedGrouped.todo.map((i) => i.id)).toEqual([b.id, c.id]);
  });

  it("handles deleting a project cleanly by leaving its issues unassigned", async () => {
    const vault = new MemoryVaultAdapter();
    const store = new TrackerStore(vault, { rootFolder: "Tracker", issuePrefix: "ISS" });
    store.refresh();

    const prj = await store.createProject({ title: "Temp Project" });
    const iss = await store.createIssue({ title: "Orphaned task", projectId: prj.id });

    expect(await store.deleteEntity("project", prj.id)).toBe(true);
    const remaining = store.getSnapshot().issues.find((i) => i.id === iss.id);
    expect(remaining?.projectRef).toBeNull();
  });

  it("removes the project link from every issue that referenced a deleted project", async () => {
    const vault = new MemoryVaultAdapter();
    const store = new TrackerStore(vault, { rootFolder: "Tracker", issuePrefix: "ISS" });
    store.refresh();

    const doomed = await store.createProject({ title: "Doomed" });
    const kept = await store.createProject({ title: "Kept" });
    const byId = await store.createIssue({ title: "Linked by id", projectId: doomed.id });
    const byTitle = await store.createIssue({ title: "Linked by wikilink" });
    vault.files.get(byTitle.filePath)!.frontmatter.project = "[[Doomed]]";
    const other = await store.createIssue({ title: "Other project", projectId: kept.id });
    store.refresh();

    expect(await store.deleteEntity("project", doomed.id)).toBe(true);

    expect(vault.files.get(byId.filePath)!.frontmatter).not.toHaveProperty("project");
    expect(vault.files.get(byTitle.filePath)!.frontmatter).not.toHaveProperty("project");
    expect(vault.files.get(other.filePath)!.frontmatter.project).toBe(kept.id);
    const projectRefs = (snapshot: ReturnType<typeof store.getSnapshot>) =>
      Object.fromEntries(snapshot.issues.map((i) => [i.id, i.projectRef]));
    const expected = { [byId.id]: null, [byTitle.id]: null, [other.id]: kept.id };
    expect(projectRefs(store.getSnapshot())).toEqual(expected);
    expect(projectRefs(store.refresh())).toEqual(expected);
  });

  it("keeps unlinking the remaining issues when one linked issue cannot be updated", async () => {
    const vault = new MemoryVaultAdapter();
    const store = new TrackerStore(vault, { rootFolder: "Tracker", issuePrefix: "ISS" });
    store.refresh();

    const prj = await store.createProject({ title: "Doomed" });
    const vanished = await store.createIssue({ title: "Vanished", projectId: prj.id });
    const survivor = await store.createIssue({ title: "Survivor", projectId: prj.id });
    vault.files.delete(vanished.filePath);

    await expect(store.deleteEntity("project", prj.id)).rejects.toThrow(vanished.filePath);

    expect(vault.files.get(survivor.filePath)!.frontmatter).not.toHaveProperty("project");
    expect(store.getSnapshot().projects).toHaveLength(0);
    expect(store.getSnapshot().issues.map((i) => [i.id, i.projectRef])).toEqual([
      [survivor.id, null],
    ]);
  });

  it("removes the initiative link from every project that referenced a deleted initiative", async () => {
    const vault = new MemoryVaultAdapter();
    const store = new TrackerStore(vault, { rootFolder: "Tracker", issuePrefix: "ISS" });
    store.refresh();

    const ini = await store.createInitiative({ title: "Sunset" });
    const linked = await store.createProject({ title: "Child", initiativeId: ini.id });

    expect(await store.deleteEntity("initiative", ini.id)).toBe(true);

    expect(vault.files.get(linked.filePath)!.frontmatter).not.toHaveProperty("initiative");
    expect(store.getSnapshot().projects[0].initiativeRef).toBeNull();
    expect(store.refresh().projects[0].initiativeRef).toBeNull();
  });

  it("refreshes snapshot from vault when moveIssue fails on a missing file", async () => {
    const vault = new MemoryVaultAdapter();
    const store = new TrackerStore(vault, { rootFolder: "Tracker", issuePrefix: "ISS" });
    store.refresh();

    const iss = await store.createIssue({ title: "Will disappear", status: "todo" });
    vault.files.delete(iss.filePath);

    await expect(store.moveIssue(iss.id, "done", 0)).rejects.toThrow("File not found");
    expect(store.getSnapshot().issues).toHaveLength(0);
  });

  it("moves projects across statuses and reorders within a column", async () => {
    const vault = new MemoryVaultAdapter();
    const store = new TrackerStore(vault, { rootFolder: "Tracker", issuePrefix: "ISS" });
    store.refresh();

    const p1 = await store.createProject({ title: "Ops", status: "ongoing" });
    const p2 = await store.createProject({ title: "Infra", status: "ongoing" });
    const p3 = await store.createProject({ title: "Migration", status: "planned" });

    await store.moveProject(p3.id, "ongoing", { beforeProjectId: p2.id });
    let grouped = groupProjectsByStatus(store.getSnapshot().projects);
    expect(grouped.ongoing.map((p) => p.id)).toEqual([p1.id, p3.id, p2.id]);
    expect(grouped.planned).toEqual([]);

    await store.moveProject(p2.id, "progressing", 0);
    grouped = groupProjectsByStatus(store.refresh().projects);
    expect(grouped.progressing.map((p) => p.id)).toEqual([p2.id]);
    expect(grouped.ongoing.map((p) => p.id)).toEqual([p1.id, p3.id]);
  });

  it("deduplicates concurrent deleteEntity calls for the same issue", async () => {
    const vault = new MemoryVaultAdapter();
    let deleteCalls = 0;
    let releaseDelete!: () => void;
    const origDelete = vault.deleteFile.bind(vault);
    vault.deleteFile = async (path: string) => {
      deleteCalls += 1;
      await new Promise<void>((resolve) => {
        releaseDelete = resolve;
      });
      await origDelete(path);
    };

    const store = new TrackerStore(vault, { rootFolder: "Tracker", issuePrefix: "ISS" });
    store.refresh();
    const issue = await store.createIssue({ title: "Rapid delete target" });

    const first = store.deleteEntity("issue", issue.id);
    const second = store.deleteEntity("issue", issue.id);
    expect(await second).toBe(false);
    expect(deleteCalls).toBe(1);

    releaseDelete();
    expect(await first).toBe(true);
    expect(store.getSnapshot().issues).toHaveLength(0);
  });
});

describe("TrackerStore areas", () => {
  it("creates an area note, links an initiative to it, and unlinks it when the area is deleted", async () => {
    const vault = new MemoryVaultAdapter();
    const store = new TrackerStore(vault, { rootFolder: "Tracker", issuePrefix: "ISS" });
    store.refresh();
    const fmOf = (filePath: string) => vault.files.get(filePath)!.frontmatter;

    const area = await store.createArea({ title: "Work", description: "Day job" });
    expect(area.id).toBe("AREA-1");
    expect(area.filePath).toBe("Tracker/Areas/AREA-1 Work.md");
    expect(fmOf(area.filePath)).toMatchObject({ type: "area", id: "AREA-1", title: "Work" });

    const initiative = await store.createInitiative({ title: "Ship v2", areaId: area.id });
    expect(fmOf(initiative.filePath).area).toBe("AREA-1");
    expect(store.refresh().initiatives[0].areaRef).toBe("AREA-1");

    await vault.updateFrontmatter(initiative.filePath, (fm) => {
      fm.area = "[[AREA-1]]";
    });
    store.refresh();
    await store.updateInitiative(initiative.id, { status: "planned" });
    expect(fmOf(initiative.filePath).area).toBe("[[AREA-1]]");

    await store.updateInitiative(initiative.id, { areaId: null });
    expect(fmOf(initiative.filePath).area).toBeUndefined();
    await store.updateInitiative(initiative.id, { areaId: area.id });

    expect(await store.deleteEntity("area", area.id)).toBe(true);
    expect(vault.files.has(area.filePath)).toBe(false);
    expect(fmOf(initiative.filePath).area).toBeUndefined();
    expect(store.getSnapshot().initiatives[0].areaRef).toBeNull();
    expect(store.getSnapshot().areas).toEqual([]);
  });
});

describe("TrackerStore issue body", () => {
  it("reads and writes the body and refuses to overwrite an outside edit", async () => {
    const vault = new MemoryVaultAdapter();
    const store = new TrackerStore(vault, { rootFolder: "Tracker", issuePrefix: "ISS" });
    store.refresh();
    const issue = await store.createIssue({ title: "Work", status: "todo", body: "- [ ] first" });
    const bodyOf = () => vault.files.get(issue.filePath)!.body;

    const loaded = await store.readIssueBody(issue.id);
    expect(loaded).toBe("- [ ] first");

    const stored = await store.updateIssueBody(issue.id, loaded, "- [ ] first\n- [x] second\n\n");
    expect(stored).toBe("- [ ] first\n- [x] second");
    expect(bodyOf()).toBe("- [ ] first\n- [x] second");

    vault.files.get(issue.filePath)!.body = "edited in the note";
    await expect(store.updateIssueBody(issue.id, stored, "mine")).rejects.toThrow(
      ISSUE_BODY_CONFLICT_MESSAGE,
    );
    expect(bodyOf()).toBe("edited in the note");

    await expect(store.readIssueBody("ISS-404")).rejects.toThrow("Issue no longer exists.");
  });
});

describe("TrackerStore initiative and project colors", () => {
  it("persists, preserves across unrelated patches, and clears color on initiatives and projects", async () => {
    const vault = new MemoryVaultAdapter();
    const store = new TrackerStore(vault, { rootFolder: "Tracker", issuePrefix: "ISS" });
    store.refresh();
    const fmOf = (filePath: string) => vault.files.get(filePath)!.frontmatter;

    const initiative = await store.createInitiative({ title: "Core", color: "indigo" });
    expect(initiative.color).toBe("indigo");
    expect(fmOf(initiative.filePath).color).toBe("indigo");

    const inheritedProject = await store.createProject({
      title: "Inherited",
      initiativeId: initiative.id,
    });
    expect(inheritedProject.color).toBeNull();
    expect(fmOf(inheritedProject.filePath).color).toBeUndefined();

    const customProject = await store.createProject({
      title: "Custom",
      initiativeId: initiative.id,
      color: "coral",
    });
    expect(customProject.color).toBe("coral");
    expect(fmOf(customProject.filePath).color).toBe("coral");

    await store.updateInitiative(initiative.id, { title: "Core v2" });
    expect(store.getSnapshot().initiatives[0].color).toBe("indigo");
    expect(fmOf(initiative.filePath).color).toBe("indigo");

    await store.updateProject(customProject.id, { status: "progressing" });
    expect(store.getSnapshot().projects.find((p) => p.id === customProject.id)?.color).toBe(
      "coral",
    );
    expect(fmOf(customProject.filePath).color).toBe("coral");

    await store.updateProject(customProject.id, { color: null });
    expect(store.getSnapshot().projects.find((p) => p.id === customProject.id)?.color).toBeNull();
    expect(fmOf(customProject.filePath).color).toBeUndefined();

    await store.updateInitiative(initiative.id, { color: null });
    expect(store.getSnapshot().initiatives[0].color).toBeNull();
    expect(fmOf(initiative.filePath).color).toBeUndefined();
    expect(store.refresh().initiatives[0].color).toBeNull();
  });
});

describe("whenMetadataCacheSettled", () => {
  function fakeMetadataCache() {
    const listeners = new Map<object, () => void>();
    return {
      on(_name: "resolved", callback: () => void) {
        const ref = {};
        listeners.set(ref, callback);
        return ref;
      },
      offref(ref: object) {
        listeners.delete(ref);
      },
      resolve() {
        for (const listener of listeners.values()) listener();
      },
      listenerCount: () => listeners.size,
    };
  }

  it("waits for the metadata cache to resolve and runs only once", () => {
    const cache = fakeMetadataCache();
    let runs = 0;
    whenMetadataCacheSettled(cache as never, () => runs++);
    expect(runs).toBe(0);

    cache.resolve();
    cache.resolve();
    expect(runs).toBe(1);
    expect(cache.listenerCount()).toBe(0);
  });

  it("uses Obsidian's clean-cache hook when it exists, so an idle cache runs at once", () => {
    const cache = {
      ...fakeMetadataCache(),
      onCleanCache: (callback: () => void) => callback(),
    };
    let runs = 0;
    whenMetadataCacheSettled(cache as never, () => runs++);
    expect(runs).toBe(1);
    expect(cache.listenerCount()).toBe(0);
  });
});
