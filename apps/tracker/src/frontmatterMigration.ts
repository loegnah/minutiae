import {
  FRONTMATTER_KEY_PREFIX,
  FRONTMATTER_KEYS,
  type FrontmatterKey,
  normalizeEntityType,
} from "./model";

/** Before the rename, each tracker key was its namespaced key without the prefix. */
function toLegacyKey(key: FrontmatterKey): string {
  return key.slice(FRONTMATTER_KEY_PREFIX.length);
}

const KEY_BY_LEGACY_KEY: ReadonlyMap<string, FrontmatterKey> = new Map(
  Object.values(FRONTMATTER_KEYS).map((key) => [toLegacyKey(key), key]),
);
const LEGACY_TYPE_KEY = toLegacyKey(FRONTMATTER_KEYS.type);

export type FrontmatterMigrationPlan =
  | { kind: "migrate"; frontmatter: Record<string, unknown> }
  | { kind: "already-migrated" }
  | { kind: "not-tracker-note" };

/**
 * Renames legacy tracker keys where they stand; a legacy value wins over a stray namespaced copy,
 * because the legacy keys hold what the tracker showed before the rename.
 */
export function planFrontmatterMigration(
  frontmatter: Readonly<Record<string, unknown>>,
): FrontmatterMigrationPlan {
  if (FRONTMATTER_KEYS.type in frontmatter) return { kind: "already-migrated" };
  if (normalizeEntityType(frontmatter[LEGACY_TYPE_KEY]) === null) {
    return { kind: "not-tracker-note" };
  }

  const keys = Object.keys(frontmatter);
  const replacedKeys = new Set<string>(keys.flatMap((key) => KEY_BY_LEGACY_KEY.get(key) ?? []));
  const migrated: Record<string, unknown> = {};
  for (const key of keys) {
    if (replacedKeys.has(key)) continue;
    migrated[KEY_BY_LEGACY_KEY.get(key) ?? key] = frontmatter[key];
  }
  return { kind: "migrate", frontmatter: migrated };
}

/** processFrontMatter saves the object it hands to the updater, so the result must replace its contents. */
export function replaceFrontmatter(
  target: Record<string, unknown>,
  next: Readonly<Record<string, unknown>>,
): void {
  for (const key of Object.keys(target)) delete target[key];
  Object.assign(target, next);
}

export interface FrontmatterMigrationSummary {
  migrated: number;
  /** Notes that already had the namespaced type key. */
  skipped: number;
  failedPaths: string[];
}

function countNotes(count: number): string {
  return `${count} ${count === 1 ? "note" : "notes"}`;
}

export function describeFrontmatterMigration(summary: FrontmatterMigrationSummary): string {
  const parts = [
    `Migrated ${countNotes(summary.migrated)} to ${FRONTMATTER_KEY_PREFIX}* keys`,
    `skipped ${countNotes(summary.skipped)} already migrated`,
  ];
  if (summary.failedPaths.length > 0) {
    parts.push(
      `could not migrate ${countNotes(summary.failedPaths.length)}: ${summary.failedPaths.join(", ")}`,
    );
  }
  return `${parts.join("; ")}.`;
}
