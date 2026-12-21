import { describe, expect, it } from "bun:test";

import {
  describeFrontmatterMigration,
  planFrontmatterMigration,
  replaceFrontmatter,
} from "../src/frontmatterMigration";
import { FRONTMATTER_KEYS } from "../src/model";
import { TrackerStore } from "../src/store";
import { MemoryVaultAdapter, trackerFrontmatter } from "./memoryVault";

const legacyIssue = {
  aliases: ["Board work"],
  type: "issue",
  id: "ISS-7",
  title: "Board",
  status: "progressing",
  priority: "high",
  labels: ["ui"],
  project: "[[PRJ-1]]",
  order: 2000,
  created: "2026-03-01T09:00:00",
  started: "2026-03-02T09:00:00",
  customOwner: "loegnah",
};

describe("planFrontmatterMigration", () => {
  it("moves every legacy tracker key to its namespaced key in place and keeps other keys", () => {
    const plan = planFrontmatterMigration(legacyIssue);

    expect(plan.kind).toBe("migrate");
    if (plan.kind !== "migrate") return;
    expect(Object.entries(plan.frontmatter)).toEqual([
      ["aliases", ["Board work"]],
      ["mnt_tracker_type", "issue"],
      ["mnt_tracker_id", "ISS-7"],
      ["mnt_tracker_title", "Board"],
      ["mnt_tracker_status", "progressing"],
      ["mnt_tracker_priority", "high"],
      ["mnt_tracker_labels", ["ui"]],
      ["mnt_tracker_project", "[[PRJ-1]]"],
      ["mnt_tracker_order", 2000],
      ["mnt_tracker_created", "2026-03-01T09:00:00"],
      ["mnt_tracker_started", "2026-03-02T09:00:00"],
      ["customOwner", "loegnah"],
    ]);
  });

  it("moves area, initiative, color, description and completed keys", () => {
    const plan = planFrontmatterMigration({
      type: "Initiative",
      area: "AREA-1",
      color: "teal",
      description: "Goal",
      completed: "2026-04-01T00:00:00",
    });

    expect(plan).toEqual({
      kind: "migrate",
      frontmatter: {
        [FRONTMATTER_KEYS.type]: "Initiative",
        [FRONTMATTER_KEYS.area]: "AREA-1",
        [FRONTMATTER_KEYS.color]: "teal",
        [FRONTMATTER_KEYS.description]: "Goal",
        [FRONTMATTER_KEYS.completed]: "2026-04-01T00:00:00",
      },
    });
    expect(planFrontmatterMigration({ type: "project", initiative: "INI-1" })).toEqual({
      kind: "migrate",
      frontmatter: { [FRONTMATTER_KEYS.type]: "project", [FRONTMATTER_KEYS.initiative]: "INI-1" },
    });
  });

  it("skips notes that already have mnt_tracker_type, even with legacy keys left over", () => {
    expect(planFrontmatterMigration(trackerFrontmatter({ type: "issue", id: "ISS-1" }))).toEqual({
      kind: "already-migrated",
    });
    expect(planFrontmatterMigration({ ...legacyIssue, [FRONTMATTER_KEYS.type]: "issue" })).toEqual({
      kind: "already-migrated",
    });
  });

  it("ignores notes whose type is not a tracker type", () => {
    expect(planFrontmatterMigration({ type: "daily", status: "todo" })).toEqual({
      kind: "not-tracker-note",
    });
    expect(planFrontmatterMigration({ status: "todo", title: "No type" })).toEqual({
      kind: "not-tracker-note",
    });
    expect(planFrontmatterMigration({})).toEqual({ kind: "not-tracker-note" });
  });

  it("lets a legacy value replace a stray namespaced copy", () => {
    const plan = planFrontmatterMigration({
      [FRONTMATTER_KEYS.status]: "stale",
      type: "issue",
      status: "done",
    });

    expect(plan).toEqual({
      kind: "migrate",
      frontmatter: { [FRONTMATTER_KEYS.type]: "issue", [FRONTMATTER_KEYS.status]: "done" },
    });
  });

  it("is idempotent: a second pass over its own output changes nothing", () => {
    const first = planFrontmatterMigration(legacyIssue);
    if (first.kind !== "migrate") throw new Error("expected a migration");

    expect(planFrontmatterMigration(first.frontmatter)).toEqual({ kind: "already-migrated" });
  });

  it("does not modify its input", () => {
    const input = { ...legacyIssue };
    planFrontmatterMigration(input);
    expect(input).toEqual(legacyIssue);
  });
});

describe("replaceFrontmatter", () => {
  it("replaces the contents of the given object and keeps the new key order", () => {
    const target: Record<string, unknown> = { type: "issue", tags: ["a"] };
    replaceFrontmatter(target, { tags: ["a"], [FRONTMATTER_KEYS.type]: "issue" });

    expect(Object.entries(target)).toEqual([
      ["tags", ["a"]],
      [FRONTMATTER_KEYS.type, "issue"],
    ]);
  });
});

