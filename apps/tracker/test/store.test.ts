import { describe, expect, it } from "bun:test";

import { SECRETS_FOLDER_NAME } from "@minutiae/shared/objectFolders";

import { FRONTMATTER_KEYS, type TrackerEntity } from "../src/model";
import { getIssuesInScope, groupIssuesByStatus, groupProjectsByStatus } from "../src/query";
import {
  TrackerStore,
  isFileInFolder,
  ISSUE_BODY_CONFLICT_MESSAGE,
  serializeFrontmatterNote,
  whenMetadataCacheSettled,
} from "../src/store";
import { MemoryVaultAdapter, trackerFrontmatter } from "./memoryVault";

describe("path helpers and YAML serialization", () => {
  it("scopes files strictly under a folder and allows the whole vault when empty", () => {
    expect(isFileInFolder("Tracker/Issues/ISS-1.md", "Tracker")).toBe(true);
    expect(isFileInFolder("Tracker-Extra/ISS-2.md", "Tracker")).toBe(false);
    expect(isFileInFolder("Anywhere/ISS-3.md", "")).toBe(true);
  });

  it("quotes unsafe YAML strings and preserves arrays and body", () => {
    const note = serializeFrontmatterNote(
      trackerFrontmatter({
        type: "issue",
        description: "Fix: drag & drop",
        labels: ["frontend", "urgent:now"],
        order: 1000,
      }),
      "## Details\nBody text",
    );
    expect(note).toContain("mnt_object: issue");
    expect(note).toContain('mnt_description: "Fix: drag & drop"');
    expect(note).toContain('  - "urgent:now"');
    expect(note).toContain("## Details\nBody text");
  });
});

describe("TrackerStore frontmatter keys", () => {
  it("writes every field under mnt_<field> and the type under mnt_object", async () => {
    const vault = new MemoryVaultAdapter();
    const store = new TrackerStore(vault);
    store.refresh();

    const area = await store.createArea({ title: "Work", description: "Day job" });
    const initiative = await store.createInitiative({
      title: "Q4",
      areaId: area.id,
      color: "teal",
    });
    const project = await store.createProject({ title: "Core", initiativeId: initiative.id });
    const issue = await store.createIssue({
      title: "Fix",
      status: "done",
      projectId: project.id,
      related: ["[[Payment revamp]]"],
    });
    await store.updateIssue(issue.id, { priority: "high", labels: ["ui"] });

    const keysOf = (filePath: string) => Object.keys(vault.files.get(filePath)!.frontmatter).sort();
    for (const entity of [area, initiative, project, issue]) {
      expect(keysOf(entity.filePath).every((key) => /^mnt_[a-z]+$/.test(key))).toBe(true);
      expect(vault.files.get(entity.filePath)!.content).toContain(`mnt_object: ${entity.type}`);
    }
    expect(keysOf(area.filePath)).toEqual(["mnt_description", "mnt_object"]);
    expect(vault.files.get(initiative.filePath)!.frontmatter).toMatchObject({
      mnt_area: "[[AREA-1 Work]]",
      mnt_color: "teal",
    });
    expect(vault.files.get(project.filePath)!.frontmatter).toMatchObject({
      mnt_initiative: "[[INI-1 Q4]]",
    });
    expect(keysOf(issue.filePath)).toEqual([
      "mnt_completed",
      "mnt_created",
      "mnt_labels",
      "mnt_object",
      "mnt_order",
      "mnt_priority",
      "mnt_project",
      "mnt_related",
      "mnt_started",
      "mnt_status",
    ]);
  });

  it("keeps mnt_object on create, update and move", async () => {
    const vault = new MemoryVaultAdapter();
    const store = new TrackerStore(vault);
    store.refresh();
    const area = await store.createArea({ title: "Work" });
    const initiative = await store.createInitiative({ title: "Q4", areaId: area.id });
    const project = await store.createProject({ title: "Core", initiativeId: initiative.id });
    const issue = await store.createIssue({ title: "Fix", projectId: project.id });

    const expectObjectKey = (entities: (TrackerEntity | null)[]) => {
      expect(entities.filter((entity) => entity !== null)).toHaveLength(4);
      for (const entity of entities) {
        if (!entity) continue;
        expect(vault.files.get(entity.filePath)!.frontmatter[FRONTMATTER_KEYS.object]).toBe(
          entity.type,
        );
      }
    };
    expectObjectKey([area, initiative, project, issue]);
    expectObjectKey([
      await store.updateArea(area.id, { description: "Day job" }),
      await store.updateInitiative(initiative.id, { description: "Plan" }),
      await store.updateProject(project.id, { description: "Goal" }),
      await store.updateIssue(issue.id, { priority: "high" }),
    ]);
    expectObjectKey([
      area,
      await store.moveInitiative(initiative.id, 0),
      await store.moveProject(project.id, "progressing", 0),
      await store.moveIssue(issue.id, "done", 0),
    ]);
  });
});

