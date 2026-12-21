import { describe, expect, it } from "bun:test";

import type { ModelEnv } from "../src/page/context";
import { componentLayout, componentModel } from "../src/page/layouts/component";
import { initiativeLayout, initiativeModel } from "../src/page/layouts/initiative";
import { organizationLayout, organizationModel } from "../src/page/layouts/organization";
import { personLayout, personModel } from "../src/page/layouts/person";
import { projectLayout, projectModel } from "../src/page/layouts/project";
import { type FakeElement, fakeRoot } from "./fakeDom";
import { note, setup } from "./graphFixtures";
import { makeContext } from "./pageFixtures";

function envOf(files: ReturnType<typeof note>[], name: string) {
  const { index, graph } = setup(files);
  const object = index.list().find((candidate) => candidate.basename === name);
  if (!object) throw new Error("No object " + name);
  const env: ModelEnv = { object, graph, lines: null };
  return { env, object };
}

function click(element: FakeElement): void {
  element.dispatch("click", { metaKey: false, ctrlKey: false });
}

function buttons(root: FakeElement): FakeElement[] {
  return root.all().filter((element) => element.tag === "button");
}

function projectOf(id: number, status: string, initiative = "INI-1 Core") {
  return note("project", "PRJ-" + id + " P", {
    fields: { mnt_status: status },
    links: { mnt_initiative: initiative },
  });
}

function issueOf(id: number, status: string, project: string) {
  return note("issue", "ISS-" + id + " I", {
    fields: { mnt_status: status },
    links: { mnt_project: project },
  });
}

describe("initiative page", () => {
  const ini = note("initiative", "INI-1 Core", { fields: { mnt_color: "violet" } });
  const prj1 = projectOf(1, "progressing");
  const prj2 = projectOf(2, "completed");
  const kim = note("person", "PER-1 Kim");
  const lee = note("person", "PER-2 Lee");
  const files = [
    ini,
    prj1,
    prj2,
    issueOf(1, "done", "PRJ-1 P"),
    issueOf(2, "done", "PRJ-1 P"),
    issueOf(3, "todo", "PRJ-1 P"),
    issueOf(4, "canceled", "PRJ-1 P"),
    issueOf(5, "progressing", "PRJ-2 P"),
    note("decision", "DEC-1 A", {
      fields: { mnt_status: "accepted", mnt_date: "2026-12-01" },
      links: { mnt_initiative: "INI-1 Core" },
    }),
    note("decision", "DEC-2 B", {
      fields: { mnt_status: "proposed", mnt_date: "2026-12-10" },
      links: { mnt_initiative: "INI-1 Core" },
    }),
    note("component", "CMP-1 Tracker", { links: { mnt_initiative: "INI-1 Core" } }),
    note("meeting", "MTG-1 First", {
      fields: { mnt_date: "2026-12-14T10:00" },
      links: { mnt_initiative: "INI-1 Core", mnt_attendees: ["PER-1 Kim", "PER-2 Lee"] },
    }),
    note("meeting", "MTG-2 Second", {
      fields: { mnt_date: "2026-12-21T14:00" },
      links: { mnt_initiative: "INI-1 Core", mnt_attendees: ["PER-1 Kim"] },
    }),
    kim,
    lee,
  ];

  it("counts the stats, shapes the project cards and orders the lists newest first", () => {
    const model = initiativeModel(envOf(files, "INI-1 Core").env);
    expect(model.stats).toEqual({
      activeProjects: 1,
      openIssues: 2,
      decisions: 2,
      lastMeeting: "12-21",
    });
    expect(model.projects).toEqual([
      {
        ref: expect.objectContaining({ id: "PRJ-1" }),
        status: "progressing",
        done: 2,
        total: 3,
        percent: 67,
      },
    ]);
    expect(model.decisions.map((row) => [row.ref.id, row.badge])).toEqual([
      ["DEC-2", "proposed"],
      ["DEC-1", "accepted"],
    ]);
    expect(model.meetings.map((meeting) => [meeting.ref.id, meeting.date])).toEqual([
      ["MTG-2", "2026-12-21"],
      ["MTG-1", "2026-12-14"],
    ]);
    expect(model.people.map((entry) => [entry.ref.id, entry.meetings])).toEqual([
      ["PER-1", 2],
      ["PER-2", 1],
    ]);
    expect(model.components.map((ref) => ref.id)).toEqual(["CMP-1"]);
  });

  it("limits the recent lists but counts all rows", () => {
    const many = Array.from({ length: 7 }, (_, at) =>
      note("meeting", "MTG-" + (at + 1) + " M", {
        fields: { mnt_date: "2026-12-0" + (at + 1) },
        links: { mnt_initiative: "INI-1 Core" },
      }),
    );
    const model = initiativeModel(envOf([ini, ...many], "INI-1 Core").env);
    expect(model.meetings).toHaveLength(5);
    expect(model.meetingCount).toBe(7);
    expect(model.meetings[0].ref.id).toBe("MTG-7");
  });

  it("draws the stat cells, a progress card and the memo bar that toggles the body", () => {
    const { env, object } = envOf(files, "INI-1 Core");
    const { ctx, expansions, opened } = makeContext(object);
    const above = fakeRoot();
    const below = fakeRoot();
    const page = initiativeLayout.prepare(env);
    page.above(ctx, above);
    page.below(ctx, below);

    expect(initiativeLayout.collapseBody).toBe(true);
    expect(above.findAll("atlas-stat").map((stat) => stat.text)).toEqual([
      "1active projects",
      "2open issues",
      "2decisions",
      "12-21last meeting",
    ]);
    expect(above.find("atlas-track").children[0].styles.get("--atlas-progress")).toBe("67%");
    expect(above.find("atlas-card-caption").text).toBe("2/3 issues");
    expect(above.find("atlas-swatch").styles.get("--atlas-swatch")).toBe("#7c3aed");
    expect(above.findAll("atlas-person-row").map((row) => row.text)).toEqual([
      "KKim미팅 2",
      "LLee미팅 1",
    ]);
    expect(below.children).toHaveLength(0);

    click(above.find("atlas-memo"));
    expect(expansions).toEqual([true]);
    click(above.findAll("atlas-card")[0]);
    expect(opened).toEqual([[prj1.path, false]]);
  });

  it("explains each empty panel", () => {
    const { env, object } = envOf([ini], "INI-1 Core");
    const above = fakeRoot();
    initiativeLayout.prepare(env).above(makeContext(object).ctx, above);
    expect(above.findAll("atlas-empty").map((element) => element.text)).toEqual([
      "진행 중인 project 없음",
      "decision 없음",
      "component 없음",
      "없음",
      "미팅 참석자가 없음",
    ]);
    expect(above.findAll("atlas-stat").map((stat) => stat.text)[3]).toBe("—last meeting");
  });
});

