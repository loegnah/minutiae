import { describe, expect, it } from "bun:test";

import { PageWidth, parseWidePages, widePagesData } from "../src/page/pageWidth";

describe("PageWidth", () => {
  it("is the normal width unless the saved data says wide", () => {
    expect(parseWidePages(null)).toBe(false);
    expect(parseWidePages({ expandedBodies: [] })).toBe(false);
    expect(parseWidePages({ widePages: "yes" })).toBe(false);
    expect(parseWidePages(widePagesData(true))).toBe(true);
  });

  it("switches back and forth and saves each choice", () => {
    const saved: boolean[] = [];
    const width = new PageWidth(false, (wide) => saved.push(wide));
    width.toggle();
    expect(width.isWide()).toBe(true);
    width.toggle();
    expect(width.isWide()).toBe(false);
    expect(saved).toEqual([true, false]);
  });
});
