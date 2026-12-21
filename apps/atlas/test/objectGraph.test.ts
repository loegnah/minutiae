import { describe, expect, it } from "bun:test";

import {
  ObjectGraph,
  componentOverview,
  connectedObjects,
  countProgress,
  decisionChain,
  decisionImpact,
  initiativeOverview,
  initiativeStatusOf,
  issueStatusOf,
  meetingActionItems,
  meetingAttendees,
  meetingNeighbors,
  meetingOutputs,
  organizationOverview,
  personOverview,
  projectOverview,
  projectStatusOf,
} from "../src/objectGraph";
import { type AtlasObject, ObjectIndex } from "../src/objectIndex";
import type { ObjectType } from "../src/schema";
import { type NoteSpec, names, note, pathOf, resolverFor, setup } from "./graphFixtures";

describe("ObjectGraph links", () => {
  const initiative = note("initiative", "INI-1 Core");
  const project = note("project", "PRJ-1 Alpha", { links: { mnt_initiative: "INI-1 Core" } });
  const issue = note("issue", "ISS-1 Fix", {
    links: { mnt_project: "PRJ-1 Alpha", mnt_related: ["INI-1 Core", "PRJ-1 Alpha"] },
    body: ["INI-1 Core#Heading", "INI-1 Core", "Ghost", "#Heading"],
  });

  it("records outgoing edges by key: list indexes are stripped and body links have a null key", () => {
    const { graph } = setup([initiative, project, issue]);
    expect(graph.outgoing(issue.path)).toEqual([
      { from: issue.path, to: project.path, key: "mnt_project" },
      { from: issue.path, to: initiative.path, key: "mnt_related" },
      { from: issue.path, to: project.path, key: "mnt_related" },
      { from: issue.path, to: initiative.path, key: null },
    ]);
  });

  it("records the reverse index", () => {
    const { graph } = setup([initiative, project, issue]);
    expect(graph.incoming(project.path)).toEqual([
      { from: issue.path, to: project.path, key: "mnt_project" },
      { from: issue.path, to: project.path, key: "mnt_related" },
    ]);
    expect(graph.incoming(initiative.path).map((edge) => [edge.from, edge.key])).toEqual([
      [project.path, "mnt_initiative"],
      [issue.path, "mnt_related"],
      [issue.path, null],
    ]);
  });

  it("ignores unresolved links, subpath-only links and links to itself", () => {
    const self = note("note", "NOTE-1 Self", { body: ["NOTE-1 Self", "Nowhere"] });
    const { graph } = setup([self]);
    expect(graph.outgoing(self.path)).toEqual([]);
    expect(graph.incoming(self.path)).toEqual([]);
  });

  it("passes the linking note to the resolver", () => {
    const calls: [string, string][] = [];
    const graph = new ObjectGraph(new ObjectIndex(), (linkpath, sourcePath) => {
      calls.push([linkpath, sourcePath]);
      return null;
    });
    graph.upsert(note("note", "NOTE-2 A", { body: ["B#Part", "C|alias"] }));
    expect(calls).toEqual([
      ["B", pathOf("note", "NOTE-2 A")],
      ["C|alias", pathOf("note", "NOTE-2 A")],
    ]);
  });

  it("keeps only checkbox list items as tasks", () => {
    const meeting = note("meeting", "MTG-1 Sync", {
      listItems: [
        { line: 3 },
        { line: 4, task: " " },
        { line: 5, task: "x" },
        { line: 6, task: "-" },
      ],
    });
    const { graph } = setup([meeting]);
    expect(graph.tasks(meeting.path)).toEqual([
      { line: 4, done: false },
      { line: 5, done: true },
      { line: 6, done: true },
    ]);
  });
});

