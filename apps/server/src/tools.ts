import { ATLAS_ENTITY_TYPES, ATLAS_PLUGIN_ID } from "@minutiae/shared/atlasApi";
import type { EntityApi, EntityFieldSpec } from "@minutiae/shared/entityApi";
import { TRACKER_ENTITY_TYPES, TRACKER_PLUGIN_ID } from "@minutiae/shared/trackerApi";
import type { App } from "obsidian";

import { type McpTool, textResult } from "./protocol";

/** A plugin that owns some entity types; every type belongs to exactly one source. */
export interface EntitySource {
  pluginName: string;
  types: readonly string[];
  /** Null when the plugin is off or its API version is not the expected one. */
  lookup: () => EntityApi | null;
}

/** Vault-relative path to an absolute one; null when the vault is not on a local disk. */
export type AbsolutePathResolver = (vaultPath: string) => string | null;

const RESULT_DESCRIPTION =
  "Each item has type, id, title, filePath (relative to the vault), absolutePath (the note on disk), " +
  "and the fields listed under create. A link comes back as an object with id and title, or null. " +
  "Issues and knowledge types have createdAt, and issues startedAt and completedAt, as ISO 8601 UTC or null " +
  "(startedAt is set when work first starts, completedAt only while status is done).";

export function notEnabledMessage(pluginName: string): string {
  return (
    `${pluginName} plugin is not enabled in this vault, is still loading, or its version does not match ` +
    "this plugin. Enable it (and update the Minutiae plugins together) and try again."
  );
}

/** `app.plugins` is not in the public Obsidian API, so a missing piece means "not enabled". */
function findPluginApi(app: App, pluginId: string, version: number): EntityApi | null {
  const plugins = (app as unknown as { plugins?: { getPlugin(id: string): unknown } }).plugins;
  const plugin = plugins?.getPlugin(pluginId) as { api?: EntityApi | null } | null | undefined;
  return plugin?.api?.version === version ? plugin.api : null;
}

export function findEntitySources(app: App): EntitySource[] {
  return [
    {
      pluginName: "Minutiae Tracker",
      types: TRACKER_ENTITY_TYPES,
      lookup: () => findPluginApi(app, TRACKER_PLUGIN_ID, 2),
    },
    {
      pluginName: "Minutiae Atlas",
      types: ATLAS_ENTITY_TYPES,
      lookup: () => findPluginApi(app, ATLAS_PLUGIN_ID, 1),
    },
  ];
}