describe("project page", () => {
  const ini = note("initiative", "INI-1 Core");
  const prj = projectOf(1, "progressing");
  const issues = [
    issueOf(1, "todo", "PRJ-1 P"),
    issueOf(2, "progressing", "PRJ-1 P"),
    issueOf(3, "paused", "PRJ-1 P"),
    ...[4, 5, 6, 7, 8, 9, 10].map((id) => issueOf(id, "done", "PRJ-1 P")),
    issueOf(11, "canceled", "PRJ-1 P"),
  ];
  const dec = note("decision", "DEC-1 A", {
    fields: { mnt_status: "accepted" },
    body: ["PRJ-1 P"],
  });
  const mtg = note("meeting", "MTG-1 M", {
    fields: { mnt_date: "2026-12-14T10:00" },
    links: { mnt_related: "PRJ-1 P" },
  });
  const files = [ini, prj, ...issues, dec, mtg];

  it("groups issues into three columns, newest done first, with the overflow counted", () => {
    const model = projectModel(envOf(files, "PRJ-1 P").env);
    expect(model.status).toBe("progressing");
    expect([model.done, model.total, model.percent]).toEqual([7, 10, 70]);
    expect(model.issueCount).toBe(10);
    expect(model.columns.map((column) => [column.title, column.count, column.hidden])).toEqual([
      ["Todo", 1, 0],
      ["In Progress", 2, 0],
      ["Done", 7, 2],
    ]);
    expect(model.columns[2].cards.map((ref) => ref.id)).toEqual([
      "ISS-10",
      "ISS-9",
      "ISS-8",
      "ISS-7",
      "ISS-6",
    ]);
    expect(model.meetings.map((meeting) => meeting.date)).toEqual(["2026-12-14"]);
  });

  it("draws the status with a lock, the progress bar, the board and the open button", () => {
    const { env, object } = envOf(files, "PRJ-1 P");
    const { ctx, tracker, opened } = makeContext(object);
    const above = fakeRoot();
    projectLayout.prepare(env).above(ctx, above);

    expect(above.find("atlas-badge").text).toBe("In Progress");
    expect(above.findAll("atlas-lock").map((lock) => lock.text)).toContain("🔒 tracker");
    expect(above.find("atlas-track").hasClass("is-large")).toBe(true);
    expect(above.find("is-strong").text).toBe("7/10");
    expect(above.findAll("atlas-kcol")).toHaveLength(3);
    expect(above.find("atlas-kmore").text).toBe("+2 more");
    const [open] = buttons(above);
    click(open);
    expect(tracker.opens).toBe(1);
    click(above.findAll("atlas-kcard")[0]);
    expect(opened).toEqual([[issues[0].path, false]]);
  });

  it("shows empty columns and panels for a project without issues", () => {
    const { env, object } = envOf([projectOf(2, "planned")], "PRJ-2 P");
    const above = fakeRoot();
    projectLayout.prepare(env).above(makeContext(object).ctx, above);
    expect(above.findAll("atlas-empty").map((element) => element.text)).toEqual([
      "없음",
      "없음",
      "없음",
      "decision 없음",
      "meeting 없음",
    ]);
    expect(above.find("is-strong").text).toBe("0/0");
  });
});