describe("ObjectGraph updates", () => {
  const initiative = note("initiative", "INI-1 Core");
  const other = note("initiative", "INI-2 Other");
  const project = note("project", "PRJ-1 Alpha", { links: { mnt_initiative: "INI-1 Core" } });

  it("upsert replaces the edges and the tasks of the file", () => {
    const { graph } = setup([initiative, other, project]);
    const moved = note("project", "PRJ-1 Alpha", {
      links: { mnt_initiative: "INI-2 Other" },
      listItems: [{ line: 1, task: " " }],
    });
    graph.upsert(moved);
    expect(graph.incoming(initiative.path)).toEqual([]);
    expect(graph.incoming(other.path)).toEqual([
      { from: project.path, to: other.path, key: "mnt_initiative" },
    ]);
    expect(graph.tasks(project.path)).toHaveLength(1);

    graph.upsert(note("project", "PRJ-1 Alpha"));
    expect(graph.incoming(other.path)).toEqual([]);
    expect(graph.tasks(project.path)).toEqual([]);
  });

  it("upsert adds a file whose link target appeared later", () => {
    const files = [project];
    const graph = new ObjectGraph(new ObjectIndex(), resolverFor(files));
    graph.upsert(project);
    expect(graph.outgoing(project.path)).toEqual([]);

    files.push(initiative);
    graph.upsert(project);
    expect(graph.outgoing(project.path)).toHaveLength(1);
  });

  it("remove drops what the file linked to, and keeps links held by other notes", () => {
    const { graph } = setup([initiative, project]);
    graph.remove(project.path);
    expect(graph.outgoing(project.path)).toEqual([]);
    expect(graph.incoming(initiative.path)).toEqual([]);

    graph.upsert(project);
    graph.remove(initiative.path);
    expect(graph.incoming(initiative.path)).toHaveLength(1);
  });

  it("rename moves the links other notes hold to the new path", () => {
    const { graph } = setup([initiative, project]);
    const renamed = note("initiative", "INI-1 Core v2");
    graph.rename(initiative.path, renamed);
    expect(graph.incoming(initiative.path)).toEqual([]);
    expect(graph.incoming(renamed.path)).toEqual([
      { from: project.path, to: renamed.path, key: "mnt_initiative" },
    ]);
    expect(graph.outgoing(project.path)).toEqual([
      { from: project.path, to: renamed.path, key: "mnt_initiative" },
    ]);
  });

  it("rename also carries the links of the renamed file", () => {
    const { graph } = setup([initiative, project]);
    const renamed = note("project", "PRJ-1 Alpha v2", { links: { mnt_initiative: "INI-1 Core" } });
    graph.rename(project.path, renamed);
    expect(graph.outgoing(project.path)).toEqual([]);
    expect(graph.incoming(initiative.path)).toEqual([
      { from: renamed.path, to: initiative.path, key: "mnt_initiative" },
    ]);
  });

  it("rebuild replaces everything", () => {
    const { graph } = setup([initiative, project]);
    graph.rebuild([initiative]);
    expect(graph.incoming(initiative.path)).toEqual([]);
    expect(graph.outgoing(project.path)).toEqual([]);
  });

  it("notifies subscribers on every change until they unsubscribe", () => {
    const { graph } = setup([initiative, project]);
    let calls = 0;
    const unsubscribe = graph.subscribe(() => {
      calls += 1;
    });
    graph.upsert(project);
    graph.rename(project.path, note("project", "PRJ-1 Beta"));
    graph.remove(pathOf("project", "PRJ-1 Beta"));
    graph.rebuild([]);
    expect(calls).toBe(4);

    graph.remove("minutiae/object/project/missing.md");
    expect(calls).toBe(4);
    unsubscribe();
    graph.rebuild([]);
    expect(calls).toBe(4);
  });
});

function issue(
  id: number,
  spec: { status?: string; project?: string; fields?: NoteSpec["fields"] } & NoteSpec,
) {
  const { status, project, fields, links, ...rest } = spec;
  return note("issue", "ISS-" + id + " Task", {
    ...rest,
    fields: { ...(status ? { mnt_status: status } : {}), ...fields },
    links: { ...(project ? { mnt_project: project } : {}), ...links },
  });
}

function project(id: number, status: string, initiative: string, links: NoteSpec["links"] = {}) {
  return note("project", "PRJ-" + id + " P", {
    fields: { mnt_status: status },
    links: { mnt_initiative: initiative, ...links },
  });
}

function meeting(
  id: number,
  spec: { date?: string; initiative?: string; attendees?: string[] } & NoteSpec,
) {
  const { date, initiative, attendees, fields, links, ...rest } = spec;
  return note("meeting", "MTG-" + id + " M", {
    ...rest,
    fields: { ...(date ? { mnt_date: date } : {}), ...fields },
    links: {
      ...(initiative ? { mnt_initiative: initiative } : {}),
      ...(attendees ? { mnt_attendees: attendees } : {}),
      ...links,
    },
  });
}

