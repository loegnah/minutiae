import { describe, expect, it } from "bun:test";

import {
  applyNoteLinkChanges,
  diffNoteLinks,
  hasNoteLinkChanges,
  normalizeNoteLinks,
  parseNoteLink,
} from "../src/noteLinks";

describe("normalizeNoteLinks", () => {
  it("reads a list of link strings, trimmed, without blanks, duplicates or non-strings", () => {
    expect(
      normalizeNoteLinks([
        "[[Payment revamp]]",
        " [[Specs|API]] ",
        "",
        3,
        null,
        "[[Payment revamp]]",
      ]),
    ).toEqual(["[[Payment revamp]]", "[[Specs|API]]"]);
  });

  it("takes a lone string as one link and anything else as no links", () => {
    expect(normalizeNoteLinks("[[Only]]")).toEqual(["[[Only]]"]);
    expect(normalizeNoteLinks("  ")).toEqual([]);
    expect(normalizeNoteLinks(undefined)).toEqual([]);
    expect(normalizeNoteLinks(null)).toEqual([]);
    expect(normalizeNoteLinks({ link: "[[A]]" })).toEqual([]);
  });
});

describe("note link changes", () => {
  it("diffs two link lists into additions and removals", () => {
    const changes = diffNoteLinks(["[[A]]", "[[B]]"], ["[[B]]", "[[C]]"]);
    expect(changes).toEqual({ added: ["[[C]]"], removed: ["[[A]]"] });
    expect(hasNoteLinkChanges(changes)).toBe(true);
    expect(hasNoteLinkChanges(diffNoteLinks(["[[A]]"], ["[[A]]"]))).toBe(false);
  });

  it("adds and removes only the named links and keeps every other entry as written", () => {
    const current = ["[[A]]", 7, " [[B|Bee]] ", "[[A]]", "[[Outside]]"];

    expect(
      applyNoteLinkChanges(current, { added: ["[[C]]", "[[Outside]]"], removed: ["[[A]]"] }),
    ).toEqual([7, " [[B|Bee]] ", "[[Outside]]", "[[C]]"]);
    expect(applyNoteLinkChanges(current, { added: [], removed: ["[[B|Bee]]"] })).toEqual([
      "[[A]]",
      7,
      "[[A]]",
      "[[Outside]]",
    ]);
    expect(current).toEqual(["[[A]]", 7, " [[B|Bee]] ", "[[A]]", "[[Outside]]"]);
  });

  it("starts from a lone string or a missing value", () => {
    expect(applyNoteLinkChanges("[[Only]]", { added: ["[[Next]]"], removed: [] })).toEqual([
      "[[Only]]",
      "[[Next]]",
    ]);
    expect(
      applyNoteLinkChanges(undefined, { added: ["[[First]]", "[[First]]"], removed: [] }),
    ).toEqual(["[[First]]"]);
    expect(applyNoteLinkChanges(["[[Only]]"], { added: [], removed: ["[[Only]]"] })).toEqual([]);
  });
});

describe("parseNoteLink", () => {
  it("splits a wikilink into the link text to open and the text to show", () => {
    expect(parseNoteLink("[[Payment revamp]]")).toEqual({
      linktext: "Payment revamp",
      display: "Payment revamp",
    });
    expect(parseNoteLink(" [[Specs/API#Auth|API auth]] ")).toEqual({
      linktext: "Specs/API#Auth",
      display: "API auth",
    });
    expect(parseNoteLink("[[Target| ]]")).toEqual({ linktext: "Target", display: "Target" });
    expect(parseNoteLink("Plain note")).toEqual({ linktext: "Plain note", display: "Plain note" });
  });
});
