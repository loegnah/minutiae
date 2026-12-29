import type { AtlasObject } from "./objectIndex";
import {
  MAX_PICKER_RESULTS,
  type PickerRow,
  narrowByType,
  recentFirst,
  typeRows,
} from "./page/objectQuery";

/** Longest query that still counts as a mention; a longer text after "@" is prose. */
const MAX_QUERY_LENGTH = 60;
/** Suggestions shown at most; the list is a menu, not a table. */
export const MAX_MENTION_RESULTS = MAX_PICKER_RESULTS;

export interface Mention {
  /** Column of the "@". */
  start: number;
  query: string;
}

/**
 * The "@query" that ends at the cursor. The "@" must start the line or follow whitespace, so
 * "a@b.com" is not a mention; the query may hold spaces but cannot start with one.
 */
export function detectMention(line: string, cursor: number): Mention | null {
  const before = line.slice(0, cursor);
  const at = before.lastIndexOf("@");
  if (at < 0) return null;
  if (at > 0 && !/\s/.test(before[at - 1])) return null;
  const query = before.slice(at + 1);
  if (query.length > MAX_QUERY_LENGTH || /^\s/.test(query)) return null;
  return { start: at, query };
}

/** Lower is better; null when the object does not match. */
function rankOf(object: AtlasObject, needle: string): number | null {
  const id = object.id?.toLowerCase() ?? "";
  const title = object.title.toLowerCase();
  if (id.startsWith(needle) || object.basename.toLowerCase().startsWith(needle)) return 0;
  if (title.startsWith(needle)) return 1;
  if (title.includes(needle) || id.includes(needle)) return 2;
  return null;
}

/** True when the id or the title contains the query; an empty query matches everything. */
export function matchesQuery(object: AtlasObject, query: string): boolean {
  return rankOf(object, query.trim().toLowerCase()) !== null;
}

/** ID prefix first, then title prefix, then contains; ties keep the index order. */
export function rankObjects(objects: readonly AtlasObject[], query: string): AtlasObject[] {
  const needle = query.toLowerCase();
  return objects
    .flatMap((object, order) => {
      const rank = rankOf(object, needle);
      return rank === null ? [] : [{ object, rank, order }];
    })
    .sort((a, b) => a.rank - b.rank || a.order - b.order)
    .map(({ object }) => object);
}

export function rankMentions(objects: readonly AtlasObject[], query: string): AtlasObject[] {
  return rankObjects(objects, query).slice(0, MAX_MENTION_RESULTS);
}

/** What "@query" lists: types for a `#` word, else the objects, recent ones first. */
export function mentionRows(
  objects: readonly AtlasObject[],
  query: string,
  recent: readonly AtlasObject[],
): PickerRow[] {
  const ordered = recentFirst(objects, recent);
  const types = typeRows(ordered, query);
  if (types.length > 0) return types;
  const narrowed = narrowByType(ordered, query);
  return rankMentions(narrowed.objects, narrowed.text);
}

/** What replaces "@query" in the note. */
export function mentionLink(linktext: string, title: string): string {
  return `[[${linktext}|${title}]]`;
}
