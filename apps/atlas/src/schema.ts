import { FRONTMATTER_KEY_PREFIX, SHARED_FRONTMATTER_KEYS } from "@minutiae/shared/frontmatterKeys";
import { SHARED_OBJECT_ID_PREFIXES } from "@minutiae/shared/objectIds";
import {
  ATLAS_OBJECT_TYPES,
  ATLAS_TRACKER_SHARED_TYPES,
  type AtlasObjectType,
  isAtlasObjectType,
} from "@minutiae/shared/objectTypes";

export const OBJECT_TYPES = ATLAS_OBJECT_TYPES;
export type ObjectType = AtlasObjectType;

export type FieldSpec = { key: string; readOnly?: boolean } & (
  | { kind: "text"; multiple?: boolean }
  | { kind: "number" | "date" | "datetime" | "checkbox" }
  | { kind: "choice"; choices: readonly string[] }
  /** Without a target, any object type is allowed. */
  | { kind: "link"; target?: ObjectType; multiple?: boolean }
);
export type FieldKind = FieldSpec["kind"];

export interface TypeSchema {
  type: ObjectType;
  /** Written to object.json when the type folder has no idPrefix yet. */
  idPrefix: string;
  /** Places new notes under `secrets/` unless the user opts out. */
  defaultSecret?: boolean;
  /** Leaves out the description and the related links that the other types have. */
  isMinimal?: boolean;
  /** Fields of this type on top of the common ones. */
  fields: readonly FieldSpec[];
  /** Text a new object of this type starts with. */
  defaultBody: string;
}

const KEYS = SHARED_FRONTMATTER_KEYS;

const IDENTITY_FIELDS: readonly FieldSpec[] = [
  { key: KEYS.object, kind: "text", readOnly: true },
  { key: KEYS.created, kind: "datetime", readOnly: true },
];

/** Every object has these, except the minimal types. */
export const COMMON_FIELDS: readonly FieldSpec[] = [
  ...IDENTITY_FIELDS,
  { key: KEYS.description, kind: "text" },
  { key: KEYS.related, kind: "link", multiple: true },
];

export const DECISION_STATUSES = ["proposed", "accepted", "superseded"] as const;
export const MEMO_COLORS = ["gold", "orange", "emerald", "sky", "violet"] as const;
export const TOOL_KINDS = ["service", "library", "framework"] as const;

function bodyWithHeadings(headings: readonly string[]): string {
  return headings.map((heading) => `## ${heading}\n`).join("\n");
}

// Tracker-owned keys are shown read-only; their choices live in the tracker.
export const TYPE_SCHEMAS: Record<ObjectType, TypeSchema> = {
  decision: {
    type: "decision",
    idPrefix: "DEC",
    fields: [
      { key: "mnt_status", kind: "choice", choices: DECISION_STATUSES },
      { key: "mnt_date", kind: "date" },
      { key: "mnt_initiative", kind: "link", target: "initiative" },
      { key: "mnt_supersedes", kind: "link", target: "decision" },
    ],
    defaultBody: bodyWithHeadings(["Context", "Decision", "Consequences"]),
  },
  meeting: {
    type: "meeting",
    idPrefix: "MTG",
    fields: [
      { key: "mnt_date", kind: "datetime" },
      { key: "mnt_duration", kind: "number" },
      { key: "mnt_attendees", kind: "link", target: "person", multiple: true },
      { key: "mnt_initiative", kind: "link", target: "initiative" },
    ],
    defaultBody: bodyWithHeadings(["안건", "메모", "액션 아이템"]),
  },
  note: {
    type: "note",
    idPrefix: "NOTE",
    fields: [{ key: "mnt_initiative", kind: "link", target: "initiative" }],
    defaultBody: "",
  },
  memo: {
    type: "memo",
    idPrefix: "MEMO",
    isMinimal: true,
    fields: [{ key: KEYS.color, kind: "choice", choices: MEMO_COLORS }],
    defaultBody: "",
  },
  log: {
    type: "log",
    idPrefix: "LOG",
    isMinimal: true,
    fields: [],
    defaultBody: "",
  },
  tool: {
    type: "tool",
    idPrefix: "TOOL",
    fields: [{ key: "mnt_kind", kind: "choice", choices: TOOL_KINDS }],
    defaultBody: bodyWithHeadings(["언제 썼나"]),
  },
  key: {
    type: "key",
    idPrefix: "KEY",
    defaultSecret: true,
    fields: [{ key: "mnt_oauth", kind: "link", target: "key", multiple: true }],
    defaultBody: "",
  },
  issue: {
    type: "issue",
    idPrefix: SHARED_OBJECT_ID_PREFIXES.issue,
    fields: [
      { key: "mnt_status", kind: "text", readOnly: true },
      { key: "mnt_priority", kind: "text", readOnly: true },
      { key: "mnt_project", kind: "link", target: "project", readOnly: true },
      { key: "mnt_labels", kind: "text", multiple: true, readOnly: true },
    ],
    defaultBody: "",
  },
  initiative: {
    type: "initiative",
    idPrefix: SHARED_OBJECT_ID_PREFIXES.initiative,
    fields: [
      { key: KEYS.color, kind: "text", readOnly: true },
      { key: "mnt_status", kind: "text", readOnly: true },
      { key: "mnt_team", kind: "link", target: "team", readOnly: true },
    ],
    defaultBody: "",
  },
  project: {
    type: "project",
    idPrefix: SHARED_OBJECT_ID_PREFIXES.project,
    fields: [
      { key: "mnt_status", kind: "text", readOnly: true },
      { key: "mnt_initiative", kind: "link", target: "initiative", readOnly: true },
      { key: KEYS.color, kind: "text", readOnly: true },
    ],
    defaultBody: "",
  },
  person: {
    type: "person",
    idPrefix: "PER",
    fields: [
      { key: "mnt_team", kind: "link", target: "team" },
      { key: "mnt_role", kind: "text" },
      { key: "mnt_email", kind: "text" },
    ],
    defaultBody: "",
  },
  team: {
    type: "team",
    idPrefix: SHARED_OBJECT_ID_PREFIXES.team,
    fields: [],
    defaultBody: "",
  },
};

export const TRACKER_SHARED_TYPES: readonly ObjectType[] = ATLAS_TRACKER_SHARED_TYPES;

export const isObjectType = isAtlasObjectType;

/** A log stands on its own: nothing lists it as a link target or as a connected object. */
export function isLinkableType(type: ObjectType): boolean {
  return type !== "log";
}

/** Common fields first, then the type's own. */
export function fieldsOfType(type: ObjectType): readonly FieldSpec[] {
  const { isMinimal, fields } = TYPE_SCHEMAS[type];
  return [...(isMinimal ? IDENTITY_FIELDS : COMMON_FIELDS), ...fields];
}

/** The label shown for a key: without the `mnt_` prefix, underscores as spaces. */
export function fieldLabel(key: string): string {
  return key.startsWith(FRONTMATTER_KEY_PREFIX)
    ? key.slice(FRONTMATTER_KEY_PREFIX.length).replace(/_/g, " ")
    : key;
}
