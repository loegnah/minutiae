import { describe, expect, it } from "bun:test";

import type { IndexState, PreparedIndex } from "../src/home/common";
import { indexFor } from "../src/home/indexes";
import type { ListedType } from "../src/home/types";
import { type FakeElement, fakeRoot } from "./fakeDom";
import { homeContext, homeEnv, vaultNotes } from "./homeFixtures";

const env = homeEnv();

function prepare(type: ListedType, state: Partial<IndexState> = {}, source = env): PreparedIndex {
  return indexFor(type).prepare(source, {
    query: state.query ?? "",
    chips: state.chips ?? new Set(),
  });
}

function click(element: FakeElement): void {
  element.dispatch("click", { metaKey: false, ctrlKey: false });
}

function rightClick(element: FakeElement): void {
  element.dispatch("contextmenu", { preventDefault() {}, stopPropagation() {} });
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
    expect(prepare("tool", { query: "svel" }).firstPath).toContain("TOOL-1 Svelte");
    expect(prepare("tool", { query: "tool-2" }).firstPath).toContain("TOOL-2 Raindrop");
    expect(prepare("tool", { query: "nothing" }).firstPath).toBeNull();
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
    const org = "team:minutiae/object/team/TEAM-1 Acme.md";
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
  it("sorts by the latest edit and shows only the title", () => {
    const { root } = rendered(prepare("note"));
    const rows = root.find("atlas-list").findAll("atlas-list-title");
    expect(rows.map((row) => row.text)).toEqual(["Alpha", "Beta"]);
    expect(root.findAll("atlas-list-via").map((via) => via.text)).toEqual(["오늘", "어제"]);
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
    const grids = root.findAll("atlas-grid");
    expect(
      grids.map((grid) => grid.findAll("atlas-card-id").map((element) => element.text)),
    ).toEqual([["▣ PRJ-1", "▣ PRJ-2"], ["▣ PRJ-3"]]);
    expect(root.findAll("atlas-card-caption").map((element) => element.text)).toEqual([
      "1/2 issues",
      "0/1 issues",
      "0/0 issues",
    ]);
  });

  it("opens a project from its card", () => {
    const { root, opened } = rendered(prepare("project"));
    click(root.findAll("atlas-card")[0]);
    expect(opened).toEqual([[expect.stringContaining("PRJ-1 P1"), false]]);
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
  it("groups by team and shows role and the last meeting", () => {
    const { root } = rendered(prepare("person"));
    expect(root.findAll("atlas-grouphead").map((head) => head.text)).toEqual([
      "▦ Acme1",
      "팀 없음2",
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

  it("filters by team and by a meeting in the last 30 days", () => {
    const org = "team:minutiae/object/team/TEAM-1 Acme.md";
    expect(chipIds(prepare("person"))).toEqual([org, "when:recent"]);
    expect(prepare("person", { chips: new Set([org]) }).shown).toBe(1);
    expect(prepare("person", { chips: new Set(["when:recent"]) }).shown).toBe(2);
  });
});

describe("team index", () => {
  it("shapes a card with people and the meetings they attended", () => {
    const { root } = rendered(prepare("team"));
    const card = root.find("atlas-card");
    expect(card.find("atlas-card-title").text).toBe("Acme");
    expect(card.find("atlas-card-sub").text).toBe("Partner");
    expect(card.findAll("atlas-avatar").map((avatar) => avatar.text)).toEqual(["K"]);
    expect(card.find("atlas-meta-line").text).toBe("◷ 최근 미팅 2");
    expect(chipIds(prepare("team"))).toEqual([]);
  });
});

describe("tool index", () => {
  it("shapes a card with the kind and what the tool is, and leaves out what is missing", () => {
    const { root } = rendered(prepare("tool"));
    const cards = root.findAll("atlas-card");
    expect(cards.map((element) => element.find("atlas-card-title").text)).toEqual([
      "Raindrop",
      "Svelte",
    ]);
    expect(cards[1].find("atlas-card-aside").text).toBe("framework");
    expect(cards[1].find("atlas-card-sub").text).toBe("Compiles UI to plain JS");
    expect(cards[0].findAll("atlas-card-aside")).toHaveLength(0);
    expect(cards[0].findAll("atlas-card-sub")).toHaveLength(0);
  });

  it("filters by kind", () => {
    expect(chipIds(prepare("tool"))).toEqual(["service", "library", "framework"]);
    expect(prepare("tool", { chips: new Set(["framework"]) }).firstPath).toContain("TOOL-1");
    expect(prepare("tool", { chips: new Set(["service"]) }).shown).toBe(0);
  });
});

describe("key index", () => {
  const keyNotes = [
    {
      path: "minutiae/object/key/secrets/KEY-1 Google.md",
      basename: "KEY-1 Google",
      frontmatter: { mnt_object: "key", mnt_description: "Personal Google" },
      frontmatterLinks: [],
      links: [],
      listItems: [],
    },
    {
      path: "minutiae/object/key/KEY-2 Claude.md",
      basename: "KEY-2 Claude",
      frontmatter: { mnt_object: "key", mnt_oauth: ["[[KEY-1 Google]]"] },
      frontmatterLinks: [{ key: "mnt_oauth.0", link: "KEY-1 Google" }],
      links: [],
      listItems: [],
    },
  ];
  const keyEnv = homeEnv(keyNotes, {
    "minutiae/object/key/secrets/KEY-1 Google.md": [
      "---",
      "mnt_object: key",
      "---",
      "",
      "```key-account",
      "username: me@gmail.com",
      "password: secret",
      "```",
    ],
    "minutiae/object/key/KEY-2 Claude.md": [
      "---",
      "mnt_object: key",
      "---",
      "",
      "```key-api Prod",
      "sk-ant-123",
      "```",
      "",
      "```env Local",
      "ANTHROPIC_API_KEY=sk-ant-123",
      "```",
    ],
  });

  it("shows secret badge, description, and credential summary counts sorted by title", () => {
    const { root } = rendered(prepare("key", {}, keyEnv), keyEnv);
    const cards = root.findAll("atlas-card");
    expect(cards.map((element) => element.find("atlas-card-title").text)).toEqual([
      "Claude",
      "Google",
    ]);
    expect(cards[0].findAll("atlas-card-aside")).toHaveLength(0);
    expect(cards[0].find("atlas-meta-line").text).toBe("OAuth 1API 1.env 1");
    expect(cards[1].find("atlas-card-aside").text).toBe("🔒 Secret");
    expect(cards[1].find("atlas-card-sub").text).toBe("Personal Google");
    expect(cards[1].find("atlas-meta-line").text).toBe("계정 1");
  });

  it("filters by visibility and credential kinds", () => {
    expect(prepare("key", { chips: new Set(["vis:secret"]) }, keyEnv).firstPath).toContain(
      "KEY-1 Google",
    );
    expect(prepare("key", { chips: new Set(["vis:public"]) }, keyEnv).firstPath).toContain(
      "KEY-2 Claude",
    );
    expect(prepare("key", { chips: new Set(["kind:account"]) }, keyEnv).firstPath).toContain(
      "KEY-1 Google",
    );
    expect(prepare("key", { chips: new Set(["kind:oauth"]) }, keyEnv).firstPath).toContain(
      "KEY-2 Claude",
    );
    expect(prepare("key", { chips: new Set(["kind:api"]) }, keyEnv).firstPath).toContain(
      "KEY-2 Claude",
    );
    expect(prepare("key", { chips: new Set(["kind:env"]) }, keyEnv).firstPath).toContain(
      "KEY-2 Claude",
    );
  });
});

describe("index context menus", () => {
  it("opens the object context menu on right-click across every type index", () => {
    const noteView = rendered(prepare("note"));
    rightClick(
      noteView.root
        .find("atlas-list")
        .all()
        .find((el) => el.tag === "li")!,
    );
    expect(noteView.contextMenus).toEqual([expect.stringContaining("NOTE-1 Alpha")]);

    const decisionView = rendered(prepare("decision"));
    const decisionRows = decisionView.root
      .find("atlas-table")
      .all()
      .filter((el) => el.tag === "tr");
    rightClick(decisionRows[1]);
    rightClick(decisionRows[1].find("atlas-chip"));
    rightClick(decisionRows[2].find("atlas-via-cell"));
    expect(decisionView.contextMenus).toEqual([
      expect.stringContaining("DEC-2 Plan"),
      expect.stringContaining("INI-1 Core"),
      expect.stringContaining("DEC-1 Old way"),
    ]);

    const meetingView = rendered(prepare("meeting"));
    rightClick(meetingView.root.findAll("atlas-day")[0]);
    expect(meetingView.contextMenus).toEqual([expect.stringContaining("MTG-2 Second")]);

    const toolView = rendered(prepare("tool"));
    rightClick(toolView.root.findAll("atlas-card")[0]);
    expect(toolView.contextMenus).toEqual([expect.stringContaining("TOOL-2 Raindrop")]);

    const personView = rendered(prepare("person"));
    rightClick(personView.root.findAll("atlas-pcard")[0]);
    expect(personView.contextMenus).toEqual([expect.stringContaining("PER-1 Kim")]);

    const teamView = rendered(prepare("team"));
    rightClick(teamView.root.findAll("atlas-card")[0]);
    expect(teamView.contextMenus).toEqual([expect.stringContaining("TEAM-1 Acme")]);

    const initiativeView = rendered(prepare("initiative"));
    rightClick(initiativeView.root.findAll("atlas-card")[0]);
    expect(initiativeView.contextMenus).toEqual([expect.stringContaining("INI-1 Core")]);

    const projectView = rendered(prepare("project"));
    rightClick(projectView.root.findAll("atlas-card")[0]);
    expect(projectView.contextMenus).toEqual([expect.stringContaining("PRJ-1 P1")]);

    const issueView = rendered(prepare("issue"));
    const issueRow = issueView.root
      .find("atlas-table")
      .all()
      .filter((el) => el.tag === "tr")[1];
    rightClick(issueRow);
    rightClick(issueRow.findAll("atlas-chip")[0]);
    rightClick(issueRow.findAll("atlas-chip")[1]);
    expect(issueView.contextMenus).toEqual([
      expect.stringContaining("ISS-1 I1"),
      expect.stringContaining("PRJ-1 P1"),
      expect.stringContaining("DEC-2 Plan"),
    ]);

    const keyNotes = [
      {
        path: "minutiae/object/key/secrets/KEY-1 Google.md",
        basename: "KEY-1 Google",
        frontmatter: { mnt_object: "key" },
        frontmatterLinks: [],
        links: [],
        listItems: [],
      },
    ];
    const keySource = homeEnv(keyNotes, {});
    const keyView = rendered(prepare("key", {}, keySource), keySource);
    rightClick(keyView.root.findAll("atlas-card")[0]);
    expect(keyView.contextMenus).toEqual(["minutiae/object/key/secrets/KEY-1 Google.md"]);
  });
});

describe("empty indexes", () => {
  it("says so when nothing matches", () => {
    const text = (type: ListedType) =>
      rendered(prepare(type, { query: "zzzz" })).root.find("atlas-empty").text;
    expect(text("decision")).toBe("일치하는 decision 없음");
    expect(text("meeting")).toBe("일치하는 meeting 없음");
    expect(text("note")).toBe("일치하는 note 없음");
    expect(text("issue")).toBe("일치하는 issue 없음");
    expect(text("initiative")).toBe("일치하는 initiative 없음");
    expect(text("project")).toBe("일치하는 project 없음");
    expect(text("person")).toBe("일치하는 person 없음");
    expect(text("team")).toBe("일치하는 team 없음");
    expect(text("tool")).toBe("일치하는 tool 없음");
    expect(text("key")).toBe("일치하는 key 없음");
  });
});
