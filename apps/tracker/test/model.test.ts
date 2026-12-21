import { describe, expect, it } from "bun:test";

import { FRONTMATTER_KEY_PREFIX, SHARED_FRONTMATTER_KEYS } from "@minutiae/shared/frontmatterKeys";
import { SECRETS_FOLDER_NAME } from "@minutiae/shared/objectFolders";

import {
  ENTITY_TYPES,
  FRONTMATTER_KEYS,
  ISSUE_PRIORITIES,
  ISSUE_STATUSES,
  PROJECT_STATUSES,
  formatDateInputValue,
  getLabelColor,
  normalizeEntityRef,
  normalizeIssuePriority,
  normalizeIssueStatus,
  normalizeLabels,
  normalizeProjectStatus,
  parseDateInputValue,
  parseEntityFromFrontmatter,
  readEntityType,
} from "../src/model";
import { trackerFrontmatter } from "./memoryVault";

describe("date input helpers", () => {
  it("round-trips a local day and keeps the time of day of the previous value", () => {
    const previous = new Date(2026, 4, 6, 14, 30, 15).getTime();
    expect(formatDateInputValue(previous)).toBe("2026-05-06");
    expect(formatDateInputValue(null)).toBe("");

    expect(parseDateInputValue("2026-05-09", previous)).toBe(
      new Date(2026, 4, 9, 14, 30, 15).getTime(),
    );
    expect(parseDateInputValue("2026-05-09", null)).toBe(new Date(2026, 4, 9).getTime());
    expect(parseDateInputValue("", previous)).toBeNull();
  });
});

describe("domain constants", () => {
  it("defines the exact six issue statuses in workflow order", () => {
    expect(ISSUE_STATUSES).toEqual([
      "backlog",
      "todo",
      "paused",
      "progressing",
      "done",
      "canceled",
    ]);
  });

  it("defines five priority levels starting with none", () => {
    expect(ISSUE_PRIORITIES).toEqual(["none", "urgent", "high", "medium", "low"]);
  });

  it("defines the exact six project statuses in workflow order", () => {
    expect(PROJECT_STATUSES).toEqual([
      "planned",
      "paused",
      "progressing",
      "ongoing",
      "completed",
      "canceled",
    ]);
  });
});

describe("normalization helpers", () => {
  it("normalizes project statuses and maps legacy/always aliases", () => {
    expect(normalizeProjectStatus("progressing")).toBe("progressing");
    expect(normalizeProjectStatus("ongoing")).toBe("ongoing");
    expect(normalizeProjectStatus("always")).toBe("ongoing");
    expect(normalizeProjectStatus("active")).toBe("progressing");
    expect(normalizeProjectStatus("unknown")).toBe("planned");
  });
  it("normalizes issue statuses and falls back to backlog", () => {
    expect(normalizeIssueStatus("Progressing")).toBe("progressing");
    expect(normalizeIssueStatus("  paused ")).toBe("paused");
    expect(normalizeIssueStatus("unknown")).toBe("backlog");
    expect(normalizeIssueStatus(null)).toBe("backlog");
  });

  it("normalizes priorities and falls back to none", () => {
    expect(normalizeIssuePriority("URGENT")).toBe("urgent");
    expect(normalizeIssuePriority("low")).toBe("low");
    expect(normalizeIssuePriority("p0")).toBe("none");
  });

  it("normalizes and deduplicates labels from array or comma-separated string", () => {
    expect(normalizeLabels(["#Frontend", "ux", "frontend", "  "])).toEqual(["Frontend", "ux"]);
    expect(normalizeLabels("bug, #API, Bug")).toEqual(["bug", "API"]);
    expect(normalizeLabels(undefined)).toEqual([]);
  });

  it("unwraps wikilink references with aliases and headings", () => {
    expect(normalizeEntityRef("PRJ-1")).toBe("PRJ-1");
    expect(normalizeEntityRef("[[PRJ-1 Core Board]]")).toBe("PRJ-1 Core Board");
    expect(normalizeEntityRef("[[PRJ-1 Core Board|Board]]")).toBe("PRJ-1 Core Board");
    expect(normalizeEntityRef("[[PRJ-1#Overview]]")).toBe("PRJ-1");
    expect(normalizeEntityRef("   ")).toBeNull();
  });
});