describe("person page", () => {
  const org = note("organization", "ORG-1 Acme");
  const kim = note("person", "PER-1 김민지", { links: { mnt_organization: "ORG-1 Acme" } });
  const cmp = note("component", "CMP-1 Atlas", { links: { mnt_owner: "PER-1 김민지" } });
  const dec = note("decision", "DEC-1 A", {
    fields: { mnt_status: "accepted" },
    body: ["PER-1 김민지"],
  });
  const mtg1 = note("meeting", "MTG-1 Old", {
    fields: { mnt_date: "2026-11-30T10:00" },
    links: { mnt_attendees: ["PER-1 김민지"] },
  });
  const mtg2 = note("meeting", "MTG-2 New", {
    fields: { mnt_date: "2026-12-21T14:00" },
    links: { mnt_attendees: ["PER-1 김민지"] },
  });
  const files = [org, kim, cmp, dec, mtg1, mtg2];

  it("lists meetings newest first, owned components and mentioning decisions", () => {
    const model = personModel(envOf(files, "PER-1 김민지").env);
    expect(model.meetings.map((meeting) => meeting.ref.id)).toEqual(["MTG-2", "MTG-1"]);
    expect(model.components.map((ref) => ref.id)).toEqual(["CMP-1"]);
    expect(model.decisions.map((row) => [row.ref.id, row.badge])).toEqual([["DEC-1", "accepted"]]);
  });

  it("puts a large avatar with the first character of the name in the header", () => {
    const { env, object } = envOf(files, "PER-1 김민지");
    const above = fakeRoot();
    personLayout.prepare(env).above(makeContext(object).ctx, above);
    const avatar = above.find("atlas-avatar");
    expect(avatar.text).toBe("김");
    expect(avatar.hasClass("is-large")).toBe(true);
    expect(above.findAll("atlas-timeline-line")).toHaveLength(2);
    expect(above.find("atlas-memo")).toBeDefined();
  });

  it("explains empty panels", () => {
    const { env, object } = envOf([note("person", "PER-2 Lone")], "PER-2 Lone");
    const above = fakeRoot();
    personLayout.prepare(env).above(makeContext(object).ctx, above);
    expect(above.findAll("atlas-empty").map((element) => element.text)).toEqual([
      "없음",
      "담당 component 없음",
      "decision 없음",
    ]);
  });
});

