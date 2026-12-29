import { normalizeEntityColor } from "./entityColors";

export interface EntityFieldSpec {
  kind:
    | "text"
    | "text[]"
    | "choice"
    | "color"
    | "number"
    | "date"
    | "datetime"
    | "checkbox"
    | "link"
    | "link[]";
  description: string;
  /** `choice`: the allowed values. */
  values?: readonly string[];
  /** `choice`: null is accepted and removes the value. */
  clearable?: boolean;
  /** Links: the type of the entity the id must belong to; any type when missing. */
  target?: string;
}

export type EntitySchema = Readonly<Record<string, EntityFieldSpec>>;

/** What `TrackerApi` and `AtlasApi` have in common, for callers that route by type. */
export interface EntityApi {
  readonly version: number;
  readonly entitySchemas: Readonly<Record<string, EntitySchema>>;
  listEntities(type: string, filter?: { status?: string }): { filePath: string }[];
  getEntity(type: string, id: string): Promise<{ filePath: string } | null>;
  createEntity(type: string, fields: Record<string, unknown>): Promise<{ filePath: string }>;
  updateEntity(
    type: string,
    id: string,
    fields: Record<string, unknown>,
  ): Promise<{ filePath: string } | null>;
  deleteEntity(type: string, id: string): Promise<boolean>;
}

/** Entities a link may point to; without a target, those of every type. */
export type EntityDirectory = (
  target: string | undefined,
) => readonly { id: string | null; title: string }[];

const MAX_LISTED_IDS = 20;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

function describeExisting(target: string | undefined, directory: EntityDirectory): string {
  const entities = directory(target).filter((entity) => entity.id !== null);
  if (entities.length === 0) return `There is no ${target ?? "entity"} yet; create one first.`;
  const listed = entities
    .slice(0, MAX_LISTED_IDS)
    .map((entity) => `${entity.id} (${entity.title})`);
  const more = entities.length - listed.length;
  return `Existing: ${listed.join(", ")}${more > 0 ? `, and ${more} more (call list)` : ""}.`;
}

/** Rejects dates such as 2026-02-30, which Date would move to March. */
function isCalendarTime(value: unknown, pattern: RegExp): boolean {
  if (typeof value !== "string" || !pattern.test(value)) return false;
  const date = new Date(value.length === 10 ? value : `${value}Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

/** Returns the problem with one value, or null when it is acceptable. */
function checkValue(
  name: string,
  spec: EntityFieldSpec,
  value: unknown,
  directory: EntityDirectory,
): string | null {
  const got = `(got ${JSON.stringify(value)})`;
  const exists = (id: unknown) =>
    typeof id === "string" && directory(spec.target).some((item) => item.id === id);
  switch (spec.kind) {
    case "text":
      if (typeof value !== "string") return `"${name}" must be a string.`;
      return name === "title" && value.trim() === "" ? '"title" cannot be empty.' : null;
    case "text[]":
      return isStringList(value) ? null : `"${name}" must be an array of strings.`;
    case "choice":
      return (value === null && spec.clearable) ||
        (typeof value === "string" && spec.values!.includes(value))
        ? null
        : `"${name}" must be one of: ${spec.values!.join(", ")} ${got}.`;
    case "color":
      return value === null || normalizeEntityColor(value) !== null
        ? null
        : `"${name}" must be a color preset id or #rgb/#rrggbb, or null ${got}. ${spec.description}`;
    case "number": {
      const isNumeric =
        typeof value === "number" || (typeof value === "string" && value.trim() !== "");
      return value === null || (isNumeric && Number.isFinite(Number(value)))
        ? null
        : `"${name}" must be a number, or null to clear it ${got}.`;
    }
    case "date":
      return value === null || isCalendarTime(value, DATE_PATTERN)
        ? null
        : `"${name}" must be a date as YYYY-MM-DD, or null to clear it ${got}.`;
    case "datetime":
      return value === null || isCalendarTime(value, DATETIME_PATTERN)
        ? null
        : `"${name}" must be a local time as YYYY-MM-DDTHH:mm, or null to clear it ${got}.`;
    case "checkbox":
      return [true, false, "true", "false"].includes(value as boolean)
        ? null
        : `"${name}" must be true or false ${got}.`;
    case "link":
      return value === null || exists(value)
        ? null
        : `"${name}" must be the id of an existing ${spec.target ?? "entity"}, or null to unlink ${got}. ${describeExisting(spec.target, directory)}`;
    case "link[]":
      return isStringList(value) && value.every(exists)
        ? null
        : `"${name}" must be an array of ids of existing ${spec.target ?? "entity"} notes ${got}. ${describeExisting(spec.target, directory)}`;
  }
}

/**
 * Checks every field before anything is written and reports all problems at once, so a caller
 * that got several things wrong can fix them in one retry.
 */
export function validateEntityFields(
  type: string,
  schema: EntitySchema,
  fields: Record<string, unknown>,
  mode: "create" | "update",
  directory: EntityDirectory,
): void {
  const validNames = Object.keys(schema).join(", ");
  const problems: string[] = [];
  for (const [name, value] of Object.entries(fields)) {
    const problem = Object.prototype.hasOwnProperty.call(schema, name)
      ? checkValue(name, schema[name], value, directory)
      : `Unknown field "${name}". Valid fields for ${type}: ${validNames}.`;
    if (problem) problems.push(problem);
  }
  const requiredField = "title" in schema ? "title" : "body";
  if (mode === "create" && !(requiredField in fields)) {
    problems.push(`"${requiredField}" is required.`);
  }
  if (mode === "update" && Object.keys(fields).length === 0) {
    problems.push(`No fields given. Valid fields for ${type}: ${validNames}.`);
  }
  if (problems.length > 0) {
    throw new Error(
      `Could not ${mode} the ${type}; nothing was changed:\n- ${problems.join("\n- ")}`,
    );
  }
}

/** Returns the status to keep, or `fallback` when none is given; null keeps every status. */
export function parseStatusFilter(
  type: string,
  schema: EntitySchema,
  status: string | undefined,
  fallback: string | null,
): string | null {
  if (status === "all") return null;
  const valid = schema.status?.values;
  if (!valid) {
    if (status === undefined) return null;
    throw new Error(`The type ${type} has no status, so it cannot be filtered by one.`);
  }
  if (status === undefined) return fallback;
  if (valid.includes(status)) return status;
  throw new Error(`Unknown ${type} status "${status}". Use one of: ${valid.join(", ")}, or "all".`);
}