function decision(id: number, spec: { date?: string; links?: NoteSpec["links"]; body?: string[] }) {
  return note("decision", "DEC-" + id + " D", {
    body: spec.body,
    fields: spec.date ? { mnt_date: spec.date } : {},
    links: spec.links,
  });
}

const INI_1 = note("initiative", "INI-1 Core");
const INI_2 = note("initiative", "INI-2 Other");
const ORG_1 = note("organization", "ORG-1 Acme");
const ORG_2 = note("organization", "ORG-2 Beta");
const KIM = note("person", "PER-1 Kim", { links: { mnt_organization: "ORG-1 Acme" } });
const LEE = note("person", "PER-2 Lee", { links: { mnt_organization: "ORG-1 Acme" } });
const PARK = note("person", "PER-3 Park", { links: { mnt_organization: "ORG-2 Beta" } });

describe("decisionChain", () => {
  const dec1 = decision(1, {});
  const dec2 = decision(2, { links: { mnt_supersedes: "DEC-1 D" } });
  const dec3 = decision(3, { links: { mnt_supersedes: "DEC-2 D" } });
  const dec4 = decision(4, {});

  it("follows mnt_supersedes forward and back, nearest first", () => {
    const { graph } = setup([dec1, dec2, dec3, dec4]);
    const middle = decisionChain(graph, dec2.path);
    expect(names(middle.older)).toEqual(["DEC-1 D"]);
    expect(names(middle.newer)).toEqual(["DEC-3 D"]);
    expect(middle.supersededBy?.basename).toBe("DEC-3 D");

    const last = decisionChain(graph, dec3.path);
    expect(names(last.older)).toEqual(["DEC-2 D", "DEC-1 D"]);
    expect(last.newer).toEqual([]);
    expect(last.supersededBy).toBeNull();

    const first = decisionChain(graph, dec1.path);
    expect(names(first.newer)).toEqual(["DEC-2 D", "DEC-3 D"]);
    expect(first.supersededBy?.basename).toBe("DEC-2 D");
  });

  it("returns nothing for a decision outside any chain", () => {
    const { graph } = setup([dec1, dec2, dec3, dec4]);
    expect(decisionChain(graph, dec4.path)).toEqual({ older: [], newer: [], supersededBy: null });
  });

  it("stops at a loop", () => {
    const a = decision(1, { links: { mnt_supersedes: "DEC-2 D" } });
    const b = decision(2, { links: { mnt_supersedes: "DEC-1 D" } });
    const { graph } = setup([a, b]);
    const chain = decisionChain(graph, a.path);
    expect(names(chain.older)).toEqual(["DEC-2 D"]);
    expect(names(chain.newer)).toEqual(["DEC-2 D"]);
  });

  it("ignores a mnt_supersedes that does not point at a decision, and body links", () => {
    const person = note("person", "PER-9 X");
    const odd = decision(5, { links: { mnt_supersedes: "PER-9 X" }, body: ["DEC-4 D"] });
    const { graph } = setup([person, odd, dec4]);
    expect(decisionChain(graph, odd.path).older).toEqual([]);
    expect(decisionChain(graph, dec4.path).newer).toEqual([]);
  });

  it("picks the first successor in index order when two decisions replace one", () => {
    const twin = decision(6, { links: { mnt_supersedes: "DEC-1 D" } });
    const { graph } = setup([dec1, dec2, twin]);
    expect(decisionChain(graph, dec1.path).supersededBy?.basename).toBe("DEC-2 D");
  });
});

describe("meetingActionItems", () => {
  const lines = [
    "## 액션 아이템",
    "- [ ] Write the doc",
    "- [x] Ship it",
    "  * [X] Nested",
    "1. [ ] Numbered",
    "- plain item",
  ];
  const sync = note("meeting", "MTG-1 Sync", {
    listItems: [
      { line: 1, task: " " },
      { line: 2, task: "x" },
      { line: 3, task: "X" },
      { line: 4, task: " " },
      { line: 5 },
      { line: 99, task: " " },
    ],
  });

  it("returns checkbox items with their text and state", () => {
    const { graph } = setup([sync]);
    expect(meetingActionItems(graph, sync.path, (line) => lines[line])).toEqual([
      { line: 1, done: false, text: "Write the doc" },
      { line: 2, done: true, text: "Ship it" },
      { line: 3, done: true, text: "Nested" },
      { line: 4, done: false, text: "Numbered" },
    ]);
  });

  it("returns nothing for a note without checkboxes", () => {
    const empty = note("meeting", "MTG-2 Empty");
    const { graph } = setup([empty]);
    expect(meetingActionItems(graph, empty.path, () => "- [ ] x")).toEqual([]);
  });
});