describe("TrackerStore object folders", () => {
  it("creates each note directly in minutiae/object/<type>/ with an unchanged file name", async () => {
    const vault = new MemoryVaultAdapter();
    const store = new TrackerStore(vault);
    store.refresh();

    const created = [
      await store.createArea({ title: "Work" }),
      await store.createInitiative({ title: "Q4" }),
      await store.createProject({ title: "Core" }),
      await store.createIssue({ title: "Fix: drag/drop" }),
    ];

    expect(created.map((entity) => entity.filePath)).toEqual([
      "minutiae/object/area/AREA-1 Work.md",
      "minutiae/object/initiative/INI-1 Q4.md",
      "minutiae/object/project/PRJ-1 Core.md",
      "minutiae/object/issue/ISS-1 Fix drag drop.md",
    ]);
    expect(store.refresh().issues.map((item) => item.filePath)).toEqual([
      "minutiae/object/issue/ISS-1 Fix drag drop.md",
    ]);
  });

  it("creates the type folder and an object.json that lists the tracker", async () => {
    const vault = new MemoryVaultAdapter();
    const store = new TrackerStore(vault);
    store.refresh();

    await store.createIssue({ title: "Fix" });
    await store.createIssue({ title: "Second" });

    expect(vault.folders.has("minutiae/object/issue")).toBe(true);
    expect(JSON.parse(vault.textFiles.get("minutiae/object/issue/object.json")!)).toEqual({
      usedBy: ["tracker"],
      idPrefix: "ISS",
    });
    expect(vault.textFiles.has("minutiae/object/project/object.json")).toBe(false);
  });

  it("numbers a new note after every note name in the type folder with the object.json prefix", async () => {
    const vault = new MemoryVaultAdapter();
    vault.seedTextFile(
      "minutiae/object/issue/object.json",
      '{"usedBy":["atlas"],"idPrefix":"BUG"}',
    );
    vault.seedFile(`minutiae/object/issue/${SECRETS_FOLDER_NAME}/BUG-7 Key.md`, {});
    vault.seedFile("minutiae/object/issue/BUG-3 Crash.md", trackerFrontmatter({ type: "issue" }));
    vault.seedFile(
      "minutiae/object/issue/ISS-40 Old prefix.md",
      trackerFrontmatter({ type: "issue" }),
    );
    vault.seedFile("minutiae/object/project/BUG-99 Elsewhere.md", {});
    const store = new TrackerStore(vault);
    store.refresh();

    const issue = await store.createIssue({ title: "Fresh" });

    expect(issue).toMatchObject({ id: "BUG-8", title: "Fresh" });
    expect(issue.filePath).toBe("minutiae/object/issue/BUG-8 Fresh.md");
    expect(JSON.parse(vault.textFiles.get("minutiae/object/issue/object.json")!)).toEqual({
      usedBy: ["atlas", "tracker"],
      idPrefix: "BUG",
    });
  });

  it("adds the tracker to an existing object.json and keeps its other entries", async () => {
    const vault = new MemoryVaultAdapter();
    vault.seedTextFile(
      "minutiae/object/project/object.json",
      '{"usedBy": ["atlas"], "label": "Projects"}',
    );
    const listedAlready = '{"usedBy":["tracker","atlas"],"idPrefix":"AREA"}';
    vault.seedTextFile("minutiae/object/area/object.json", listedAlready);
    const store = new TrackerStore(vault);
    store.refresh();

    await store.createProject({ title: "Core" });
    await store.createArea({ title: "Work" });

    expect(JSON.parse(vault.textFiles.get("minutiae/object/project/object.json")!)).toEqual({
      usedBy: ["atlas", "tracker"],
      label: "Projects",
      idPrefix: "PRJ",
    });
    expect(vault.textFiles.get("minutiae/object/area/object.json")).toBe(listedAlready);
  });

  it("leaves an invalid object.json alone and creates no note", async () => {
    const vault = new MemoryVaultAdapter();
    vault.seedTextFile("minutiae/object/issue/object.json", '{"usedBy": "atlas"}');
    const store = new TrackerStore(vault);
    store.refresh();

    await expect(store.createIssue({ title: "Fix" })).rejects.toThrow(
      "minutiae/object/issue/object.json is not valid",
    );
    expect(vault.textFiles.get("minutiae/object/issue/object.json")).toBe('{"usedBy": "atlas"}');
    expect(vault.files.size).toBe(0);
  });

  it("reads notes in secrets/ and ignores notes in another folder or of another type", () => {
    const vault = new MemoryVaultAdapter();
    vault.seedFile(
      `minutiae/object/issue/${SECRETS_FOLDER_NAME}/ISS-1 Token.md`,
      trackerFrontmatter({ type: "issue" }),
    );
    vault.seedFile("minutiae/object/issue/ISS-2 Board.md", trackerFrontmatter({ type: "issue" }));
    vault.seedFile("Tracker/Issues/ISS-3 Old.md", trackerFrontmatter({ type: "issue" }));
    vault.seedFile(
      "minutiae/object/project/ISS-4 Misfiled.md",
      trackerFrontmatter({ type: "issue" }),
    );
    vault.seedFile("minutiae/object/issue/PRJ-1 Wrong.md", trackerFrontmatter({ type: "project" }));
    const store = new TrackerStore(vault);

    const snapshot = store.refresh();

    expect(snapshot.issues.map((item) => item.id).sort()).toEqual(["ISS-1", "ISS-2"]);
    expect(snapshot.projects).toEqual([]);
  });
});

