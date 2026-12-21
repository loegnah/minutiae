import {
  addObjectManifestUser,
  objectManifestPath,
  objectTypeFolder,
  parseObjectManifest,
  serializeObjectManifest,
} from "@minutiae/shared/objectFolders";

import { type ObjectType, TRACKER_SHARED_TYPES, TYPE_SCHEMAS } from "./schema";

/** The name Atlas adds to `usedBy` in each type folder's object.json. */
export const ATLAS_OBJECT_USER = "atlas";

/** Paths are vault-relative; keeps Obsidian out of the logic below. */
export interface ManifestStore {
  exists(path: string): Promise<boolean>;
  read(path: string): Promise<string>;
  write(path: string, content: string): Promise<void>;
}

export interface ManifestRegistration {
  updated: ObjectType[];
  /** object.json files that are not valid; they are left as they are. */
  invalid: ObjectType[];
}

/**
 * Lists Atlas in the object.json of every type it shares with the tracker. A missing
 * object.json is created only when its folder exists; other fields stay as found.
 */
export async function registerAtlasInSharedTypes(
  store: ManifestStore,
  types: readonly ObjectType[] = TRACKER_SHARED_TYPES,
): Promise<ManifestRegistration> {
  const result: ManifestRegistration = { updated: [], invalid: [] };
  for (const type of types) {
    const path = objectManifestPath(type);
    const hasManifest = await store.exists(path);
    if (!hasManifest && !(await store.exists(objectTypeFolder(type)))) continue;

    const manifest = hasManifest ? parseObjectManifest(await store.read(path)) : null;
    if (hasManifest && manifest === null) {
      result.invalid.push(type);
      continue;
    }
    const withAtlas = addObjectManifestUser(manifest, ATLAS_OBJECT_USER);
    if (!withAtlas) continue;
    const next = hasManifest ? withAtlas : { ...withAtlas, idPrefix: TYPE_SCHEMAS[type].idPrefix };
    await store.write(path, serializeObjectManifest(next));
    result.updated.push(type);
  }
  return result;
}
