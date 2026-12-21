import { describe, expect, it } from "bun:test";

import {
  ENTITY_COLOR_PRESETS,
  getEntityColorPreset,
  normalizeEntityColor,
  resolveEntityColorHex,
} from "../src/entityColors";

describe("entity color palette", () => {
  it("provides 24 unique color presets and validates preset IDs and safe hex colors", () => {
    expect(ENTITY_COLOR_PRESETS).toHaveLength(24);
    expect(new Set(ENTITY_COLOR_PRESETS.map((preset) => preset.id)).size).toBe(24);
    for (const preset of ENTITY_COLOR_PRESETS) {
      expect(preset.hex).toMatch(/^#[0-9a-f]{6}$/);
      expect(getEntityColorPreset(preset.id)).toEqual(preset);
    }

    expect(normalizeEntityColor("  Indigo ")).toBe("indigo");
    expect(normalizeEntityColor("#3B82F6")).toBe("#3b82f6");
    expect(normalizeEntityColor("#abc")).toBe("#abc");
    expect(normalizeEntityColor("red; background:url(x)")).toBeNull();
    expect(normalizeEntityColor("unknown")).toBeNull();
    expect(normalizeEntityColor("")).toBeNull();
    expect(normalizeEntityColor(42)).toBeNull();

    expect(resolveEntityColorHex("indigo")).toBe("#4f46e5");
    expect(resolveEntityColorHex("#3B82F6")).toBe("#3b82f6");
    expect(resolveEntityColorHex("unknown")).toBeNull();
  });

  it("orders color presets by spectrum with earth and neutral tones grouped at the end", () => {
    const ids = ENTITY_COLOR_PRESETS.map((preset) => preset.id);
    expect(ids.slice(0, 8)).toEqual([
      "crimson",
      "coral",
      "vermilion",
      "orange",
      "amber",
      "gold",
      "lime",
      "moss",
    ]);
    expect(ids.slice(11, 15)).toEqual(["turquoise", "sky", "cerulean", "blue"]);
    expect(ids.slice(18, 21)).toEqual(["berry", "magenta", "rose"]);
    expect(ids.slice(-3)).toEqual(["sienna", "bronze", "slate"]);
  });
});
