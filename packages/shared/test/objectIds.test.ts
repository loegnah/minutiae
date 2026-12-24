import { describe, expect, it } from "bun:test";

import {
  SHARED_OBJECT_ID_PREFIXES,
  buildObjectFileName,
  nextObjectId,
  normalizePrefix,
  parseObjectFileName,
  sanitizeFileName,
} from "../src/objectIds";

describe("parseObjectFileName", () => {
  it("splits a leading id from the title and upper-cases the id", () => {
    expect(parseObjectFileName("ISS-12 Fix the board")).toEqual({
      id: "ISS-12",
      title: "Fix the board",
    });
    expect(parseObjectFileName("prj-3_Core")).toEqual({ id: "PRJ-3", title: "Core" });
    expect(parseObjectFileName(" TEAM-1  Work ")).toEqual({ id: "TEAM-1", title: "Work" });
  });

  it("uses the whole name as the title when there is no id or no title", () => {
    expect(parseObjectFileName("Health")).toEqual({ id: null, title: "Health" });
    expect(parseObjectFileName("ISS-4")).toEqual({ id: "ISS-4", title: "ISS-4" });
    expect(parseObjectFileName("2026-12 Plan")).toEqual({ id: null, title: "2026-12 Plan" });
  });
});

describe("nextObjectId", () => {
  it("takes the highest number of the prefix across file names, plus one", () => {
    expect(
      nextObjectId("iss", [
        "ISS-1 First",
        "ISS-9 Ninth",
        "iss-2",
        "PRJ-99 Other",
        "Notes",
        "ISSX-50 Near",
      ]),
    ).toBe("ISS-10");
    expect(nextObjectId("PRJ", [])).toBe("PRJ-1");
    expect(nextObjectId("TAB", ["TAB-1", "TAB-3"])).toBe("TAB-4");
  });

  it("rejects a prefix with no usable characters", () => {
    expect(() => nextObjectId("--", [])).toThrow('"--" is not a valid id prefix.');
  });
});

describe("file name helpers", () => {
  it("normalizes a prefix to upper-case letters and digits", () => {
    expect(normalizePrefix(" bug-x ", "ISS")).toBe("BUGX");
    expect(normalizePrefix("--", "ISS")).toBe("ISS");
  });

  it("builds <ID> <title>.md with unsafe characters as spaces", () => {
    expect(sanitizeFileName('Fix: /bad* "name"?...')).toBe("Fix bad name");
    expect(buildObjectFileName("ISS-4", "Add Kanban: Drag/Drop")).toBe(
      "ISS-4 Add Kanban Drag Drop.md",
    );
    expect(buildObjectFileName(null, "Health")).toBe("Health.md");
    expect(buildObjectFileName("ISS-5", "  ")).toBe("ISS-5.md");
  });

  it("round-trips a built name through the parser", () => {
    const fileName = buildObjectFileName("PRJ-12", "Tracker UX/UI 개선");
    expect(parseObjectFileName(fileName.slice(0, -3))).toEqual({
      id: "PRJ-12",
      title: "Tracker UX UI 개선",
    });
  });

  it("keeps the shared default prefixes", () => {
    expect(SHARED_OBJECT_ID_PREFIXES).toEqual({
      team: "TEAM",
      initiative: "INI",
      project: "PRJ",
      issue: "ISS",
    });
  });
});
