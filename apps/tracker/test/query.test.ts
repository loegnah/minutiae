import { describe, expect, it } from "bun:test";

import type { Area, Initiative, Issue, Project, BoardView, TrackerSnapshot } from "../src/model";
import {
  KANBAN_DONE_LIMIT,
  KANBAN_DONE_WINDOW_DAYS,
  ORDER_STEP,
  collectAllLabels,
  computeKanbanDrop,
  createEmptyIssueFilters,
  createEmptyProjectFilters,
  evaluateBoardViewCount,
  filterIssues,
  filterProjects,
  getInitiativeStats,
  getIssuesInScope,
  getProjectStats,
  getVisibleIssueStatuses,
  getVisibleProjectStatuses,
  getWaitingProjects,
  groupInitiativesByArea,
  groupIssuesByProject,
  groupIssuesByStatus,
  groupIssuesIntoLanes,
  groupProjectsByStatus,
  groupProjectsIntoAreaLanes,
  pruneIssueFilters,
  resolveInitiativeColor,
  resolveInitiativeForProject,
  resolveIssueCardDate,
  resolveProjectColor,
  resolveProjectForIssue,
  selectRecentDoneIssues,
  sortIssues,
  sortIssuesByCompletion,
} from "../src/query";

const areas: Area[] = [
  {
    type: "area",
    id: "AREA-1",
    title: "Work",
    description: "",
    filePath: "minutiae/object/area/AREA-1 Work.md",
    basename: "AREA-1 Work",
    mtime: 50,
    related: [],
  },
];

const initiatives: Initiative[] = [
  {
    type: "initiative",
    id: "INI-1",
    title: "Workspace Foundation",
    status: "active",
    areaRef: "AREA-1",
    description: "",
    color: null,
    order: null,
    filePath: "minutiae/object/initiative/INI-1 Workspace Foundation.md",
    basename: "INI-1 Workspace Foundation",
    mtime: 100,
    related: [],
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
    color: null,
    order: 1000,
    filePath: "minutiae/object/project/PRJ-1 Kanban Board.md",
    basename: "PRJ-1 Kanban Board",
    mtime: 200,
    related: [],
  },
  {
    type: "project",
    id: "PRJ-2",
    title: "Standalone Docs",
    status: "ongoing",
    initiativeRef: null,
    description: "",
    color: null,
    order: 2000,
    filePath: "minutiae/object/project/PRJ-2 Standalone Docs.md",
    basename: "PRJ-2 Standalone Docs",
    mtime: 210,
    related: [],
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
    createdAt: null,
    startedAt: null,
    completedAt: null,
    filePath: "minutiae/object/issue/ISS-1 Implement column drop.md",
    basename: "ISS-1 Implement column drop",
    mtime: 300,
    related: [],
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
    createdAt: null,
    startedAt: null,
    completedAt: null,
    filePath: "minutiae/object/issue/ISS-2 Write release notes.md",
    basename: "ISS-2 Write release notes",
    mtime: 400,
    related: [],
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
    createdAt: null,
    startedAt: null,
    completedAt: null,
    filePath: "minutiae/object/issue/ISS-3 Triage incoming idea.md",
    basename: "ISS-3 Triage incoming idea",
    mtime: 500,
    related: [],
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
    createdAt: null,
    startedAt: null,
    completedAt: null,
    filePath: "minutiae/object/issue/ISS-4 Dropped spike.md",
    basename: "ISS-4 Dropped spike",
    mtime: 350,
    related: [],
  },
];

const snapshot: TrackerSnapshot = { areas, initiatives, projects, issues };

