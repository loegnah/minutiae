import { describe, expect, it } from "bun:test";

import type { IndexState, PreparedIndex } from "../src/home/common";
import { indexFor } from "../src/home/indexes";
import { firstBodyLine } from "../src/home/indexes/note";
import type { ObjectType } from "../src/schema";
import { type FakeElement, fakeRoot } from "./fakeDom";
import { homeContext, homeEnv, vaultNotes } from "./homeFixtures";

const env = homeEnv();

function prepare(type: ObjectType, state: Partial<IndexState> = {}, source = env): PreparedIndex {
  return indexFor(type).prepare(source, {
    query: state.query ?? "",
    chips: state.chips ?? new Set(),
  });
}

function click(element: FakeElement): void {
  element.dispatch("click", { metaKey: false, ctrlKey: false });
}

function rendered(prepared: PreparedIndex, source = env) {
  const root = fakeRoot();
  const fake = homeContext(source);
  prepared.render(fake.ctx, root);
  return { root, ...fake };
}

function chipIds(prepared: PreparedIndex): string[] {
  return prepared.chips.map((chip) => chip.id);
}

describe("index frame", () => {
  it("counts the type and what the search and chips leave", () => {
    const all = prepare("person");
    expect([all.total, all.candidates, all.shown]).toEqual([3, 3, 3]);
    const some = prepare("person", { query: "kim" });
    expect([some.total, some.candidates, some.shown]).toEqual([3, 3, 1]);
  });

  it("searches the id and the title", () => {
    expect(prepare("component", { query: "trac" }).firstPath).toContain("CMP-1 Tracker");
    expect(prepare("component", { query: "cmp-2" }).firstPath).toContain("CMP-2 Shared");
    expect(prepare("component", { query: "nothing" }).firstPath).toBeNull();
  });

  it("keeps the same key for the same data and changes it with a chip", () => {
    expect(prepare("decision").key).toBe(prepare("decision").key);
    expect(prepare("decision", { chips: new Set(["proposed"]) }).key).not.toBe(
      prepare("decision").key,
    );
  });

  it("ignores a chip the index no longer offers", () => {
    const stale = prepare("decision", { chips: new Set(["initiative:gone"]) });
    expect(stale.shown).toBe(3);
  });

  it("narrows across chip groups and widens within one", () => {
    const either = prepare("meeting", { chips: new Set(["when:upcoming", "when:past"]) });
    expect(either.shown).toBe(2);
    const org = "organization:minutiae/object/organization/ORG-1 Acme.md";
    expect(prepare("person", { chips: new Set([org]) }).shown).toBe(1);
    expect(prepare("person", { chips: new Set(["when:recent"]) }).shown).toBe(2);
    expect(prepare("person", { chips: new Set([org, "when:recent"]) }).shown).toBe(1);
  });
});

