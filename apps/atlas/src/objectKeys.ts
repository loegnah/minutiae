import { parseObjectFileName } from "@minutiae/shared/objectIds";

import type { AtlasObject, ObjectIndex } from "./objectIndex";

/** The id, which a new title does not change; the path for a note without an id. */
export function objectKeyOf(path: string): string {
  const basename = path.replace(/^.*\//, "").replace(/\.md$/, "");
  return parseObjectFileName(basename).id ?? path;
}

export function parseObjectKeys(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter((key): key is string => typeof key === "string" && key !== ""))];
}

/** An ordered list of objects, such as the favorites; `onChange` receives the keys to save. */
export class ObjectKeys {
  constructor(
    private keys: readonly string[],
    private readonly onChange: (keys: readonly string[]) => void,
  ) {}

  has(path: string): boolean {
    return this.keys.includes(objectKeyOf(path));
  }

  /** The objects in list order. A key without an object stays: its note may not be synced yet. */
  resolve(objects: Pick<ObjectIndex, "list">): AtlasObject[] {
    const byKey = new Map(objects.list().map((object) => [objectKeyOf(object.path), object]));
    return this.keys.flatMap((key) => byKey.get(key) ?? []);
  }

  toggle(path: string): void {
    const key = objectKeyOf(path);
    this.set(this.has(path) ? this.keys.filter((item) => item !== key) : [...this.keys, key]);
  }

  /** Moves the object to the front and keeps at most `limit` keys. */
  touch(path: string, limit: number): void {
    const key = objectKeyOf(path);
    if (this.keys[0] === key) return;
    this.set([key, ...this.keys.filter((item) => item !== key)].slice(0, limit));
  }

  rename(oldPath: string, newPath: string): void {
    const [oldKey, newKey] = [objectKeyOf(oldPath), objectKeyOf(newPath)];
    if (oldKey === newKey || !this.keys.includes(oldKey)) return;
    this.set([...new Set(this.keys.map((key) => (key === oldKey ? newKey : key)))]);
  }

  /** Takes over keys that were saved elsewhere, so there is nothing to save. */
  replace(keys: readonly string[]): void {
    this.keys = keys;
  }

  private set(keys: readonly string[]): void {
    this.keys = keys;
    this.onChange(keys);
  }
}
