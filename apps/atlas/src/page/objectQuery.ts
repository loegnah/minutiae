import type { AtlasObject } from "../objectIndex";
import type { ObjectType } from "../schema";

function matchRank(object: AtlasObject, query: string): number {
  const id = (object.id ?? "").toLowerCase();
  const title = object.title.toLowerCase();
  if (id.startsWith(query)) return 0;
  if (title.startsWith(query)) return 1;
  return id.includes(query) || title.includes(query) ? 2 : -1;
}

/** Objects of `target` whose id or title contains the query; prefix matches come first. */
export function filterPickerObjects(
  objects: readonly AtlasObject[],
  target: ObjectType | undefined,
  query: string,
): AtlasObject[] {
  const needle = query.trim().toLowerCase();
  return objects
    .filter((object) => !target || object.type === target)
    .map((object) => ({ object, rank: needle ? matchRank(object, needle) : 0 }))
    .filter(({ rank }) => rank >= 0)
    .sort((a, b) => a.rank - b.rank)
    .map(({ object }) => object);
}
