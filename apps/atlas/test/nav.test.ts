import { describe, expect, it } from "bun:test";

import { ATLAS_NAV } from "../src/home/nav";
import { OBJECT_TYPES } from "../src/schema";

describe("ATLAS_NAV", () => {
  const items = ATLAS_NAV.flatMap((group) => group.items);

  it("lists the types by group", () => {
    expect(ATLAS_NAV.map((group) => [group.label, group.items.map((item) => item.label)])).toEqual([
      ["Records", ["Notes", "Meetings", "Decisions", "Memos", "Log"]],
      ["Work", ["Initiatives", "Projects", "Issues"]],
      ["Directory", ["People", "Teams", "Tools", "Keys"]],
    ]);
  });

  it("has one entry for every object type", () => {
    const screens = items.map((item) => item.screen);
    expect(screens.sort()).toEqual([...OBJECT_TYPES].sort());
  });

  it("gives every entry its own icon", () => {
    expect(new Set(items.map((item) => item.icon)).size).toBe(items.length);
  });

  it("gives each type its own hex color", () => {
    expect(items.every((item) => /^#[0-9a-f]{6}$/.test(item.color ?? ""))).toBe(true);
    expect(new Set(items.map((item) => item.color)).size).toBe(items.length);
  });
});
