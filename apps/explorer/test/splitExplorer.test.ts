import { describe, expect, it } from "bun:test";

import {
  filterFilesForFolder,
  getRelativeSubfolder,
  normalizeFolderPath,
  readObjectNote,
  resolveFollowedFolder,
  resolveRecentFiles,
} from "../src/splitExplorer";

const sampleFiles = [
  { path: "root-b.md", name: "root-b.md" },
  { path: "root-a.md", name: "root-a.md" },
  { path: "Projects/zeta.md", name: "zeta.md" },
  { path: "Projects/alpha.md", name: "alpha.md" },
  { path: "Projects/Web/index.md", name: "index.md" },
  { path: "Projects/App/main.md", name: "main.md" },
  { path: "Projects-Extra/other.md", name: "other.md" },
  { path: "Archive/2025/note.md", name: "note.md" },
];

describe("normalizeFolderPath", () => {
  it("normalizes root and blank paths to null", () => {
    expect(normalizeFolderPath(null)).toBeNull();
    expect(normalizeFolderPath("")).toBeNull();
    expect(normalizeFolderPath("/")).toBeNull();
    expect(normalizeFolderPath(" /// ")).toBeNull();
  });

  it("strips leading and trailing slashes from folder paths", () => {
    expect(normalizeFolderPath("/Projects/App/")).toBe("Projects/App");
  });
});

describe("filterFilesForFolder", () => {
  it("returns only root-level files when no folder is selected", () => {
    expect(filterFilesForFolder(sampleFiles, null).map((f) => f.path)).toEqual([
      "root-a.md",
      "root-b.md",
    ]);
    expect(filterFilesForFolder(sampleFiles, "/").map((f) => f.path)).toEqual([
      "root-a.md",
      "root-b.md",
    ]);
  });

  it("returns direct files first, then subfolder files for a selected folder without matching sibling prefixes", () => {
    expect(filterFilesForFolder(sampleFiles, "Projects").map((f) => f.path)).toEqual([
      "Projects/alpha.md",
      "Projects/zeta.md",
      "Projects/App/main.md",
      "Projects/Web/index.md",
    ]);
  });

  it("scopes to a selected subfolder", () => {
    expect(filterFilesForFolder(sampleFiles, "Projects/App").map((f) => f.path)).toEqual([
      "Projects/App/main.md",
    ]);
  });

  it("sorts root files by newest modification time first", () => {
    const files = [
      { path: "old.md", name: "old.md", stat: { mtime: 100 } },
      { path: "newest.md", name: "newest.md", stat: { mtime: 300 } },
      { path: "middle.md", name: "middle.md", stat: { mtime: 200 } },
    ];

    expect(filterFilesForFolder(files, null).map((f) => f.path)).toEqual([
      "newest.md",
      "middle.md",
      "old.md",
    ]);
  });

  it("sorts selected folder files by newest modification time, breaking ties like before", () => {
    const files = [
      { path: "Projects/b.md", name: "b.md", stat: { mtime: 100 } },
      { path: "Projects/sub/a.md", name: "a.md", stat: { mtime: 200 } },
      { path: "Projects/a.md", name: "a.md", stat: { mtime: 100 } },
      { path: "Projects/sub/c.md", name: "c.md", stat: { mtime: 100 } },
    ];

    expect(filterFilesForFolder(files, "Projects").map((f) => f.path)).toEqual([
      "Projects/sub/a.md",
      "Projects/a.md",
      "Projects/b.md",
      "Projects/sub/c.md",
    ]);
  });
});

describe("getRelativeSubfolder", () => {
  it("returns null for root or direct children and relative subfolder path for nested files", () => {
    expect(getRelativeSubfolder("root-a.md", null)).toBeNull();
    expect(getRelativeSubfolder("Projects/alpha.md", "Projects")).toBeNull();
    expect(getRelativeSubfolder("Projects/App/main.md", "Projects")).toBe("App");
    expect(getRelativeSubfolder("Archive/2025/Q1/note.md", "Archive")).toBe("2025/Q1");
  });
});

describe("readObjectNote", () => {
  const decision = {
    path: "minutiae/object/decision/DEC-7 결제 방식.md",
    basename: "DEC-7 결제 방식",
  };

  it("names an object note by its title and type, without the id", () => {
    expect(readObjectNote(decision, { mnt_object: "decision" })).toEqual({
      type: "decision",
      title: "결제 방식",
    });
    expect(
      readObjectNote(
        { path: "minutiae/object/team/secrets/TEAM-1 Infra.md", basename: "TEAM-1 Infra" },
        { mnt_object: "team" },
      ),
    ).toEqual({ type: "team", title: "Infra" });
  });

  it("keeps the whole name when the file name is only an id", () => {
    expect(
      readObjectNote(
        { path: "minutiae/object/issue/ISS-3.md", basename: "ISS-3" },
        { mnt_object: "issue" },
      )?.title,
    ).toBe("ISS-3");
  });

  it("ignores notes whose folder and mnt_object do not name the same type", () => {
    expect(readObjectNote(decision, null)).toBeNull();
    expect(readObjectNote(decision, { mnt_object: "issue" })).toBeNull();
    expect(
      readObjectNote(
        { path: "Projects/DEC-7 결제 방식.md", basename: "DEC-7 결제 방식" },
        { mnt_object: "decision" },
      ),
    ).toBeNull();
  });
});

describe("resolveFollowedFolder", () => {
  it("keeps the selected folder while the active file is listed under it", () => {
    expect(resolveFollowedFolder("Projects/App/main.md", "Projects")).toBe("Projects");
    expect(resolveFollowedFolder("root-a.md", null)).toBeNull();
  });

  it("switches to the parent folder when the active file is outside the selected folder", () => {
    expect(resolveFollowedFolder("Projects/App/main.md", null)).toBe("Projects/App");
    expect(resolveFollowedFolder("Projects-Extra/other.md", "Projects")).toBe("Projects-Extra");
    expect(resolveFollowedFolder("root-a.md", "Projects")).toBeNull();
  });
});

describe("resolveRecentFiles", () => {
  it("places active file first, deduplicates, and ignores missing files", () => {
    expect(
      resolveRecentFiles(
        sampleFiles,
        ["deleted.md", "Projects/zeta.md", "root-a.md", "Projects/zeta.md"],
        "root-a.md",
      ).map((f) => f.path),
    ).toEqual(["root-a.md", "Projects/zeta.md"]);
  });
});
