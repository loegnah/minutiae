import { describe, expect, it } from "bun:test";

import {
  matchesTypeName,
  typeQueryOf,
  withTypeTrigger,
  withoutTypeQuery,
} from "@minutiae/shared/typeQuery";

import { SearchEngine, type SearchNote } from "../src/engine";
import { searchableBodyOf } from "../src/noteStore";
import { parsePicks, pickBoosts, pickFrequency, recordPick, renamePicks } from "../src/picks";

const DAY = 24 * 60 * 60 * 1000;
const NO_BOOSTS = new Map<string, number>();

function note(path: string, fields: Partial<SearchNote> = {}): SearchNote {
  return {
    path,
    id: null,
    title: path,
    type: "issue",
    parentPath: null,
    mtime: 0,
    body: "",
    ...fields,
  };
}

function paths(engine: SearchEngine, query: string, boosts = NO_BOOSTS): string[] {
  return engine.search(query, null, boosts, 50).hits.map((hit) => hit.note.path);
}

describe("SearchEngine", () => {
  const engine = new SearchEngine([
    note("team", { title: "LG", type: "team" }),
    note("otr", { title: "OTR", type: "initiative", parentPath: "team" }),
    note("trader", { title: "Trader", type: "initiative" }),
    note("otr-upkeep", { title: "유지보수", type: "project", parentPath: "otr" }),
    note("trader-upkeep", { title: "유지보수", type: "project", parentPath: "trader" }),
    note("proxy", { id: "ISS-2", title: "사내 프록시 설정", parentPath: "otr-upkeep" }),
    note("modal", {
      id: "ISS-25",
      title: "모달창 폰트",
      body: "# 배경\n글자가 Pretendard 보다 큼",
    }),
  ]);

  it("keeps a note in the results at every step of typing its Hangul title", () => {
    for (const typed of ["ㅍ", "프", "플", "프로", "프록", "프롟", "프록시"]) {
      expect(paths(engine, typed)).toContain("proxy");
    }
  });

  it("finds a title that macOS stored as split Hangul", () => {
    const split = new SearchEngine([note("a", { title: "프록시".normalize("NFD") })]);
    expect(paths(split, "프록시")).toEqual(["a"]);
  });

  it("tells notes with the same title apart by a parent's name", () => {
    expect(paths(engine, "유지보수 trader")).toEqual(["trader-upkeep"]);
    const { hits } = engine.search("프록시", null, NO_BOOSTS, 50);
    expect(hits[0].trail).toEqual(["OTR", "유지보수"]);
  });

  it("puts an exact id first and does not match ids by letters alone", () => {
    expect(paths(engine, "iss-2")[0]).toBe("proxy");
    expect(paths(engine, "ISS25")).toEqual(["modal"]);
    expect(paths(engine, "iss")).toEqual([]);
  });

  it("shows where the body matches, on that line only", () => {
    const { hits } = engine.search("pretendard", null, NO_BOOSTS, 50);
    expect(hits).toHaveLength(1);
    const { text, ranges } = hits[0].excerpt!;
    expect(text).toBe("글자가 Pretendard 보다 큼");
    expect(text.slice(ranges[0].start, ranges[0].end)).toBe("Pretendard");
  });

  it("marks overlapping words once", () => {
    const { hits } = engine.search("프록 프록시", null, NO_BOOSTS, 50);
    expect(hits[0].titleRanges).toEqual([{ start: 3, end: 6 }]);
  });

  it("forgives a typo only when nothing matches", () => {
    expect(paths(engine, "프럭시")).toEqual(["proxy"]);
    expect(paths(engine, "전혀없는말")).toEqual([]);
  });

  it("limits results to a type and reports the full count", () => {
    expect(engine.search("유지보수", "project", NO_BOOSTS, 1)).toMatchObject({ total: 2 });
    expect(engine.search("유지보수", "team", NO_BOOSTS, 50).hits).toEqual([]);
    expect(engine.search("   ", null, NO_BOOSTS, 50).hits).toEqual([]);
  });

  it("survives notes that name each other as parent", () => {
    const loop = new SearchEngine([
      note("a", { title: "가", parentPath: "b" }),
      note("b", { title: "나", parentPath: "a" }),
    ]);
    expect(paths(loop, "가")).toContain("a");
  });

  it("suggests picked, then recent, then edited notes, but not the open one", () => {
    const notes = [
      note("open"),
      note("old"),
      note("edited", { mtime: 9 }),
      note("recent"),
      note("picked"),
    ];
    const suggested = new SearchEngine(notes).suggest(
      null,
      { recent: ["open", "recent"], frequency: new Map([["picked", 3]]), exclude: "open" },
      10,
    );
    expect(suggested.map((hit) => hit.note.path)).toEqual(["picked", "recent", "edited", "old"]);
  });
});

