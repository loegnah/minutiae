import { ENTITY_COLOR_PRESETS } from "@minutiae/shared/entityColors";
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
  team: { title, description, body },
  initiative: {
    title,
    status: choice(INITIATIVE_STATUSES, "active"),
    team: link("team"),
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
    stored[name === "team" || name === "initiative" || name === "project" ? `${name}Id` : name] =
      value;
  }
  return stored;
}
