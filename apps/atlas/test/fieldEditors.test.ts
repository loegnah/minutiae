import { describe, expect, it } from "bun:test";

import type { AtlasObject } from "../src/objectIndex";
import {
  addLinkChange,
  buildFieldRows,
  checkboxChange,
  choiceChange,
  choiceOptions,
  dateChange,
  dateInputValue,
  datetimeChange,
  datetimeInputValue,
  formatReadOnlyValue,
  isNoopChange,
  numberChange,
  removeLinkChange,
  textChange,
  textInputValue,
  titleRenamePath,
} from "../src/page/fieldEditors";

function object(
  type: AtlasObject["type"],
  basename: string,
  frontmatter: Record<string, unknown>,
): AtlasObject {
  const id = /^[A-Z]+-\d+/.exec(basename)?.[0] ?? null;
  return {
    type,
    path: `minutiae/object/${type}/${basename}.md`,
    basename,
    id,
    title: id ? basename.slice(id.length).trim() : basename,
    frontmatter: { mnt_object: type, ...frontmatter },
  };
}

describe("value computation per kind", () => {
  it("text trims and clears when empty", () => {
    expect(textChange("  hello ", false)).toEqual({ kind: "set", value: "hello" });
    expect(textChange("   ", false)).toEqual({ kind: "clear" });
  });

  it("multiple text splits on commas and drops blanks", () => {
    expect(textChange("a, b ,, c", true)).toEqual({ kind: "set", value: ["a", "b", "c"] });
    expect(textChange(" , ", true)).toEqual({ kind: "clear" });
  });

  it("number writes a number, clears when empty, rejects garbage", () => {
    expect(numberChange("45")).toEqual({ kind: "set", value: 45 });
    expect(numberChange("1.5")).toEqual({ kind: "set", value: 1.5 });
    expect(numberChange("")).toEqual({ kind: "clear" });
    expect(numberChange("abc")).toEqual({ kind: "invalid" });
    expect(numberChange("Infinity")).toEqual({ kind: "invalid" });
  });

  it("date and datetime keep the input format", () => {
    expect(dateChange("2026-12-21")).toEqual({ kind: "set", value: "2026-12-21" });
    expect(dateChange("")).toEqual({ kind: "clear" });
    expect(dateChange("12/21/2026")).toEqual({ kind: "invalid" });
    expect(datetimeChange("2026-12-21T14:00")).toEqual({ kind: "set", value: "2026-12-21T14:00" });
    expect(datetimeChange("2026-12-21")).toEqual({ kind: "invalid" });
    expect(datetimeChange("")).toEqual({ kind: "clear" });
  });

  it("checkbox writes a boolean", () => {
    expect(checkboxChange(true)).toEqual({ kind: "set", value: true });
    expect(checkboxChange(false)).toEqual({ kind: "set", value: false });
  });

  it("choice clears on the empty option", () => {
    expect(choiceChange("accepted")).toEqual({ kind: "set", value: "accepted" });
    expect(choiceChange("")).toEqual({ kind: "clear" });
  });
});

describe("link values", () => {
  it("writes a single link as a wikilink that replaces the old one", () => {
    expect(addLinkChange("[[INI-1 old]]", "INI-6 minutiae", false)).toEqual({
      kind: "set",
      value: "[[INI-6 minutiae]]",
    });
  });

  it("appends to a multiple link and skips a link that is there", () => {
    expect(addLinkChange(["[[CMP-1 a]]"], "CMP-2 b", true)).toEqual({
      kind: "set",
      value: ["[[CMP-1 a]]", "[[CMP-2 b]]"],
    });
    expect(addLinkChange("[[CMP-1 a]]", "CMP-2 b", true)).toEqual({
      kind: "set",
      value: ["[[CMP-1 a]]", "[[CMP-2 b]]"],
    });
    expect(addLinkChange(["[[CMP-1 a|alias]]"], "CMP-1 a", true)).toEqual({ kind: "invalid" });
    expect(addLinkChange(undefined, "CMP-1 a", true)).toEqual({
      kind: "set",
      value: ["[[CMP-1 a]]"],
    });
  });

  it("removes one item and clears the key when none is left", () => {
    expect(removeLinkChange(["[[A]]", "[[B]]"], 0, true)).toEqual({
      kind: "set",
      value: ["[[B]]"],
    });
    expect(removeLinkChange(["[[A]]"], 0, true)).toEqual({ kind: "clear" });
    expect(removeLinkChange("[[A]]", 0, false)).toEqual({ kind: "clear" });
  });
});

describe("isNoopChange", () => {
  it("is true for invalid input and for values already stored", () => {
    expect(isNoopChange({ kind: "invalid" }, "x")).toBe(true);
    expect(isNoopChange({ kind: "set", value: "x" }, "x")).toBe(true);
    expect(isNoopChange({ kind: "set", value: ["a"] }, ["a"])).toBe(true);
    expect(isNoopChange({ kind: "clear" }, undefined)).toBe(true);
    expect(isNoopChange({ kind: "clear" }, "")).toBe(true);
  });

  it("is false when the value differs", () => {
    expect(isNoopChange({ kind: "set", value: "y" }, "x")).toBe(false);
    expect(isNoopChange({ kind: "clear" }, "x")).toBe(false);
    expect(isNoopChange({ kind: "set", value: 3 }, "3")).toBe(false);
  });
});

