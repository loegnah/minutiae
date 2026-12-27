import {
  ATLAS_ENTITY_TYPES,
  type AtlasApi,
  type AtlasEntityDetail,
  type AtlasEntityRef,
  type AtlasEntitySummary,
  type AtlasEntityType,
  type AtlasIncomingRef,
} from "@minutiae/shared/atlasApi";
import {
  type EntityFieldSpec,
  parseStatusFilter,
  validateEntityFields,
} from "@minutiae/shared/entityApi";
import { FRONTMATTER_KEY_PREFIX, SHARED_FRONTMATTER_KEYS } from "@minutiae/shared/frontmatterKeys";
import { extractNoteBody, normalizeNoteBody, replaceNoteBody } from "@minutiae/shared/noteBody";
import { isInSecretsFolder, objectTypeFolder } from "@minutiae/shared/objectFolders";
import { parseObjectFileName, sanitizeFileName } from "@minutiae/shared/objectIds";
import { MINUTIAE_OBJECT_TYPES } from "@minutiae/shared/objectTypes";

import { type FrontmatterValue, type ObjectVault, createObject } from "./create";
import type { LinkResolver, ObjectGraph } from "./objectGraph";
import { type AtlasObject, type ObjectIndex, refOf } from "./objectIndex";
import { titleRenamePath } from "./page/fieldEditors";
import { parseWikilink, toValueList, toWikilink } from "./page/wikilink";
import { type FieldSpec, fieldsOfType } from "./schema";

const INDEX_TIMEOUT_MS = 3000;

/** Paths are vault-relative; keeps Obsidian out of the logic below. */
export interface AtlasApiVault extends ObjectVault {
  readNote(path: string): Promise<string>;
  processNote(path: string, update: (content: string) => string): Promise<void>;
  updateFrontmatter(
    path: string,
    update: (frontmatter: Record<string, unknown>) => void,
  ): Promise<void>;
  renameNote(path: string, newPath: string): Promise<void>;
  trashNote(path: string): Promise<void>;
  linktext(targetPath: string, sourcePath: string): string;
}

export interface AtlasApiOptions {
  objects: ObjectIndex;
  graph: ObjectGraph;
  vault: AtlasApiVault;
  resolveLink: LinkResolver;
  indexTimeoutMs?: number;
}

/** Undefined removes the key. */
type FrontmatterChanges = Record<string, FrontmatterValue | undefined>;

function fieldName(key: string): string {
  return key.startsWith(FRONTMATTER_KEY_PREFIX) ? key.slice(FRONTMATTER_KEY_PREFIX.length) : key;
}

function editableFields(type: AtlasEntityType): readonly FieldSpec[] {
  return fieldsOfType(type).filter((field) => !field.readOnly);
}

function toEntityFieldSpec(field: FieldSpec): EntityFieldSpec {
  switch (field.kind) {
    case "text":
      return field.multiple
        ? { kind: "text[]", description: "Replaces the whole list; an empty one clears it." }
        : { kind: "text", description: "An empty string clears it." };
    case "number":
      return {
        kind: "number",
        description:
          field.key === "mnt_duration" ? "In minutes; null clears it." : "Null clears it.",
      };
    case "date":
      return { kind: "date", description: "Null clears it." };
    case "datetime":
      return { kind: "datetime", description: "Local time; null clears it." };
    case "checkbox":
      return { kind: "checkbox", description: "" };
    case "choice":
      return {
        kind: "choice",
        values: field.choices,
        clearable: true,
        description: "Unset by default; null clears it.",
      };
    case "link":
      return field.multiple
        ? {
            kind: "link[]",
            target: field.target,
            description:
              "Replaces the whole list; an empty one clears it. To keep a link that has no type, send its link text.",
          }
        : { kind: "link", target: field.target, description: "Null unlinks." };
  }
}

function buildEntitySchema(type: AtlasEntityType): Record<string, EntityFieldSpec> {
  return {
    title: { kind: "text", description: "Name; required on create." },
    ...Object.fromEntries(
      editableFields(type).map((field) => [fieldName(field.key), toEntityFieldSpec(field)]),
    ),
    body: {
      kind: "text",
      description: "Markdown note body. On update it replaces the whole body.",
    },
  };
}

const ENTITY_SCHEMAS = Object.fromEntries(
  ATLAS_ENTITY_TYPES.map((type) => [type, buildEntitySchema(type)]),
) as Record<AtlasEntityType, Record<string, EntityFieldSpec>>;