describe("picks", () => {
  const engine = new SearchEngine([
    note("title", { title: "배포 절차" }),
    note("body", { title: "메모", body: "배포 전에 확인" }),
    note("exact", { title: "배포" }),
  ]);
  const pickTimes = (count: number, now: number) => {
    let picks = parsePicks(null);
    for (let i = 0; i < count; i += 1) picks = recordPick(picks, "body", "배포", now);
    return picks;
  };

  it("lifts a note that is picked for this query, but never over an exact title", () => {
    expect(paths(engine, "배포")).toEqual(["exact", "title", "body"]);
    const boosts = pickBoosts(pickTimes(3, 0), "배포", 0);
    expect(paths(engine, "배포", boosts)).toEqual(["exact", "body", "title"]);
  });

  it("barely lifts it for other queries and forgets over time", () => {
    const picks = pickTimes(3, 0);
    const same = pickBoosts(picks, "배포", 0).get("body")!;
    expect(pickBoosts(picks, "회의", 0).get("body")!).toBeLessThan(same / 5);
    expect(pickBoosts(picks, "배포", 60 * DAY).get("body")!).toBeLessThan(same / 2);
    expect(recordPick(picks, "title", "x", 365 * DAY).map((pick) => pick.path)).toEqual(["title"]);
  });

  it("follows a renamed note and drops broken stored data", () => {
    const renamed = renamePicks(pickTimes(1, 0), "body", "new");
    expect([...pickFrequency(renamed, 0).keys()]).toEqual(["new"]);
    expect(parsePicks([...renamed, { path: "x" }, null, "y"])).toEqual(renamed);
    expect(parsePicks({})).toEqual([]);
  });
});

describe("type filter", () => {
  it("reads a # word only at the end and at a word start", () => {
    expect(typeQueryOf("#")).toBe("");
    expect(typeQueryOf("모달 #is")).toBe("is");
    expect(typeQueryOf("C#")).toBeNull();
    expect(typeQueryOf("#is 모달")).toBeNull();
  });

  it("adds the trigger and takes it out again", () => {
    expect(withTypeTrigger("")).toBe("#");
    expect(withTypeTrigger("모달")).toBe("모달 #");
    expect(withoutTypeQuery("모달 #is")).toBe("모달 ");
    expect(withoutTypeQuery("#is")).toBe("");
  });

  it("knows types by English and unfinished Korean names", () => {
    expect(matchesTypeName("issue", "IS")).toBe(true);
    expect(matchesTypeName("project", "플")).toBe(true);
    expect(matchesTypeName("key", "ke")).toBe(true);
    expect(matchesTypeName("key", "키")).toBe(true);
    expect(matchesTypeName("project", "이슈")).toBe(false);
  });

  it("excludes Key bodies from searchable text while keeping description searchable", () => {
    expect(searchableBodyOf("key", "Claude auth", "password: super-secret")).toBe("Claude auth\n");
    expect(searchableBodyOf("key", undefined, "sk-ant-secret")).toBe("");
    expect(searchableBodyOf("note", "Desc", "body text")).toBe("Desc\nbody text");
  });
});
