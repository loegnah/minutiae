import {
  TRACKER_ENTITY_TYPES,
  TRACKER_PLUGIN_ID,
  type TrackerApi,
  type TrackerEntityType,
  type TrackerFieldSpec,
} from "@minutiae/shared/trackerApi";
import type { App } from "obsidian";

import { type McpTool, textResult } from "./protocol";

export const TRACKER_NOT_ENABLED_MESSAGE =
  "Minutiae Tracker plugin is not enabled in this vault, or its version does not match " +
  "this plugin. Enable it (and update both Minutiae plugins together) and try again.";

export type TrackerApiLookup = () => TrackerApi | null;
/** Vault-relative path to an absolute one; null when the vault is not on a local disk. */
export type AbsolutePathResolver = (vaultPath: string) => string | null;

const RESULT_DESCRIPTION =
  "Each item has type, id, title, filePath (relative to the vault), absolutePath (the note on disk), " +
  "and the fields listed under create. Links come back as {id, title} or null. " +
  "Issues also have createdAt, startedAt and completedAt as ISO 8601 UTC or null " +
  "(startedAt is set when work first starts, completedAt only while status is done).";

/** `app.plugins` is not in the public Obsidian API, so a missing piece means "not enabled". */
export function findTrackerApi(app: App): TrackerApi | null {
  const plugins = (app as unknown as { plugins?: { getPlugin(id: string): unknown } }).plugins;
  const tracker = plugins?.getPlugin(TRACKER_PLUGIN_ID) as { api?: TrackerApi } | null | undefined;
  return tracker?.api?.version === 2 ? tracker.api : null;
}

