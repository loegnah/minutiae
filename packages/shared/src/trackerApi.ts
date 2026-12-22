import type { TrackerObjectType } from "./objectTypes";

export const TRACKER_PLUGIN_ID = "minutiae-tracker";

export const TRACKER_ENTITY_TYPES = [
  "area",
  "initiative",
  "project",
  "issue",
] as const satisfies readonly TrackerObjectType[];
export type TrackerEntityType = (typeof TRACKER_ENTITY_TYPES)[number];

export interface TrackerEntityRef {
  id: string;
  title: string;
}

/**
 * One entity as plain JSON. `type`, `id`, `title` and `filePath` are on every type; the rest
 * follows `TrackerApi.entitySchemas` (links come back as `TrackerEntityRef` or null).
 * Issues also carry `createdAt`, `startedAt` and `completedAt` as ISO 8601 UTC or null.
 */
export interface TrackerEntitySummary {
  type: TrackerEntityType;
  id: string;
  title: string;
  filePath: string;
  [field: string]: unknown;
}

export interface TrackerEntityDetail extends TrackerEntitySummary {
  /** Markdown after the frontmatter; empty when the note has no text. */
  body: string;
}

export interface TrackerFieldSpec {
  kind: "text" | "text[]" | "choice" | "color" | "link";
  description: string;
  /** `choice`: the allowed values. */
  values?: readonly string[];
  /** `link`: the type of the entity the id must belong to. Null unlinks. */
  target?: TrackerEntityType;
}

export interface TrackerListFilter {
  /** One status or "all". Default: progressing for issues, all for the other types. */
  status?: string;
}

/**
 * What `minutiae-tracker` exposes as `plugin.api` for other plugins; values are plain JSON.
 * Writes validate every field first and throw one error naming every problem, so nothing is
 * changed by a bad call. Notes in a `secrets/` folder are treated as if they did not exist.
 */
export interface TrackerApi {
  readonly version: 2;
  /** The fields `createEntity` and `updateEntity` accept, per type. */
  readonly entitySchemas: Readonly<
    Record<TrackerEntityType, Readonly<Record<string, TrackerFieldSpec>>>
  >;
  /** Throws on a status the type does not have. */
  listEntities(type: TrackerEntityType, filter?: TrackerListFilter): TrackerEntitySummary[];
  getEntity(type: TrackerEntityType, id: string): Promise<TrackerEntityDetail | null>;
  /** `title` is required; other omitted fields take their defaults. */
  createEntity(
    type: TrackerEntityType,
    fields: Record<string, unknown>,
  ): Promise<TrackerEntityDetail>;
  /** Omitted fields stay as they are; resolves null for an unknown id. */
  updateEntity(
    type: TrackerEntityType,
    id: string,
    fields: Record<string, unknown>,
  ): Promise<TrackerEntityDetail | null>;
  /** Moves the note to the vault's trash; resolves false for an unknown id. */
  deleteEntity(type: TrackerEntityType, id: string): Promise<boolean>;
}