describe("TrackerStore related links", () => {
  const RELATED = FRONTMATTER_KEYS.related;

  it("writes related links on create for every entity type and reads them back", async () => {
    const vault = new MemoryVaultAdapter();
    const store = new TrackerStore(vault);
    store.refresh();
    const related = ["[[Payment revamp]]", "[[Specs/API|API]]"];

    const created = [
      await store.createArea({ title: "Work", related }),
      await store.createInitiative({ title: "Q4", related }),
      await store.createProject({ title: "Core", related }),
      await store.createIssue({ title: "Fix", related }),
    ];
    const plain = await store.createIssue({ title: "No links" });

    for (const entity of created) {
      expect(entity.related).toEqual(related);
      expect(vault.files.get(entity.filePath)!.frontmatter[RELATED]).toEqual(related);
      expect(vault.files.get(entity.filePath)!.content).toContain('  - "[[Payment revamp]]"');
    }
    expect(vault.files.get(plain.filePath)!.frontmatter).not.toHaveProperty(RELATED);
    const snapshot = store.refresh();
    for (const entity of [...snapshot.areas, ...snapshot.initiatives, ...snapshot.projects]) {
      expect(entity.related).toEqual(related);
    }
    expect(snapshot.issues.find((item) => item.id === "ISS-1")!.related).toEqual(related);
  });

  it("adds and removes only the named links and keeps every other entry as written", async () => {
    const vault = new MemoryVaultAdapter();
    const path = "minutiae/object/issue/ISS-1 Fix.md";
    vault.seedFile(
      path,
      trackerFrontmatter({
        type: "issue",
        related: ["[[A]]", "[[B|Bee]]"],
      }),
    );
    const store = new TrackerStore(vault);
    store.refresh();
    // Written in the note after the snapshot was taken, so the store has never seen them.
    vault.files.get(path)!.frontmatter[RELATED] = ["[[A]]", "[[B|Bee]]", 7, "[[Outside]]"];

    const updated = await store.updateIssue("ISS-1", {
      relatedChanges: { added: ["[[C]]", "[[Outside]]"], removed: ["[[A]]"] },
    });

    expect(vault.files.get(path)!.frontmatter[RELATED]).toEqual([
      "[[B|Bee]]",
      7,
      "[[Outside]]",
      "[[C]]",
    ]);
    expect(updated!.related).toEqual(["[[B|Bee]]", "[[Outside]]", "[[C]]"]);

    await store.updateIssue("ISS-1", {
      relatedChanges: { added: [], removed: ["[[B|Bee]]", "[[Outside]]", "[[C]]"] },
    });
    expect(vault.files.get(path)!.frontmatter[RELATED]).toEqual([7]);
  });

  it("removes the key when the last link goes and leaves it alone without link changes", async () => {
    const vault = new MemoryVaultAdapter();
    const path = "minutiae/object/project/PRJ-1 Core.md";
    vault.seedFile(path, trackerFrontmatter({ type: "project", related: "[[Only]]" }));
    const store = new TrackerStore(vault);
    store.refresh();
    expect(store.getSnapshot().projects[0].related).toEqual(["[[Only]]"]);

    await store.updateProject("PRJ-1", { title: "Core" });
    await store.updateProject("PRJ-1", { relatedChanges: { added: [], removed: [] } });
    expect(vault.files.get(path)!.frontmatter[RELATED]).toBe("[[Only]]");

    const updated = await store.updateProject("PRJ-1", {
      relatedChanges: { added: [], removed: ["[[Only]]"] },
    });
    expect(vault.files.get(path)!.frontmatter).not.toHaveProperty(RELATED);
    expect(updated!.related).toEqual([]);
  });

  it("applies link changes on area and initiative updates", async () => {
    const vault = new MemoryVaultAdapter();
    vault.seedFile(
      "minutiae/object/area/AREA-1 Work.md",
      trackerFrontmatter({ type: "area", related: ["[[Keep]]"] }),
    );
    vault.seedFile(
      "minutiae/object/initiative/INI-1 Q4.md",
      trackerFrontmatter({ type: "initiative", related: ["[[Keep]]", "[[Drop]]"] }),
    );
    const store = new TrackerStore(vault);
    store.refresh();

    const area = await store.updateArea("AREA-1", {
      relatedChanges: { added: ["[[New]]"], removed: [] },
    });
    const initiative = await store.updateInitiative("INI-1", {
      relatedChanges: { added: [], removed: ["[[Drop]]"] },
    });

    expect(area!.related).toEqual(["[[Keep]]", "[[New]]"]);
    expect(initiative!.related).toEqual(["[[Keep]]"]);
    expect(vault.files.get("minutiae/object/initiative/INI-1 Q4.md")!.frontmatter[RELATED]).toEqual(
      ["[[Keep]]"],
    );
  });
});

