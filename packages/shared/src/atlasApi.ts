import type { EntityFieldSpec } from "./entityApi";
import {
  ATLAS_OBJECT_TYPES,
  type AtlasObjectType,
  MINUTIAE_OBJECT_TYPES,
  isTrackerObjectType,
} from "./objectTypes";

export const ATLAS_PLUGIN_ID = "minutiae-atlas";
export const ATLAS_VIEW_TYPE = "minutiae-atlas-home";

/** What other plugins may call on the Atlas plugin itself. */
export interface AtlasPlugin {
  readonly api: AtlasApi | null;
  /** From Atlas an object opens in its tabs; from any other note it opens as Obsidian opens links. */
  openObject(path: string, newLeaf: boolean): void;
}

/** Types Atlas alone owns and exposes over the API; private types like `key` stay out. */
export type AtlasEntityType = {
  [K in AtlasObjectType]: (typeof MINUTIAE_OBJECT_TYPES)[K]["tracker"] extends false
    ? (typeof MINUTIAE_OBJECT_TYPES)[K]["api"] extends true
      ? K
      : never
    : never;
}[AtlasObjectType];

export const ATLAS_ENTITY_TYPES: readonly AtlasEntityType[] = ATLAS_OBJECT_TYPES.filter(
  (type): type is AtlasEntityType => !isTrackerObjectType(type) && MINUTIAE_OBJECT_TYPES[type].api,
);

/** `type` is null when the link leads to no Atlas object; `id` is null when the name has none. */
export interface AtlasEntityRef {
  type: AtlasObjectType | null;
  id: string | null;
  title: string;
  /** Only when `type` is null: the link as written. Send it back in an update to keep it. */
  link?: string;
}

/** An object that links here; `field` is the field that holds the link, null for the note body. */
export interface AtlasIncomingRef extends AtlasEntityRef {
  field: string | null;
}

/** One object as plain JSON; the rest of the fields follow `AtlasApi.entitySchemas`. */
export interface AtlasEntitySummary {
  type: AtlasEntityType;
  /** Null when the file name does not start with an id; such a note cannot be fetched by id. */
  id: string | null;
  title: string;
  filePath: string;
  /** ISO 8601 UTC, or null. */
  createdAt: string | null;
  [field: string]: unknown;
}

export interface AtlasEntityDetail extends AtlasEntitySummary {
  /** Markdown after the frontmatter; empty when the note has no text. */
  body: string;
  linkedFrom: AtlasIncomingRef[];
}

/**
 * What `minutiae-atlas` exposes as `plugin.api`, with the same rules as `TrackerApi`.
 * Notes in a `secrets/` folder are treated as if they did not exist.
 */
export interface AtlasApi {
  readonly version: 1;
  readonly entitySchemas: Readonly<
    Record<AtlasEntityType, Readonly<Record<string, EntityFieldSpec>>>
  >;
  /** Lists every status by default. Throws on a status the type does not have. */
  listEntities(type: AtlasEntityType, filter?: { status?: string }): AtlasEntitySummary[];
  getEntity(type: AtlasEntityType, id: string): Promise<AtlasEntityDetail | null>;
  /**
   * `title` is required, or `body` for a type without one; without `body` the note starts with the
   * type's default headings. Resolves the detail, except for `log`: a call adds an entry to a
   * document of many, so it resolves the summary with the new text as `entry`.
   */
  createEntity(type: AtlasEntityType, fields: Record<string, unknown>): Promise<AtlasEntitySummary>;
  /** Omitted fields stay as they are; resolves null for an unknown id. */
  updateEntity(
    type: AtlasEntityType,
    id: string,
    fields: Record<string, unknown>,
  ): Promise<AtlasEntityDetail | null>;
  /**
   * Moves the note to the trash; links to it stay. Resolves false for an unknown id and throws for
   * `log`, whose documents hold many entries.
   */
  deleteEntity(type: AtlasEntityType, id: string): Promise<boolean>;
}