describe("decision index", () => {
  it("sorts newest first and puts replaced decisions last", () => {
    const rows = JSON.parse(prepare("decision").key)[0].rows;
    expect(rows.map((row: { ref: { id: string } }) => row.ref.id)).toEqual([
      "DEC-2",
      "DEC-3",
      "DEC-1",
    ]);
  });

  it("shapes status, date, initiative and the replacement links", () => {
    const { root } = rendered(prepare("decision"));
    const rows = root
      .findAll("atlas-table")[0]
      .all()
      .filter((element) => element.tag === "tr");
    expect(rows).toHaveLength(4);
    expect(rows[1].text).toBe("DEC-2PlanProposed12-20◆CoreINI-1");
    expect(rows[2].text).toBe("DEC-3New wayAccepted12-10—← DEC-1");
    expect(rows[3].text).toBe("DEC-1Old waySuperseded12-01◆CoreINI-1→ DEC-3");
    expect(rows[3].hasClass("is-dim")).toBe(true);
  });

  it("filters by status, counting a replaced decision as superseded", () => {
    const ids = (chip: string) =>
      prepare("decision", { chips: new Set([chip]) }).firstPath?.replace(/^.*\//, "");
    expect(ids("proposed")).toBe("DEC-2 Plan.md");
    expect(ids("accepted")).toBe("DEC-3 New way.md");
    expect(ids("superseded")).toBe("DEC-1 Old way.md");
    expect(chipIds(prepare("decision"))).toEqual(["proposed", "accepted", "superseded"]);
  });

  it("opens an object from its id or title", () => {
    const { root, opened } = rendered(prepare("decision"));
    click(root.findAll("atlas-tt")[0]);
    expect(opened).toEqual([[expect.stringContaining("DEC-2 Plan"), false]]);
  });
});

describe("meeting index", () => {
  it("groups the agenda by month, newest first, and marks the upcoming meeting", () => {
    const { root } = rendered(prepare("meeting"));
    expect(root.findAll("atlas-grouphead").map((head) => head.text)).toEqual(["2026년 12월2"]);
    const days = root.findAll("atlas-day");
    expect(days.map((day) => day.find("atlas-mtg-title").text)).toEqual(["Second", "First"]);
    expect(days[0].hasClass("is-upcoming")).toBe(true);
    expect(days[1].hasClass("is-upcoming")).toBe(false);
  });

  it("words the date, the attendees and the action items", () => {
    const { root } = rendered(prepare("meeting"));
    const [upcoming, past] = root.findAll("atlas-day");
    expect(upcoming.find("atlas-day-date").text).toBe("12-23수 · 오후 2:00");
    expect(upcoming.find("atlas-badge").text).toBe("예정");
    expect(past.find("atlas-day-date").text).toBe("12-14월 · 오전 10:00");
    expect(past.findAll("atlas-avatar")).toHaveLength(2);
    expect(past.find("atlas-minitrack-count").text).toBe("1/2");
  });

  it("filters by upcoming, past and initiative", () => {
    const only = (chip: string) =>
      prepare("meeting", { chips: new Set([chip]) }).firstPath?.replace(/^.*\//, "");
    expect(only("when:upcoming")).toBe("MTG-2 Second.md");
    expect(only("when:past")).toBe("MTG-1 First.md");
    expect(chipIds(prepare("meeting"))).toEqual([
      "when:upcoming",
      "when:past",
      "initiative:minutiae/object/initiative/INI-1 Core.md",
    ]);
  });

  it("puts meetings without a date last", () => {
    const notes = [...vaultNotes()];
    const undated = homeEnv([
      ...notes,
      {
        ...notes[12],
        path: "minutiae/object/meeting/MTG-9 Undated.md",
        basename: "MTG-9 Undated",
        frontmatter: { mnt_object: "meeting" },
        frontmatterLinks: [],
        listItems: [],
      },
    ]);
    const { root } = rendered(prepare("meeting", {}, undated), undated);
    expect(root.findAll("atlas-grouphead").map((head) => head.text)).toEqual([
      "2026년 12월2",
      "날짜 없음1",
    ]);
  });
});

describe("note index", () => {
  it("sorts by the latest edit and shows the first line of the body", () => {
    const { root } = rendered(prepare("note"));
    const rows = root.find("atlas-list").findAll("atlas-list-title");
    expect(rows.map((row) => row.text)).toEqual(["AlphaAlpha heading", "Beta"]);
    expect(root.findAll("atlas-list-via").map((via) => via.text)).toEqual(["오늘", "어제"]);
  });

  it("finds the first text line after the frontmatter and strips markup", () => {
    expect(firstBodyLine(null)).toBe("");
    expect(firstBodyLine(["---", "a: b", "---", "", "## Title"])).toBe("Title");
    expect(firstBodyLine(["- [ ] Do [[X|it]]"])).toBe("Do it");
    expect(firstBodyLine(["---", "never closed", "text"])).toBe("---");
    expect(firstBodyLine(["x".repeat(200)])).toHaveLength(121);
    expect(firstBodyLine([""])).toBe("");
  });

  it("filters to the notes of the last seven days", () => {
    const recent = prepare("note", { chips: new Set(["when:recent"]) });
    expect(recent.shown).toBe(2);
    const old = homeEnv(vaultNotes(), {});
    const aged = { ...old, modifiedAt: (path: string) => (path.includes("NOTE-2") ? 1 : 0) };
    expect(prepare("note", { chips: new Set(["when:recent"]) }, aged).shown).toBe(0);
  });
});

describe("issue index", () => {
  it("lists the issues that Atlas objects link to", () => {
    const prepared = prepare("issue");
    expect([prepared.candidates, prepared.shown]).toEqual([1, 1]);
    const { root } = rendered(prepared);
    expect(root.find("atlas-notice-text").text).toContain("연결된 issue를 본다");
    const row = root
      .findAll("atlas-table")[0]
      .all()
      .filter((element) => element.tag === "tr")[1];
    expect(row.text).toBe("ISS-1I1Done▣P1PRJ-1◈DEC-2");
  });

  it("lists every open issue, newest first, when none has a link", () => {
    const bare = homeEnv(vaultNotes({ issueLinks: false }));
    const prepared = prepare("issue", {}, bare);
    const { root } = rendered(prepared, bare);
    expect(root.find("atlas-notice-text").text).toContain("열린 issue를 모두 보인다");
    const ids = root.findAll("atlas-idc").map((cell) => cell.text);
    expect(ids).toEqual(["ISS-4", "ISS-3", "ISS-2"]);
  });

  it("opens the tracker board from the banner", () => {
    const { root, tracker } = rendered(prepare("issue"));
    const button = root.all().find((element) => element.text === "트래커 보드 열기");
    if (!button) throw new Error("No button");
    click(button);
    expect(tracker.opens).toBe(1);
  });

  it("offers open and initiative chips", () => {
    const bare = homeEnv(vaultNotes({ issueLinks: false }));
    expect(chipIds(prepare("issue", {}, bare))).toEqual([
      "status:open",
      "initiative:minutiae/object/initiative/INI-1 Core.md",
    ]);
    const core = prepare(
      "issue",
      { chips: new Set(["initiative:minutiae/object/initiative/INI-1 Core.md"]) },
      bare,
    );
    expect(core.shown).toBe(2);
  });
});

describe("initiative index", () => {
  it("shapes the cards by name with counts of projects, open issues and the last meeting", () => {
    const { root } = rendered(prepare("initiative"));
    const cards = root.findAll("atlas-card");
    expect(cards.map((element) => element.find("atlas-card-title").text)).toEqual(["Core", "Side"]);
    expect(cards[0].find("atlas-meta-line").text).toBe("▣ 2 projects● 2 open◷ 12-23");
    expect(cards[1].find("atlas-meta-line").text).toBe("▣ 0 projects● 0 open◷ —");
    expect(cards[0].find("atlas-swatch").styles.get("--atlas-swatch")).toMatch(/^#/);
    expect(cards[0].find("atlas-badge").text).toBe("Active");
    expect(cards[1].find("atlas-badge").text).toBe("Planned");
  });

  it("filters by status", () => {
    expect(prepare("initiative", { chips: new Set(["planned"]) }).firstPath).toContain("INI-2");
    expect(prepare("initiative", { chips: new Set(["completed"]) }).shown).toBe(0);
  });
});

describe("project index", () => {
  it("groups by initiative, then by id, with the projects of no initiative last", () => {
    const { root } = rendered(prepare("project"));
    expect(root.findAll("atlas-grouphead").map((head) => head.text)).toEqual([
      "◆ Core2",
      "initiative 없음1",
    ]);
    expect(root.findAll("atlas-idc").map((cell) => cell.text)).toEqual(["PRJ-1", "PRJ-2", "PRJ-3"]);
    expect(root.findAll("atlas-minitrack-count").map((cell) => cell.text)).toEqual([
      "1/2",
      "0/1",
      "0/0",
    ]);
  });

  it("filters by status, with progressing covering ongoing", () => {
    const first = (chip: string) =>
      prepare("project", { chips: new Set([chip]) }).firstPath?.replace(/^.*\//, "");
    expect(first("progressing")).toBe("PRJ-1 P1.md");
    expect(first("paused")).toBe("PRJ-2 P2.md");
    expect(prepare("project", { chips: new Set(["completed"]) }).shown).toBe(0);
  });
});

describe("person index", () => {
  it("groups by organization and shows role and the last meeting", () => {
    const { root } = rendered(prepare("person"));
    expect(root.findAll("atlas-grouphead").map((head) => head.text)).toEqual([
      "▦ Acme1",
      "조직 없음2",
    ]);
    const cards = root.findAll("atlas-pcard");
    expect(cards.map((element) => element.find("atlas-card-title").text)).toEqual([
      "Kim",
      "Lee",
      "Pat",
    ]);
    expect(cards[0].find("atlas-card-sub").text).toBe("Lead");
    expect(cards.map((element) => element.find("atlas-card-caption").text)).toEqual([
      "마지막 미팅 12-23",
      "마지막 미팅 12-14",
      "마지막 미팅 —",
    ]);
  });

  it("filters by organization and by a meeting in the last 30 days", () => {
    const org = "organization:minutiae/object/organization/ORG-1 Acme.md";
    expect(chipIds(prepare("person"))).toEqual([org, "when:recent"]);
    expect(prepare("person", { chips: new Set([org]) }).shown).toBe(1);
    expect(prepare("person", { chips: new Set(["when:recent"]) }).shown).toBe(2);
  });
});

describe("organization index", () => {
  it("shapes a card with people and the meetings they attended", () => {
    const { root } = rendered(prepare("organization"));
    const card = root.find("atlas-card");
    expect(card.find("atlas-card-title").text).toBe("Acme");
    expect(card.find("atlas-card-sub").text).toBe("Partner");
    expect(card.findAll("atlas-avatar").map((avatar) => avatar.text)).toEqual(["K"]);
    expect(card.find("atlas-meta-line").text).toBe("◷ 최근 미팅 2");
    expect(chipIds(prepare("organization"))).toEqual([]);
  });
});

describe("component index", () => {
  it("shapes a card with owner, stack and counts of dependencies and decisions", () => {
    const { root } = rendered(prepare("component"));
    const cards = root.findAll("atlas-card");
    expect(cards.map((element) => element.find("atlas-card-title").text)).toEqual([
      "Shared",
      "Tracker",
    ]);
    expect(cards[1].find("atlas-card-aside").text).toBe("owner Kim");
    expect(cards[1].findAll("atlas-chip-label").map((label) => label.text)).toEqual([
      "TypeScript",
      "Obsidian",
    ]);
    expect(cards[1].find("atlas-meta-line").text).toBe("→ 1 deps← 0 used by◈ 1 ADR");
    expect(cards[0].find("atlas-meta-line").text).toBe("→ 0 deps← 1 used by◈ 0 ADR");
  });

  it("filters by initiative", () => {
    const core = "initiative:minutiae/object/initiative/INI-1 Core.md";
    expect(chipIds(prepare("component"))).toEqual([core]);
    expect(prepare("component", { chips: new Set([core]) }).shown).toBe(1);
  });
});

describe("empty indexes", () => {
  it("says so when nothing matches", () => {
    const text = (type: ObjectType) =>
      rendered(prepare(type, { query: "zzzz" })).root.find("atlas-empty").text;
    expect(text("decision")).toBe("일치하는 decision 없음");
    expect(text("meeting")).toBe("일치하는 meeting 없음");
    expect(text("note")).toBe("일치하는 note 없음");
    expect(text("issue")).toBe("일치하는 issue 없음");
    expect(text("initiative")).toBe("일치하는 initiative 없음");
    expect(text("project")).toBe("일치하는 project 없음");
    expect(text("person")).toBe("일치하는 person 없음");
    expect(text("organization")).toBe("일치하는 organization 없음");
    expect(text("component")).toBe("일치하는 component 없음");
  });
});