describe("hierarchy resolution and scoping", () => {
  it("resolves projects by ID, basename, or title", () => {
    expect(resolveProjectForIssue(issues[0], projects)?.id).toBe("PRJ-1");
    expect(resolveProjectForIssue(issues[1], projects)?.id).toBe("PRJ-1");
    expect(resolveProjectForIssue(issues[3], projects)?.id).toBe("PRJ-1");
    expect(resolveProjectForIssue(issues[2], projects)).toBeNull();
    expect(resolveInitiativeForProject(projects[0], initiatives)?.id).toBe("INI-1");
    expect(resolveInitiativeForProject(projects[1], initiatives)).toBeNull();
  });

  it("scopes issues by all, project, and initiative", () => {
    expect(getIssuesInScope(snapshot, { kind: "all" }).map((i) => i.id)).toEqual([
      "ISS-1",
      "ISS-2",
      "ISS-3",
      "ISS-4",
    ]);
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
  it("filters issues by is / is_not clauses across status, priority, labels, project, initiative, and search", () => {
    expect(
      filterIssues(issues, snapshot, {
        ...createEmptyIssueFilters(),
        status: { operator: "is", values: ["progressing", "backlog"] },
        labels: { operator: "is", values: ["ux"] },
      }).map((i) => i.id),
    ).toEqual(["ISS-1", "ISS-3"]);

    expect(
      filterIssues(issues, snapshot, {
        ...createEmptyIssueFilters(),
        status: { operator: "is_not", values: ["canceled", "done"] },
      }).map((i) => i.id),
    ).toEqual(["ISS-1", "ISS-3"]);

    expect(
      filterIssues(issues, snapshot, {
        ...createEmptyIssueFilters(),
        project: { operator: "is", values: ["unassigned"] },
      }).map((i) => i.id),
    ).toEqual(["ISS-3"]);

    expect(
      filterIssues(issues, snapshot, {
        ...createEmptyIssueFilters(),
        initiative: { operator: "is", values: ["INI-1"] },
      }).map((i) => i.id),
    ).toEqual(["ISS-1", "ISS-2", "ISS-4"]);

    expect(
      filterIssues(issues, snapshot, {
        ...createEmptyIssueFilters(),
        search: "kanban",
      }).map((i) => i.id),
    ).toEqual(["ISS-1", "ISS-2", "ISS-4"]);
  });

  it("filters projects and evaluates saved view counts excluding hidden statuses", () => {
    expect(
      filterProjects(projects, snapshot, {
        ...createEmptyProjectFilters(),
        status: { operator: "is_not", values: ["ongoing"] },
      }).map((p) => p.id),
    ).toEqual(["PRJ-1"]);

    expect(getVisibleIssueStatuses(["backlog", "canceled"])).toEqual([
      "todo",
      "paused",
      "progressing",
      "done",
    ]);
    expect(getVisibleProjectStatuses(["canceled"])).toEqual([
      "planned",
      "paused",
      "progressing",
      "ongoing",
      "completed",
    ]);

    const issueView: BoardView = {
      id: "VIEW-1",
      name: "Active UX",
      target: "issues",
      viewMode: "kanban",
      sortField: "manual",
      hiddenStatuses: ["backlog", "canceled"],
      groupByProject: true,
      subGroup: "area",
      issueFilters: {
        ...createEmptyIssueFilters(),
        labels: { operator: "is", values: ["ux"] },
      },
    };
    expect(evaluateBoardViewCount(snapshot, issueView)).toBe(1);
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

  it("groups a column's issues by project title, keeps input order, and puts unassigned last", () => {
    const docsIssue: Issue = { ...issues[2], id: "ISS-9", projectRef: "PRJ-2" };
    const groups = groupIssuesByProject(
      [issues[2], docsIssue, issues[3], issues[0]],
      [projects[1], projects[0]],
    );
    expect(
      groups.map((group) => [group.project?.id ?? null, group.issues.map((i) => i.id)]),
    ).toEqual([
      ["PRJ-1", ["ISS-4", "ISS-1"]],
      ["PRJ-2", ["ISS-9"]],
      [null, ["ISS-3"]],
    ]);
    expect(groupIssuesByProject([issues[2]], projects)).toEqual([
      { project: null, issues: [issues[2]] },
    ]);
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

describe("sortIssuesByCompletion", () => {
  it("puts the latest completion first and falls back to mtime without `completed`", () => {
    const done = (id: string, completedAt: number | null, mtime: number): Issue => ({
      ...issues[1],
      id,
      completedAt,
      mtime,
    });
    const sorted = sortIssuesByCompletion([
      done("OLD", 1_000, 9_000),
      done("LEGACY", null, 5_000),
      done("NEW", 8_000, 2_000),
    ]);
    expect(sorted.map((issue) => issue.id)).toEqual(["NEW", "LEGACY", "OLD"]);
  });
});

describe("selectRecentDoneIssues", () => {
  const dayMs = 86_400_000;
  const now = 100 * dayMs;
  const done = (id: string, completedAt: number | null, mtime = completedAt ?? 0): Issue => ({
    ...issues[1],
    id,
    status: "done",
    completedAt,
    mtime,
  });

  it("drops issues completed more than 2 weeks ago and keeps the boundary inclusive", () => {
    const cutoff = now - KANBAN_DONE_WINDOW_DAYS * dayMs;
    const selected = selectRecentDoneIssues(
      [done("RECENT", now - dayMs), done("EDGE", cutoff), done("TOO_OLD", cutoff - 1)],
      now,
    );
    expect(selected.map((issue) => issue.id)).toEqual(["RECENT", "EDGE"]);
  });

  it("falls back to mtime and caps the result at KANBAN_DONE_LIMIT", () => {
    const items = Array.from({ length: KANBAN_DONE_LIMIT + 3 }, (_, index) =>
      done(`ISS-${index}`, index === 0 ? null : now - index * 1000, now - index * 1000),
    );
    const selected = selectRecentDoneIssues(items, now);
    expect(selected).toHaveLength(KANBAN_DONE_LIMIT);
    expect(selected[0].id).toBe("ISS-0");
    expect(selected[selected.length - 1].id).toBe(`ISS-${KANBAN_DONE_LIMIT - 1}`);
  });
});

describe("resolveIssueCardDate", () => {
  const dated = (patch: Partial<Issue>): Issue => ({
    ...issues[0],
    createdAt: 100,
    startedAt: 200,
    completedAt: 300,
    mtime: 900,
    related: [],
    ...patch,
  });

  it("shows the creation date up to todo, the start date while worked on, and the span once done", () => {
    expect(resolveIssueCardDate(dated({ status: "backlog" }))).toEqual({
      kind: "created",
      at: 100,
    });
    expect(resolveIssueCardDate(dated({ status: "todo" }))).toEqual({ kind: "created", at: 100 });
    expect(resolveIssueCardDate(dated({ status: "progressing" }))).toEqual({
      kind: "started",
      at: 200,
    });
    expect(resolveIssueCardDate(dated({ status: "paused" }))).toEqual({ kind: "started", at: 200 });
    expect(resolveIssueCardDate(dated({ status: "done" }))).toEqual({
      kind: "worked",
      startedAt: 200,
      completedAt: 300,
    });
  });

  it("falls back for notes missing a date", () => {
    expect(resolveIssueCardDate(dated({ status: "progressing", startedAt: null }))).toEqual({
      kind: "created",
      at: 100,
    });
    expect(
      resolveIssueCardDate(dated({ status: "done", startedAt: null, completedAt: null })),
    ).toEqual({ kind: "worked", startedAt: null, completedAt: 900 });
    expect(resolveIssueCardDate(dated({ status: "todo", createdAt: null }))).toBeNull();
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

describe("areas above initiatives", () => {
  it("filters issues and projects by the area their initiative belongs to", () => {
    const byArea = (values: string[]) =>
      filterIssues(issues, snapshot, {
        ...createEmptyIssueFilters(),
        area: { operator: "is", values },
      }).map((issue) => issue.id);
    expect(byArea(["AREA-1"])).toEqual(["ISS-1", "ISS-2", "ISS-4"]);
    expect(byArea(["unassigned"])).toEqual(["ISS-3"]);

    expect(
      filterProjects(projects, snapshot, {
        ...createEmptyProjectFilters(),
        area: { operator: "is_not", values: ["AREA-1"] },
      }).map((project) => project.id),
    ).toEqual(projects.slice(1).map((project) => project.id));
  });

  it("splits issues into hierarchy lanes with the unassigned lane last", () => {
    const keysFor = (subGroup: "area" | "initiative" | "project") =>
      groupIssuesIntoLanes(issues, snapshot, subGroup).map((lane) => [
        lane.key,
        lane.issues.map((issue) => issue.id),
      ]);
    expect(keysFor("area")).toEqual([
      ["area:AREA-1", ["ISS-1", "ISS-2", "ISS-4"]],
      ["area:", ["ISS-3"]],
    ]);
    expect(keysFor("initiative")).toEqual([
      ["initiative:INI-1", ["ISS-1", "ISS-2", "ISS-4"]],
      ["initiative:", ["ISS-3"]],
    ]);
    expect(keysFor("project")).toEqual([
      ["project:PRJ-1", ["ISS-1", "ISS-2", "ISS-4"]],
      ["project:", ["ISS-3"]],
    ]);
  });

  it("groups initiatives by area, keeping empty areas and unassigned initiatives last", () => {
    const loose: Initiative = { ...initiatives[0], id: "INI-2", title: "Loose", areaRef: null };
    const empty: Area = { ...areas[0], id: "AREA-2", title: "Empty" };
    expect(
      groupInitiativesByArea([...initiatives, loose], [...areas, empty]).map((group) => [
        group.area?.id ?? null,
        group.initiatives.map((initiative) => initiative.id),
      ]),
    ).toEqual([
      ["AREA-1", ["INI-1"]],
      ["AREA-2", []],
      [null, ["INI-2"]],
    ]);
  });

  it("splits projects into lanes by their initiative's area, dropping empty areas, with the rest last", () => {
    const empty: Area = { ...areas[0], id: "AREA-0", title: "Empty" };
    const [boardProject, looseProject] = projects;
    expect(
      groupProjectsIntoAreaLanes([looseProject, boardProject], {
        ...snapshot,
        areas: [empty, ...areas],
      }).map((lane) => [lane.key, lane.projects.map((project) => project.id)]),
    ).toEqual([
      ["project-area:AREA-1", [boardProject.id]],
      ["project-area:", [looseProject.id]],
    ]);
  });

  it("prunes filter values that name deleted entities", () => {
    const pruned = pruneIssueFilters(
      {
        ...createEmptyIssueFilters(),
        area: { operator: "is", values: ["AREA-9", "unassigned"] },
        initiative: { operator: "is", values: ["INI-9"] },
      },
      snapshot,
    );
    expect(pruned.area).toEqual({ operator: "is", values: ["unassigned"] });
    expect(pruned.initiative).toBeNull();
  });
});

describe("entity color inheritance", () => {
  it("inherits the parent initiative color unless the project specifies its own", () => {
    const coloredInitiative: Initiative = { ...initiatives[0], color: "teal" };
    const inheritingProject: Project = { ...projects[0], color: null };
    const overriddenProject: Project = { ...projects[0], id: "PRJ-3", color: "crimson" };
    const standaloneProject: Project = { ...projects[1], color: null };
    const standaloneColored: Project = { ...projects[1], color: "#123456" };

    expect(resolveInitiativeColor(coloredInitiative)).toBe("#0d9488");
    expect(resolveInitiativeColor({ ...initiatives[0], color: null })).toBeNull();

    expect(resolveProjectColor(inheritingProject, [coloredInitiative])).toBe("#0d9488");
    expect(resolveProjectColor(overriddenProject, [coloredInitiative])).toBe("#dc2626");
    expect(resolveProjectColor(standaloneProject, [coloredInitiative])).toBeNull();
    expect(resolveProjectColor(standaloneColored, [coloredInitiative])).toBe("#123456");

    const updatedInitiative: Initiative = { ...coloredInitiative, color: "indigo" };
    expect(resolveProjectColor(inheritingProject, [updatedInitiative])).toBe("#4f46e5");
  });
});

describe("getWaitingProjects", () => {
  const project = (
    id: string,
    status: Project["status"],
    extra: Partial<Project> = {},
  ): Project => ({
    ...projects[0],
    id,
    title: `Project ${id}`,
    status,
    order: null,
    filePath: `minutiae/object/project/${id}.md`,
    basename: id,
    ...extra,
  });
  const issue = (id: string, status: Issue["status"], projectRef: string): Issue => ({
    ...issues[0],
    id,
    status,
    projectRef,
    filePath: `minutiae/object/issue/${id}.md`,
    basename: id,
  });
  const ids = (list: readonly Project[]) => list.map((item) => item.id);

  it("keeps only progressing, ongoing, and paused projects", () => {
    const statusSnapshot: TrackerSnapshot = {
      areas,
      initiatives,
      projects: [
        project("PRJ-1", "planned"),
        project("PRJ-2", "progressing"),
        project("PRJ-3", "ongoing"),
        project("PRJ-4", "paused"),
        project("PRJ-5", "completed"),
        project("PRJ-6", "canceled"),
      ],
      issues: [],
    };
    expect(ids(getWaitingProjects(statusSnapshot, { kind: "all" }))).toEqual([
      "PRJ-2",
      "PRJ-3",
      "PRJ-4",
    ]);
  });

  it("drops projects with a todo or progressing issue, however the issue refers to them", () => {
    const issueSnapshot: TrackerSnapshot = {
      areas,
      initiatives,
      projects: [
        project("PRJ-1", "progressing"),
        project("PRJ-2", "progressing", { title: "Has todo by title" }),
        project("PRJ-3", "ongoing"),
        project("PRJ-4", "paused"),
      ],
      issues: [
        issue("ISS-1", "progressing", "PRJ-1"),
        issue("ISS-2", "todo", "Has todo by title"),
        issue("ISS-3", "backlog", "PRJ-3"),
        issue("ISS-4", "paused", "PRJ-3"),
        issue("ISS-5", "done", "PRJ-4"),
        issue("ISS-6", "canceled", "PRJ-4"),
      ],
    };
    expect(ids(getWaitingProjects(issueSnapshot, { kind: "all" }))).toEqual(["PRJ-3", "PRJ-4"]);
  });

  it("orders by status first, then by the manual project order", () => {
    const orderSnapshot: TrackerSnapshot = {
      areas,
      initiatives,
      projects: [
        project("PRJ-1", "paused", { order: 1000 }),
        project("PRJ-2", "ongoing", { order: 2000 }),
        project("PRJ-3", "progressing", { order: 3000 }),
        project("PRJ-4", "progressing", { order: 1000 }),
        project("PRJ-5", "ongoing"),
      ],
      issues: [],
    };
    expect(ids(getWaitingProjects(orderSnapshot, { kind: "all" }))).toEqual([
      "PRJ-4",
      "PRJ-3",
      "PRJ-2",
      "PRJ-5",
      "PRJ-1",
    ]);
  });

  it("returns none outside the all-issues scope", () => {
    const scopeSnapshot: TrackerSnapshot = {
      areas,
      initiatives,
      projects: [project("PRJ-1", "progressing", { initiativeRef: "INI-1" })],
      issues: [],
    };
    expect(ids(getWaitingProjects(scopeSnapshot, { kind: "all" }))).toEqual(["PRJ-1"]);
    expect(
      getWaitingProjects(scopeSnapshot, { kind: "initiative", initiativeId: "INI-1" }),
    ).toEqual([]);
    expect(getWaitingProjects(scopeSnapshot, { kind: "project", projectId: "PRJ-1" })).toEqual([]);
  });
});