function toIsoOrNull(value: unknown): string | null {
  const date = new Date(typeof value === "string" ? value : Number.NaN);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function createAtlasApi({
  objects,
  graph,
  vault,
  resolveLink,
  indexTimeoutMs = INDEX_TIMEOUT_MS,
}: AtlasApiOptions): AtlasApi {
  /** One write at a time: two creates at once would pick the same id. */
  let lastWrite: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(write: () => Promise<T>): Promise<T> => {
    const result = lastWrite.then(write, write);
    lastWrite = result;
    return result;
  };

  const isApiVisible = (object: AtlasObject) =>
    MINUTIAE_OBJECT_TYPES[object.type].api && !isInSecretsFolder(object.path);

  const visible = (type?: AtlasObject["type"]) => objects.list(type).filter(isApiVisible);

  const findUnique = (type: AtlasObject["type"] | undefined, id: string): AtlasObject | null => {
    const matches = visible(type).filter((object) => object.id === id);
    if (matches.length > 1) {
      const paths = matches.map((object) => object.path).join(", ");
      throw new Error(`More than one note has the id ${id}: ${paths}. Rename one of them.`);
    }
    return matches[0] ?? null;
  };

  const linkedObject = (value: unknown, sourcePath: string): AtlasObject | null => {
    const linktext = parseWikilink(value)?.linktext;
    const path = linktext ? resolveLink(linktext, sourcePath) : null;
    const object = path ? objects.get(path) : null;
    return object && isApiVisible(object) ? object : null;
  };

  const validate = (
    type: AtlasEntityType,
    fields: Record<string, unknown>,
    mode: "create" | "update",
  ) => {
    validateEntityFields(type, ENTITY_SCHEMAS[type], fields, mode, (target) =>
      visible(target as AtlasObject["type"] | undefined),
    );
    if (typeof fields.title === "string" && !sanitizeFileName(fields.title)) {
      throw new Error('"title" has no character that a file name can hold; nothing was changed.');
    }
  };

  const readLink = (value: unknown, sourcePath: string): AtlasEntityRef => {
    const target = linkedObject(value, sourcePath);
    if (target) return { type: target.type, id: target.id, title: target.title };
    const link = String(value);
    const name = (parseWikilink(value)?.linktext ?? link).split("/").pop()!;
    return { type: null, ...parseObjectFileName(name), link };
  };

  const readField = (field: FieldSpec, object: AtlasObject): unknown => {
    const value = object.frontmatter[field.key];
    if (field.kind === "link") {
      const refs = toValueList(value).map((item) => readLink(item, object.path));
      return field.multiple ? refs : (refs[0] ?? null);
    }
    if (field.kind === "text" && field.multiple) return toValueList(value).map(String);
    return value ?? null;
  };

  /** An item the note holds already stays as written, alias included. */
  const toStoredLink = (
    item: string,
    target: AtlasObject["type"] | undefined,
    sourcePath: string,
    current: readonly unknown[],
  ): string => {
    const kept = current.find(
      (link) => link === item || linkedObject(link, sourcePath)?.id === item,
    );
    if (typeof kept === "string") return kept;
    return toWikilink(vault.linktext(findUnique(target, item)!.path, sourcePath));
  };

  /** `value` has passed validateEntityFields; `current` is what the note holds now. */
  const toStored = (
    field: FieldSpec,
    value: unknown,
    sourcePath: string,
    current: readonly unknown[],
  ): FrontmatterValue | undefined => {
    if (value === null) return undefined;
    if (field.kind === "number") return Number(value);
    if (field.kind === "checkbox") return String(value) === "true";
    const toItem = (item: string) =>
      field.kind === "link"
        ? toStoredLink(item, field.target as AtlasObject["type"] | undefined, sourcePath, current)
        : item.trim();
    if (Array.isArray(value)) {
      const items = [...new Set((value as string[]).map(toItem))].filter(Boolean);
      return items.length > 0 ? items : undefined;
    }
    return toItem(value as string) || undefined;
  };

  const givenFields = (type: AtlasEntityType, fields: Record<string, unknown>) =>
    editableFields(type).filter((field) => fieldName(field.key) in fields);

  const toFrontmatterChanges = (
    type: AtlasEntityType,
    fields: Record<string, unknown>,
    sourcePath: string,
    frontmatter: Record<string, unknown> = {},
  ): FrontmatterChanges =>
    Object.fromEntries(
      givenFields(type, fields).map((field) => {
        const current = toValueList(frontmatter[field.key]);
        return [field.key, toStored(field, fields[fieldName(field.key)], sourcePath, current)];
      }),
    );

  /** Links sent back as the note holds them have no id to check. */
  const withoutKeptLinks = (
    type: AtlasEntityType,
    fields: Record<string, unknown>,
    object: AtlasObject,
  ): Record<string, unknown> => {
    const rest = { ...fields };
    for (const field of givenFields(type, fields)) {
      if (field.kind !== "link") continue;
      const name = fieldName(field.key);
      const value = fields[name];
      const current = toValueList(object.frontmatter[field.key]);
      if (Array.isArray(value)) rest[name] = value.filter((item) => !current.includes(item));
      else if (!field.multiple && current.includes(value)) rest[name] = null;
    }
    return rest;
  };

  const summarize = (type: AtlasEntityType, object: AtlasObject): AtlasEntitySummary => ({
    type,
    id: object.id,
    title: object.title,
    filePath: object.path,
    createdAt: toIsoOrNull(object.frontmatter[SHARED_FRONTMATTER_KEYS.created]),
    ...Object.fromEntries(
      editableFields(type).map((field) => [fieldName(field.key), readField(field, object)]),
    ),
  });

  const incomingRefs = (path: string): AtlasIncomingRef[] =>
    graph.incoming(path).flatMap((edge) => {
      const source = objects.get(edge.from);
      if (!source || !isApiVisible(source)) return [];
      const { type, id, title } = refOf(source);
      return [{ type, id, title, field: edge.key === null ? null : fieldName(edge.key) }];
    });

  const detail = async (
    type: AtlasEntityType,
    object: AtlasObject,
  ): Promise<AtlasEntityDetail> => ({
    ...summarize(type, object),
    body: extractNoteBody(await vault.readNote(object.path)),
    linkedFrom: incomingRefs(object.path),
  });

  /**
   * Obsidian indexes a note some time after it is written. Waiting lets the next call see this
   * write; if it takes too long, the result is built from what was written.
   */
  const afterIndexing = (
    written: Omit<AtlasObject, "frontmatter">,
    changes: FrontmatterChanges,
  ): Promise<AtlasObject> => {
    const indexed = (): AtlasObject | null => {
      const object = objects.get(written.path);
      const isCurrent = Object.entries(changes).every(
        ([key, value]) => JSON.stringify(object?.frontmatter[key]) === JSON.stringify(value),
      );
      return object && isCurrent ? object : null;
    };
    const current = indexed();
    if (current) return Promise.resolve(current);
    return new Promise((resolve) => {
      const finish = (object: AtlasObject) => {
        clearTimeout(timer);
        unsubscribe();
        resolve(object);
      };
      const timer = setTimeout(() => {
        const frontmatter = { ...objects.get(written.path)?.frontmatter, ...changes };
        finish({ ...written, frontmatter });
      }, indexTimeoutMs);
      const unsubscribe = objects.subscribe(() => {
        const object = indexed();
        if (object) finish(object);
      });
    });
  };

  return {
    version: 1,
    entitySchemas: ENTITY_SCHEMAS,

    listEntities(type, filter = {}) {
      const status = parseStatusFilter(type, ENTITY_SCHEMAS[type], filter.status, null);
      return visible(type)
        .map((object) => summarize(type, object))
        .filter((entity) => status === null || entity.status === status);
    },

    async getEntity(type, id) {
      const object = findUnique(type, id);
      return object ? detail(type, object) : null;
    },

    createEntity: (type, fields) =>
      inTurn(async () => {
        validate(type, fields, "create");
        const changes = toFrontmatterChanges(type, fields, `${objectTypeFolder(type)}/`);
        const prefill = Object.fromEntries(
          Object.entries(changes).filter(([, value]) => value !== undefined),
        ) as Record<string, FrontmatterValue>;
        const body = typeof fields.body === "string" ? normalizeNoteBody(fields.body) : undefined;
        const created = await createObject(
          vault,
          type,
          fields.title as string,
          prefill,
          Date.now(),
          body,
        );
        return detail(type, await afterIndexing(created, prefill));
      }),

    updateEntity: (type, id, fields) =>
      inTurn(async () => {
        const object = findUnique(type, id);
        if (!object) return null;
        validate(type, withoutKeptLinks(type, fields, object), "update");
        const changes = toFrontmatterChanges(type, fields, object.path, object.frontmatter);
        const newPath =
          typeof fields.title === "string" ? titleRenamePath(object, fields.title) : null;
        const path = newPath ?? object.path;
        if (newPath && vault.hasPath(newPath)) {
          throw new Error(`"${newPath}" already exists; nothing was changed.`);
        }

        if (newPath) await vault.renameNote(object.path, newPath);
        if (Object.keys(changes).length > 0) {
          await vault.updateFrontmatter(path, (frontmatter) => {
            for (const [key, value] of Object.entries(changes)) {
              if (value === undefined) delete frontmatter[key];
              else frontmatter[key] = value;
            }
          });
        }
        if (typeof fields.body === "string") {
          const body = fields.body;
          await vault.processNote(path, (content) => replaceNoteBody(content, body));
        }
        const basename = path.split("/").pop()!.replace(/\.md$/, "");
        const title = parseObjectFileName(basename).title;
        return detail(type, await afterIndexing({ ...object, path, basename, title }, changes));
      }),

    deleteEntity: (type, id) =>
      inTurn(async () => {
        const object = findUnique(type, id);
        if (!object) return false;
        await vault.trashNote(object.path);
        return true;
      }),
  };
}
