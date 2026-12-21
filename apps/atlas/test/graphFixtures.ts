import { type GraphFile, ObjectGraph } from "../src/objectGraph";
import { type AtlasObject, ObjectIndex } from "../src/objectIndex";
import type { ObjectType } from "../src/schema";

export interface NoteSpec {
  /** Link text per frontmatter key; a list is reported as "key.0", "key.1" like Obsidian does. */
  links?: Record<string, string | string[]>;
  fields?: Record<string, unknown>;
  body?: string[];
  listItems?: { line: number; task?: string }[];
}

export function pathOf(type: ObjectType, name: string): string {
  return "minutiae/object/" + type + "/" + name + ".md";
}

export function note(type: ObjectType, name: string, spec: NoteSpec = {}): GraphFile {
  const frontmatterLinks = Object.entries(spec.links ?? {}).flatMap(([key, value]) =>
    Array.isArray(value)
      ? value.map((link, at) => ({ key: key + "." + at, link }))
      : [{ key, link: value }],
  );
  return {
    path: pathOf(type, name),
    basename: name,
    frontmatter: { mnt_object: type, ...spec.fields },
    frontmatterLinks,
    links: (spec.body ?? []).map((link) => ({ link })),
    listItems: spec.listItems ?? [],
  };
}

export function resolverFor(files: readonly GraphFile[]) {
  return (linkpath: string): string | null =>
    files.find((file) => file.basename === linkpath)?.path ?? null;
}

export function setup(files: readonly GraphFile[]) {
  const index = new ObjectIndex();
  index.rebuild(files);
  const graph = new ObjectGraph(index, resolverFor(files));
  graph.rebuild(files);
  return { index, graph };
}

export function names(objects: readonly AtlasObject[]): string[] {
  return objects.map((object) => object.basename);
}
