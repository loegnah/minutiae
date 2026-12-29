import { describe, expect, it } from "bun:test";

import {
  QUICK_CREATE_TYPES,
  homeDescription,
  homeModel,
  renderHome,
  renderQuickCreate,
} from "../src/home/homePage";
import { agoLabel, dayCaption, isWithinDays, startOfDay } from "../src/home/time";
import { type FakeElement, fakeRoot } from "./fakeDom";
import { note, pathOf } from "./graphFixtures";
import { NOW, homeContext, homeEnv, vaultNotes } from "./homeFixtures";

function click(element: FakeElement): void {
  element.dispatch("click", { metaKey: false, ctrlKey: false });
}

function rightClick(element: FakeElement): void {
  element.dispatch("contextmenu", { preventDefault() {}, stopPropagation() {} });
}

describe("time labels", () => {
  const minute = 60 * 1000;
  const hour = 60 * minute;

  it("words how long ago a file changed", () => {
    expect(agoLabel(NOW - 20 * 1000, NOW)).toBe("방금");
    expect(agoLabel(NOW - 10 * minute, NOW)).toBe("10분 전");
    expect(agoLabel(NOW - 3 * hour, NOW)).toBe("3시간 전");
    expect(agoLabel(NOW - 20 * hour, NOW)).toBe("어제");
    expect(agoLabel(new Date(2026, 11, 15, 9, 0).getTime(), NOW)).toBe("12-15");
    expect(agoLabel(0, NOW)).toBe("—");
  });

  it("names the day by calendar day, not by 24 hours", () => {
    expect(dayCaption(new Date(2026, 11, 21, 0, 5).getTime(), NOW)).toBe("오늘");
    expect(dayCaption(new Date(2026, 11, 20, 23, 55).getTime(), NOW)).toBe("어제");
    expect(dayCaption(new Date(2026, 11, 19, 12, 0).getTime(), NOW)).toBe("12-19");
    expect(startOfDay(NOW)).toBe(new Date(2026, 11, 21).getTime());
  });

  it("checks a window of days", () => {
    expect(isWithinDays(NOW - 6 * 24 * hour, NOW, 7)).toBe(true);
    expect(isWithinDays(NOW - 8 * 24 * hour, NOW, 7)).toBe(false);
    expect(isWithinDays(0, NOW, 7)).toBe(false);
  });
});

describe("homeModel", () => {
  const env = homeEnv();
  const model = homeModel(env, "");

  it("counts the objects and the ones changed today", () => {
    expect(model.total).toBe(22);
    expect(model.modifiedToday).toBe(3);
    expect(homeDescription(model)).toBe("객체 22개 · 오늘 수정 3개");
  });

  it("counts logs on their tile only, not among the objects to find or reopen", () => {
    const withLog = homeEnv([
      ...vaultNotes(),
      note("log", "LOG-1 2026-12-21", { body: ["NOTE-1 Alpha"] }),
    ]);
    const searched = homeModel(withLog, "LOG");
    expect(searched.total).toBe(22);
    expect(searched.results?.map(({ ref }) => ref.id)).not.toContain("LOG-1");
    const tiles = searched.groups.flatMap((group) => group.tiles);
    expect(tiles.find(({ type }) => type === "log")?.count).toBe(1);
    expect(withLog.graph.incoming(pathOf("note", "NOTE-1 Alpha"))).toEqual([]);
  });

  it("makes a tile for each type, grouped as the nav groups them", () => {
    expect(model.groups.map((group) => group.label)).toEqual(["Records", "Work", "Directory"]);
    const tiles = model.groups.flatMap((group) => group.tiles);
    expect(tiles.map((tile) => [tile.type, tile.count])).toEqual([
      ["note", 2],
      ["meeting", 2],
      ["decision", 3],
      ["memo", 0],
      ["log", 0],
      ["initiative", 2],
      ["project", 3],
      ["issue", 4],
      ["person", 3],
      ["team", 1],
      ["tool", 2],
      ["key", 0],
    ]);
  });

  it("points issue and project tiles at the tracker and the others at their latest edit", () => {
    const caption = (type: string) =>
      model.groups.flatMap((group) => group.tiles).find((tile) => tile.type === type)?.caption;
    expect(caption("issue")).toBe("tracker");
    expect(caption("project")).toBe("tracker");
    expect(caption("decision")).toBe("최근 수정 오늘");
    expect(caption("note")).toBe("최근 수정 오늘");
    expect(caption("person")).toBe("객체 있음");
    const empty = homeModel(homeEnv([]), "");
    expect(empty.groups[0].tiles[0].caption).toBe("객체 없음");
  });

  it("lists the latest edits first, with how long ago", () => {
    expect(model.recent.map(({ ref, ago }) => [ref.id, ago])).toEqual([
      ["DEC-2", "1시간 전"],
      ["NOTE-1", "2시간 전"],
      ["MTG-1", "3시간 전"],
      ["NOTE-2", "어제"],
      ["DEC-1", "12-09"],
    ]);
  });

  it("lists the decisions that wait for review", () => {
    expect(model.proposed.map((ref) => ref.id)).toEqual(["DEC-2"]);
  });

  it("collects the open action items of the meetings, without the link markup", () => {
    expect(model.openActionCount).toBe(1);
    expect(model.openActions.map(({ text, meeting }) => [text, meeting.id])).toEqual([
      ["Draft the plan", "MTG-1"],
    ]);
  });

  it("waits for the meeting text before it lists action items", () => {
    const unread = homeModel(homeEnv(vaultNotes(), {}), "");
    expect(unread.openActions).toEqual([]);
  });

  it("has no search results while the box is empty", () => {
    expect(model.results).toBeNull();
    expect(homeModel(env, "   ").results).toBeNull();
  });

  it("ranks the search by id prefix, then title prefix, then contains", () => {
    const ids = (query: string) => homeModel(env, query).results?.map(({ ref }) => ref.id);
    expect(ids("ISS-1")).toEqual(["ISS-1"]);
    expect(ids("dec-")).toEqual(["DEC-1", "DEC-2", "DEC-3"]);
    expect(ids("core")).toEqual(["INI-1"]);
    expect(ids("plan")).toEqual(["DEC-2"]);
    expect(ids("nothing here")).toEqual([]);
    expect(homeModel(env, "kim").results?.[0].typeLabel).toBe("Person");
  });
});