describe("TrackerStore new issue status", () => {
  it("stores backlog when no status is given and keeps an explicit one", async () => {
    const vault = new MemoryVaultAdapter();
    const store = new TrackerStore(vault);
    store.refresh();

    const plain = await store.createIssue({ title: "No status" });
    const explicit = await store.createIssue({ title: "Planned", status: "todo" });

    expect(plain.status).toBe("backlog");
    expect(vault.files.get(plain.filePath)!.frontmatter[FRONTMATTER_KEYS.status]).toBe("backlog");
    expect(explicit.status).toBe("todo");
  });
});

describe("TrackerStore completion time", () => {
  const STORED_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/;

  it("records `completed` on entering done and clears it on leaving", async () => {
    const vault = new MemoryVaultAdapter();
    const store = new TrackerStore(vault);
    store.refresh();
    const fmOf = (filePath: string) => vault.files.get(filePath)!.frontmatter;
    const issueOf = (id: string) => store.getSnapshot().issues.find((i) => i.id === id)!;

    const created = await store.createIssue({ title: "Born done", status: "done" });
    expect(fmOf(created.filePath)[FRONTMATTER_KEYS.completed]).toMatch(STORED_TIME);

    const issue = await store.createIssue({ title: "Work", status: "todo" });
    expect(fmOf(issue.filePath)[FRONTMATTER_KEYS.completed]).toBeUndefined();

    await store.moveIssue(issue.id, "done");
    const stored = fmOf(issue.filePath)[FRONTMATTER_KEYS.completed] as string;
    expect(stored).toMatch(STORED_TIME);
    expect(issueOf(issue.id).completedAt).toBe(Date.parse(stored));

    await store.updateIssue(issue.id, { priority: "high" });
    expect(fmOf(issue.filePath)[FRONTMATTER_KEYS.completed]).toBe(stored);

    await store.updateIssue(issue.id, { status: "todo" });
    expect(fmOf(issue.filePath)[FRONTMATTER_KEYS.completed]).toBeUndefined();
    expect(issueOf(issue.id).completedAt).toBeNull();

    await store.updateIssue(issue.id, { status: "done" });
    expect(fmOf(issue.filePath)[FRONTMATTER_KEYS.completed]).toMatch(STORED_TIME);
    expect(store.refresh().issues.find((i) => i.id === issue.id)!.completedAt).toBe(
      issueOf(issue.id).completedAt,
    );
  });

  it("records `created` once and `started` on the first move into progressing or done", async () => {
    const vault = new MemoryVaultAdapter();
    const store = new TrackerStore(vault);
    store.refresh();
    const fmOf = (filePath: string) => vault.files.get(filePath)!.frontmatter;
    const issueOf = (id: string) => store.getSnapshot().issues.find((i) => i.id === id)!;

    const issue = await store.createIssue({ title: "Work", status: "todo" });
    const created = fmOf(issue.filePath)[FRONTMATTER_KEYS.created] as string;
    expect(created).toMatch(STORED_TIME);
    expect(issueOf(issue.id).createdAt).toBe(Date.parse(created));
    expect(fmOf(issue.filePath)[FRONTMATTER_KEYS.started]).toBeUndefined();

    await store.updateIssue(issue.id, { status: "backlog" });
    expect(fmOf(issue.filePath)[FRONTMATTER_KEYS.started]).toBeUndefined();

    await store.moveIssue(issue.id, "progressing");
    const started = fmOf(issue.filePath)[FRONTMATTER_KEYS.started] as string;
    expect(started).toMatch(STORED_TIME);
    expect(issueOf(issue.id).startedAt).toBe(Date.parse(started));

    vault.files.get(issue.filePath)!.frontmatter[FRONTMATTER_KEYS.started] = "2026-01-02T03:04:05";
    store.refresh();
    await store.moveIssue(issue.id, "todo");
    await store.updateIssue(issue.id, { status: "done" });
    expect(fmOf(issue.filePath)[FRONTMATTER_KEYS.started]).toBe("2026-01-02T03:04:05");
    expect(fmOf(issue.filePath)[FRONTMATTER_KEYS.created]).toBe(created);
    expect(store.refresh().issues.find((i) => i.id === issue.id)!.startedAt).toBe(
      Date.parse("2026-01-02T03:04:05"),
    );

    vault.seedFile(
      "minutiae/object/issue/ISS-9 Legacy.md",
      trackerFrontmatter({
        type: "issue",
        status: "progressing",
      }),
    );
    store.refresh();
    await store.updateIssue("ISS-9", { title: "Legacy renamed" });
    await store.moveIssue("ISS-9", "progressing", 0);
    expect(
      vault.files.get("minutiae/object/issue/ISS-9 Legacy renamed.md")!.frontmatter[
        FRONTMATTER_KEYS.started
      ],
    ).toBeUndefined();

    const bornDone = await store.createIssue({ title: "Born done", status: "done" });
    expect(fmOf(bornDone.filePath)[FRONTMATTER_KEYS.started]).toMatch(STORED_TIME);
  });

  it("applies explicit dates over the automatic ones and ignores completion unless done", async () => {
    const vault = new MemoryVaultAdapter();
    const store = new TrackerStore(vault);
    store.refresh();
    const fmOf = (filePath: string) => vault.files.get(filePath)!.frontmatter;
    const at = (text: string) => Date.parse(text);

    const issue = await store.createIssue({ title: "Work", status: "todo" });
    await store.updateIssue(issue.id, {
      createdAt: at("2026-03-01T09:00:00"),
      completedAt: at("2026-03-09T09:00:00"),
    });
    expect(fmOf(issue.filePath)[FRONTMATTER_KEYS.created]).toBe("2026-03-01T09:00:00");
    expect(fmOf(issue.filePath)[FRONTMATTER_KEYS.completed]).toBeUndefined();

    const done = await store.updateIssue(issue.id, {
      status: "done",
      startedAt: at("2026-03-02T09:00:00"),
      completedAt: at("2026-03-05T09:00:00"),
    });
    expect(fmOf(issue.filePath)[FRONTMATTER_KEYS.started]).toBe("2026-03-02T09:00:00");
    expect(fmOf(issue.filePath)[FRONTMATTER_KEYS.completed]).toBe("2026-03-05T09:00:00");
    expect(done!.completedAt).toBe(at("2026-03-05T09:00:00"));

    await store.updateIssue(issue.id, { startedAt: null });
    expect(fmOf(issue.filePath)[FRONTMATTER_KEYS.started]).toBeUndefined();
    expect(fmOf(issue.filePath)[FRONTMATTER_KEYS.completed]).toBe("2026-03-05T09:00:00");
  });

  it("moves into done without renumbering other done notes", async () => {
    const vault = new MemoryVaultAdapter();
    vault.seedFile(
      "minutiae/object/issue/ISS-1 Hand-made done note without order.md",
      trackerFrontmatter({
        type: "issue",
        status: "done",
      }),
    );
    const store = new TrackerStore(vault);
    store.refresh();
    const manual = vault.files.get(
      "minutiae/object/issue/ISS-1 Hand-made done note without order.md",
    )!;
    const manualMtime = manual.mtime;

    const issue = await store.createIssue({ title: "Work", status: "todo" });
    await store.moveIssue(issue.id, "done", 0);

    expect(manual.mtime).toBe(manualMtime);
    expect(manual.frontmatter[FRONTMATTER_KEYS.order]).toBeUndefined();
    expect(vault.files.get(issue.filePath)!.frontmatter[FRONTMATTER_KEYS.status]).toBe("done");
  });

  it("keeps a hand-written `completed` value on edits that keep the status", async () => {
    const vault = new MemoryVaultAdapter();
    vault.seedFile(
      "minutiae/object/issue/ISS-1 Legacy.md",
      trackerFrontmatter({
        type: "issue",
        status: "done",
        completed: "2026-01-02",
      }),
    );
    const store = new TrackerStore(vault);
    store.refresh();

    await store.updateIssue("ISS-1", { title: "Legacy renamed" });
    expect(
      vault.files.get("minutiae/object/issue/ISS-1 Legacy renamed.md")!.frontmatter[
        FRONTMATTER_KEYS.completed
      ],
    ).toBe("2026-01-02");
  });
});