describe("meetingNeighbors", () => {
  const mtg1 = meeting(1, { date: "2026-12-01T10:00", initiative: "INI-1 Core" });
  const mtg2 = meeting(2, { date: "2026-12-10", initiative: "INI-1 Core" });
  const mtg3 = meeting(3, { date: "2026-12-20T09:00", initiative: "INI-1 Core" });
  const mtg4 = meeting(4, { date: "2026-12-15", initiative: "INI-2 Other" });
  const mtg5 = meeting(5, { initiative: "INI-1 Core" });
  const mtg6 = meeting(6, { date: "2026-12-05" });
  const files = [INI_1, INI_2, mtg3, mtg1, mtg2, mtg4, mtg5, mtg6];

  it("finds the previous and next meeting of the initiative by date", () => {
    const { graph } = setup(files);
    const middle = meetingNeighbors(graph, mtg2.path);
    expect(middle.previous?.basename).toBe("MTG-1 M");
    expect(middle.next?.basename).toBe("MTG-3 M");
    expect(meetingNeighbors(graph, mtg1.path)).toMatchObject({ previous: null });
    expect(meetingNeighbors(graph, mtg1.path).next?.basename).toBe("MTG-2 M");
    expect(meetingNeighbors(graph, mtg3.path).next).toBeNull();
  });

  it("stays inside the initiative", () => {
    const { graph } = setup(files);
    expect(meetingNeighbors(graph, mtg4.path)).toEqual({ previous: null, next: null });
  });

  it("gives no neighbors to a meeting without a date or an initiative", () => {
    const { graph } = setup(files);
    expect(meetingNeighbors(graph, mtg5.path)).toEqual({ previous: null, next: null });
    expect(meetingNeighbors(graph, mtg6.path)).toEqual({ previous: null, next: null });
  });

  it("skips undated meetings in the order", () => {
    const { graph } = setup(files);
    expect(meetingNeighbors(graph, mtg3.path).previous?.basename).toBe("MTG-2 M");
  });

  it("orders meetings with the same date by index order", () => {
    const a = meeting(7, { date: "2026-12-30", initiative: "INI-1 Core" });
    const b = meeting(8, { date: "2026-12-30", initiative: "INI-1 Core" });
    const { graph } = setup([INI_1, a, b]);
    expect(meetingNeighbors(graph, a.path).next?.basename).toBe("MTG-8 M");
    expect(meetingNeighbors(graph, b.path).previous?.basename).toBe("MTG-7 M");
  });

  it("gives nothing for a note that is not a meeting", () => {
    const { graph } = setup(files);
    expect(meetingNeighbors(graph, INI_1.path)).toEqual({ previous: null, next: null });
    expect(meetingNeighbors(graph, "minutiae/object/meeting/none.md")).toEqual({
      previous: null,
      next: null,
    });
  });
});

describe("meetingOutputs", () => {
  const mtg = meeting(1, { date: "2026-12-01", initiative: "INI-1 Core" });
  const dec1 = decision(1, { date: "2026-12-02", body: ["MTG-1 M"] });
  const dec2 = decision(2, { date: "2026-12-05", links: { mnt_related: "MTG-1 M" } });
  const dec3 = decision(3, {});
  const iss1 = issue(1, { body: ["MTG-1 M"] });
  const iss2 = issue(2, {});
  const note1 = note("note", "NOTE-1 N", { body: ["MTG-1 M"] });

  it("collects the decisions and issues that link to the meeting", () => {
    const { graph } = setup([INI_1, mtg, dec1, dec2, dec3, iss1, iss2, note1]);
    const outputs = meetingOutputs(graph, mtg.path);
    expect(names(outputs.decisions)).toEqual(["DEC-2 D", "DEC-1 D"]);
    expect(names(outputs.issues)).toEqual(["ISS-1 Task"]);
  });
});

