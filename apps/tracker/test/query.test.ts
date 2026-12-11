import { describe, expect, it } from "bun:test";

import type { Initiative, Issue, Project, TrackerSnapshot } from "../src/model";
import {
  ORDER_STEP,
  collectAllLabels,
  computeKanbanDrop,
  createEmptyFilters,
  filterIssues,
  getInitiativeStats,
  getIssuesInScope,
  getProjectStats,
  groupIssuesByStatus,
  groupProjectsByStatus,
  resolveInitiativeForProject,
  resolveProjectForIssue,
  sortIssues,
} from "../src/query";

const initiatives: Initiative[] = [
  {
    type: "initiative",
    id: "INI-1",
    title: "Workspace Foundation",
    status: "active",
    description: "",
    filePath: "Tracker/Initiatives/INI-1 Workspace Foundation.md",
    basename: "INI-1 Workspace Foundation",
    mtime: 100,
  },
];

const projects: Project[] = [
  {
    type: "project",
    id: "PRJ-1",
    title: "Kanban Board",
    status: "progressing",
    initiativeRef: "INI-1",
    description: "",
    order: 1000,
    filePath: "Tracker/Projects/PRJ-1 Kanban Board.md",
    basename: "PRJ-1 Kanban Board",
    mtime: 200,
  },
  {
    type: "project",
    id: "PRJ-2",
    title: "Standalone Docs",
    status: "ongoing",
    initiativeRef: null,
    description: "",
    order: 2000,
    filePath: "Tracker/Projects/PRJ-2 Standalone Docs.md",
    basename: "PRJ-2 Standalone Docs",
    mtime: 210,
  },
];

const issues: Issue[] = [
  {
    type: "issue",
    id: "ISS-1",
    title: "Implement column drop",
    status: "progressing",
    priority: "urgent",
    labels: ["kanban", "ux"],
    projectRef: "PRJ-1",
    order: 1000,
    filePath: "Tracker/Issues/ISS-1 Implement column drop.md",
    basename: "ISS-1 Implement column drop",
    mtime: 300,
  },
  {
    type: "issue",
    id: "ISS-2",
    title: "Write release notes",
    status: "done",
    priority: "low",
    labels: ["docs"],
    projectRef: "PRJ-1 Kanban Board",
    order: 2000,
    filePath: "Tracker/Issues/ISS-2 Write release notes.md",
    basename: "ISS-2 Write release notes",
    mtime: 400,
  },
  {
    type: "issue",
    id: "ISS-3",
    title: "Triage incoming idea",
    status: "backlog",
    priority: "medium",
    labels: ["ux"],
    projectRef: null,
    order: null,
    filePath: "Tracker/Issues/ISS-3 Triage incoming idea.md",
    basename: "ISS-3 Triage incoming idea",
    mtime: 500,
  },
  {
    type: "issue",
    id: "ISS-4",
    title: "Dropped spike",
    status: "canceled",
    priority: "none",
    labels: [],
    projectRef: "Kanban Board",
    order: 3000,
    filePath: "Tracker/Issues/ISS-4 Dropped spike.md",
    basename: "ISS-4 Dropped spike",
    mtime: 350,
  },
];

const snapshot: TrackerSnapshot = { initiatives, projects, issues };

describe("hierarchy resolution and scoping", () => {
  it("resolves projects by ID, basename, or title", () => {
    expect(resolveProjectForIssue(issues[0], projects)?.id).toBe("PRJ-1");
    expect(resolveProjectForIssue(issues[1], projects)?.id).toBe("PRJ-1");
    expect(resolveProjectForIssue(issues[3], projects)?.id).toBe("PRJ-1");
    expect(resolveProjectForIssue(issues[2], projects)).toBeNull();
    expect(resolveInitiativeForProject(projects[0], initiatives)?.id).toBe("INI-1");
    expect(resolveInitiativeForProject(projects[1], initiatives)).toBeNull();
  });

  it("scopes issues by all, inbox, project, and initiative", () => {
    expect(getIssuesInScope(snapshot, { kind: "all" }).map((i) => i.id)).toEqual([
      "ISS-1",
      "ISS-2",
      "ISS-3",
      "ISS-4",
    ]);
    expect(getIssuesInScope(snapshot, { kind: "inbox" }).map((i) => i.id)).toEqual(["ISS-3"]);
    expect(
      getIssuesInScope(snapshot, { kind: "project", projectId: "PRJ-1" }).map((i) => i.id),
    ).toEqual(["ISS-1", "ISS-2", "ISS-4"]);
    expect(
      getIssuesInScope(snapshot, { kind: "initiative", initiativeId: "INI-1" }).map((i) => i.id),
    ).toEqual(["ISS-1", "ISS-2", "ISS-4"]);
  });

  it("computes project and initiative progress excluding canceled issues", () => {
    expect(getProjectStats(projects[0], snapshot)).toEqual({
      total: 3,
      done: 1,
      canceled: 1,
      active: 1,
      progressPercent: 50,
    });
    expect(getInitiativeStats(initiatives[0], snapshot)).toEqual({
      projectCount: 1,
      totalIssues: 3,
      doneIssues: 1,
      canceledIssues: 1,
      progressPercent: 50,
    });
  });
});