describe("TrackerStore CRUD and Kanban moves", () => {
  it("creates initiative -> project -> issues, preserves body and custom frontmatter on update, and survives file renames", async () => {
    const vault = new MemoryVaultAdapter();
    vault.seedFile("Notes/Unrelated.md", trackerFrontmatter({ type: "issue" }));

    const store = new TrackerStore(vault);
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
    expect(stored.frontmatter[FRONTMATTER_KEYS.priority]).toBe("urgent");
    expect(stored.frontmatter[FRONTMATTER_KEYS.labels]).toEqual(["ui", "kanban", "p0"]);

    // Rename the project file outside the tracker; the wikilink follows the file.
    await vault.renameFile(prj.filePath, "minutiae/object/project/PRJ-1 Renamed Project File.md");
    const refreshed = store.refresh();
    expect(refreshed.projects[0]).toMatchObject({ id: prj.id, title: "Renamed Project File" });
    expect(
      getIssuesInScope(refreshed, { kind: "project", projectId: prj.id }).map((i) => i.id),
    ).toEqual([iss1.id]);
    expect(
      getIssuesInScope(refreshed, { kind: "initiative", initiativeId: ini.id }).map((i) => i.id),
    ).toEqual([iss1.id]);
  });

  it("moves issues across statuses and reorders within a column", async () => {
    const vault = new MemoryVaultAdapter();
    const store = new TrackerStore(vault);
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
    const store = new TrackerStore(vault);
    store.refresh();

    const prj = await store.createProject({ title: "Temp Project" });
    const iss = await store.createIssue({ title: "Orphaned task", projectId: prj.id });

    expect(await store.deleteEntity("project", prj.id)).toBe(true);
    const remaining = store.getSnapshot().issues.find((i) => i.id === iss.id);
    expect(remaining?.projectRef).toBeNull();
  });

  it("removes the project link from every issue that referenced a deleted project", async () => {
    const vault = new MemoryVaultAdapter();
    const store = new TrackerStore(vault);
    store.refresh();

    const doomed = await store.createProject({ title: "Doomed" });
    const kept = await store.createProject({ title: "Kept" });
    const byId = await store.createIssue({ title: "Linked by id", projectId: doomed.id });
    const byTitle = await store.createIssue({ title: "Linked by wikilink" });
    vault.files.get(byTitle.filePath)!.frontmatter[FRONTMATTER_KEYS.project] = "[[Doomed]]";
    const other = await store.createIssue({ title: "Other project", projectId: kept.id });
    store.refresh();

    expect(await store.deleteEntity("project", doomed.id)).toBe(true);

    expect(vault.files.get(byId.filePath)!.frontmatter).not.toHaveProperty(
      FRONTMATTER_KEYS.project,
    );
    expect(vault.files.get(byTitle.filePath)!.frontmatter).not.toHaveProperty(
      FRONTMATTER_KEYS.project,
    );
    expect(vault.files.get(other.filePath)!.frontmatter[FRONTMATTER_KEYS.project]).toBe(
      "[[PRJ-2 Kept]]",
    );
    const projectRefs = (snapshot: ReturnType<typeof store.getSnapshot>) =>
      Object.fromEntries(snapshot.issues.map((i) => [i.id, i.projectRef]));
    const expected = { [byId.id]: null, [byTitle.id]: null, [other.id]: "PRJ-2 Kept" };
    expect(projectRefs(store.getSnapshot())).toEqual(expected);
    expect(projectRefs(store.refresh())).toEqual(expected);
  });

  it("keeps unlinking the remaining issues when one linked issue cannot be updated", async () => {
    const vault = new MemoryVaultAdapter();
    const store = new TrackerStore(vault);
    store.refresh();

    const prj = await store.createProject({ title: "Doomed" });
    const vanished = await store.createIssue({ title: "Vanished", projectId: prj.id });
    const survivor = await store.createIssue({ title: "Survivor", projectId: prj.id });
    vault.files.delete(vanished.filePath);

    await expect(store.deleteEntity("project", prj.id)).rejects.toThrow(vanished.filePath);

    expect(vault.files.get(survivor.filePath)!.frontmatter).not.toHaveProperty(
      FRONTMATTER_KEYS.project,
    );
    expect(store.getSnapshot().projects).toHaveLength(0);
    expect(store.getSnapshot().issues.map((i) => [i.id, i.projectRef])).toEqual([
      [survivor.id, null],
    ]);
  });

  it("removes the initiative link from every project that referenced a deleted initiative", async () => {
    const vault = new MemoryVaultAdapter();
    const store = new TrackerStore(vault);
    store.refresh();

    const ini = await store.createInitiative({ title: "Sunset" });
    const linked = await store.createProject({ title: "Child", initiativeId: ini.id });

    expect(await store.deleteEntity("initiative", ini.id)).toBe(true);

    expect(vault.files.get(linked.filePath)!.frontmatter).not.toHaveProperty(
      FRONTMATTER_KEYS.initiative,
    );
    expect(store.getSnapshot().projects[0].initiativeRef).toBeNull();
    expect(store.refresh().projects[0].initiativeRef).toBeNull();
  });

  it("refreshes snapshot from vault when moveIssue fails on a missing file", async () => {
    const vault = new MemoryVaultAdapter();
    const store = new TrackerStore(vault);
    store.refresh();

    const iss = await store.createIssue({ title: "Will disappear", status: "todo" });
    vault.files.delete(iss.filePath);

    await expect(store.moveIssue(iss.id, "done", 0)).rejects.toThrow("File not found");
    expect(store.getSnapshot().issues).toHaveLength(0);
  });

  it("reorders initiatives, keeps the order after refresh, and appends new ones last", async () => {
    const vault = new MemoryVaultAdapter();
    const store = new TrackerStore(vault);
    store.refresh();

    const i1 = await store.createInitiative({ title: "Core" });
    const i2 = await store.createInitiative({ title: "Growth" });
    const i3 = await store.createInitiative({ title: "Ops" });

    await store.moveInitiative(i3.id, 0);
    expect(store.getSnapshot().initiatives.map((i) => i.id)).toEqual([i3.id, i1.id, i2.id]);
    expect(store.refresh().initiatives.map((i) => i.id)).toEqual([i3.id, i1.id, i2.id]);

    await store.moveInitiative(i1.id, 2);
    const i4 = await store.createInitiative({ title: "Later" });
    expect(store.refresh().initiatives.map((i) => i.id)).toEqual([i3.id, i2.id, i1.id, i4.id]);
  });

  it("moves projects across statuses and reorders within a column", async () => {
    const vault = new MemoryVaultAdapter();
    const store = new TrackerStore(vault);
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

    const store = new TrackerStore(vault);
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
    const store = new TrackerStore(vault);
    store.refresh();
    const fmOf = (filePath: string) => vault.files.get(filePath)!.frontmatter;

    const area = await store.createArea({ title: "Work", description: "Day job" });
    expect(area.id).toBe("AREA-1");
    expect(area.filePath).toBe("minutiae/object/area/AREA-1 Work.md");
    expect(fmOf(area.filePath)).toEqual(
      trackerFrontmatter({ type: "area", description: "Day job" }),
    );

    const initiative = await store.createInitiative({ title: "Ship v2", areaId: area.id });
    expect(fmOf(initiative.filePath)[FRONTMATTER_KEYS.area]).toBe("[[AREA-1 Work]]");
    expect(store.refresh().initiatives[0].areaRef).toBe("AREA-1 Work");

    await vault.updateFrontmatter(initiative.filePath, (fm) => {
      fm[FRONTMATTER_KEYS.area] = "[[AREA-1]]";
    });
    store.refresh();
    await store.updateInitiative(initiative.id, { status: "planned" });
    expect(fmOf(initiative.filePath)[FRONTMATTER_KEYS.area]).toBe("[[AREA-1]]");

    await store.updateInitiative(initiative.id, { areaId: null });
    expect(fmOf(initiative.filePath)[FRONTMATTER_KEYS.area]).toBeUndefined();
    await store.updateInitiative(initiative.id, { areaId: area.id });

    expect(await store.deleteEntity("area", area.id)).toBe(true);
    expect(vault.files.has(area.filePath)).toBe(false);
    expect(fmOf(initiative.filePath)[FRONTMATTER_KEYS.area]).toBeUndefined();
    expect(store.getSnapshot().initiatives[0].areaRef).toBeNull();
    expect(store.getSnapshot().areas).toEqual([]);
  });
});