describe("status helpers", () => {
  function object(type: ObjectType, fields: Record<string, unknown>): AtlasObject {
    const index = new ObjectIndex();
    const file = note(type, "X-1 Y", { fields });
    index.rebuild([file]);
    return index.get(file.path)!;
  }

  it("reads issue statuses as the tracker does", () => {
    expect(issueStatusOf(object("issue", { mnt_status: "Done" }))).toBe("done");
    expect(issueStatusOf(object("issue", { mnt_status: " progressing " }))).toBe("progressing");
    expect(issueStatusOf(object("issue", {}))).toBe("backlog");
    expect(issueStatusOf(object("issue", { mnt_status: "weird" }))).toBe("backlog");
    expect(issueStatusOf(object("issue", { mnt_status: 3 }))).toBe("backlog");
  });

  it("reads project statuses as the tracker does", () => {
    expect(projectStatusOf(object("project", { mnt_status: "always" }))).toBe("ongoing");
    expect(projectStatusOf(object("project", { mnt_status: "active" }))).toBe("progressing");
    expect(projectStatusOf(object("project", { mnt_status: "paused" }))).toBe("paused");
    expect(projectStatusOf(object("project", {}))).toBe("planned");
  });

  it("reads initiative statuses as the tracker does", () => {
    expect(initiativeStatusOf(object("initiative", { mnt_status: "Planned" }))).toBe("planned");
    expect(initiativeStatusOf(object("initiative", { mnt_status: "completed" }))).toBe("completed");
    expect(initiativeStatusOf(object("initiative", {}))).toBe("active");
    expect(initiativeStatusOf(object("initiative", { mnt_status: "weird" }))).toBe("active");
  });

  it("counts progress as done over all but canceled", () => {
    const issues = ["done", "done", "canceled", "todo", "progressing"].map((mnt_status) =>
      object("issue", { mnt_status }),
    );
    expect(countProgress(issues)).toEqual({ done: 2, total: 4, ratio: 0.5 });
    expect(countProgress([])).toEqual({ done: 0, total: 0, ratio: 0 });
    expect(countProgress([object("issue", { mnt_status: "canceled" })]).ratio).toBe(0);
  });
});

