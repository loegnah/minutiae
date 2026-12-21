import { describe, expect, it } from "bun:test";

import {
  ExpandedBodies,
  expandedBodiesData,
  parseExpandedBodies,
} from "../src/page/expandedBodies";

describe("saved data", () => {
  it("reads the saved paths and drops anything else", () => {
    expect(parseExpandedBodies({ expandedBodies: ["a.md", 3, "b.md"] })).toEqual(["a.md", "b.md"]);
    expect(parseExpandedBodies({ expandedBodies: "a.md" })).toEqual([]);
    expect(parseExpandedBodies(null)).toEqual([]);
    expect(parseExpandedBodies(undefined)).toEqual([]);
    expect(parseExpandedBodies("x")).toEqual([]);
  });

  it("writes the shape it reads", () => {
    expect(parseExpandedBodies(expandedBodiesData(["a.md"]))).toEqual(["a.md"]);
  });
});

describe("ExpandedBodies", () => {
  function setup(initial: string[] = []) {
    const saved: string[][] = [];
    return { bodies: new ExpandedBodies(initial, (paths) => saved.push(paths)), saved };
  }

  it("starts from the saved paths", () => {
    const { bodies } = setup(["a.md"]);
    expect(bodies.has("a.md")).toBe(true);
    expect(bodies.has("b.md")).toBe(false);
  });

  it("saves when a note is opened or folded and stays silent when nothing changes", () => {
    const { bodies, saved } = setup();
    bodies.set("a.md", true);
    bodies.set("a.md", true);
    bodies.set("b.md", false);
    bodies.set("a.md", false);
    expect(saved).toEqual([["a.md"], []]);
  });

  it("follows a renamed note and forgets a deleted one", () => {
    const { bodies, saved } = setup(["a.md", "b.md"]);
    bodies.rename("a.md", "c.md");
    bodies.rename("zzz.md", "y.md");
    bodies.remove("b.md");
    bodies.remove("zzz.md");
    expect(bodies.has("c.md")).toBe(true);
    expect(bodies.has("a.md")).toBe(false);
    expect(saved).toEqual([["b.md", "c.md"], ["c.md"]]);
  });
});