function toJsonText(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

function describeKind(spec: EntityFieldSpec): string {
  switch (spec.kind) {
    case "text":
      return "text";
    case "text[]":
      return "array of text";
    case "choice":
      return spec.values!.join(" | ");
    case "color":
      return "color";
    case "number":
      return "number";
    case "date":
      return "YYYY-MM-DD";
    case "datetime":
      return "YYYY-MM-DDTHH:mm";
    case "checkbox":
      return "true | false";
    case "link":
      return `${spec.target ?? "any"} id`;
    case "link[]":
      return `array of ${spec.target ?? "any"} ids`;
  }
}

function describeFields(source: EntitySource, included: readonly string[]): string[] {
  const schemas = source.lookup()?.entitySchemas;
  if (!schemas) return [];
  // An older plugin with the same API version can lack a type this one knows.
  const known = source.types.filter((type) => included.includes(type) && type in schemas);
  return known.map((type) => {
    const fields = Object.entries(schemas[type]).map(
      ([name, spec]) => `  ${name}: ${describeKind(spec)}. ${spec.description}`,
    );
    return `${type}\n${fields.join("\n")}`;
  });
}

function parseId(value: unknown, type: string): string {
  if (typeof value === "string" && value !== "") return value;
  throw new Error(`"id" must be a non-empty string. Call list with type "${type}" to see the ids.`);
}

function notFound(type: string, id: string): Error {
  return new Error(`No ${type} with id "${id}". Call list with type "${type}" to see the ids.`);
}

export function createEntityTools(
  sources: readonly EntitySource[],
  resolveAbsolutePath: AbsolutePathResolver,
): McpTool[] {
  const allTypes = sources.flatMap((source) => source.types);
  const withAbsolutePath = <T extends { filePath: string }>(item: T) => ({
    ...item,
    absolutePath: resolveAbsolutePath(item.filePath),
  });
  const parseType = (value: unknown): { type: string; api: EntityApi } => {
    const source = sources.find(({ types }) => types.includes(value as string));
    if (!source) {
      throw new Error(
        `"type" must be one of: ${allTypes.join(", ")} (got ${JSON.stringify(value)}).`,
      );
    }
    const api = source.lookup();
    if (!api) throw new Error(notEnabledMessage(source.pluginName));
    return { type: value as string, api };
  };
  const parseFields = (api: EntityApi, type: string, value: unknown) => {
    if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      return value as Record<string, unknown>;
    }
    throw new Error(
      `"fields" must be an object such as {"title": "..."}, not ${Array.isArray(value) ? "an array" : typeof value}. ` +
        `Valid fields for ${type}: ${Object.keys(api.entitySchemas[type]).join(", ")}.`,
    );
  };

  const fieldsHelp = (included: readonly string[]) => {
    const types = sources.flatMap((source) => describeFields(source, included));
    return types.length > 0 ? `Fields by type:\n${types.join("\n")}` : "";
  };
  const createTypes = allTypes.filter((type) => type !== "log");
  const typeProperty = {
    type: "string",
    enum: allTypes,
    description:
      "Work: team > initiative > project > issue, where an issue belongs to a project, and so on. " +
      "Knowledge: decision (important judgment and its reason), meeting, note (guides and content worth keeping), " +
      "tool (a service, library or framework), person. " +
      "memo is a short reminder or sticky note of a few lines. " +
      "log is a running record of work done; add entries with the log tool.",
  };
  const idProperty = { type: "string", description: "Entity id, for example ISS-12 or DEC-3." };

  return [
    {
      name: "list",
      description:
        "List Minutiae entities of one type. " +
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
        const { type, api } = parseType(args.type);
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
        "Get one Minutiae entity by id, with body: the note's Markdown after the " +
        "frontmatter, or an empty string when the note has no text. " +
        "Knowledge types also have linkedFrom: the notes that link to it, each with the field that " +
        "holds the link (null for the note body). " +
        RESULT_DESCRIPTION,
      inputSchema: {
        type: "object",
        properties: { type: typeProperty, id: idProperty },
        required: ["type", "id"],
      },
      async call(args) {
        const { type, api } = parseType(args.type);
        const id = parseId(args.id, type);
        const entity = await api.getEntity(type, id);
        if (!entity) throw notFound(type, id);
        return textResult(toJsonText(withAbsolutePath(entity)));
      },
    },
    {
      name: "create",
      description:
        "Create a Minutiae entity and return it like get. " +
        "Update an existing decision or note instead of duplicating it. " +
        "fields must include title, or body for a memo; omitted fields take their defaults. " +
        "Every field is checked first, and one error lists everything wrong, so nothing is created on a bad call. " +
        fieldsHelp(createTypes),
      inputSchema: {
        type: "object",
        properties: {
          type: { ...typeProperty, enum: createTypes },
          fields: { type: "object", description: 'Field values, e.g. {"title": "Fix login"}.' },
        },
        required: ["type", "fields"],
      },
      async call(args) {
        const { type, api } = parseType(args.type);
        if (type === "log") throw new Error("Add a log entry with the log tool, not create.");
        const created = await api.createEntity(type, parseFields(api, type, args.fields));
        return textResult(toJsonText(withAbsolutePath(created)));
      },
    },
    {
      name: "update",
      description:
        "Update fields of one Minutiae entity and return it like get. " +
        "Fields not in fields stay unchanged. " +
        "body replaces the whole note body, so start from get's body to keep the rest. " +
        "Every field is checked first, and one error lists everything wrong, so nothing changes on a bad call. " +
        fieldsHelp(allTypes),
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
        const { type, api } = parseType(args.type);
        const id = parseId(args.id, type);
        const updated = await api.updateEntity(type, id, parseFields(api, type, args.fields));
        if (!updated) throw notFound(type, id);
        return textResult(toJsonText(withAbsolutePath(updated)));
      },
    },
    {
      name: "delete",
      description:
        "Delete one Minutiae entity by id. The note goes to the vault's trash, so the " +
        "user can restore it. Deleting a team, initiative or project only unlinks what was " +
        "under it; those notes stay. Links to a deleted knowledge note stay as they were written. " +
        "A log cannot be deleted, because one document holds the entries of several days.",
      inputSchema: {
        type: "object",
        properties: { type: typeProperty, id: idProperty },
        required: ["type", "id"],
      },
      async call(args) {
        const { type, api } = parseType(args.type);
        const id = parseId(args.id, type);
        if (!(await api.deleteEntity(type, id))) throw notFound(type, id);
        return textResult(`Deleted ${type} ${id}.`);
      },
    },
    {
      name: "log",
      description:
        "Add one entry to the user's running work log and return that entry, not the whole document. " +
        "The current date and time are added for you, so do not write them, and there is no need to read the log first. " +
        "To read or correct entries, use list, get and update with type log.",
      inputSchema: {
        type: "object",
        properties: {
          title: { type: "string", description: "Short subheading of the entry." },
          body: { type: "string", description: "What was done, as free-form Markdown." },
        },
        required: ["title"],
      },
      async call(args) {
        const { api } = parseType("log");
        return textResult(toJsonText(withAbsolutePath(await api.createEntity("log", args))));
      },
    },
  ];
}
