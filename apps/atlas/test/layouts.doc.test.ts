import { describe, expect, it } from "bun:test";

import type { ModelEnv } from "../src/page/context";
import { decisionLayout, decisionModel } from "../src/page/layouts/decision";
import { issueLayout, issueModel } from "../src/page/layouts/issue";
import { meetingLayout, meetingModel } from "../src/page/layouts/meeting";
import { noteLayout, noteModel } from "../src/page/layouts/note";
import { type FakeElement, fakeRoot } from "./fakeDom";
import { note, setup } from "./graphFixtures";
import { makeContext } from "./pageFixtures";

function envOf(files: ReturnType<typeof note>[], name: string, lines: string[] | null = null) {
  const { index, graph } = setup(files);
  const object = index.list().find((candidate) => candidate.basename === name);
  if (!object) throw new Error("No object " + name);
  const env: ModelEnv = { object, graph, lines };
  return { env, object };
}

function click(element: FakeElement): void {
  element.dispatch("click", { metaKey: false, ctrlKey: false });
}

function buttons(root: FakeElement): FakeElement[] {
  return root.all().filter((element) => element.tag === "button");
}

describe("decision page", () => {
  const cmp = note("component", "CMP-1 Tracker");
  const issue = note("issue", "ISS-1 Fix");
  const dec1 = note("decision", "DEC-1 First", { fields: { mnt_status: "superseded" } });
  const dec2 = note("decision", "DEC-2 Second", {
    fields: { mnt_status: "accepted", mnt_date: "2026-12-21" },
    links: { mnt_supersedes: "DEC-1 First", mnt_component: ["CMP-1 Tracker"] },
    body: ["ISS-1 Fix"],
  });
  const dec3 = note("decision", "DEC-3 Third", {
    fields: { mnt_status: "proposed" },
    links: { mnt_supersedes: "DEC-2 Second" },
  });
  const files = [cmp, issue, dec1, dec2, dec3];

  it("lists the chain oldest first with this decision marked, and names who replaced it", () => {
    const model = decisionModel(envOf(files, "DEC-2 Second").env);
    expect(model.chain.map((node) => [node.ref.id, node.status, node.current])).toEqual([
      ["DEC-1", "superseded", false],
      ["DEC-2", "accepted", true],
      ["DEC-3", "proposed", false],
    ]);
    expect(model.supersededBy?.id).toBe("DEC-3");
    expect(model.inForce).toBe(false);
    expect(model.status).toBe("accepted");
    expect(model.date).toBe("2026-12-21");
  });

  it("puts the named components before the body mentions", () => {
    const model = decisionModel(envOf(files, "DEC-2 Second").env);
    expect(model.impact.map((row) => [row.ref.id, row.via ?? null])).toEqual([
      ["CMP-1", null],
      ["ISS-1", "body"],
    ]);
  });

  it("shows the banner of a replaced decision and opens the newer one when it is clicked", () => {
    const { env, object } = envOf(files, "DEC-2 Second");
    const { ctx, opened } = makeContext(object);
    const above = fakeRoot();
    decisionLayout.prepare(env).above(ctx, above);
    const banner = above.find("atlas-banner");
    expect(banner.text).toBe("!DEC-3로 대체됨");
    click(banner);
    expect(opened).toEqual([[dec3.path, false]]);
    expect(above.find("atlas-badge").text).toBe("Accepted");
    expect(above.find("atlas-figure").text).toBe("2026-12-21");
  });

  it("has no banner and a dashed end of the chain while nothing replaced it", () => {
    const { env, object } = envOf(files, "DEC-3 Third");
    const { ctx } = makeContext(object);
    const page = decisionLayout.prepare(env);
    const above = fakeRoot();
    const below = fakeRoot();
    page.above(ctx, above);
    page.below(ctx, below);
    expect(above.findAll("atlas-banner")).toHaveLength(0);
    expect(below.find("is-tail").text).toBe("아직 대체되지 않음");
    expect(below.findAll("is-current")).toHaveLength(1);
  });

  it("opens an older decision from the chain", () => {
    const { env, object } = envOf(files, "DEC-2 Second");
    const { ctx, opened } = makeContext(object);
    const below = fakeRoot();
    decisionLayout.prepare(env).below(ctx, below);
    click(below.findAll("atlas-node")[0]);
    expect(opened).toEqual([[dec1.path, false]]);
  });

  it("renders empty panels for a decision with no links", () => {
    const { env, object } = envOf([note("decision", "DEC-9 Alone")], "DEC-9 Alone");
    const { ctx } = makeContext(object);
    const page = decisionLayout.prepare(env);
    const above = fakeRoot();
    const below = fakeRoot();
    page.above(ctx, above);
    page.below(ctx, below);
    expect(below.findAll("atlas-empty").map((element) => element.text)).toEqual([
      "영향받는 곳 없음",
    ]);
    expect(
      buttons(above)
        .concat(buttons(below))
        .map((button) => button.text),
    ).toEqual(["+ 대체 결정 만들기"]);
  });
});

