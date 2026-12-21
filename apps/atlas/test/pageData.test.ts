import { describe, expect, it } from "bun:test";

import type { AtlasObject } from "../src/objectIndex";
import { createCleanupRegistry } from "../src/page/context";
import { layoutFor } from "../src/page/layouts";
import { filterPickerObjects } from "../src/page/objectQuery";
import { BODY_COLLAPSED_CLASS, rootClasses } from "../src/page/pageClasses";
import { parseWikilink, toValueList, toWikilink } from "../src/page/wikilink";
import { OBJECT_TYPES } from "../src/schema";

function object(
  type: AtlasObject["type"],
  id: string,
  title: string,
  frontmatter: Record<string, unknown> = {},
): AtlasObject {
  return {
    type,
    path: `minutiae/object/${type}/${id} ${title}.md`,
    basename: `${id} ${title}`,
    id,
    title,
    frontmatter: { mnt_object: type, ...frontmatter },
  };
}

describe("wikilink", () => {
  it("parses the note, ignoring heading and alias", () => {
    expect(parseWikilink("[[INI-6 minutiae]]")).toEqual({
      linktext: "INI-6 minutiae",
      alias: null,
    });
    expect(parseWikilink("[[INI-6 minutiae|minutiae]]")).toEqual({
      linktext: "INI-6 minutiae",
      alias: "minutiae",
    });
    expect(parseWikilink("[[INI-6 minutiae#Goals|x]]")?.linktext).toBe("INI-6 minutiae");
  });

  it("rejects anything that is not a whole wikilink", () => {
    expect(parseWikilink("INI-6")).toBeNull();
    expect(parseWikilink("see [[A]]")).toBeNull();
    expect(parseWikilink("[[]]")).toBeNull();
    expect(parseWikilink(3)).toBeNull();
  });

  it("round-trips through toWikilink", () => {
    expect(parseWikilink(toWikilink("A b"))?.linktext).toBe("A b");
  });

  it("lists a value as items", () => {
    expect(toValueList(undefined)).toEqual([]);
    expect(toValueList("")).toEqual([]);
    expect(toValueList("a")).toEqual(["a"]);
    expect(toValueList(["a", "b"])).toEqual(["a", "b"]);
  });
});

describe("filterPickerObjects", () => {
  const all = [
    object("project", "PRJ-2", "유지보수"),
    object("project", "PRJ-12", "Tracker UX"),
    object("component", "CMP-1", "PRJ tracker"),
    object("initiative", "INI-6", "minutiae"),
  ];

  it("keeps only the target type", () => {
    expect(filterPickerObjects(all, "project", "").map((o) => o.id)).toEqual(["PRJ-2", "PRJ-12"]);
    expect(filterPickerObjects(all, undefined, "").map((o) => o.id)).toHaveLength(4);
  });

  it("matches id or title, case-insensitively, prefix matches first", () => {
    expect(filterPickerObjects(all, undefined, "prj").map((o) => o.id)).toEqual([
      "PRJ-2",
      "PRJ-12",
      "CMP-1",
    ]);
    expect(filterPickerObjects(all, undefined, "tracker").map((o) => o.id)).toEqual([
      "PRJ-12",
      "CMP-1",
    ]);
    expect(filterPickerObjects(all, undefined, "MINU").map((o) => o.id)).toEqual(["INI-6"]);
    expect(filterPickerObjects(all, undefined, "zzz")).toEqual([]);
  });

  it("finds nothing for the tracker's area type, which is not indexed", () => {
    expect(filterPickerObjects(all, "area", "")).toEqual([]);
  });
});

describe("page frame", () => {
  it("adds the type class and the collapsed class only when the body is folded", () => {
    expect(rootClasses("person", false)).toEqual([
      "minutiae-atlas-page",
      "minutiae-atlas-type-person",
    ]);
    expect(rootClasses("person", true)).toContain(BODY_COLLAPSED_CLASS);
  });

  it("gives every object type a layout", () => {
    for (const type of OBJECT_TYPES) {
      const layout = layoutFor(type);
      expect(typeof layout.prepare).toBe("function");
    }
  });

  it("runs cleanups once, last registered first", () => {
    const registry = createCleanupRegistry();
    const calls: string[] = [];
    registry.add(() => calls.push("a"));
    registry.add(() => calls.push("b"));
    registry.run();
    registry.run();
    expect(calls).toEqual(["b", "a"]);
  });
});