describe("FRONTMATTER_KEYS", () => {
  it("names every field mnt_<field>, the type mnt_object, and takes the shared keys from shared", () => {
    expect(Object.values(FRONTMATTER_KEYS)).toEqual([
      "mnt_object",
      "mnt_description",
      "mnt_status",
      "mnt_priority",
      "mnt_labels",
      "mnt_area",
      "mnt_initiative",
      "mnt_project",
      "mnt_color",
      "mnt_order",
      "mnt_created",
      "mnt_started",
      "mnt_completed",
      "mnt_related",
    ]);
    for (const [field, key] of Object.entries<string>(FRONTMATTER_KEYS)) {
      expect(key).toBe(`${FRONTMATTER_KEY_PREFIX}${field}`);
    }
    for (const [field, key] of Object.entries<string>(SHARED_FRONTMATTER_KEYS)) {
      expect<string>(FRONTMATTER_KEYS[field as keyof typeof SHARED_FRONTMATTER_KEYS]).toBe(key);
    }
  });
});

describe("parseEntityFromFrontmatter", () => {
  it("parses initiative, project, and issue notes", () => {
    const initiative = parseEntityFromFrontmatter(
      {
        path: "minutiae/object/initiative/INI-1 Platform.md",
        basename: "INI-1 Platform",
        mtime: 10,
      },
      trackerFrontmatter({
        type: "initiative",
        status: "active",
        color: "TEAL",
      }),
    );
    expect(initiative).toMatchObject({
      type: "initiative",
      id: "INI-1",
      title: "Platform",
      status: "active",
      color: "teal",
    });

    const project = parseEntityFromFrontmatter(
      { path: "minutiae/object/project/PRJ-2 Kanban.md", basename: "PRJ-2 Kanban", mtime: 20 },
      trackerFrontmatter({
        type: "project",
        initiative: "[[INI-1]]",
        status: "paused",
      }),
    );
    expect(project).toMatchObject({
      type: "project",
      id: "PRJ-2",
      title: "Kanban",
      initiativeRef: "INI-1",
      status: "paused",
      color: null,
    });

    const issue = parseEntityFromFrontmatter(
      { path: "minutiae/object/issue/ISS-5 Drag drop.md", basename: "ISS-5 Drag drop", mtime: 30 },
      trackerFrontmatter({
        type: "issue",
        status: "progressing",
        priority: "high",
        labels: ["ui", "kanban"],
        project: "PRJ-2",
        order: "2500",
      }),
    );
    expect(issue).toMatchObject({
      type: "issue",
      id: "ISS-5",
      title: "Drag drop",
      status: "progressing",
      priority: "high",
      labels: ["ui", "kanban"],
      projectRef: "PRJ-2",
      order: 2500,
    });
  });

  it("takes the id and title only from the file name, ignoring legacy mnt_id and mnt_title", () => {
    const issue = parseEntityFromFrontmatter(
      { path: "minutiae/object/issue/ISS-7 Real title.md", basename: "ISS-7 Real title", mtime: 1 },
      { mnt_object: "issue", mnt_id: "ISS-99", mnt_title: "Stale title" },
    );
    expect(issue).toMatchObject({ id: "ISS-7", title: "Real title" });

    const unnumbered = parseEntityFromFrontmatter(
      { path: "minutiae/object/area/Health.md", basename: "Health", mtime: 1 },
      { mnt_object: "area" },
    );
    expect(unnumbered).toMatchObject({ id: "Health", title: "Health" });
  });

  it("reads description, color, created and related from their mnt_ keys", () => {
    const issue = parseEntityFromFrontmatter(
      { path: "minutiae/object/issue/ISS-1 Fix.md", basename: "ISS-1 Fix", mtime: 1, ctime: 5 },
      {
        mnt_object: "issue",
        mnt_created: "2026-03-01T09:00:00",
        mnt_related: ["[[Payment revamp]]", " [[Specs|S]] ", 3, "[[Payment revamp]]"],
      },
    );
    expect(issue).toMatchObject({
      createdAt: new Date(2026, 2, 1, 9).getTime(),
      related: ["[[Payment revamp]]", "[[Specs|S]]"],
    });

    const project = parseEntityFromFrontmatter(
      { path: "minutiae/object/project/PRJ-1 Core.md", basename: "PRJ-1 Core", mtime: 1 },
      {
        mnt_object: "project",
        mnt_description: "Goal",
        mnt_color: "Teal",
        mnt_related: "[[Only one]]",
      },
    );
    expect(project).toMatchObject({
      description: "Goal",
      color: "teal",
      related: ["[[Only one]]"],
    });

    const area = parseEntityFromFrontmatter(
      { path: "minutiae/object/area/AREA-1 Work.md", basename: "AREA-1 Work", mtime: 1 },
      { mnt_object: "area" },
    );
    expect(area).toMatchObject({ related: [] });
  });

  it("ignores non-tracker notes", () => {
    expect(
      parseEntityFromFrontmatter(
        { path: "minutiae/object/issue/Daily.md", basename: "Daily", mtime: 1 },
        trackerFrontmatter({ type: "daily" }),
      ),
    ).toBeNull();
    expect(
      parseEntityFromFrontmatter(
        { path: "minutiae/object/issue/Plain.md", basename: "Plain", mtime: 1 },
        undefined,
      ),
    ).toBeNull();
  });
});