describe("meeting page", () => {
  const ini = note("initiative", "INI-1 Core");
  const kim = note("person", "PER-1 Kim");
  const lee = note("person", "PER-2 Lee");
  const mtg1 = note("meeting", "MTG-1 First", {
    fields: { mnt_date: "2026-12-14T10:00" },
    links: { mnt_initiative: "INI-1 Core" },
  });
  const mtg2 = note("meeting", "MTG-2 Second", {
    fields: { mnt_date: "2026-12-21T14:00", mnt_duration: 45 },
    links: { mnt_initiative: "INI-1 Core", mnt_attendees: ["PER-1 Kim", "PER-2 Lee"] },
    listItems: [{ line: 3, task: "x" }, { line: 4, task: " " }, { line: 5 }],
  });
  const mtg3 = note("meeting", "MTG-3 Third", {
    fields: { mnt_date: "2026-12-28T09:00" },
    links: { mnt_initiative: "INI-1 Core" },
  });
  const dec = note("decision", "DEC-1 Pick", { body: ["MTG-2 Second"] });
  const iss = note("issue", "ISS-1 Do", { links: { mnt_related: "MTG-2 Second" } });
  const files = [ini, kim, lee, mtg1, mtg2, mtg3, dec, iss];
  const lines = [
    "---",
    "mnt_object: meeting",
    "---",
    "- [x] Ship ids ([[ISS-1 Do|the issue]])",
    "- [ ] Check [[DEC-1 Pick]] again",
    "- plain item",
  ];

  it("formats the date and duration and lists the attendees by name", () => {
    const model = meetingModel(envOf(files, "MTG-2 Second", lines).env);
    expect(model.when).toBe("2026-12-21 (월) 14:00");
    expect(model.duration).toBe("45m");
    expect(model.attendees).toEqual(["Kim", "Lee"]);
  });

  it("finds the previous and next meeting of the initiative", () => {
    const model = meetingModel(envOf(files, "MTG-2 Second", lines).env);
    expect(model.previous?.ref.id).toBe("MTG-1");
    expect(model.previous?.date).toBe("2026-12-14");
    expect(model.next?.ref.id).toBe("MTG-3");
  });

  it("reads action items from the checkbox lines and drops the link markup", () => {
    const model = meetingModel(envOf(files, "MTG-2 Second", lines).env);
    expect(model.actions).toEqual([
      { done: true, text: "Ship ids (the issue)" },
      { done: false, text: "Check DEC-1 Pick again" },
    ]);
    expect(meetingModel(envOf(files, "MTG-2 Second", null).env).actions).toEqual([]);
  });

  it("collects the decisions and issues that point at the meeting", () => {
    const model = meetingModel(envOf(files, "MTG-2 Second", lines).env);
    expect(model.outputs.map((row) => row.ref.id)).toEqual(["DEC-1", "ISS-1"]);
  });

  it("reads the note body, so the mounter must supply its lines", () => {
    expect(meetingLayout.readsNote).toBe(true);
    expect(decisionLayout.readsNote).toBeUndefined();
  });

  it("draws the date line, avatars, neighbor buttons and the action count", () => {
    const { env, object } = envOf(files, "MTG-2 Second", lines);
    const { ctx, opened } = makeContext(object);
    const page = meetingLayout.prepare(env);
    const above = fakeRoot();
    const below = fakeRoot();
    page.above(ctx, above);
    page.below(ctx, below);
    expect(above.find("atlas-when").text).toBe("2026-12-21 (월) 14:00");
    expect(above.find("atlas-figure").text).toBe("· 45m");
    expect(above.findAll("atlas-avatar").map((element) => element.text)).toEqual(["K", "L"]);
    const [previous, next] = buttons(above.find("atlas-head-after") ?? above);
    expect(previous.text).toBe("← MTG-1 · 12-14");
    expect(next.text).toBe("MTG-3 · 12-28 →");
    click(previous);
    expect(opened).toEqual([[mtg1.path, false]]);
    expect(below.findAll("atlas-panel-count").map((element) => element.text)).toEqual(["1/2", "2"]);
    expect(below.findAll("is-done")).toHaveLength(1);
  });

  it("disables the buttons when there is no neighbor", () => {
    const { env, object } = envOf(files, "MTG-1 First");
    const { ctx } = makeContext(object);
    const above = fakeRoot();
    meetingLayout.prepare(env).above(ctx, above);
    const [previous, next] = buttons(above);
    expect(previous.text).toBe("← 이전 미팅 없음");
    expect(previous.disabled).toBe(true);
    expect(next.disabled).toBe(false);
  });

  it("renders empty panels for a meeting without a date, people or items", () => {
    const { env, object } = envOf([note("meeting", "MTG-9 Bare")], "MTG-9 Bare");
    const { ctx } = makeContext(object);
    const page = meetingLayout.prepare(env);
    const above = fakeRoot();
    const below = fakeRoot();
    page.above(ctx, above);
    page.below(ctx, below);
    expect(below.findAll("atlas-empty").map((element) => element.text)).toEqual([
      "액션 아이템 없음",
      "아직 없음",
    ]);
    expect(above.findAll("atlas-when")).toHaveLength(0);
    expect(buttons(above).map((button) => button.text)).toEqual([
      "← 이전 미팅 없음",
      "다음 미팅 없음 →",
      "+ 다음 미팅 만들기",
    ]);
  });
});

