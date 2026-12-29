import { SHARED_FRONTMATTER_KEYS } from "@minutiae/shared/frontmatterKeys";
import { isInObjectTypeFolder } from "@minutiae/shared/objectFolders";
import { parseObjectFileName } from "@minutiae/shared/objectIds";

import { type ObjectType, isLinkableType, isObjectType } from "./schema";

/** A markdown note as the index sees it; paths are vault-relative. */
export interface IndexedFile {
  path: string;
  basename: string;
  frontmatter: Record<string, unknown> | null;
}

export interface AtlasObject {
  type: ObjectType;
  path: string;
  basename: string;
  /** Null when the file name does not start with an id. */
  id: string | null;
  /** The file name without its id. */
  title: string;
  frontmatter: Record<string, unknown>;
}

/** What a page keeps of another object: enough to name it and to open it. */
export type ObjectRef = Pick<AtlasObject, "type" | "path" | "id" | "title">;

export function refOf(object: AtlasObject): ObjectRef {
  return { type: object.type, path: object.path, id: object.id, title: object.title };
}

/** An object sits in its type's folder and names that type in `mnt_object`; both must agree. */
export function toAtlasObject(file: IndexedFile): AtlasObject | null {
  const type = file.frontmatter?.[SHARED_FRONTMATTER_KEYS.object];
  if (!file.frontmatter || !isObjectType(type) || !isInObjectTypeFolder(file.path, type)) {
    return null;
  }
  const { id, title } = parseObjectFileName(file.basename);
  return {
    type,
    path: file.path,
    basename: file.basename,
    id,
    title,
    frontmatter: file.frontmatter,
  };
}

function compareObjects(a: AtlasObject, b: AtlasObject): number {
  const byId = (a.id ?? "").localeCompare(b.id ?? "", undefined, {
    numeric: true,
    sensitivity: "base",
  });
  return byId || a.title.localeCompare(b.title);
}

export class ObjectIndex {
  private readonly objects = new Map<string, AtlasObject>();
  private readonly listeners = new Set<() => void>();
  private sorted: AtlasObject[] | null = null;

  /** Replaces everything; the files come from a full vault scan. */
  rebuild(files: readonly IndexedFile[]): void {
    this.objects.clear();
    for (const file of files) {
      const object = toAtlasObject(file);
      if (object) this.objects.set(object.path, object);
    }
    this.changed();
  }

  /** For a file that was added or whose metadata changed. */
  upsert(file: IndexedFile): void {
    if (this.apply(file)) this.changed();
  }

  remove(path: string): void {
    if (this.objects.delete(path)) this.changed();
  }

  rename(oldPath: string, file: IndexedFile): void {
    const removed = this.objects.delete(oldPath);
    if (this.apply(file) || removed) this.changed();
  }

  get(path: string): AtlasObject | null {
    return this.objects.get(path) ?? null;
  }

  /** Sorted by id, then title. */
  list(type?: ObjectType): readonly AtlasObject[] {
    this.sorted ??= [...this.objects.values()].sort(compareObjects);
    return type ? this.sorted.filter((object) => object.type === type) : this.sorted;
  }

  /** What a picker or a search over all objects offers. */
  linkable(): readonly AtlasObject[] {
    return this.list().filter((object) => isLinkableType(object.type));
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** True when the index changed: the file is an object now, or was one before. */
  private apply(file: IndexedFile): boolean {
    const object = toAtlasObject(file);
    if (object) {
      this.objects.set(object.path, object);
      return true;
    }
    return this.objects.delete(file.path);
  }

  private changed(): void {
    this.sorted = null;
    for (const listener of this.listeners) listener();
  }
}
