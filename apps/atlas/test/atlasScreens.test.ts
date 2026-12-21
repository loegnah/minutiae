import { describe, expect, it } from "bun:test";

import { AtlasScreens } from "../src/home/atlasScreens";
import { type FakeElement, fakeRoot } from "./fakeDom";
import { homeEnv } from "./homeFixtures";
import { makeContext } from "./pageFixtures";

function click(element: FakeElement): void {
  element.dispatch("click", { metaKey: false, ctrlKey: false });
}

function setup() {
  const env = homeEnv();
  const root = fakeRoot();
  const fake = makeContext(env.graph.index.list()[0]);
  const changes = { count: 0 };
  const screens = new AtlasScreens(root, {
    env: () => env,
    actions: fake.ctx.actions,
    vaultName: "brain",
    onScreenChange: () => {
      changes.count += 1;
    },
  });
  const navItem = (label: string) => {
    const found = root.findAll("atlas-nav-item").find((item) => item.text.startsWith(label, 1));
    if (!found) throw new Error("No nav item " + label);
    return found;
  };
  return { screens, root, changes, navItem, ...fake };
}

describe("AtlasScreens", () => {
  it("lists Home and every type in the nav, grouped, with counts", () => {
    const { screens, root } = setup();
    screens.show("home");
    expect(root.findAll("atlas-nav-label").map((label) => label.text)).toEqual([
      "문서형",
      "허브형",
    ]);
    expect(root.findAll("atlas-nav-name").map((name) => name.text)).toEqual([
      "Home",
      "Decisions",
      "Meetings",
      "Notes",
      "Issues",
      "Initiatives",
      "Projects",
      "People",
      "Organizations",
      "Components",
    ]);
    expect(root.findAll("atlas-nav-count").map((count) => count.text)).toEqual([
      "3",
      "2",
      "2",
      "4",
      "2",
      "3",
      "3",
      "1",
      "2",
    ]);
  });

  it("starts at home and marks the current screen", () => {
    const { screens, root, navItem } = setup();
    screens.show("home");
    expect(screens.current()).toBe("home");
    expect(root.find("atlas-idtag").text).toBe("brain");
    expect(root.find("atlas-home-desc").text).toBe("객체 22개 · 오늘 수정 3개");
    expect(root.findAll("atlas-tile")).toHaveLength(9);
    expect(navItem("Home").attrs.get("aria-current")).toBe("true");
    expect(navItem("Decisions").attrs.get("aria-current")).toBe("false");
  });

  it("goes to a type from the nav and from a tile, and tells the view", () => {
    const { screens, root, navItem, changes } = setup();
    screens.show("home");
    click(navItem("Meetings"));
    expect(screens.current()).toBe("meeting");
    expect(root.find("atlas-home-title").text).toBe("◷ Meetings");
    expect(root.find("atlas-idtag").text).toBe("2");
    expect(navItem("Meetings").attrs.get("aria-current")).toBe("true");
    click(navItem("Home"));
    click(root.findAll("atlas-tile")[0]);
    expect(screens.current()).toBe("decision");
    expect(changes.count).toBe(3);
  });

  it("does not tell the view about a screen the view asked for", () => {
    const { screens, changes } = setup();
    screens.show("person");
    expect(screens.current()).toBe("person");
    expect(changes.count).toBe(0);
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
    expect(root.findAll("atlas-tile")).toHaveLength(9);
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

  it("leaves the drawn screen alone when nothing changed", () => {
    const { screens, root } = setup();
    screens.show("project");
    const table = root.find("atlas-table");
    screens.refresh();
    expect(root.find("atlas-table")).toBe(table);
  });
});
