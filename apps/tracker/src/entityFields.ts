import { ENTITY_COLOR_PRESETS, normalizeEntityColor } from "@minutiae/shared/entityColors";
import type { TrackerEntityType, TrackerFieldSpec } from "@minutiae/shared/trackerApi";

import { INITIATIVE_STATUSES, ISSUE_PRIORITIES, ISSUE_STATUSES, PROJECT_STATUSES } from "./model";

const title: TrackerFieldSpec = { kind: "text", description: "Name; required on create." };
const description: TrackerFieldSpec = {
  kind: "text",
  description: "One line about it; an empty string clears it.",
};
const body: TrackerFieldSpec = {
  kind: "text",
  description: "Markdown note body. On update it replaces the whole body.",
};
const color: TrackerFieldSpec = {
  kind: "color",
  description: `Preset id (${ENTITY_COLOR_PRESETS.map((preset) => preset.id).join(", ")}) or #rgb/#rrggbb; null removes it.`,
};
const choice = (values: readonly string[], fallback: string): TrackerFieldSpec => ({
  kind: "choice",
  values,
  description: `Default: ${fallback}.`,
});
const link = (target: TrackerEntityType): TrackerFieldSpec => ({
  kind: "link",
  target,
  description: `Id of an existing ${target}; null unlinks.`,
});

export const ENTITY_SCHEMAS: Record<TrackerEntityType, Record<string, TrackerFieldSpec>> = {
  area: { title, description, body },
  initiative: {
    title,
    status: choice(INITIATIVE_STATUSES, "active"),
    area: link("area"),
    description,
    color,
    body,
  },
  project: {
    title,
    status: choice(PROJECT_STATUSES, "planned"),
    initiative: link("initiative"),
    description,
    color,
    body,
  },
  issue: {
    title,
    status: choice(ISSUE_STATUSES, "backlog"),
    priority: choice(ISSUE_PRIORITIES, "none"),
    labels: { kind: "text[]", description: "Replaces all labels." },
    project: link("project"),
    body,
  },
};

/** The store's create/update inputs name a link `<target>Id`. */
export function toStoreFields(fields: Record<string, unknown>): Record<string, unknown> {
  const stored: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(fields)) {
    stored[name === "area" || name === "initiative" || name === "project" ? `${name}Id` : name] =
      value;
  }
  return stored;
}

export type EntityDirectory = (type: TrackerEntityType) => readonly { id: string; title: string }[];

const MAX_LISTED_IDS = 20;

function describeExisting(target: TrackerEntityType, directory: EntityDirectory): string {
  const entities = directory(target);
  if (entities.length === 0) return `There is no ${target} yet; create one first.`;
  const listed = entities
    .slice(0, MAX_LISTED_IDS)
    .map((entity) => `${entity.id} (${entity.title})`);
  const more = entities.length - listed.length;
  return `Existing: ${listed.join(", ")}${more > 0 ? `, and ${more} more (call list)` : ""}.`;
}

/** Returns the problem with one value, or null when it is acceptable. */
function checkValue(
  name: string,
  spec: TrackerFieldSpec,
  value: unknown,
  directory: EntityDirectory,
): string | null {
  switch (spec.kind) {
    case "text":
      if (typeof value !== "string") return `"${name}" must be a string.`;
      return name === "title" && value.trim() === "" ? '"title" cannot be empty.' : null;
    case "text[]":
      return Array.isArray(value) && value.every((item) => typeof item === "string")
        ? null
        : `"${name}" must be an array of strings.`;
    case "choice":
      return typeof value === "string" && spec.values!.includes(value)
        ? null
        : `"${name}" must be one of: ${spec.values!.join(", ")} (got ${JSON.stringify(value)}).`;
    case "color":
      return value === null || normalizeEntityColor(value) !== null
        ? null
        : `"${name}" must be a color preset id or #rgb/#rrggbb, or null (got ${JSON.stringify(value)}). ${spec.description}`;
    case "link":
      if (value === null) return null;
      return typeof value === "string" && directory(spec.target!).some((item) => item.id === value)
        ? null
        : `"${name}" must be the id of an existing ${spec.target}, or null to unlink (got ${JSON.stringify(value)}). ${describeExisting(spec.target!, directory)}`;
  }
}

/**
 * Checks every field before anything is written and reports all problems at once, so a caller
 * that got several things wrong can fix them in one retry.
 */
export function validateFields(
  type: TrackerEntityType,
  fields: Record<string, unknown>,
  mode: "create" | "update",
  directory: EntityDirectory,
): void {
  const schema = ENTITY_SCHEMAS[type];
  const validNames = Object.keys(schema).join(", ");
  const problems: string[] = [];
  for (const [name, value] of Object.entries(fields)) {
    const spec = schema[name];
    const problem = spec
      ? checkValue(name, spec, value, directory)
      : `Unknown field "${name}". Valid fields for ${type}: ${validNames}.`;
    if (problem) problems.push(problem);
  }
  if (mode === "create" && !("title" in fields)) problems.push('"title" is required.');
  if (mode === "update" && Object.keys(fields).length === 0) {
    problems.push(`No fields given. Valid fields for ${type}: ${validNames}.`);
  }
  if (problems.length > 0) {
    throw new Error(
      `Could not ${mode} the ${type}; nothing was changed:\n- ${problems.join("\n- ")}`,
    );
  }
}
