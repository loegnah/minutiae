import { describe, expect, it } from "bun:test";

import { ATLAS_NAV } from "../src/home/nav";
import { OBJECT_TYPES } from "../src/schema";

describe("ATLAS_NAV", () => {
  const items = ATLAS_NAV.flatMap((group) => group.items);

  it("puts home first, then the types by group", () => {
    expect(ATLAS_NAV.map((group) => [group.label, group.items.map((item) => item.label)])).toEqual([
      [null, ["Home"]],
      ["Records", ["Notes", "Meetings", "Decisions"]],
      ["Work", ["Initiatives", "Projects", "Issues"]],
      ["Directory", ["People", "Teams", "Components"]],
    ]);
  });

  it("has one entry for every object type", () => {
    const screens = items.slice(1).map((item) => item.screen);
    expect(screens.sort()).toEqual([...OBJECT_TYPES].sort());
  });

  it("gives every entry its own icon", () => {
    expect(new Set(items.map((item) => item.icon)).size).toBe(items.length);
  });

  it("gives each type its own hex color and home none", () => {
    const [home, ...types] = items;
    expect(home.color).toBeNull();
    expect(types.every((item) => /^#[0-9a-f]{6}$/.test(item.color ?? ""))).toBe(true);
    expect(new Set(types.map((item) => item.color)).size).toBe(types.length);
  });
});
