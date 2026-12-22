import { FRONTMATTER_KEY_PREFIX, SHARED_FRONTMATTER_KEYS } from "@minutiae/shared/frontmatterKeys";
import { SHARED_OBJECT_ID_PREFIXES } from "@minutiae/shared/objectIds";
import {
  ATLAS_OBJECT_TYPES,
  ATLAS_TRACKER_SHARED_TYPES,
  type AtlasObjectType,
  type MinutiaeObjectType,
  isAtlasObjectType,
} from "@minutiae/shared/objectTypes";

export const OBJECT_TYPES = ATLAS_OBJECT_TYPES;
export type ObjectType = AtlasObjectType;

/** Documents center on the body; hubs center on the objects linked to them. */
export type ObjectGroup = "doc" | "hub";

/** Includes the tracker-only `area` type; Atlas links to areas but never creates them. */
export type LinkTarget = MinutiaeObjectType;

export type FieldSpec = { key: string; readOnly?: boolean } & (
  | { kind: "text"; multiple?: boolean }
  | { kind: "number" | "date" | "datetime" | "checkbox" }
  | { kind: "choice"; choices: readonly string[] }
  /** Without a target, any object type is allowed. */
  | { kind: "link"; target?: LinkTarget; multiple?: boolean }
);
export type FieldKind = FieldSpec["kind"];

export interface TypeSchema {
  type: ObjectType;
  group: ObjectGroup;
  /** Written to object.json when the type folder has no idPrefix yet. */
  idPrefix: string;
  /** Fields of this type on top of COMMON_FIELDS. */
  fields: readonly FieldSpec[];
  /** Text a new object of this type starts with. */
  defaultBody: string;
}

const KEYS = SHARED_FRONTMATTER_KEYS;

/** Every object has these. */
export const COMMON_FIELDS: readonly FieldSpec[] = [
  { key: KEYS.object, kind: "text", readOnly: true },
  { key: KEYS.created, kind: "datetime", readOnly: true },
  { key: KEYS.description, kind: "text" },
  { key: KEYS.related, kind: "link", multiple: true },
];

export const DECISION_STATUSES = ["proposed", "accepted", "superseded"] as const;

function bodyWithHeadings(headings: readonly string[]): string {
  return headings.map((heading) => `## ${heading}\n`).join("\n");
}

// Tracker-owned keys are shown read-only; their choices live in the tracker.
export const TYPE_SCHEMAS: Record<ObjectType, TypeSchema> = {
  decision: {
    type: "decision",
    group: "doc",
    idPrefix: "DEC",
    fields: [
      { key: "mnt_status", kind: "choice", choices: DECISION_STATUSES },
      { key: "mnt_date", kind: "date" },
      { key: "mnt_initiative", kind: "link", target: "initiative" },
      { key: "mnt_component", kind: "link", target: "component", multiple: true },
      { key: "mnt_supersedes", kind: "link", target: "decision" },
    ],
    defaultBody: bodyWithHeadings(["Context", "Decision", "Consequences"]),
  },
  meeting: {
    type: "meeting",
    group: "doc",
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
    group: "doc",
    idPrefix: "NOTE",
    fields: [{ key: "mnt_initiative", kind: "link", target: "initiative" }],
    defaultBody: "",
  },
  issue: {
    type: "issue",
    group: "doc",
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
    group: "hub",
    idPrefix: SHARED_OBJECT_ID_PREFIXES.initiative,
    fields: [
      { key: KEYS.color, kind: "text", readOnly: true },
      { key: "mnt_status", kind: "text", readOnly: true },
      { key: "mnt_area", kind: "link", target: "area", readOnly: true },
    ],
    defaultBody: "",
  },
  project: {
    type: "project",
    group: "hub",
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
    group: "hub",
    idPrefix: "PER",
    fields: [
      { key: "mnt_organization", kind: "link", target: "organization" },
      { key: "mnt_role", kind: "text" },
      { key: "mnt_email", kind: "text" },
    ],
    defaultBody: "",
  },
  organization: {
    type: "organization",
    group: "hub",
    idPrefix: "ORG",
    fields: [],
    defaultBody: "",
  },
  component: {
    type: "component",
    group: "hub",
    idPrefix: "CMP",
    fields: [
      { key: "mnt_initiative", kind: "link", target: "initiative" },
      { key: "mnt_repo", kind: "text" },
      { key: "mnt_stack", kind: "text", multiple: true },
      { key: "mnt_owner", kind: "link", target: "person" },
      { key: "mnt_depends_on", kind: "link", target: "component", multiple: true },
    ],
    defaultBody: "",
  },
};

export const TRACKER_SHARED_TYPES: readonly ObjectType[] = ATLAS_TRACKER_SHARED_TYPES;

export const isObjectType = isAtlasObjectType;

/** Common fields first, then the type's own. */
export function fieldsOfType(type: ObjectType): readonly FieldSpec[] {
  return [...COMMON_FIELDS, ...TYPE_SCHEMAS[type].fields];
}

/** The label shown for a key: without the `mnt_` prefix, underscores as spaces. */
export function fieldLabel(key: string): string {
  return key.startsWith(FRONTMATTER_KEY_PREFIX)
    ? key.slice(FRONTMATTER_KEY_PREFIX.length).replace(/_/g, " ")
    : key;
}
