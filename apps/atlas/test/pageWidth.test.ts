import { describe, expect, it } from "bun:test";

import { PageWidth } from "../src/page/pageWidth";

describe("PageWidth", () => {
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