function toJsonText(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

function describeKind(spec: TrackerFieldSpec): string {
  switch (spec.kind) {
    case "text":
      return "text";
    case "text[]":
      return "array of text";
    case "choice":
      return spec.values!.join(" | ");
    case "color":
      return "color";
    case "link":
      return `${spec.target} id`;
  }
}

function describeFields(schemas: TrackerApi["entitySchemas"]): string {
  return TRACKER_ENTITY_TYPES.map((type) => {
    const fields = Object.entries(schemas[type]).map(
      ([name, spec]) => `  ${name}: ${describeKind(spec)}. ${spec.description}`,
    );
    return `${type}\n${fields.join("\n")}`;
  }).join("\n");
}

function parseType(value: unknown): TrackerEntityType {
  if (TRACKER_ENTITY_TYPES.some((type) => type === value)) return value as TrackerEntityType;
  throw new Error(
    `"type" must be one of: ${TRACKER_ENTITY_TYPES.join(", ")} (got ${JSON.stringify(value)}).`,
  );
}

function parseId(value: unknown, type: TrackerEntityType): string {
  if (typeof value === "string" && value !== "") return value;
  throw new Error(`"id" must be a non-empty string. Call list with type "${type}" to see the ids.`);
}

function notFound(type: TrackerEntityType, id: string): Error {
  return new Error(`No ${type} with id "${id}". Call list with type "${type}" to see the ids.`);
}

export function createTrackerTools(
  lookup: TrackerApiLookup,
  resolveAbsolutePath: AbsolutePathResolver,
): McpTool[] {
  const withAbsolutePath = <T extends { filePath: string }>(item: T) => ({
    ...item,
    absolutePath: resolveAbsolutePath(item.filePath),
  });
  const requireApi = (): TrackerApi => {
    const api = lookup();
    if (!api) throw new Error(TRACKER_NOT_ENABLED_MESSAGE);
    return api;
  };
  const parseFields = (api: TrackerApi, type: TrackerEntityType, value: unknown) => {
    if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      return value as Record<string, unknown>;
    }
    throw new Error(
      `"fields" must be an object such as {"title": "..."}, not ${Array.isArray(value) ? "an array" : typeof value}. ` +
        `Valid fields for ${type}: ${Object.keys(api.entitySchemas[type]).join(", ")}.`,
    );
  };

  const fieldsHelp = () => {
    const schemas = lookup()?.entitySchemas;
    return schemas ? `Fields by type:\n${describeFields(schemas)}` : "";
  };
  const typeProperty = {
    type: "string",
    enum: [...TRACKER_ENTITY_TYPES],
    description: "area > initiative > project > issue: an issue belongs to a project, and so on.",
  };
  const idProperty = { type: "string", description: "Entity id, for example ISS-12 or PRJ-3." };

  return [
    {
      name: "list",
      description:
        "List Minutiae Tracker entities of one type. " +
        "Issues default to status progressing; the other types list every status. " +
        'Pass status "all" to list every status. Use get for the note body. ' +
        RESULT_DESCRIPTION,
      inputSchema: {
        type: "object",
        properties: {
          type: typeProperty,
          status: { type: "string", description: 'One status of that type, or "all".' },
        },
        required: ["type"],
      },
      async call(args) {
        const api = requireApi();
        const type = parseType(args.type);
        if (args.status !== undefined && typeof args.status !== "string") {
          throw new Error('"status" must be a string.');
        }
        const status = args.status;
        return textResult(
          toJsonText(api.listEntities(type, { status }).map((item) => withAbsolutePath(item))),
        );
      },
    },
    {
      name: "get",
      description:
        "Get one Minutiae Tracker entity by id, with body: the note's Markdown after the " +
        "frontmatter, or an empty string when the note has no text. " +
        RESULT_DESCRIPTION,
      inputSchema: {
        type: "object",
        properties: { type: typeProperty, id: idProperty },
        required: ["type", "id"],
      },
      async call(args) {
        const api = requireApi();
        const type = parseType(args.type);
        const id = parseId(args.id, type);
        const entity = await api.getEntity(type, id);
        if (!entity) throw notFound(type, id);
        return textResult(toJsonText(withAbsolutePath(entity)));
      },
    },
    {
      name: "create",
      description:
        "Create a Minutiae Tracker entity and return it like get. " +
        "fields must include title; omitted fields take their defaults. " +
        "Every field is checked first, and one error lists everything wrong, so nothing is created on a bad call. " +
        fieldsHelp(),
      inputSchema: {
        type: "object",
        properties: {
          type: typeProperty,
          fields: { type: "object", description: 'Field values, e.g. {"title": "Fix login"}.' },
        },
        required: ["type", "fields"],
      },
      async call(args) {
        const api = requireApi();
        const type = parseType(args.type);
        const created = await api.createEntity(type, parseFields(api, type, args.fields));
        return textResult(toJsonText(withAbsolutePath(created)));
      },
    },
    {
      name: "update",
      description:
        "Update fields of one Minutiae Tracker entity and return it like get. " +
        "Fields not in fields stay unchanged. " +
        "body replaces the whole note body, so start from get's body to keep the rest. " +
        "Every field is checked first, and one error lists everything wrong, so nothing changes on a bad call. " +
        fieldsHelp(),
      inputSchema: {
        type: "object",
        properties: {
          type: typeProperty,
          id: idProperty,
          fields: {
            type: "object",
            description: 'Only the fields to change, e.g. {"status": "done"}.',
          },
        },
        required: ["type", "id", "fields"],
      },
      async call(args) {
        const api = requireApi();
        const type = parseType(args.type);
        const id = parseId(args.id, type);
        const updated = await api.updateEntity(type, id, parseFields(api, type, args.fields));
        if (!updated) throw notFound(type, id);
        return textResult(toJsonText(withAbsolutePath(updated)));
      },
    },
    {
      name: "delete",
      description:
        "Delete one Minutiae Tracker entity by id. The note goes to the vault's trash, so the " +
        "user can restore it. Deleting an area, initiative or project only unlinks what was " +
        "under it; those notes stay.",
      inputSchema: {
        type: "object",
        properties: { type: typeProperty, id: idProperty },
        required: ["type", "id"],
      },
      async call(args) {
        const api = requireApi();
        const type = parseType(args.type);
        const id = parseId(args.id, type);
        if (!(await api.deleteEntity(type, id))) throw notFound(type, id);
        return textResult(`Deleted ${type} ${id}.`);
      },
    },
  ];
}
