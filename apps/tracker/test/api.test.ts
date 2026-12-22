import { describe, expect, it } from "bun:test";

import { createTrackerApi } from "../src/api";
import { FRONTMATTER_KEYS } from "../src/model";
import { TrackerStore } from "../src/store";
import { MemoryVaultAdapter, trackerFrontmatter } from "./memoryVault";

interface SeedNote {
  path: string;
  fields: Record<string, unknown>;
  body?: string;
}

function createVaultAndApi(notes: SeedNote[]) {
  const vault = new MemoryVaultAdapter();
  for (const note of notes) vault.seedFile(note.path, trackerFrontmatter(note.fields), note.body);
  const store = new TrackerStore(vault);
  store.refresh();
  return { vault, api: createTrackerApi(store) };
}

function createApi(notes: SeedNote[]) {
  return createVaultAndApi(notes).api;
}

const hierarchyNotes: SeedNote[] = [
  { path: "minutiae/object/area/AREA-1 Work.md", fields: { type: "area" } },
  {
    path: "minutiae/object/initiative/INI-1 Q4.md",
    fields: { type: "initiative", area: "AREA-1" },
  },
  {
    path: "minutiae/object/project/PRJ-1 Core.md",
    fields: { type: "project", initiative: "INI-1" },
  },
];

describe("createTrackerApi", () => {
  it("lists progressing issues by default in manual order with their ancestry", () => {
    const api = createApi([
      ...hierarchyNotes,
      {
        path: "minutiae/object/issue/ISS-2 Second.md",
        fields: {
          type: "issue",
          status: "progressing",
          order: 2000,
        },
      },
      {
        path: "minutiae/object/issue/ISS-1 First.md",
        fields: {
          type: "issue",
          status: "progressing",
          priority: "high",
          labels: ["mcp"],
          project: "PRJ-1",
          order: 1000,
          started: "2026-12-15T09:30:00",
        },
      },
      {
        path: "minutiae/object/issue/ISS-3 Waiting.md",
        fields: { type: "issue", status: "todo" },
      },
    ]);

    const issues = api.listEntities("issue");

    expect(issues.map((issue) => issue.id)).toEqual(["ISS-1", "ISS-2"]);
    expect(issues[0]).toMatchObject({
      title: "First",
      status: "progressing",
      priority: "high",
      labels: ["mcp"],
      project: { id: "PRJ-1", title: "Core" },
      initiative: { id: "INI-1", title: "Q4" },
      area: { id: "AREA-1", title: "Work" },
      startedAt: new Date(2026, 11, 15, 9, 30).toISOString(),
      completedAt: null,
      filePath: "minutiae/object/issue/ISS-1 First.md",
    });
    expect(issues[1]).toMatchObject({ project: null, initiative: null, area: null });
  });

  it("maps a timestamp outside the Date range to null", () => {
    const api = createApi([
      {
        path: "minutiae/object/issue/ISS-1 A.md",
        fields: { type: "issue", status: "progressing", created: 1e17 },
      },
    ]);

    expect(api.listEntities("issue")[0].createdAt).toBeNull();
  });

  it("filters by the given status", () => {
    const api = createApi([
      {
        path: "minutiae/object/issue/ISS-1 A.md",
        fields: { type: "issue", status: "todo" },
      },
      {
        path: "minutiae/object/issue/ISS-2 B.md",
        fields: { type: "issue", status: "progressing" },
      },
    ]);

    expect(api.listEntities("issue", { status: "todo" }).map((issue) => issue.id)).toEqual([
      "ISS-1",
    ]);
  });

  it("rejects an unknown status and names the valid ones", () => {
    const api = createApi([]);

    expect(() => api.listEntities("issue", { status: "doing" })).toThrow(
      'Unknown issue status "doing". Use one of: backlog, todo, paused, progressing, done, canceled, or "all".',
    );
    expect(api.entitySchemas.issue.status.values).toContain("progressing");
  });

  it("returns an issue with its note body, or null for an unknown id", async () => {
    const api = createApi([
      {
        path: "minutiae/object/issue/ISS-1 First.md",
        fields: { type: "issue", status: "progressing" },
        body: "Steps to reproduce\n",
      },
    ]);

    const issue = await api.getEntity("issue", "ISS-1");

    expect(issue?.title).toBe("First");
    expect(issue?.body).toContain("Steps to reproduce");
    expect(await api.getEntity("issue", "ISS-404")).toBeNull();
  });
});