describe("TrackerStore.migrateLegacyFrontmatterKeys", () => {
  function seedLegacyVault(): MemoryVaultAdapter {
    const vault = new MemoryVaultAdapter();
    vault.seedFile("Tracker/Areas/AREA-1 Work.md", { type: "area", id: "AREA-1", title: "Work" });
    vault.seedFile("Tracker/Initiatives/INI-1 Q4.md", {
      type: "initiative",
      id: "INI-1",
      title: "Q4",
      area: "AREA-1",
    });
    vault.seedFile("Tracker/Projects/PRJ-1 Core.md", {
      type: "project",
      id: "PRJ-1",
      title: "Core",
      initiative: "INI-1",
    });
    vault.seedFile("Tracker/Issues/ISS-7 Board.md", legacyIssue);
    vault.seedFile(
      "Tracker/Issues/ISS-8 New.md",
      trackerFrontmatter({ type: "issue", id: "ISS-8", title: "New" }),
    );
    vault.seedFile("Tracker/Notes/Daily.md", { type: "daily", status: "todo" });
    vault.seedFile("Notes/Outside.md", { type: "issue", id: "EXT-1", title: "Outside root" });
    return vault;
  }

  it("migrates legacy notes in the root folder and counts already migrated notes", async () => {
    const vault = seedLegacyVault();
    const store = new TrackerStore(vault, { rootFolder: "Tracker", issuePrefix: "ISS" });
    store.refresh();
    expect(store.getSnapshot().issues.map((issue) => issue.id)).toEqual(["ISS-8"]);

    const summary = await store.migrateLegacyFrontmatterKeys();

    expect(summary).toEqual({ migrated: 4, skipped: 1, failedPaths: [] });
    const fmOf = (path: string) => vault.files.get(path)!.frontmatter;
    expect(fmOf("Tracker/Issues/ISS-7 Board.md")).toEqual(trackerFrontmatter({ ...legacyIssue }));
    expect(fmOf("Tracker/Initiatives/INI-1 Q4.md")).toEqual(
      trackerFrontmatter({ type: "initiative", id: "INI-1", title: "Q4", area: "AREA-1" }),
    );
    expect(fmOf("Tracker/Notes/Daily.md")).toEqual({ type: "daily", status: "todo" });
    expect(fmOf("Notes/Outside.md")).toEqual({
      type: "issue",
      id: "EXT-1",
      title: "Outside root",
    });

    const snapshot = store.getSnapshot();
    expect(snapshot.areas.map((area) => area.id)).toEqual(["AREA-1"]);
    expect(snapshot.initiatives[0]).toMatchObject({ id: "INI-1", areaRef: "AREA-1" });
    expect(snapshot.projects[0]).toMatchObject({ id: "PRJ-1", initiativeRef: "INI-1" });
    expect(snapshot.issues.find((issue) => issue.id === "ISS-7")).toMatchObject({
      status: "progressing",
      priority: "high",
      labels: ["ui"],
      projectRef: "PRJ-1",
      order: 2000,
    });
  });

  it("is idempotent: a second run migrates nothing and touches no file", async () => {
    const vault = seedLegacyVault();
    const store = new TrackerStore(vault, { rootFolder: "Tracker", issuePrefix: "ISS" });
    store.refresh();
    await store.migrateLegacyFrontmatterKeys();
    const mtimes = new Map(Array.from(vault.files.values(), (entry) => [entry.path, entry.mtime]));
    const frontmatterBefore = structuredClone(
      Object.fromEntries(
        Array.from(vault.files.values(), (entry) => [entry.path, entry.frontmatter]),
      ),
    );

    const summary = await store.migrateLegacyFrontmatterKeys();

    expect(summary).toEqual({ migrated: 0, skipped: 5, failedPaths: [] });
    for (const entry of vault.files.values()) {
      expect(entry.mtime).toBe(mtimes.get(entry.path)!);
      expect(entry.frontmatter).toEqual(frontmatterBefore[entry.path]);
    }
  });

  it("reports notes it could not update and keeps going", async () => {
    const vault = seedLegacyVault();
    const failingPath = "Tracker/Projects/PRJ-1 Core.md";
    const updateFrontmatter = vault.updateFrontmatter.bind(vault);
    vault.updateFrontmatter = async (path, updater) => {
      if (path === failingPath) throw new Error("locked");
      await updateFrontmatter(path, updater);
    };
    const store = new TrackerStore(vault, { rootFolder: "Tracker", issuePrefix: "ISS" });

    const summary = await store.migrateLegacyFrontmatterKeys();

    expect(summary).toEqual({ migrated: 3, skipped: 1, failedPaths: [failingPath] });
    expect(vault.files.get(failingPath)!.frontmatter).toHaveProperty("type", "project");
  });
});

describe("describeFrontmatterMigration", () => {
  it("names the migrated and skipped counts and any failed paths", () => {
    expect(describeFrontmatterMigration({ migrated: 3, skipped: 1, failedPaths: [] })).toBe(
      "Migrated 3 notes to mnt_tracker_* keys; skipped 1 note already migrated.",
    );
    expect(
      describeFrontmatterMigration({ migrated: 1, skipped: 0, failedPaths: ["A.md", "B.md"] }),
    ).toBe(
      "Migrated 1 note to mnt_tracker_* keys; skipped 0 notes already migrated; could not migrate 2 notes: A.md, B.md.",
    );
  });
});