describe("initiativeOverview and projectOverview", () => {
  const prj1 = project(1, "progressing", "INI-1 Core");
  const prj2 = project(2, "ongoing", "INI-1 Core");
  const prj3 = project(3, "paused", "INI-1 Core");
  const prj4 = project(4, "completed", "INI-1 Core");
  const prj5 = project(5, "progressing", "INI-2 Other");
  const prj6 = project(6, "planned", "INI-1 Core");
  const issues = [
    issue(1, { status: "backlog", project: "PRJ-1 P" }),
    issue(2, { status: "todo", project: "PRJ-1 P" }),
    issue(3, { status: "progressing", project: "PRJ-1 P" }),
    issue(4, { status: "paused", project: "PRJ-1 P" }),
    issue(5, { status: "done", project: "PRJ-1 P" }),
    issue(6, { status: "done", project: "PRJ-1 P" }),
    issue(7, { status: "canceled", project: "PRJ-1 P" }),
    issue(8, { project: "PRJ-1 P" }),
    issue(9, { status: "done", project: "PRJ-2 P" }),
    issue(10, { status: "todo", project: "PRJ-4 P" }),
    issue(11, { status: "todo", project: "PRJ-5 P" }),
    issue(12, { status: "todo" }),
  ];
  const meetings = [
    meeting(1, {
      date: "2026-12-01",
      initiative: "INI-1 Core",
      attendees: ["PER-1 Kim", "PER-2 Lee"],
    }),
    meeting(2, {
      date: "2026-12-10",
      initiative: "INI-1 Core",
      attendees: ["PER-1 Kim"],
      links: { mnt_related: "PRJ-1 P" },
    }),
    meeting(3, {
      date: "2026-12-20",
      initiative: "INI-1 Core",
      attendees: ["PER-1 Kim", "PER-2 Lee"],
    }),
    meeting(4, {
      date: "2026-12-15",
      initiative: "INI-2 Other",
      attendees: ["PER-3 Park", "PER-2 Lee"],
    }),
    meeting(5, { initiative: "INI-1 Core" }),
  ];
  const decisions = [
    decision(1, { date: "2026-11-01", links: { mnt_initiative: "INI-1 Core" } }),
    decision(2, { date: "2026-11-10", links: { mnt_initiative: "INI-1 Core" } }),
    decision(3, { date: "2026-12-01", links: { mnt_initiative: "INI-1 Core" }, body: ["PRJ-1 P"] }),
    decision(4, { links: { mnt_initiative: "INI-2 Other" } }),
    decision(5, { links: { mnt_initiative: "INI-1 Core" } }),
  ];
  const components = [
    note("component", "CMP-1 Api", { links: { mnt_initiative: "INI-1 Core" } }),
    note("component", "CMP-2 Db", { links: { mnt_initiative: "INI-2 Other" } }),
    note("component", "CMP-3 Web", { links: { mnt_initiative: "INI-1 Core" } }),
  ];
  const world = [
    INI_1,
    INI_2,
    KIM,
    LEE,
    PARK,
    prj1,
    prj2,
    prj3,
    prj4,
    prj5,
    prj6,
    ...issues,
    ...meetings,
    ...decisions,
    ...components,
  ];

  it("lists the active projects with progress", () => {
    const { graph } = setup(world);
    const overview = initiativeOverview(graph, INI_1.path);
    expect(
      overview.activeProjects.map(({ project, status, progress }) => [
        project.basename,
        status,
        progress.done,
        progress.total,
      ]),
    ).toEqual([
      ["PRJ-1 P", "progressing", 2, 7],
      ["PRJ-2 P", "ongoing", 1, 1],
      ["PRJ-3 P", "paused", 0, 0],
    ]);
    expect(overview.activeProjects[0]?.progress.ratio).toBeCloseTo(2 / 7);
    expect(overview.activeProjects[2]?.progress.ratio).toBe(0);
  });

  it("counts open issues over every project of the initiative", () => {
    const { graph } = setup(world);
    expect(initiativeOverview(graph, INI_1.path).openIssueCount).toBe(6);
    expect(initiativeOverview(graph, INI_2.path).openIssueCount).toBe(1);
  });

  it("lists decisions and meetings newest first, undated last, and components in id order", () => {
    const { graph } = setup(world);
    const overview = initiativeOverview(graph, INI_1.path);
    expect(names(overview.decisions)).toEqual(["DEC-3 D", "DEC-2 D", "DEC-1 D", "DEC-5 D"]);
    expect(names(overview.meetings)).toEqual(["MTG-3 M", "MTG-2 M", "MTG-1 M", "MTG-5 M"]);
    expect(names(overview.components)).toEqual(["CMP-1 Api", "CMP-3 Web"]);
  });

  it("ranks people by the meetings they attended", () => {
    const { graph } = setup(world);
    const people = (path: string) =>
      initiativeOverview(graph, path).people.map(({ person, meetings }) => [
        person.basename,
        meetings,
      ]);
    expect(people(INI_1.path)).toEqual([
      ["PER-1 Kim", 3],
      ["PER-2 Lee", 2],
    ]);
    expect(people(INI_2.path)).toEqual([
      ["PER-3 Park", 1],
      ["PER-2 Lee", 1],
    ]);
  });

  it("groups the issues of a project by status", () => {
    const { graph } = setup(world);
    const overview = projectOverview(graph, prj1.path);
    expect(names(overview.todo)).toEqual(["ISS-1 Task", "ISS-2 Task", "ISS-8 Task"]);
    expect(names(overview.inProgress)).toEqual(["ISS-3 Task", "ISS-4 Task"]);
    expect(names(overview.done)).toEqual(["ISS-5 Task", "ISS-6 Task"]);
    expect(overview.progress).toMatchObject({ done: 2, total: 7 });
  });

  it("finds the decisions and meetings that link to the project", () => {
    const { graph } = setup(world);
    const overview = projectOverview(graph, prj1.path);
    expect(names(overview.decisions)).toEqual(["DEC-3 D"]);
    expect(names(overview.meetings)).toEqual(["MTG-2 M"]);
  });

  it("gives an empty project empty groups", () => {
    const { graph } = setup(world);
    expect(projectOverview(graph, prj6.path)).toEqual({
      progress: { done: 0, total: 0, ratio: 0 },
      todo: [],
      inProgress: [],
      done: [],
      decisions: [],
      meetings: [],
    });
  });
});