describe("createTrackerApi other types", () => {
  it("lists areas, initiatives and projects with their links, every status by default", () => {
    const api = createApi([
      ...hierarchyNotes,
      {
        path: "minutiae/object/project/PRJ-2 Old.md",
        fields: { type: "project", status: "completed" },
      },
    ]);

    expect(api.listEntities("area")).toMatchObject([{ id: "AREA-1", title: "Work" }]);
    expect(api.listEntities("initiative")).toMatchObject([
      { id: "INI-1", area: { id: "AREA-1", title: "Work" } },
    ]);
    expect(api.listEntities("project").map((project) => project.id)).toEqual(["PRJ-1", "PRJ-2"]);
    expect(api.listEntities("project", { status: "completed" }).map((p) => p.id)).toEqual([
      "PRJ-2",
    ]);
    expect(api.listEntities("project")[0]).toMatchObject({
      initiative: { id: "INI-1", title: "Q4" },
      area: { id: "AREA-1", title: "Work" },
    });
  });

  it("lists every issue status with status all, and rejects a status on areas", () => {
    const api = createApi([
      {
        path: "minutiae/object/issue/ISS-1 A.md",
        fields: { type: "issue", status: "todo" },
      },
      {
        path: "minutiae/object/issue/ISS-2 B.md",
        fields: { type: "issue", status: "done" },
      },
    ]);

    expect(api.listEntities("issue", { status: "all" })).toHaveLength(2);
    expect(() => api.listEntities("area", { status: "active" })).toThrow("has no status");
  });
});

describe("createTrackerApi writes", () => {
  const issueNote = (extra: Record<string, unknown> = {}, body = "Old body\n"): SeedNote => ({
    path: "minutiae/object/issue/ISS-1 First.md",
    fields: { type: "issue", status: "todo", ...extra },
    body,
  });

  it("creates an issue in backlog by default and returns it with its body", async () => {
    const { vault, api } = createVaultAndApi(hierarchyNotes);

    const created = await api.createEntity("issue", {
      title: "Write docs",
      priority: "high",
      labels: ["docs"],
      project: "PRJ-1",
      body: "Details\n",
    });

    expect(created).toMatchObject({
      type: "issue",
      id: "ISS-1",
      status: "backlog",
      priority: "high",
      labels: ["docs"],
      project: { id: "PRJ-1", title: "Core" },
    });
    expect(created.body).toBe("Details");
    expect(vault.files.get(created.filePath)?.frontmatter[FRONTMATTER_KEYS.status]).toBe("backlog");
  });

  it("creates an area, an initiative and a project linked to each other", async () => {
    const { api } = createVaultAndApi([]);

    const area = await api.createEntity("area", { title: "Work", description: "Day job" });
    const initiative = await api.createEntity("initiative", {
      title: "Q4",
      area: area.id,
      color: "blue",
    });
    const project = await api.createEntity("project", {
      title: "Core",
      initiative: initiative.id,
      status: "progressing",
      body: "Scope",
    });

    expect(area).toMatchObject({ type: "area", id: "AREA-1", description: "Day job" });
    expect(initiative).toMatchObject({
      id: "INI-1",
      status: "active",
      color: "blue",
      area: { id: "AREA-1", title: "Work" },
    });
    expect(project).toMatchObject({
      id: "PRJ-1",
      status: "progressing",
      initiative: { id: "INI-1", title: "Q4" },
      area: { id: "AREA-1", title: "Work" },
      body: "Scope",
    });
  });

  it("reports every problem at once and writes nothing", async () => {
    const { vault, api } = createVaultAndApi(hierarchyNotes);
    const before = vault.files.size;

    const error = await api
      .createEntity("issue", {
        title: " ",
        status: "doing",
        prio: "high",
        labels: "a",
        project: "PRJ-9",
      })
      .catch((caught: Error) => caught);

    expect(error).toBeInstanceOf(Error);
    const message = (error as Error).message;
    expect(message).toContain("nothing was changed");
    expect(message).toContain('"title" cannot be empty.');
    expect(message).toContain(
      '"status" must be one of: backlog, todo, paused, progressing, done, canceled (got "doing").',
    );
    expect(message).toContain(
      'Unknown field "prio". Valid fields for issue: title, status, priority, labels, project, body.',
    );
    expect(message).toContain('"labels" must be an array of strings.');
    expect(message).toContain(
      '"project" must be the id of an existing project, or null to unlink (got "PRJ-9"). Existing: PRJ-1 (Core).',
    );
    expect(vault.files.size).toBe(before);
  });

  it("requires a title on create and at least one field on update", async () => {
    const { api } = createVaultAndApi([issueNote()]);

    await expect(api.createEntity("area", {})).rejects.toThrow('"title" is required.');
    await expect(api.updateEntity("issue", "ISS-1", {})).rejects.toThrow("No fields given.");
  });

  it("rejects a color that is neither a preset nor hex, and accepts null to remove it", async () => {
    const { api } = createVaultAndApi(hierarchyNotes);

    await expect(api.updateEntity("project", "PRJ-1", { color: "bluish" })).rejects.toThrow(
      '"color" must be a color preset id or #rgb/#rrggbb',
    );
    await api.updateEntity("project", "PRJ-1", { color: "#fff" });
    expect((await api.updateEntity("project", "PRJ-1", { color: null }))?.color).toBeNull();
  });

  it("updates only the given fields, stamps the status change, and replaces the body", async () => {
    const { api } = createVaultAndApi([issueNote({ priority: "low", labels: ["a"] })]);

    const updated = await api.updateEntity("issue", "ISS-1", {
      status: "done",
      body: "New body\n",
    });

    expect(updated).toMatchObject({
      title: "First",
      priority: "low",
      labels: ["a"],
      status: "done",
    });
    expect(updated?.completedAt).not.toBeNull();
    expect(updated?.body).toBe("New body");
  });

  it("updates a project's note body without a frontmatter field", async () => {
    const { api } = createVaultAndApi([...hierarchyNotes]);

    const updated = await api.updateEntity("project", "PRJ-1", { body: "Plan\n" });

    expect(updated).toMatchObject({ title: "Core", initiative: { id: "INI-1" }, body: "Plan" });
  });

  it("unlinks with null and keeps the link when the field is omitted", async () => {
    const { api } = createVaultAndApi([...hierarchyNotes, issueNote({ project: "PRJ-1" })]);

    const renamed = await api.updateEntity("issue", "ISS-1", { title: "Renamed" });
    const unlinked = await api.updateEntity("issue", "ISS-1", { project: null });

    expect(renamed).toMatchObject({ project: { id: "PRJ-1" } });
    expect(unlinked).toMatchObject({ project: null });
  });

  it("changes nothing when an update is invalid, and reports an unknown id as null", async () => {
    const { api } = createVaultAndApi([issueNote()]);

    await expect(
      api.updateEntity("issue", "ISS-1", { priority: "asap", body: "Lost\n" }),
    ).rejects.toThrow('"priority" must be one of: none, urgent, high, medium, low (got "asap").');
    expect((await api.getEntity("issue", "ISS-1"))?.body).toBe("Old body");
    expect(await api.updateEntity("issue", "ISS-404", { status: "done" })).toBeNull();
  });

  it("deletes an entity, and reports an unknown id as false", async () => {
    const { vault, api } = createVaultAndApi([issueNote()]);

    expect(await api.deleteEntity("issue", "ISS-1")).toBe(true);
    expect(vault.files.size).toBe(0);
    expect(await api.deleteEntity("issue", "ISS-1")).toBe(false);
  });
});