describe("note page", () => {
  const ini = note("initiative", "INI-1 Core");
  const mtg = note("meeting", "MTG-1 Sync", { body: ["NOTE-1 Idea"] });
  const idea = note("note", "NOTE-1 Idea", { links: { mnt_initiative: "INI-1 Core" } });

  it("connects the objects linked in either direction", () => {
    const model = noteModel(envOf([ini, mtg, idea], "NOTE-1 Idea").env);
    expect(model.connected.map((ref) => ref.id)).toEqual(["INI-1", "MTG-1"]);
  });

  it("shows the connections as chips that open the object, or says there are none", () => {
    const { env, object } = envOf([ini, mtg, idea], "NOTE-1 Idea");
    const { ctx, opened } = makeContext(object);
    const below = fakeRoot();
    noteLayout.prepare(env).below(ctx, below);
    click(below.findAll("atlas-chip")[1]);
    expect(opened).toEqual([[mtg.path, false]]);

    const alone = envOf([note("note", "NOTE-2 Alone")], "NOTE-2 Alone");
    const emptyBelow = fakeRoot();
    noteLayout.prepare(alone.env).below(makeContext(alone.object).ctx, emptyBelow);
    expect(emptyBelow.find("atlas-chip").text).toBe("연결된 객체 없음");
  });
});

describe("issue page", () => {
  const dec = note("decision", "DEC-1 Pick", { body: ["ISS-1 Fix"] });
  const mtg = note("meeting", "MTG-1 Sync", { links: { mnt_related: "ISS-1 Fix" } });
  const cmp = note("component", "CMP-1 Tracker", { links: { mnt_related: "ISS-1 Fix" } });
  const iss = note("issue", "ISS-1 Fix", {
    fields: { mnt_status: "progressing", mnt_priority: "high", mnt_labels: ["design", "atlas"] },
  });
  const files = [dec, mtg, cmp, iss];

  it("lists connected decisions, meetings and notes only", () => {
    const model = issueModel(envOf(files, "ISS-1 Fix").env);
    expect(model.documents.map((ref) => ref.id)).toEqual(["DEC-1", "MTG-1"]);
  });

  it("shows the tracker fields as badges with a lock and no editor", () => {
    const { env, object } = envOf(files, "ISS-1 Fix");
    const { ctx, writes } = makeContext(object);
    const above = fakeRoot();
    issueLayout.prepare(env).above(ctx, above);
    expect(above.findAll("atlas-badge").map((badge) => badge.text)).toEqual([
      "In Progress",
      "High",
    ]);
    expect(above.findAll("atlas-lock").map((lock) => lock.text)).toContain("🔒 tracker");
    expect(above.findAll("atlas-chip").map((chip) => chip.text)).toEqual(["design", "atlas"]);
    expect(above.findAll("atlas-select")).toHaveLength(0);
    expect(writes).toEqual([]);
  });

  it("reads a missing status as backlog and a missing priority as none", () => {
    const { env, object } = envOf([note("issue", "ISS-2 Bare")], "ISS-2 Bare");
    const above = fakeRoot();
    issueLayout.prepare(env).above(makeContext(object).ctx, above);
    expect(above.findAll("atlas-badge").map((badge) => badge.text)).toEqual(["Backlog", "None"]);
  });

  it("opens the tracker from the button", () => {
    const { env, object } = envOf(files, "ISS-1 Fix");
    const { ctx, tracker } = makeContext(object);
    const above = fakeRoot();
    issueLayout.prepare(env).above(ctx, above);
    const [open] = buttons(above);
    expect(open.text).toBe("▣ 트래커에서 열기");
    click(open);
    expect(tracker.opens).toBe(1);
  });

  it("says so when no document is connected", () => {
    const { env, object } = envOf([note("issue", "ISS-3 Alone")], "ISS-3 Alone");
    const below = fakeRoot();
    issueLayout.prepare(env).below(makeContext(object).ctx, below);
    expect(below.find("atlas-empty").text).toBe("연결된 문서 없음");
  });
});

describe("document layouts", () => {
  it("leave the note body in place", () => {
    for (const layout of [decisionLayout, meetingLayout, noteLayout, issueLayout]) {
      expect(layout.collapseBody).toBeFalsy();
    }
  });
});