describe("personOverview", () => {
  const meetings = [
    meeting(1, { date: "2026-12-01", initiative: "INI-1 Core", attendees: ["PER-1 Kim"] }),
    meeting(2, { date: "2026-12-10", attendees: ["PER-1 Kim", "PER-2 Lee"] }),
    meeting(3, { date: "2026-12-20", attendees: ["PER-2 Lee"], body: ["PER-1 Kim"] }),
    meeting(4, { attendees: ["PER-1 Kim"] }),
  ];
  const components = [
    note("component", "CMP-1 Api", { links: { mnt_owner: "PER-1 Kim" } }),
    note("component", "CMP-2 Db", { links: { mnt_owner: "PER-2 Lee" } }),
    note("component", "CMP-3 Web", { body: ["PER-1 Kim"] }),
  ];
  const decisions = [
    decision(1, { date: "2026-11-01", body: ["PER-1 Kim"] }),
    decision(2, { date: "2026-11-09", links: { mnt_related: "PER-1 Kim" } }),
    decision(3, { body: ["PER-2 Lee"] }),
  ];

  it("collects meetings, owned components and decisions", () => {
    const { graph } = setup([INI_1, KIM, LEE, ...meetings, ...components, ...decisions]);
    const overview = personOverview(graph, KIM.path);
    expect(names(overview.meetings)).toEqual(["MTG-2 M", "MTG-1 M", "MTG-4 M"]);
    expect(names(overview.components)).toEqual(["CMP-1 Api"]);
    expect(names(overview.decisions)).toEqual(["DEC-2 D", "DEC-1 D"]);
  });
});

describe("organizationOverview", () => {
  const meetings = [
    meeting(1, { date: "2026-12-01", initiative: "INI-1 Core", attendees: ["PER-1 Kim"] }),
    meeting(2, {
      date: "2026-12-10",
      initiative: "INI-2 Other",
      attendees: ["PER-1 Kim", "PER-2 Lee"],
    }),
    meeting(3, { date: "2026-12-20", initiative: "INI-2 Other", attendees: ["PER-2 Lee"] }),
    meeting(4, { date: "2026-12-15", initiative: "INI-1 Core", attendees: ["PER-3 Park"] }),
    meeting(5, { date: "2026-12-25", attendees: ["PER-1 Kim"] }),
  ];
  const world = [INI_1, INI_2, ORG_1, ORG_2, KIM, LEE, PARK, ...meetings];

  it("gathers the people, their meetings once each, and the initiatives of those meetings", () => {
    const { graph } = setup(world);
    const overview = organizationOverview(graph, ORG_1.path);
    expect(names(overview.people)).toEqual(["PER-1 Kim", "PER-2 Lee"]);
    expect(names(overview.meetings)).toEqual(["MTG-5 M", "MTG-3 M", "MTG-2 M", "MTG-1 M"]);
    expect(names(overview.initiatives)).toEqual(["INI-2 Other", "INI-1 Core"]);
  });

  it("leaves other organizations out", () => {
    const { graph } = setup(world);
    const overview = organizationOverview(graph, ORG_2.path);
    expect(names(overview.people)).toEqual(["PER-3 Park"]);
    expect(names(overview.meetings)).toEqual(["MTG-4 M"]);
    expect(names(overview.initiatives)).toEqual(["INI-1 Core"]);
  });
});