describe("filtering, sorting, grouping, and labels", () => {
  it("filters by status, priority, labels, project, and search text", () => {
    expect(
      filterIssues(issues, projects, {
        ...createEmptyFilters(),
        statuses: ["progressing", "backlog"],
        labels: ["ux"],
      }).map((i) => i.id),
    ).toEqual(["ISS-1", "ISS-3"]);

    expect(
      filterIssues(issues, projects, {
        ...createEmptyFilters(),
        projectId: "unassigned",
      }).map((i) => i.id),
    ).toEqual(["ISS-3"]);

    expect(
      filterIssues(issues, projects, {
        ...createEmptyFilters(),
        search: "kanban",
      }).map((i) => i.id),
    ).toEqual(["ISS-1", "ISS-2", "ISS-4"]);
  });

  it("sorts by priority rank descending and collects unique sorted labels", () => {
    expect(sortIssues(issues, "priority").map((i) => i.id)).toEqual([
      "ISS-1",
      "ISS-3",
      "ISS-2",
      "ISS-4",
    ]);
    expect(collectAllLabels(issues)).toEqual(["docs", "kanban", "ux"]);
  });

  it("groups issues across all six statuses", () => {
    const grouped = groupIssuesByStatus(issues);
    expect(Object.keys(grouped)).toEqual([
      "backlog",
      "todo",
      "paused",
      "progressing",
      "done",
      "canceled",
    ]);
    expect(grouped.progressing.map((i) => i.id)).toEqual(["ISS-1"]);
    expect(grouped.paused).toEqual([]);
  });

  it("groups projects across all six project statuses", () => {
    const grouped = groupProjectsByStatus(projects);
    expect(Object.keys(grouped)).toEqual([
      "planned",
      "paused",
      "progressing",
      "ongoing",
      "completed",
      "canceled",
    ]);
    expect(grouped.progressing.map((p) => p.id)).toEqual(["PRJ-1"]);
    expect(grouped.ongoing.map((p) => p.id)).toEqual(["PRJ-2"]);
  });
});

describe("computeKanbanDrop", () => {
  const mkIssue = (id: string, order: number | null): Issue => ({
    ...issues[0],
    id,
    order,
  });

  it("assigns midpoint order when space exists without touching siblings", () => {
    const col = [mkIssue("ISS-1", 1000), mkIssue("ISS-2", 2000)];
    expect(computeKanbanDrop(col, "ISS-3", 1)).toEqual([{ issueId: "ISS-3", order: 1500 }]);
  });

  it("assigns head and tail orders cleanly", () => {
    const col = [mkIssue("ISS-1", 1000), mkIssue("ISS-2", 2000)];
    expect(computeKanbanDrop(col, "ISS-3", 0)).toEqual([{ issueId: "ISS-3", order: 0 }]);
    expect(computeKanbanDrop(col, "ISS-3", 2)).toEqual([
      { issueId: "ISS-3", order: 2000 + ORDER_STEP },
    ]);
  });

  it("reorders within the same column", () => {
    const col = [mkIssue("ISS-1", 1000), mkIssue("ISS-2", 2000), mkIssue("ISS-3", 3000)];
    expect(computeKanbanDrop(col, "ISS-3", 1)).toEqual([{ issueId: "ISS-3", order: 1500 }]);
  });

  it("rebalances the column when adjacent orders collide or lack order values", () => {
    const tight = [mkIssue("ISS-1", 1000), mkIssue("ISS-2", 1001)];
    expect(computeKanbanDrop(tight, "ISS-3", 1)).toEqual([
      { issueId: "ISS-1", order: 1000 },
      { issueId: "ISS-3", order: 2000 },
      { issueId: "ISS-2", order: 3000 },
    ]);

    const unordered = [mkIssue("ISS-1", null), mkIssue("ISS-2", null)];
    expect(computeKanbanDrop(unordered, "ISS-3", 1)).toEqual([
      { issueId: "ISS-1", order: 1000 },
      { issueId: "ISS-3", order: 2000 },
      { issueId: "ISS-2", order: 3000 },
    ]);
  });
});