describe("values shown in inputs", () => {
  it("formats stored values for each input", () => {
    expect(textInputValue(["a", "b"], true)).toBe("a, b");
    expect(textInputValue("x", false)).toBe("x");
    expect(textInputValue(undefined, false)).toBe("");
    expect(dateInputValue("2026-12-21")).toBe("2026-12-21");
    expect(dateInputValue("2026-12-21T14:00")).toBe("2026-12-21");
    expect(dateInputValue("later")).toBe("");
    expect(datetimeInputValue("2026-12-21T14:00:30")).toBe("2026-12-21T14:00");
    expect(datetimeInputValue("2026-12-21 14:00")).toBe("2026-12-21T14:00");
    expect(datetimeInputValue("2026-12-21")).toBe("");
  });

  it("shows a choice value outside the choices as it is", () => {
    const choices = ["proposed", "accepted"] as const;
    expect(choiceOptions(choices, "accepted").map((option) => option.value)).toEqual([
      "",
      "proposed",
      "accepted",
    ]);
    expect(choiceOptions(choices, "rejected").map((option) => option.value)).toEqual([
      "",
      "proposed",
      "accepted",
      "rejected",
    ]);
    expect(choiceOptions(choices, undefined)).toHaveLength(3);
  });

  it("formats read-only values, links by their alias or note", () => {
    expect(formatReadOnlyValue(["design", "atlas"])).toBe("design, atlas");
    expect(formatReadOnlyValue("[[PRJ-13 Atlas|Atlas]]")).toBe("Atlas");
    expect(formatReadOnlyValue("[[PRJ-13 Atlas]]")).toBe("PRJ-13 Atlas");
    expect(formatReadOnlyValue(undefined)).toBe("");
    expect(formatReadOnlyValue({ a: 1 })).toBe('{"a":1}');
  });
});

describe("titleRenamePath", () => {
  const decision = object("decision", "DEC-3 모든 객체에 ID 유지", {});

  it("keeps the id and folder and renames the title", () => {
    expect(titleRenamePath(decision, "새 제목")).toBe("minutiae/object/decision/DEC-3 새 제목.md");
  });

  it("sanitizes characters a file name cannot hold", () => {
    expect(titleRenamePath(decision, 'a/b: "c"?')).toBe("minutiae/object/decision/DEC-3 a b c.md");
  });

  it("returns null for an empty or unchanged title", () => {
    expect(titleRenamePath(decision, "   ")).toBeNull();
    expect(titleRenamePath(decision, "모든 객체에 ID 유지")).toBeNull();
  });

  it("keeps subfolders", () => {
    const secret = object("note", "NOTE-1 Key", {});
    const nested = { ...secret, path: "minutiae/object/note/secrets/NOTE-1 Key.md" };
    expect(titleRenamePath(nested, "Other")).toBe("minutiae/object/note/secrets/NOTE-1 Other.md");
  });

  it("names a note without an id by its title alone", () => {
    const plain = object("note", "Scratch", {});
    expect(titleRenamePath(plain, "Draft")).toBe("minutiae/object/note/Draft.md");
  });
});

describe("buildFieldRows", () => {
  it("lists the type's fields in schema order without the object key and description", () => {
    const rows = buildFieldRows(object("decision", "DEC-1 x", { mnt_status: "accepted" }));
    expect(rows.map((row) => row.label)).toEqual([
      "created",
      "related",
      "status",
      "date",
      "initiative",
      "component",
      "supersedes",
    ]);
    const status = rows.find((row) => row.key === "mnt_status");
    expect(status).toMatchObject({ value: "accepted", readOnly: false });
  });

  it("marks tracker keys and the creation time read-only", () => {
    const rows = buildFieldRows(object("issue", "ISS-1 x", { mnt_status: "todo" }));
    expect(rows.find((row) => row.key === "mnt_status")?.readOnly).toBe(true);
    expect(rows.find((row) => row.key === "mnt_created")?.readOnly).toBe(true);
    expect(rows.find((row) => row.key === "mnt_related")?.readOnly).toBe(false);
  });

  it("appends keys the schema does not know as read-only rows", () => {
    const rows = buildFieldRows(
      object("note", "NOTE-1 x", { tags: ["a"], mnt_stale: 1, position: { start: 0 } }),
    );
    const extras = rows.filter((row) => row.spec === null);
    expect(extras.map((row) => [row.key, row.label, row.readOnly])).toEqual([
      ["tags", "tags", true],
      ["mnt_stale", "stale", true],
    ]);
  });

  it("honors extra hidden keys", () => {
    const rows = buildFieldRows(
      object("note", "NOTE-1 x", {}),
      new Set(["mnt_object", "mnt_created", "mnt_related"]),
    );
    expect(rows.map((row) => row.key)).toEqual(["mnt_description", "mnt_initiative"]);
  });
});
