import { describe, expect, it } from "bun:test";

import { createTrackerApi } from "../src/api";
import { TrackerStore, type TrackerVaultAdapter, type VaultFileEntry } from "../src/store";

interface SeedNote {
  path: string;
  frontmatter: Record<string, unknown>;
  body?: string;
}

function createReadOnlyVault(notes: SeedNote[]): TrackerVaultAdapter {
  const byPath = new Map(notes.map((note) => [note.path, note]));
  const unsupported = async (): Promise<never> => {
    throw new Error("read-only test vault");
  };
  return {
    listMarkdownFiles: (): VaultFileEntry[] =>
      notes.map((note) => ({
        path: note.path,
        basename: note.path.split("/").pop()!.replace(/\.md$/, ""),
        mtime: 1,
        frontmatter: { ...note.frontmatter },
      })),
    exists: (path) => byPath.has(path),
    readBody: async (path) => byPath.get(path)?.body ?? "",
    ensureFolder: unsupported,
    createFile: unsupported,
    updateFrontmatter: unsupported,
    processBody: unsupported,
    deleteFile: unsupported,
    openFile: unsupported,
  };
}

function createApi(notes: SeedNote[]) {
  const store = new TrackerStore(createReadOnlyVault(notes), {
    rootFolder: "Tracker",
    issuePrefix: "ISS",
  });
  store.refresh();
  return createTrackerApi(store);
}

const hierarchyNotes: SeedNote[] = [
  { path: "Tracker/Areas/Work.md", frontmatter: { type: "area", id: "AREA-1", title: "Work" } },
  {
    path: "Tracker/Initiatives/Q4.md",
    frontmatter: { type: "initiative", id: "INI-1", title: "Q4", area: "AREA-1" },
  },
  {
    path: "Tracker/Projects/Core.md",
    frontmatter: { type: "project", id: "PRJ-1", title: "Core", initiative: "INI-1" },
  },
];

describe("createTrackerApi", () => {
  it("lists progressing issues by default in manual order with their ancestry", () => {
    const api = createApi([
      ...hierarchyNotes,
      {
        path: "Tracker/Issues/ISS-2 Second.md",
        frontmatter: {
          type: "issue",
          id: "ISS-2",
          title: "Second",
          status: "progressing",
          order: 2000,
        },
      },
      {
        path: "Tracker/Issues/ISS-1 First.md",
        frontmatter: {
          type: "issue",
          id: "ISS-1",
          title: "First",
          status: "progressing",
          priority: "high",
          labels: ["mcp"],
          project: "PRJ-1",
          order: 1000,
          started: "2026-12-15T09:30:00",
        },
      },
      {
        path: "Tracker/Issues/ISS-3 Waiting.md",
        frontmatter: { type: "issue", id: "ISS-3", title: "Waiting", status: "todo" },
      },
    ]);

    const issues = api.listIssues();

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
      filePath: "Tracker/Issues/ISS-1 First.md",
    });
    expect(issues[1]).toMatchObject({ project: null, initiative: null, area: null });
  });

  it("maps a timestamp outside the Date range to null", () => {
    const api = createApi([
      {
        path: "Tracker/Issues/A.md",
        frontmatter: { type: "issue", id: "ISS-1", status: "progressing", created: 1e17 },
      },
    ]);

    expect(api.listIssues()[0].createdAt).toBeNull();
  });

  it("filters by the given status", () => {
    const api = createApi([
      { path: "Tracker/Issues/A.md", frontmatter: { type: "issue", id: "ISS-1", status: "todo" } },
      {
        path: "Tracker/Issues/B.md",
        frontmatter: { type: "issue", id: "ISS-2", status: "progressing" },
      },
    ]);

    expect(api.listIssues({ status: "todo" }).map((issue) => issue.id)).toEqual(["ISS-1"]);
  });

  it("rejects an unknown status and names the valid ones", () => {
    const api = createApi([]);

    expect(() => api.listIssues({ status: "doing" })).toThrow(
      'Unknown issue status "doing". Use one of: backlog, todo, paused, progressing, done, canceled.',
    );
    expect(api.issueStatuses).toContain("progressing");
  });

  it("returns an issue with its note body, or null for an unknown id", async () => {
    const api = createApi([
      {
        path: "Tracker/Issues/ISS-1 First.md",
        frontmatter: { type: "issue", id: "ISS-1", title: "First", status: "progressing" },
        body: "Steps to reproduce\n",
      },
    ]);

    const issue = await api.getIssue("ISS-1");

    expect(issue?.title).toBe("First");
    expect(issue?.body).toContain("Steps to reproduce");
    expect(await api.getIssue("ISS-404")).toBeNull();
  });
});