describe("organization page", () => {
  const org = note("organization", "ORG-1 Acme");
  const kim = note("person", "PER-1 Kim", {
    fields: { mnt_role: "Lead" },
    links: { mnt_organization: "ORG-1 Acme" },
  });
  const lee = note("person", "PER-2 Lee", { links: { mnt_organization: "ORG-1 Acme" } });
  const ini = note("initiative", "INI-1 Core");
  const mtg = note("meeting", "MTG-1 M", {
    fields: { mnt_date: "2026-12-14T10:00" },
    links: { mnt_attendees: ["PER-1 Kim"], mnt_initiative: "INI-1 Core" },
  });
  const files = [org, kim, lee, ini, mtg];

  it("lists the people with their role and the initiatives reached through their meetings", () => {
    const model = organizationModel(envOf(files, "ORG-1 Acme").env);
    expect(model.people.map((entry) => [entry.ref.id, entry.role])).toEqual([
      ["PER-1", "Lead"],
      ["PER-2", null],
    ]);
    expect(model.initiatives.map((ref) => ref.id)).toEqual(["INI-1"]);
    expect(model.meetingCount).toBe(1);
  });

  it("draws a card for each person that opens the person", () => {
    const { env, object } = envOf(files, "ORG-1 Acme");
    const { ctx, opened } = makeContext(object);
    const above = fakeRoot();
    organizationLayout.prepare(env).above(ctx, above);
    const cards = above.findAll("is-person");
    expect(cards.map((element) => element.text)).toEqual(["KKimLead", "LLee"]);
    click(cards[1]);
    expect(opened).toEqual([[lee.path, false]]);
  });

  it("explains an organization nobody belongs to", () => {
    const { env, object } = envOf([org], "ORG-1 Acme");
    const above = fakeRoot();
    organizationLayout.prepare(env).above(makeContext(object).ctx, above);
    expect(above.findAll("atlas-empty").map((element) => element.text)).toEqual([
      "소속 사람 없음",
      "관련 initiative 없음",
      "meeting 없음",
    ]);
  });
});

describe("component page", () => {
  const shared = note("component", "CMP-3 Shared");
  const tracker = note("component", "CMP-1 Tracker", {
    links: { mnt_depends_on: ["CMP-3 Shared"] },
  });
  const atlas = note("component", "CMP-4 Atlas", { links: { mnt_depends_on: ["CMP-1 Tracker"] } });
  const dec = note("decision", "DEC-1 A", {
    fields: { mnt_status: "accepted" },
    body: ["CMP-1 Tracker"],
  });
  const open = note("issue", "ISS-1 Open", {
    fields: { mnt_status: "progressing" },
    body: ["CMP-1 Tracker"],
  });
  const done = note("issue", "ISS-2 Done", {
    fields: { mnt_status: "done" },
    body: ["CMP-1 Tracker"],
  });
  const files = [shared, tracker, atlas, dec, open, done];

  it("splits dependencies into both directions and lists ADRs and open issues", () => {
    const model = componentModel(envOf(files, "CMP-1 Tracker").env);
    expect(model.dependsOn.map((ref) => ref.id)).toEqual(["CMP-3"]);
    expect(model.dependedBy.map((ref) => ref.id)).toEqual(["CMP-4"]);
    expect(model.decisions.map((row) => row.ref.id)).toEqual(["DEC-1"]);
    expect(model.openIssues.map((row) => [row.ref.id, row.badge])).toEqual([
      ["ISS-1", "progressing"],
    ]);
  });

  it("draws the diagram with the component in the middle", () => {
    const { env, object } = envOf(files, "CMP-1 Tracker");
    const { ctx, opened } = makeContext(object);
    const above = fakeRoot();
    componentLayout.prepare(env).above(ctx, above);
    expect(above.find("atlas-deps-center").text).toBe("⬡ TrackerCMP-1");
    expect(above.findAll("atlas-deps-caption").map((element) => element.text)).toEqual([
      "depends on",
      "used by",
    ]);
    expect(above.findAll("atlas-deps-col")[0].find("atlas-chip").text).toBe("⬡SharedCMP-3");
    click(above.findAll("atlas-deps-col")[1].find("atlas-chip"));
    expect(opened).toEqual([[atlas.path, false]]);
  });

  it("shows 없음 on both sides of a component with no dependencies", () => {
    const { env, object } = envOf([shared], "CMP-3 Shared");
    const above = fakeRoot();
    componentLayout.prepare(env).above(makeContext(object).ctx, above);
    expect(above.find("atlas-deps").findAll("atlas-empty")).toHaveLength(2);
  });
});

describe("hub layouts", () => {
  it("fold the note body into a memo", () => {
    for (const layout of [
      initiativeLayout,
      projectLayout,
      personLayout,
      organizationLayout,
      componentLayout,
    ]) {
      expect(layout.collapseBody).toBe(true);
    }
  });
});