describe("home page", () => {
  const env = homeEnv();

  it("opens an index from a tile", () => {
    const root = fakeRoot();
    const { ctx, screens } = homeContext(env);
    renderHome(ctx, homeModel(env, ""), root);
    const tiles = root.findAll("atlas-tile");
    expect(tiles).toHaveLength(12);
    expect(tiles[0].find("atlas-tile-name").text).toBe("Notes");
    expect(tiles[0].find("atlas-tile-count").text).toBe("2");
    click(tiles[10]);
    expect(screens).toEqual(["tool"]);
    click(tiles[11]);
    expect(screens).toEqual(["tool", "key"]);
  });

  it("fills the panels and opens an object from a row", () => {
    const root = fakeRoot();
    const { ctx, opened } = homeContext(env);
    renderHome(ctx, homeModel(env, ""), root);
    const titles = root.findAll("atlas-panel-head").map((head) => head.text);
    expect(titles[0]).toContain("최근 수정");
    expect(titles[1]).toContain("검토 대기 decision");
    expect(titles[2]).toContain("열린 액션 아이템");
    click(root.findAll("atlas-list")[0].findAll("is-link")[0]);
    expect(opened).toEqual([[expect.stringContaining("DEC-2 Plan"), false]]);
    expect(root.findAll("atlas-badge")[0].text).toBe("Proposed");
  });

  it("shows only the search results while there is a query", () => {
    const root = fakeRoot();
    const { ctx, opened } = homeContext(env);
    renderHome(ctx, homeModel(env, "plan"), root);
    expect(root.findAll("atlas-tile")).toHaveLength(0);
    expect(root.find("atlas-panel-head").text).toContain("검색 결과");
    expect(root.find("atlas-list-via").text).toBe("Decision");
    click(root.find("atlas-list").findAll("is-link")[0]);
    expect(opened).toHaveLength(1);
    const none = fakeRoot();
    renderHome(ctx, homeModel(env, "zzz"), none);
    expect(none.find("atlas-empty").text).toBe("일치하는 객체 없음");
  });

  it("opens the object context menu from home panels and search results", () => {
    const root = fakeRoot();
    const { ctx, contextMenus } = homeContext(env);
    renderHome(ctx, homeModel(env, ""), root);
    const lists = root.findAll("atlas-list");
    rightClick(lists[0].findAll("is-link")[0]);
    rightClick(lists[1].findAll("is-link")[0]);
    rightClick(lists[2].findAll("is-link")[0]);
    expect(contextMenus).toEqual([
      expect.stringContaining("DEC-2 Plan"),
      expect.stringContaining("DEC-2 Plan"),
      expect.stringContaining("MTG-1 First"),
    ]);

    const searchRoot = fakeRoot();
    const search = homeContext(env);
    renderHome(search.ctx, homeModel(env, "plan"), searchRoot);
    rightClick(searchRoot.find("atlas-list").findAll("is-link")[0]);
    expect(search.contextMenus).toEqual([expect.stringContaining("DEC-2 Plan")]);
  });

  it("makes the quick create buttons start a new object of their type", async () => {
    const root = fakeRoot();
    const { ctx, plans } = homeContext(env);
    renderQuickCreate(ctx, root);
    const buttons = root.all().filter((element) => element.tag === "button");
    expect(buttons.map((button) => button.text)).toEqual([
      "+ ◈ Decision",
      "+ ◷ Meeting",
      "+ ▤ Note",
      "+ ◪ Memo",
      "+ ⬡ Tool",
      "+ ⚿ Key",
      "+ ◉ Person",
    ]);
    expect(QUICK_CREATE_TYPES).toHaveLength(buttons.length);
    click(buttons[1]);
    await Promise.resolve();
    expect(plans).toEqual([{ type: "meeting", prefill: {} }]);
  });
});
