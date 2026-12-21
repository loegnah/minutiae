import { describe, expect, it } from "bun:test";

import {
  ENTITY_COLOR_PRESETS,
  FRONTMATTER_KEY_PREFIX,
  FRONTMATTER_KEYS,
  ISSUE_PRIORITIES,
  ISSUE_STATUSES,
  PROJECT_STATUSES,
  buildEntityFileName,
  formatDateInputValue,
  getEntityColorPreset,
  getLabelColor,
  nextEntityId,
  normalizeEntityColor,
  normalizeEntityRef,
  normalizeIssuePriority,
  normalizeIssueStatus,
  normalizeLabels,
  normalizeProjectStatus,
  parseDateInputValue,
  parseEntityFromFrontmatter,
  resolveEntityColorHex,
  sanitizeFileName,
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
  it("stores every tracker field under mnt_tracker_<field>", () => {
    expect(Object.values(FRONTMATTER_KEYS)).toEqual([
      "mnt_tracker_type",
      "mnt_tracker_id",
      "mnt_tracker_title",
      "mnt_tracker_description",
      "mnt_tracker_status",
      "mnt_tracker_priority",
      "mnt_tracker_labels",
      "mnt_tracker_area",
      "mnt_tracker_initiative",
      "mnt_tracker_project",
      "mnt_tracker_color",
      "mnt_tracker_order",
      "mnt_tracker_created",
      "mnt_tracker_started",
      "mnt_tracker_completed",
    ]);
    for (const [field, key] of Object.entries<string>(FRONTMATTER_KEYS)) {
      expect(key).toBe(`${FRONTMATTER_KEY_PREFIX}${field}`);
    }
  });
});

describe("parseEntityFromFrontmatter", () => {
  it("parses initiative, project, and issue notes", () => {
    const initiative = parseEntityFromFrontmatter(
      { path: "Tracker/Initiatives/INI-1 Platform.md", basename: "INI-1 Platform", mtime: 10 },
      trackerFrontmatter({
        type: "initiative",
        id: "INI-1",
        title: "Platform Q1",
        status: "active",
        color: "TEAL",
      }),
    );
    expect(initiative).toMatchObject({
      type: "initiative",
      id: "INI-1",
      title: "Platform Q1",
      status: "active",
      color: "teal",
    });

    const project = parseEntityFromFrontmatter(
      { path: "Tracker/Projects/PRJ-2 Kanban.md", basename: "PRJ-2 Kanban", mtime: 20 },
      trackerFrontmatter({
        type: "project",
        id: "PRJ-2",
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
      { path: "Tracker/Issues/ISS-5 Drag drop.md", basename: "ISS-5 Drag drop", mtime: 30 },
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

  it("does not read the legacy keys without the prefix", () => {
    expect(
      parseEntityFromFrontmatter(
        { path: "Tracker/Issues/ISS-1 Old.md", basename: "ISS-1 Old", mtime: 1 },
        { type: "issue", id: "ISS-1", title: "Old", status: "todo" },
      ),
    ).toBeNull();
  });

  it("ignores non-tracker notes", () => {
    expect(
      parseEntityFromFrontmatter(
        { path: "Notes/Daily.md", basename: "Daily", mtime: 1 },
        trackerFrontmatter({ type: "daily" }),
      ),
    ).toBeNull();
    expect(
      parseEntityFromFrontmatter(
        { path: "Notes/Plain.md", basename: "Plain", mtime: 1 },
        undefined,
      ),
    ).toBeNull();
  });
});

describe("ID, filename, and label color helpers", () => {
  it("generates the next sequential ID for a prefix", () => {
    expect(nextEntityId("iss", ["ISS-1", "ISS-9", "ISS-2", "PRJ-99"])).toBe("ISS-10");
    expect(nextEntityId("prj", [])).toBe("PRJ-1");
  });

  it("sanitizes unsafe filename characters", () => {
    expect(sanitizeFileName('Fix: /bad* "name"?...')).toBe("Fix bad name");
    expect(buildEntityFileName("ISS-4", "Add Kanban: Drag/Drop")).toBe(
      "ISS-4 Add Kanban Drag Drop.md",
    );
  });

  it("uses custom label color when present and deterministic palette color otherwise", () => {
    expect(getLabelColor("Bug", { bug: "#ff0000" })).toBe("#ff0000");
    expect(getLabelColor("Frontend")).toBe(getLabelColor("frontend"));
  });

  it("provides 24 unique color presets and validates preset IDs and safe hex colors", () => {
    expect(ENTITY_COLOR_PRESETS).toHaveLength(24);
    expect(new Set(ENTITY_COLOR_PRESETS.map((preset) => preset.id)).size).toBe(24);
    for (const preset of ENTITY_COLOR_PRESETS) {
      expect(preset.hex).toMatch(/^#[0-9a-f]{6}$/);
      expect(getEntityColorPreset(preset.id)).toEqual(preset);
    }

    expect(normalizeEntityColor("  Indigo ")).toBe("indigo");
    expect(normalizeEntityColor("#3B82F6")).toBe("#3b82f6");
    expect(normalizeEntityColor("#abc")).toBe("#abc");
    expect(normalizeEntityColor("red; background:url(x)")).toBeNull();
    expect(normalizeEntityColor("unknown")).toBeNull();
    expect(normalizeEntityColor("")).toBeNull();

    expect(resolveEntityColorHex("indigo")).toBe("#4f46e5");
    expect(resolveEntityColorHex("#3B82F6")).toBe("#3b82f6");
    expect(resolveEntityColorHex("unknown")).toBeNull();
  });

  it("orders color presets by spectrum with earth and neutral tones grouped at the end", () => {
    const ids = ENTITY_COLOR_PRESETS.map((preset) => preset.id);
    expect(ids.slice(0, 8)).toEqual([
      "crimson",
      "coral",
      "vermilion",
      "orange",
      "amber",
      "gold",
      "lime",
      "moss",
    ]);
    expect(ids.slice(11, 15)).toEqual(["turquoise", "sky", "cerulean", "blue"]);
    expect(ids.slice(18, 21)).toEqual(["berry", "magenta", "rose"]);
    expect(ids.slice(-3)).toEqual(["sienna", "bronze", "slate"]);
  });
});