describe("TrackerStore titles and relation links", () => {
  it("renames the note for a new title, keeps the id, and moves child links with it", async () => {
    const vault = new MemoryVaultAdapter();
    vault.seedFile(
      `minutiae/object/project/${SECRETS_FOLDER_NAME}/PRJ-1 Core.md`,
      trackerFrontmatter({ type: "project", status: "progressing" }),
    );
    vault.seedFile(
      "minutiae/object/issue/ISS-1 Fix.md",
      trackerFrontmatter({ type: "issue", project: "[[PRJ-1 Core]]" }),
    );
    const store = new TrackerStore(vault);
    store.refresh();

    const project = await store.updateProject("PRJ-1", { title: "Core / v2" });
    const issue = await store.updateIssue("ISS-1", { title: "Fix board", priority: "high" });

    expect(project).toMatchObject({
      id: "PRJ-1",
      title: "Core v2",
      filePath: `minutiae/object/project/${SECRETS_FOLDER_NAME}/PRJ-1 Core v2.md`,
    });
    expect(issue).toMatchObject({ id: "ISS-1", title: "Fix board", projectRef: "PRJ-1 Core" });
    expect([...vault.files.keys()].sort()).toEqual([
      "minutiae/object/issue/ISS-1 Fix board.md",
      `minutiae/object/project/${SECRETS_FOLDER_NAME}/PRJ-1 Core v2.md`,
    ]);
    const issueNote = vault.files.get("minutiae/object/issue/ISS-1 Fix board.md")!;
    expect(issueNote.frontmatter[FRONTMATTER_KEYS.project]).toBe("[[PRJ-1 Core v2]]");
    const refreshed = store.refresh();
    expect(refreshed.issues[0]).toMatchObject({ title: "Fix board", priority: "high" });
    expect(getIssuesInScope(refreshed, { kind: "project", projectId: "PRJ-1" })).toHaveLength(1);
  });

  it("refuses a title whose file name another note already has", async () => {
    const vault = new MemoryVaultAdapter();
    vault.seedFile("minutiae/object/issue/ISS-1 Fix.md", trackerFrontmatter({ type: "issue" }));
    vault.seedFile("minutiae/object/issue/ISS-1 Other.md", {});
    const store = new TrackerStore(vault);
    store.refresh();

    await expect(store.updateIssue("ISS-1", { title: "Other" })).rejects.toThrow(
      "minutiae/object/issue/ISS-1 Other.md already exists",
    );
    expect(vault.files.has("minutiae/object/issue/ISS-1 Fix.md")).toBe(true);
  });

  it("writes relations as wikilinks, keeps an unknown ref as given, and leaves an omitted one alone", async () => {
    const vault = new MemoryVaultAdapter();
    const store = new TrackerStore(vault);
    store.refresh();
    const fmOf = (filePath: string) => vault.files.get(filePath)!.frontmatter;

    const core = await store.createProject({ title: "Core" });
    const growth = await store.createProject({ title: "Growth" });
    const issue = await store.createIssue({ title: "Fix", projectId: core.id });
    expect(fmOf(issue.filePath)[FRONTMATTER_KEYS.project]).toBe("[[PRJ-1 Core]]");

    vault.files.get(issue.filePath)!.frontmatter[FRONTMATTER_KEYS.project] = "[[PRJ-1 Core|Core]]";
    store.refresh();
    await store.updateIssue(issue.id, { priority: "high" });
    expect(fmOf(issue.filePath)[FRONTMATTER_KEYS.project]).toBe("[[PRJ-1 Core|Core]]");

    const moved = await store.updateIssue(issue.id, { projectId: growth.id });
    expect(fmOf(issue.filePath)[FRONTMATTER_KEYS.project]).toBe("[[PRJ-2 Growth]]");
    expect(moved!.projectRef).toBe("PRJ-2 Growth");

    await store.updateIssue(issue.id, { projectId: "PRJ-404" });
    expect(fmOf(issue.filePath)[FRONTMATTER_KEYS.project]).toBe("PRJ-404");
  });
});

