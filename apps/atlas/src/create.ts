import { FRONTMATTER_KEY_PREFIX, SHARED_FRONTMATTER_KEYS } from "@minutiae/shared/frontmatterKeys";
import {
  addObjectManifestIdPrefix,
  addObjectManifestUser,
  objectIdPrefix,
  objectManifestPath,
  objectTypeFolder,
  parseObjectManifest,
  secretTypeFolder,
  serializeObjectManifest,
} from "@minutiae/shared/objectFolders";
import { buildObjectFileName, nextObjectId, sanitizeFileName } from "@minutiae/shared/objectIds";

import { ATLAS_OBJECT_USER, type ManifestStore } from "./objectManifest";
import { type ObjectType, TYPE_SCHEMAS } from "./schema";

/** Paths are vault-relative; keeps Obsidian out of the logic below. */
export interface ObjectVault extends ManifestStore {
  ensureFolder(path: string): Promise<void>;
  /** Basenames of every note below `folder`, subfolders included. */
  basenamesUnder(folder: string): string[];
  hasPath(path: string): boolean;
  createNote(path: string, content: string): Promise<void>;
}

export type FrontmatterValue = string | number | boolean | readonly string[];

/** Frontmatter values a new object starts with besides `mnt_object` and `mnt_created`. */
export type Prefill = Readonly<Record<string, FrontmatterValue>>;

/** What a new object needs; a missing title means the user is asked. */
export interface CreatePlan {
  type: ObjectType;
  title?: string;
  /** Suggested title when the user is asked. */
  titleHint?: string;
  prefill: Prefill;
  secret?: boolean;
}

export interface CreatedObject {
  type: ObjectType;
  path: string;
  id: string;
  /** The title as it is in the file name. */
  title: string;
  basename: string;
}

export function toLinkValue(linktext: string): string {
  return `[[${linktext}]]`;
}

/** Local `YYYY-MM-DDTHH:mm:ss`, the shape the tracker writes for `mnt_created`. */
export function formatCreatedAt(epochMs: number): string {
  const date = new Date(epochMs);
  const pad = (value: number) => String(value).padStart(2, "0");
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  );
}

const YAML_UNSAFE_PATTERN = /(^[\s-?:,[\]{}#&*!|>'"%@`]|[:#\n\r\t]|^\s*$|\s$)/;
const YAML_LITERAL_PATTERN = /^(true|false|null|~|[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?)$/i;
const TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/;

function yamlScalar(value: string): string {
  if (TIMESTAMP_PATTERN.test(value)) return value;
  return YAML_UNSAFE_PATTERN.test(value) || YAML_LITERAL_PATTERN.test(value)
    ? JSON.stringify(value)
    : value;
}

export function serializeObjectNote(
  frontmatter: Readonly<Record<string, FrontmatterValue>>,
  body: string,
): string {
  const lines = ["---"];
  for (const [key, value] of Object.entries(frontmatter)) {
    if (typeof value === "string") lines.push(`${key}: ${yamlScalar(value)}`);
    else if (typeof value !== "object") lines.push(`${key}: ${value}`);
    else if (value.length === 0) lines.push(`${key}: []`);
    else lines.push(`${key}:`, ...value.map((item) => `  - ${yamlScalar(item)}`));
  }
  lines.push("---");
  const text = body.trimEnd();
  return text ? `${lines.join("\n")}\n\n${text}\n` : `${lines.join("\n")}\n`;
}

/** The note a new object of `type` starts as: its keys, then `body` or the type's default one. */
export function buildObjectNote(
  type: ObjectType,
  createdAt: number,
  prefill: Prefill,
  body: string = TYPE_SCHEMAS[type].defaultBody,
): string {
  const frontmatter: Record<string, FrontmatterValue> = {
    [SHARED_FRONTMATTER_KEYS.object]: type,
    [SHARED_FRONTMATTER_KEYS.created]: formatCreatedAt(createdAt),
  };
  for (const [key, value] of Object.entries(prefill)) {
    const isEmpty = (typeof value === "string" || Array.isArray(value)) && value.length === 0;
    if (key.startsWith(FRONTMATTER_KEY_PREFIX) && !(key in frontmatter) && !isEmpty) {
      frontmatter[key] = value;
    }
  }
  return serializeObjectNote(frontmatter, body);
}

/**
 * Makes the type folder and its object.json when they are missing and lists Atlas in it.
 * Returns the prefix new ids use; an object.json that cannot be read is left alone.
 */
export async function prepareTypeFolder(vault: ObjectVault, type: ObjectType): Promise<string> {
  const fallback = TYPE_SCHEMAS[type].idPrefix;
  await vault.ensureFolder(objectTypeFolder(type));
  const path = objectManifestPath(type);
  const exists = await vault.exists(path);
  const current = exists ? parseObjectManifest(await vault.read(path)) : null;
  if (exists && current === null) return fallback;

  let manifest = current ?? { usedBy: [] };
  manifest = addObjectManifestUser(manifest, ATLAS_OBJECT_USER) ?? manifest;
  manifest = addObjectManifestIdPrefix(manifest, fallback) ?? manifest;
  if (!exists || manifest !== current) await vault.write(path, serializeObjectManifest(manifest));
  return objectIdPrefix(manifest, fallback);
}

/** Reads the folder at call time, so call it right before the note is created. */
function allocateId(vault: ObjectVault, type: ObjectType, prefix: string, taken: string[]): string {
  return nextObjectId(prefix, [...vault.basenamesUnder(objectTypeFolder(type)), ...taken]);
}

function pathOfObject(type: ObjectType, id: string, title: string, secret = false): string {
  const folder = secret ? secretTypeFolder(type) : objectTypeFolder(type);
  return `${folder}/${buildObjectFileName(id, title)}`;
}

export async function createObject(
  vault: ObjectVault,
  type: ObjectType,
  title: string,
  prefill: Prefill = {},
  now: number = Date.now(),
  body?: string,
  secret = false,
): Promise<CreatedObject> {
  const cleanTitle = sanitizeFileName(title);
  if (!cleanTitle) throw new Error("Title is required.");
  const prefix = await prepareTypeFolder(vault, type);
  if (secret) await vault.ensureFolder(secretTypeFolder(type));

  // The path is checked again after the id is chosen: a note can appear between the two.
  const taken: string[] = [];
  for (;;) {
    const id = allocateId(vault, type, prefix, taken);
    const path = pathOfObject(type, id, cleanTitle, secret);
    if (vault.hasPath(path)) {
      taken.push(id);
      continue;
    }
    await vault.createNote(path, buildObjectNote(type, now, prefill, body));
    const basename = parseBasename(path);
    return { type, path, id, title: cleanTitle, basename };
  }
}

function parseBasename(path: string): string {
  return (path.split("/").pop() ?? path).replace(/\.md$/, "");
}

export type RetypePlan =
  | { ok: true; id: string; path: string }
  | { ok: false; reason: "empty-title" | "exists"; path: string };

/** Where a note goes when it becomes `type`; nothing is created. */
export async function planRetype(
  vault: ObjectVault,
  type: ObjectType,
  title: string,
  secret = false,
): Promise<RetypePlan> {
  const cleanTitle = sanitizeFileName(title);
  if (!cleanTitle) return { ok: false, reason: "empty-title", path: "" };
  const prefix = await prepareTypeFolder(vault, type);
  const id = allocateId(vault, type, prefix, []);
  const path = pathOfObject(type, id, cleanTitle, secret);
  return vault.hasPath(path) ? { ok: false, reason: "exists", path } : { ok: true, id, path };
}
