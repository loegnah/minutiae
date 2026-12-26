import { normalizePrefix } from "./objectIds";

export const MINUTIAE_ROOT_FOLDER = "minutiae";
export const OBJECT_ROOT_FOLDER = `${MINUTIAE_ROOT_FOLDER}/object`;
export const OBJECT_MANIFEST_FILE_NAME = "object.json";
/** Plugins read notes here like any other; the folder only marks what LLM tools must not read. */
export const SECRETS_FOLDER_NAME = "secrets";

/** Each object type has one folder, for example `minutiae/object/issue`. */
export function objectTypeFolder(type: string): string {
  return `${OBJECT_ROOT_FOLDER}/${type}`;
}

export function secretTypeFolder(type: string): string {
  return `${objectTypeFolder(type)}/${SECRETS_FOLDER_NAME}`;
}

export function objectManifestPath(type: string): string {
  return `${objectTypeFolder(type)}/${OBJECT_MANIFEST_FILE_NAME}`;
}

/** True at any depth below the type folder, `secrets/` included; paths are vault-relative. */
export function isInObjectTypeFolder(path: string, type: string): boolean {
  return path.startsWith(`${objectTypeFolder(type)}/`);
}

/** True for a note in a `secrets/` folder at any depth; an API that serves LLM tools must leave it out. */
export function isInSecretsFolder(path: string): boolean {
  return path.split("/").slice(0, -1).includes(SECRETS_FOLDER_NAME);
}

/** Moves a path inside `type`'s folder into or out of `secrets/`; null outside it or already there. */
export function secretTogglePath(path: string, type: string, secret: boolean): string | null {
  const prefix = `${objectTypeFolder(type)}/`;
  if (!path.startsWith(prefix)) return null;
  if (isInSecretsFolder(path) === secret) return null;
  const relative = path.slice(prefix.length);
  if (secret) return `${prefix}${SECRETS_FOLDER_NAME}/${relative}`;
  const segments = relative.split("/");
  const fileName = segments.pop()!;
  const kept = segments.filter((segment) => segment !== SECRETS_FOLDER_NAME);
  return `${prefix}${kept.length > 0 ? `${kept.join("/")}/` : ""}${fileName}`;
}

/** The path with any `secrets/` folder segments under `type` stripped; unchanged outside it. */
export function canonicalObjectPath(path: string, type: string): string {
  return secretTogglePath(path, type, false) ?? path;
}

/** `object.json` lists the plugins that use its type folder; other fields are kept as found. */
export interface ObjectManifest {
  usedBy: string[];
  /** Every plugin numbers new notes of the type with this, for example ISS -> ISS-23. */
  idPrefix?: string;
  [field: string]: unknown;
}

/** Null when the text is not a JSON object, `usedBy` is not a list of strings, or `idPrefix` is not a string. */
export function parseObjectManifest(text: string): ObjectManifest | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const fields = parsed as Record<string, unknown>;
  const usedBy = fields.usedBy ?? [];
  if (!Array.isArray(usedBy) || !usedBy.every((user) => typeof user === "string")) return null;
  if (fields.idPrefix !== undefined && typeof fields.idPrefix !== "string") return null;
  return { ...fields, usedBy: [...usedBy] };
}

export function serializeObjectManifest(manifest: ObjectManifest): string {
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

/** The manifest with `plugin` added to `usedBy`, or null when it is listed already. */
export function addObjectManifestUser(
  manifest: ObjectManifest | null,
  plugin: string,
): ObjectManifest | null {
  const current = manifest ?? { usedBy: [] };
  if (current.usedBy.includes(plugin)) return null;
  return { ...current, usedBy: [...current.usedBy, plugin] };
}

/** The manifest with `idPrefix` set to `prefix`, or null when it has a usable one already. */
export function addObjectManifestIdPrefix(
  manifest: ObjectManifest | null,
  prefix: string,
): ObjectManifest | null {
  const current = manifest ?? { usedBy: [] };
  if (normalizePrefix(current.idPrefix ?? "", "")) return null;
  return { ...current, idPrefix: normalizePrefix(prefix, "") };
}

/** The manifest's `idPrefix`, or `fallback` when it has none. */
export function objectIdPrefix(manifest: ObjectManifest | null, fallback: string): string {
  return normalizePrefix(manifest?.idPrefix ?? "", normalizePrefix(fallback, ""));
}