describe("notes in a secrets folder", () => {
  const notes: SeedNote[] = [
    ...hierarchyNotes,
    {
      path: "minutiae/object/project/secrets/PRJ-2 Hidden project.md",
      fields: { type: "project", initiative: "INI-1" },
    },
    {
      path: "minutiae/object/issue/ISS-1 Open.md",
      fields: { type: "issue", status: "progressing", project: "PRJ-2" },
    },
    {
      path: "minutiae/object/issue/secrets/ISS-2 Hidden issue.md",
      fields: { type: "issue", status: "progressing", project: "PRJ-1" },
      body: "Hidden body",
    },
  ];

  it("are missing from lists, reads and the parents of other entities", async () => {
    const api = createApi(notes);

    expect(api.listEntities("issue", { status: "all" }).map((item) => item.id)).toEqual(["ISS-1"]);
    expect(api.listEntities("project").map((item) => item.id)).toEqual(["PRJ-1"]);
    expect(await api.getEntity("issue", "ISS-2")).toBeNull();
    expect(await api.getEntity("issue", "ISS-1")).toMatchObject({ project: null });
  });

  it("cannot be changed, deleted or linked to, and errors do not name them", async () => {
    const { vault, api } = createVaultAndApi(notes);
    const path = "minutiae/object/issue/secrets/ISS-2 Hidden issue.md";

    expect(await api.updateEntity("issue", "ISS-2", { body: "x" })).toBeNull();
    expect(await api.deleteEntity("issue", "ISS-2")).toBe(false);
    expect(await vault.readBody(path)).toBe("Hidden body");
    const error = await api
      .updateEntity("issue", "ISS-1", { project: "PRJ-2" })
      .catch((caught: Error) => caught.message);
    expect(error).toContain("PRJ-1 (Core)");
    expect(error).not.toContain("Hidden project");
  });

  it("do not give their id to a new note", async () => {
    const api = createApi(notes);

    expect((await api.createEntity("issue", { title: "New" })).id).toBe("ISS-3");
  });
});
