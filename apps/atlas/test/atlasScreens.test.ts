import { describe, expect, it } from "bun:test";

import { TabsController, parseTabsState } from "@minutiae/shared/tabs";

import { AtlasScreens } from "../src/home/atlasScreens";
import { atlasScopes, currentScreen } from "../src/tabs";
import { type FakeElement, fakeRoot } from "./fakeDom";
import { homeEnv } from "./homeFixtures";
import { makeContext } from "./pageFixtures";

function click(element: FakeElement, metaKey = false): void {
  element.dispatch("click", { metaKey, ctrlKey: false });
}

function setup() {
  const env = homeEnv();
  const root = fakeRoot();
  const fake = makeContext(env.graph.index.list()[0]);
  const ownCalls: string[] = [];
  const tabs = new TabsController(atlasScopes, parseTabsState(atlasScopes, null));
  const screens = new AtlasScreens(root, {
    env: () => env,
    actions: fake.ctx.actions,
    vaultName: "brain",
    go: (screen, newTab) => (newTab ? tabs.open(screen) : tabs.navigate(screen)),
    buildOwnScreen: (type, scroller) => {
      scroller.createDiv({ cls: `own-${type}` });
      return {
        refresh: () => ownCalls.push(`refresh ${type}`),
        destroy: () => ownCalls.push(`destroy ${type}`),
      };
    },
  });
  tabs.subscribe(() => screens.show(currentScreen(tabs.getState())));
  const title = () => root.find("atlas-home-title").text;
  return { screens, root, tabs, title, ownCalls, ...fake };
}

describe("AtlasScreens", () => {
  it("starts at home", () => {
    const { screens, root } = setup();
    screens.show("home");
    expect(root.find("atlas-idtag").text).toBe("brain");
    expect(root.find("atlas-home-desc").text).toBe("객체 22개 · 오늘 수정 3개");
    expect(root.findAll("atlas-tile")).toHaveLength(12);
    expect(root.findAll("atlas-titlebar-home")).toHaveLength(0);
  });

  it("moves the active tab from a tile and home from the title bar, and back through its history", () => {
    const { screens, root, tabs, title } = setup();
    screens.show("home");
    click(root.findAll("atlas-tile")[1]);
    expect(title()).toBe("◷ Meetings");
    expect(root.find("atlas-idtag").text).toBe("2");
    click(root.find("atlas-titlebar-home"));
    expect(title()).toBe("Atlas");
    expect(tabs.getState().tabs).toHaveLength(1);

    tabs.step("back");
    expect(title()).toBe("◷ Meetings");
    tabs.step("back");
    expect(title()).toBe("Atlas");
    tabs.step("forward");
    expect(title()).toBe("◷ Meetings");
  });

  it("opens a modifier-clicked tile and home link in tabs of their own", () => {
    const { screens, root, tabs, title } = setup();
    screens.show("home");
    click(root.findAll("atlas-tile")[1], true);
    expect(tabs.getState().tabs.map((tab) => tab.scope)).toEqual(["home", "meeting"]);
    expect(title()).toBe("◷ Meetings");
    click(root.find("atlas-titlebar-home"), true);
    expect(tabs.getState().tabs).toHaveLength(2);
    expect(title()).toBe("Atlas");
  });

  it("gives an index a search box, a new button and chips", async () => {
    const { screens, root, plans } = setup();
    screens.show("decision");
    expect(root.find("atlas-search-input").placeholder).toBe("Decision 검색");
    const button = root.all().find((element) => element.text === "+ New decision");
    if (!button) throw new Error("No new button");
    click(button);
    await Promise.resolve();
    expect(plans).toEqual([{ type: "decision", prefill: {} }]);
    expect(root.findAll("atlas-fchip").map((chip) => chip.text)).toEqual([
      "Proposed",
      "Accepted",
      "Superseded",
      "정렬: 날짜 ↓",
    ]);
  });

  it("filters an index with a chip and shows the count of what is left", () => {
    const { screens, root } = setup();
    screens.show("decision");
    click(root.findAll("atlas-fchip")[0]);
    expect(root.findAll("atlas-idc").map((cell) => cell.text)).toEqual(["DEC-2"]);
    expect(root.findAll("atlas-fchip")[0].hasClass("is-on")).toBe(true);
    expect(root.findAll("atlas-fchip").map((chip) => chip.text)).toContain("1 / 3");
    click(root.findAll("atlas-fchip")[0]);
    expect(root.findAll("atlas-idc")).toHaveLength(3);
  });

  it("searches the home screen and opens the first result on Enter", () => {
    const { screens, root, opened } = setup();
    screens.show("home");
    const input = root.find("atlas-search-input");
    input.value = "plan";
    input.dispatch("input");
    expect(root.findAll("atlas-tile")).toHaveLength(0);
    expect(root.find("atlas-panel-head").text).toContain("검색 결과");
    input.dispatch("keydown", { key: "Enter" });
    expect(opened).toEqual([[expect.stringContaining("DEC-2 Plan"), false]]);
    input.dispatch("keydown", { key: "Escape" });
    expect(input.value).toBe("");
    expect(root.findAll("atlas-tile")).toHaveLength(12);
  });

  it("keeps the search box and clears the query when the screen changes", () => {
    const { screens, root } = setup();
    screens.show("note");
    const input = root.find("atlas-search-input");
    input.value = "alpha";
    input.dispatch("input");
    expect(root.findAll("atlas-list-title")).toHaveLength(1);
    screens.refresh();
    expect(root.find("atlas-search-input")).toBe(input);
    screens.show("person");
    expect(root.find("atlas-search-input").value).toBe("");
    expect(root.findAll("atlas-pcard")).toHaveLength(3);
  });

  it("comes back with the search, chips and scroll position it had", () => {
    const first = setup();
    first.screens.show("decision");
    click(first.root.findAll("atlas-fchip")[0]);
    first.root.find("atlas-home-main").scrollTop = 120;
    const second = setup();
    second.screens.restore(first.screens.snapshot());
    expect(second.root.findAll("atlas-idc").map((cell) => cell.text)).toEqual(["DEC-2"]);
    expect(second.root.find("atlas-home-main").scrollTop).toBe(120);

    second.screens.restore({ screen: "note", query: "alpha", chips: [], scrollTop: 0 });
    expect(second.root.find("atlas-search-input").value).toBe("alpha");
    expect(second.root.findAll("atlas-list-title")).toHaveLength(1);
  });

  it("lets a log or memo screen draw itself and go when another screen comes", () => {
    const { screens, root, ownCalls } = setup();
    screens.show("log");
    expect(root.findAll("own-log")).toHaveLength(1);
    expect(root.findAll("atlas-search-input")).toHaveLength(0);
    screens.show("log");
    expect(root.findAll("own-log")).toHaveLength(1);
    screens.show("memo");
    expect(root.findAll("own-log")).toHaveLength(0);
    screens.show("note");
    expect(root.findAll("own-memo")).toHaveLength(0);
    expect(ownCalls).toEqual([
      "refresh log",
      "refresh log",
      "destroy log",
      "refresh memo",
      "destroy memo",
    ]);
  });

  it("does not put an old scroll position on a screen that sets its own", () => {
    const { screens, root } = setup();
    screens.restore({ screen: "log", query: "", chips: [], scrollTop: 120 });
    expect(root.find("atlas-home-main").scrollTop).toBe(0);
  });

  it("leaves the drawn screen alone when nothing changed", () => {
    const { screens, root } = setup();
    screens.show("project");
    const card = root.find("atlas-card");
    screens.refresh();
    expect(root.find("atlas-card")).toBe(card);
  });
});
