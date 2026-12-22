import { describe, expect, it } from "bun:test";

import { atlasNav } from "../src/home/nav";
import { homeEnv } from "./homeFixtures";

describe("atlasNav", () => {
  const groups = atlasNav(homeEnv().graph.index);
  const items = groups.flatMap((group) => group.items);

  it("puts home first, then every type by group", () => {
    expect(groups.map((group) => group.label)).toEqual([null, "문서형", "허브형"]);
    expect(items.map((item) => item.label)).toEqual([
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
    expect(items.map((item) => item.screen).slice(0, 2)).toEqual(["home", "decision"]);
  });

  it("gives every entry its own icon", () => {
    expect(new Set(items.map((item) => item.icon)).size).toBe(items.length);
  });

  it("counts the objects of each type and leaves home without a count", () => {
    expect(items.map((item) => item.count)).toEqual([null, 3, 2, 2, 4, 2, 3, 3, 1, 2]);
  });

  it("gives each type its own hex color and home none", () => {
    const [home, ...types] = items;
    expect(home.color).toBeNull();
    expect(types.every((item) => /^#[0-9a-f]{6}$/.test(item.color ?? ""))).toBe(true);
    expect(new Set(types.map((item) => item.color)).size).toBe(types.length);
  });
});
