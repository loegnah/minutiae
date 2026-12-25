import { describe, expect, it } from "bun:test";

import { ObjectKeys, parseObjectKeys } from "../src/objectKeys";
import {
  type DefaultViewModel,
  type InitiativeViewModel,
  type SidebarState,
  type TeamViewModel,
  UNLINKED,
  buildSidebarModel,
  parseSidebarState,
} from "../src/sidebarModel";
import { note, pathOf, setup } from "./graphFixtures";

const TRADER = "INI-2 Trader";
const FILES = [
  note("team", "TEAM-1 LG"),
  note("team", "TEAM-2 Loegnah"),
  note("initiative", TRADER, { links: { mnt_team: "TEAM-2 Loegnah" } }),
  note("initiative", "INI-3 Solo"),
  note("project", "PRJ-1 Effect", { links: { mnt_initiative: TRADER } }),
  note("note", "NOTE-1 Old", {
    links: { mnt_initiative: TRADER },
    fields: { mnt_created: "2026-12-20T10:00:00" },
  }),
  note("note", "NOTE-2 New", {
    links: { mnt_initiative: TRADER },
    fields: { mnt_created: "2026-12-22T10:00:00" },
  }),
  note("meeting", "MTG-1 Weekly", {
    links: { mnt_initiative: TRADER },
    fields: { mnt_date: "2026-12-21", mnt_created: "2026-12-24T10:00:00" },
  }),
  note("note", "NOTE-3 Loose"),
];

function keys(initial: string[] = []) {
  const saved: (readonly string[])[] = [];
  return { list: new ObjectKeys(initial, (next) => saved.push(next)), saved };
}

function build(
  state: SidebarState,
  files = FILES,
  favorites: string[] = [],
  recents: string[] = [],
) {
  const { graph } = setup(files);
  return buildSidebarModel(
    { graph, favorites: keys(favorites).list, recents: keys(recents).list },
    state,
  );
}

const titles = (items: readonly { title: string }[]) => items.map((item) => item.title);

describe("initiative view", () => {
  const show = (initiative: string | null, files = FILES) =>
    build({ view: "initiative", initiative }, files) as InitiativeViewModel;

  it("lists the records of the chosen initiative by type, newest first", () => {
    const { selected, sections } = show("INI-2");
    expect(selected).toMatchObject({ title: "Trader", team: "Loegnah", projectCount: 1 });
    expect(sections.map(({ label, items }) => [label, titles(items)])).toEqual([
      ["Notes", ["New", "Old"]],
      ["Meetings", ["Weekly"]],
      ["Decisions", []],
    ]);
    expect(sections[1].items[0].detail).toBe("12-21");
  });

  it("offers the records without an initiative as a choice of their own", () => {
    const { choices, selected, sections } = show(UNLINKED);
    expect(choices.at(-1)?.key).toBe(UNLINKED);
    expect(selected).toBeNull();
    expect(titles(sections[0].items)).toEqual(["Loose"]);
  });

  it("falls back to the first initiative when the chosen one is gone", () => {
    expect(show("INI-99").selectedKey).toBe("INI-2");
    expect(show(null).selectedKey).toBe("INI-2");
  });

  it("still shows a view in an empty vault", () => {
    expect(show(null, []).selectedKey).toBe(UNLINKED);
  });
});

describe("team view", () => {
  it("counts records per team and keeps initiatives without a team", () => {
    const { teams, recentRecords } = build({ view: "team", initiative: null }) as TeamViewModel;
    expect(teams.map((team) => [team.title, team.recordCount, titles(team.initiatives)])).toEqual([
      ["LG", 0, []],
      ["Loegnah", 3, ["Trader"]],
      ["팀 없음", 0, ["Solo"]],
    ]);
    expect(titles(recentRecords)).toEqual(["New", "Weekly", "Old", "Loose"]);
  });
});

describe("default view", () => {
  it("shows favorites in saved order and skips the ones without a note", () => {
    const model = build({ view: "default", initiative: null }, FILES, [
      "NOTE-2",
      "GONE-1",
      "INI-2",
    ]);
    expect(model).toMatchObject({
      favorites: [
        { title: "New", isFavorite: true },
        { title: "Trader", isFavorite: true },
      ],
      counts: { note: 3, decision: 0 },
    });
  });

  it("fills the recents with five objects that are not favorites", () => {
    const { recents } = build(
      { view: "default", initiative: null },
      FILES,
      ["NOTE-2", "INI-2"],
      ["NOTE-2", "NOTE-1", "INI-2", "MTG-1", "PRJ-1", "INI-3", "NOTE-3", "TEAM-1"],
    ) as DefaultViewModel;
    expect(titles(recents)).toEqual(["Old", "Weekly", "Effect", "Solo", "Loose"]);
  });
});

describe("ObjectKeys", () => {
  it("keeps a favorite through a new title and through a new id", () => {
    const { list, saved } = keys(["NOTE-1", "NOTE-2"]);
    list.rename(pathOf("note", "NOTE-1 Old"), pathOf("note", "NOTE-1 Renamed"));
    expect(saved).toEqual([]);
    list.rename(pathOf("note", "NOTE-1 Renamed"), pathOf("decision", "DEC-1 Renamed"));
    expect(saved).toEqual([["DEC-1", "NOTE-2"]]);
  });

  it("moves an object that is opened again to the front, within the limit", () => {
    const { list, saved } = keys(["A-1", "B-1", "C-1"]);
    list.touch(pathOf("note", "C-1 x"), 3);
    list.touch(pathOf("note", "D-1 x"), 3);
    list.touch(pathOf("note", "D-1 x"), 3);
    expect(saved).toEqual([
      ["C-1", "A-1", "B-1"],
      ["D-1", "C-1", "A-1"],
    ]);
  });

  it("adds and removes with a toggle", () => {
    const { list, saved } = keys();
    list.toggle(pathOf("note", "NOTE-1 Old"));
    list.toggle(pathOf("note", "NOTE-1 Old"));
    expect(saved).toEqual([["NOTE-1"], []]);
  });
});

it("ignores saved state it does not know", () => {
  expect(parseSidebarState(null)).toEqual({ view: "default", initiative: null });
  expect(parseSidebarState({ view: "gone", initiative: 3 })).toEqual({
    view: "default",
    initiative: null,
  });
  expect(parseObjectKeys(["A-1", 2, "", "A-1"])).toEqual(["A-1"]);
  expect(parseObjectKeys("A-1")).toEqual([]);
});
