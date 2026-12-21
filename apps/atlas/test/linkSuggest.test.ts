import { describe, expect, it } from "bun:test";

import {
  MAX_MENTION_RESULTS,
  detectMention,
  matchesQuery,
  mentionLink,
  rankMentions,
  rankObjects,
} from "../src/mention";
import { note, setup } from "./graphFixtures";

describe("detectMention", () => {
  it("starts at an @ at the line start or after whitespace", () => {
    expect(detectMention("@minu", 5)).toEqual({ start: 0, query: "minu" });
    expect(detectMention("see @PRJ-2", 10)).toEqual({ start: 4, query: "PRJ-2" });
    expect(detectMention("a\t@x", 4)).toEqual({ start: 2, query: "x" });
    expect(detectMention("@", 1)).toEqual({ start: 0, query: "" });
  });

  it("ignores an @ inside a word, as in an email address", () => {
    expect(detectMention("mail me a@b.com", 15)).toBeNull();
    expect(detectMention("a@", 2)).toBeNull();
  });

  it("reads only up to the cursor", () => {
    expect(detectMention("@minutiae here", 4)).toEqual({ start: 0, query: "min" });
  });

  it("allows spaces inside the query but not right after the @", () => {
    expect(detectMention("@Tracker UX", 11)).toEqual({ start: 0, query: "Tracker UX" });
    expect(detectMention("@ hello", 7)).toBeNull();
  });

  it("uses the last @ before the cursor", () => {
    expect(detectMention("@a @b", 5)).toEqual({ start: 3, query: "b" });
    expect(detectMention("@a b@c", 6)).toBeNull();
  });

  it("gives up on a long text after the @", () => {
    expect(detectMention("@" + "x".repeat(61), 62)).toBeNull();
    expect(detectMention("no at sign", 10)).toBeNull();
  });
});

describe("rankMentions", () => {
  const { index } = setup([
    note("initiative", "INI-6 minutiae"),
    note("project", "PRJ-2 Minutiae launch"),
    note("project", "PRJ-20 Docs"),
    note("issue", "ISS-1 Fix the minutiae bug"),
    note("note", "NOTE-1 유지보수"),
    note("project", "PRJ-3 유지보수"),
  ]);
  const titles = (query: string) => rankMentions(index.list(), query).map((object) => object.id);

  it("puts the id prefix first, then the title prefix, then contains", () => {
    expect(titles("minu")).toEqual(["INI-6", "PRJ-2", "ISS-1"]);
    expect(titles("prj-2")).toEqual(["PRJ-2", "PRJ-20"]);
  });

  it("matches without regard to case, and by id or title", () => {
    expect(titles("PRJ-20")).toEqual(["PRJ-20"]);
    expect(titles("DOCS")).toEqual(["PRJ-20"]);
    expect(titles("-6")).toEqual(["INI-6"]);
  });

  it("matches the id and the title typed together", () => {
    expect(titles("ini-6 mi")).toEqual(["INI-6"]);
  });

  it("tells same titles apart by id and lists everything for an empty query", () => {
    expect(titles("유지")).toEqual(["NOTE-1", "PRJ-3"]);
    expect(titles("")).toHaveLength(6);
  });

  it("returns nothing for a query that matches nothing, and caps the list", () => {
    expect(titles("zzz")).toEqual([]);
    const many = setup(
      Array.from({ length: MAX_MENTION_RESULTS + 5 }, (_, at) => note("note", `NOTE-${at + 1} n`)),
    );
    expect(rankMentions(many.index.list(), "")).toHaveLength(MAX_MENTION_RESULTS);
  });
});

describe("rankObjects and matchesQuery", () => {
  const { index } = setup(
    Array.from({ length: MAX_MENTION_RESULTS + 5 }, (_, at) => note("note", `NOTE-${at + 1} n`)),
  );

  it("ranks without a cap, so a screen can list every match", () => {
    expect(rankObjects(index.list(), "")).toHaveLength(MAX_MENTION_RESULTS + 5);
    expect(rankObjects(index.list(), "note-1")).toHaveLength(11);
  });

  it("tells whether one object matches, ignoring case and outer spaces", () => {
    const [first] = index.list();
    expect(matchesQuery(first, "")).toBe(true);
    expect(matchesQuery(first, " note-1 ")).toBe(true);
    expect(matchesQuery(first, "zzz")).toBe(false);
  });
});

describe("mentionLink", () => {
  it("writes the link with the title as its alias", () => {
    expect(mentionLink("INI-6 minutiae", "minutiae")).toBe("[[INI-6 minutiae|minutiae]]");
  });
});
