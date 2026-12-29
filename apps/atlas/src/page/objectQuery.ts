import { matchesTypeName, splitTypeFilter, typeQueryOf } from "@minutiae/shared/typeQuery";

import type { AtlasObject } from "../objectIndex";
import type { ObjectType } from "../schema";

/** Rows an object list shows at most; typing finds the rest. */
export const MAX_PICKER_RESULTS = 20;

/** A type offered for a `#` word; picking it narrows the list to that type. */
export interface TypeRow {
  typeRow: ObjectType;
  count: number;
}

export type PickerRow = AtlasObject | TypeRow;

export function isTypeRow(row: object): row is TypeRow {
  return "typeRow" in row;
}

/** The recent objects first, in their order, then the rest as they were. */
export function recentFirst<T extends { path: string }>(
  objects: readonly T[],
  recent: readonly { path: string }[],
): T[] {
  const order = new Map(recent.map((object, at) => [object.path, at]));
  const rankOf = (object: T) => order.get(object.path) ?? recent.length;
  return [...objects].sort((a, b) => rankOf(a) - rankOf(b));
}

/** The types of `objects` that match the `#` word at the end of the query; none without one. */
export function typeRows(objects: readonly { type: ObjectType }[], query: string): TypeRow[] {
  const typeQuery = typeQueryOf(query);
  if (typeQuery === null) return [];
  const counts = new Map<ObjectType, number>();
  for (const { type } of objects) counts.set(type, (counts.get(type) ?? 0) + 1);
  return [...counts]
    .filter(([type]) => matchesTypeName(type, typeQuery))
    .map(([type, count]) => ({ typeRow: type, count }));
}

/** The objects of the type a leading "#type " names, and the text left to search for. */
export function narrowByType<T extends { type: ObjectType }>(
  objects: readonly T[],
  query: string,
): { objects: readonly T[]; text: string } {
  const { type, text } = splitTypeFilter(query);
  return { objects: type ? objects.filter((object) => object.type === type) : objects, text };
}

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

/** What a link field lists; a field without a target also takes `#type`. */
export function pickerRows(
  objects: readonly AtlasObject[],
  target: ObjectType | undefined,
  query: string,
  recent: readonly AtlasObject[],
): PickerRow[] {
  const ordered = recentFirst(objects, recent);
  if (target) return filterPickerObjects(ordered, target, query);
  const types = typeRows(ordered, query);
  if (types.length > 0) return types;
  const narrowed = narrowByType(ordered, query);
  return filterPickerObjects(narrowed.objects, undefined, narrowed.text);
}

/** What an object popup lists, in the given order; with `byType` it also takes `#type`. */
export function chooserRows<T extends Pick<AtlasObject, "type" | "id" | "title">>(
  choices: readonly T[],
  query: string,
  byType: boolean,
): (T | TypeRow)[] {
  const types = byType ? typeRows(choices, query) : [];
  if (types.length > 0) return types;
  const { objects, text } = byType
    ? narrowByType(choices, query)
    : { objects: choices, text: query };
  const needle = text.trim().toLowerCase();
  return objects
    .filter(({ id, title }) => [id, title].filter(Boolean).join(" ").toLowerCase().includes(needle))
    .slice(0, MAX_PICKER_RESULTS);
}