describe("componentOverview", () => {
  const api = note("component", "CMP-1 Api", {
    links: { mnt_depends_on: ["CMP-2 Db", "PER-1 Kim"] },
  });
  const db = note("component", "CMP-2 Db");
  const web = note("component", "CMP-3 Web", { links: { mnt_depends_on: "CMP-1 Api" } });
  const cli = note("component", "CMP-4 Cli", {
    links: { mnt_depends_on: ["CMP-1 Api", "CMP-3 Web"] },
  });
  const decisions = [
    decision(1, { date: "2026-11-01", links: { mnt_component: "CMP-1 Api" } }),
    decision(2, { date: "2026-12-01", body: ["CMP-1 Api"] }),
    decision(3, { links: { mnt_component: "CMP-2 Db" } }),
  ];
  const issues = [
    issue(1, { body: ["CMP-1 Api"] }),
    issue(2, { status: "progressing", links: { mnt_related: "CMP-1 Api" } }),
    issue(3, { status: "done", body: ["CMP-1 Api"] }),
    issue(4, { status: "canceled", links: { mnt_related: "CMP-1 Api" } }),
    issue(5, { links: { mnt_labels: "CMP-1 Api" } }),
    issue(6, { body: ["CMP-2 Db"] }),
  ];
  const world = [KIM, api, db, web, cli, ...decisions, ...issues];

  it("follows the dependencies both ways", () => {
    const { graph } = setup(world);
    const overview = componentOverview(graph, api.path);
    expect(names(overview.dependsOn)).toEqual(["CMP-2 Db"]);
    expect(names(overview.dependedBy)).toEqual(["CMP-3 Web", "CMP-4 Cli"]);

    const leaf = componentOverview(graph, db.path);
    expect(leaf.dependsOn).toEqual([]);
    expect(names(leaf.dependedBy)).toEqual(["CMP-1 Api"]);
  });

  it("finds the decisions that link to the component, newest first", () => {
    const { graph } = setup(world);
    expect(names(componentOverview(graph, api.path).decisions)).toEqual(["DEC-2 D", "DEC-1 D"]);
  });

  it("finds open issues linked from the body or mnt_related only", () => {
    const { graph } = setup(world);
    expect(names(componentOverview(graph, api.path).openIssues)).toEqual([
      "ISS-1 Task",
      "ISS-2 Task",
    ]);
  });
});

describe("meetingAttendees", () => {
  it("lists the people in mnt_attendees in link order and skips other objects", () => {
    const kim = note("person", "PER-1 Kim");
    const park = note("person", "PER-2 Park");
    const initiative = note("initiative", "INI-1 Core");
    const meeting = note("meeting", "MTG-1 Sync", {
      links: {
        mnt_attendees: ["PER-2 Park", "PER-1 Kim", "INI-1 Core"],
      },
    });
    const { graph } = setup([kim, park, initiative, meeting]);
    expect(names(meetingAttendees(graph, meeting.path))).toEqual(["PER-2 Park", "PER-1 Kim"]);
  });
});

describe("decisionImpact", () => {
  const cmp = note("component", "CMP-1 Tracker");
  const cmp2 = note("component", "CMP-2 Atlas");
  const issue = note("issue", "ISS-1 Fix");
  const person = note("person", "PER-1 Kim");
  const meeting = note("meeting", "MTG-1 Sync");

  it("lists the named components, then the other affected objects the body mentions", () => {
    const decision = note("decision", "DEC-1 Keep ids", {
      links: { mnt_component: ["CMP-1 Tracker"] },
      body: ["ISS-1 Fix", "CMP-1 Tracker", "CMP-2 Atlas", "PER-1 Kim", "MTG-1 Sync"],
    });
    const { graph } = setup([cmp, cmp2, issue, person, meeting, decision]);
    const impact = decisionImpact(graph, decision.path);
    expect(names(impact.components)).toEqual(["CMP-1 Tracker"]);
    expect(names(impact.mentioned)).toEqual(["ISS-1 Fix", "CMP-2 Atlas"]);
  });

  it("is empty for a decision without links", () => {
    const decision = note("decision", "DEC-2 Alone");
    const { graph } = setup([decision]);
    expect(decisionImpact(graph, decision.path)).toEqual({ components: [], mentioned: [] });
  });
});

describe("connectedObjects", () => {
  const issue = note("issue", "ISS-1 Fix", { body: ["DEC-1 Keep ids"] });
  const decision = note("decision", "DEC-1 Keep ids");
  const meeting = note("meeting", "MTG-1 Sync", { links: { mnt_related: "ISS-1 Fix" } });
  const unrelated = note("note", "NOTE-1 Other");

  it("joins both directions, any key or the body, in index order, without the object itself", () => {
    const { graph } = setup([issue, decision, meeting, unrelated]);
    expect(names(connectedObjects(graph, issue.path))).toEqual(["DEC-1 Keep ids", "MTG-1 Sync"]);
  });

  it("keeps only the asked types", () => {
    const { graph } = setup([issue, decision, meeting, unrelated]);
    expect(names(connectedObjects(graph, issue.path, ["meeting"]))).toEqual(["MTG-1 Sync"]);
    expect(connectedObjects(graph, unrelated.path)).toEqual([]);
  });
});