describe("recognition by folder and mnt_object", () => {
  const fileAt = (path: string) => ({
    path,
    basename: path.slice(path.lastIndexOf("/") + 1, -3),
    mtime: 1,
  });

  it("reads a note as type T in minutiae/object/T/ when mnt_object is T", () => {
    for (const type of ENTITY_TYPES) {
      const path = `minutiae/object/${type}/X-1 Note.md`;
      expect(readEntityType(path, { mnt_object: type })).toBe(type);
      expect(parseEntityFromFrontmatter(fileAt(path), { mnt_object: type })?.type).toBe(type);
    }
    expect(readEntityType("minutiae/object/issue/ISS-1.md", { mnt_object: " Issue " })).toBe(
      "issue",
    );
  });

  it("reads notes at any depth, secrets included, like the others of that type", () => {
    const secretPath = `minutiae/object/issue/${SECRETS_FOLDER_NAME}/ISS-2 Token.md`;
    const nestedPath = "minutiae/object/project/archive/2025/PRJ-3 Old.md";
    expect(parseEntityFromFrontmatter(fileAt(secretPath), { mnt_object: "issue" })).toMatchObject({
      type: "issue",
      id: "ISS-2",
      filePath: secretPath,
    });
    expect(readEntityType(nestedPath, { mnt_object: "project" })).toBe("project");
  });

  it("ignores a note outside its type folder", () => {
    for (const path of [
      "Tracker/Issues/ISS-1 Fix.md",
      "minutiae/object/ISS-1 Fix.md",
      "minutiae/object/issues/ISS-1 Fix.md",
      "minutiae/issue/ISS-1 Fix.md",
      "Notes/minutiae/object/issue/ISS-1 Fix.md",
    ]) {
      expect(parseEntityFromFrontmatter(fileAt(path), { mnt_object: "issue" })).toBeNull();
    }
  });

  it("ignores a note whose mnt_object is another type or missing", () => {
    expect(readEntityType("minutiae/object/issue/ISS-1.md", { mnt_object: "project" })).toBeNull();
    expect(readEntityType("minutiae/object/area/AREA-1.md", { mnt_object: "issue" })).toBeNull();
    expect(readEntityType("minutiae/object/issue/ISS-1.md", { mnt_object: "goal" })).toBeNull();
    expect(readEntityType("minutiae/object/issue/ISS-1.md", {})).toBeNull();
  });
});

describe("label color helpers", () => {
  it("uses custom label color when present and deterministic palette color otherwise", () => {
    expect(getLabelColor("Bug", { bug: "#ff0000" })).toBe("#ff0000");
    expect(getLabelColor("Frontend")).toBe(getLabelColor("frontend"));
  });
});