describe("TrackerStore issue body", () => {
  it("reads and writes the body and refuses to overwrite an outside edit", async () => {
    const vault = new MemoryVaultAdapter();
    const store = new TrackerStore(vault);
    store.refresh();
    const issue = await store.createIssue({ title: "Work", status: "todo", body: "- [ ] first" });
    const bodyOf = () => vault.files.get(issue.filePath)!.body;

    const loaded = await store.readEntityBody("issue", issue.id);
    expect(loaded).toBe("- [ ] first");

    const stored = await store.updateEntityBody(
      "issue",
      issue.id,
      loaded,
      "- [ ] first\n- [x] second\n\n",
    );
    expect(stored).toBe("- [ ] first\n- [x] second");
    expect(bodyOf()).toBe("- [ ] first\n- [x] second");

    vault.files.get(issue.filePath)!.body = "edited in the note";
    await expect(store.updateEntityBody("issue", issue.id, stored, "mine")).rejects.toThrow(
      ISSUE_BODY_CONFLICT_MESSAGE,
    );
    expect(bodyOf()).toBe("edited in the note");

    await expect(store.readEntityBody("issue", "ISS-404")).rejects.toThrow(
      "Issue no longer exists.",
    );
  });
});

describe("TrackerStore initiative and project colors", () => {
  it("persists, preserves across unrelated patches, and clears color on initiatives and projects", async () => {
    const vault = new MemoryVaultAdapter();
    const store = new TrackerStore(vault);
    store.refresh();
    const fmOf = (filePath: string) => vault.files.get(filePath)!.frontmatter;

    const initiative = await store.createInitiative({ title: "Core", color: "indigo" });
    expect(initiative.color).toBe("indigo");
    expect(fmOf(initiative.filePath)[FRONTMATTER_KEYS.color]).toBe("indigo");

    const inheritedProject = await store.createProject({
      title: "Inherited",
      initiativeId: initiative.id,
    });
    expect(inheritedProject.color).toBeNull();
    expect(fmOf(inheritedProject.filePath)[FRONTMATTER_KEYS.color]).toBeUndefined();

    const customProject = await store.createProject({
      title: "Custom",
      initiativeId: initiative.id,
      color: "coral",
    });
    expect(customProject.color).toBe("coral");
    expect(fmOf(customProject.filePath)[FRONTMATTER_KEYS.color]).toBe("coral");

    const renamed = await store.updateInitiative(initiative.id, { title: "Core v2" });
    expect(renamed).toMatchObject({
      id: "INI-1",
      filePath: "minutiae/object/initiative/INI-1 Core v2.md",
    });
    expect(store.getSnapshot().initiatives[0].color).toBe("indigo");
    expect(fmOf(renamed!.filePath)[FRONTMATTER_KEYS.color]).toBe("indigo");

    await store.updateProject(customProject.id, { status: "progressing" });
    expect(store.getSnapshot().projects.find((p) => p.id === customProject.id)?.color).toBe(
      "coral",
    );
    expect(fmOf(customProject.filePath)[FRONTMATTER_KEYS.color]).toBe("coral");

    await store.updateProject(customProject.id, { color: null });
    expect(store.getSnapshot().projects.find((p) => p.id === customProject.id)?.color).toBeNull();
    expect(fmOf(customProject.filePath)[FRONTMATTER_KEYS.color]).toBeUndefined();

    await store.updateInitiative(initiative.id, { color: null });
    expect(store.getSnapshot().initiatives[0].color).toBeNull();
    expect(fmOf(renamed!.filePath)[FRONTMATTER_KEYS.color]).toBeUndefined();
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
