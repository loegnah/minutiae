import { foldText, keystrokeOwners, toKeystrokes } from "@minutiae/shared/keystrokes";
import type { MinutiaeObjectType } from "@minutiae/shared/objectTypes";

export interface SearchNote {
  path: string;
  id: string | null;
  title: string;
  /** Null for a note that is not a typed object. */
  type: MinutiaeObjectType | null;
  parentPath: string | null;
  mtime: number;
  body: string;
}

/** Character offsets, `end` exclusive. */
export interface TextRange {
  start: number;
  end: number;
}

export interface Excerpt {
  text: string;
  ranges: TextRange[];
}

export interface SearchHit {
  note: SearchNote;
  /** Titles of the notes above this one, outermost first. */
  trail: string[];
  titleRanges: TextRange[];
  /** Only when a word was found in the body alone. */
  excerpt: Excerpt | null;
}

export interface SearchResult {
  hits: SearchHit[];
  total: number;
}

export interface Suggestions {
  /** Paths, most recent first. */
  recent: readonly string[];
  frequency: ReadonlyMap<string, number>;
  /** The note already on screen. */
  exclude: string | null;
}

interface Field {
  text: string;
  keys: string;
}

interface Entry {
  note: SearchNote;
  trail: string[];
  title: Field;
  trailField: Field;
  id: string | null;
  body: string;
}

const POINTS = {
  exact: 1000,
  id: 100,
  idStart: 50,
  title: 40,
  titleWordStart: 50,
  titleStart: 60,
  /** Taken off a title or trail match that only fits as unfinished Hangul. */
  unfinished: 5,
  trail: 20,
  heading: 14,
  body: 10,
};
const EXCERPT_BEFORE = 30;
const EXCERPT_AFTER = 70;
const KEYS_PER_TYPO = 4;
const MAX_TYPOS = 2;
const WORD_CHAR = /[\p{L}\p{N}]/u;

function toField(text: string): Field {
  const folded = foldText(text);
  return { text: folded, keys: toKeystrokes(folded) };
}

function isWordStart(text: string, index: number): boolean {
  return index === 0 || !WORD_CHAR.test(text[index - 1]);
}

function scoreTitle({ text, keys }: Field, term: Field): number {
  const index = text.indexOf(term.text);
  if (index === 0) return POINTS.titleStart;
  if (index > 0) return isWordStart(text, index) ? POINTS.titleWordStart : POINTS.title;
  const keyIndex = keys.indexOf(term.keys);
  if (keyIndex < 0) return 0;
  return (keyIndex === 0 ? POINTS.titleStart : POINTS.title) - POINTS.unfinished;
}

function scoreTrail({ text, keys }: Field, term: Field): number {
  if (text.includes(term.text)) return POINTS.trail;
  return keys.includes(term.keys) ? POINTS.trail - POINTS.unfinished : 0;
}

/** "ISS-25", "iss25" and "25" all name ISS-25; letters alone would match every note of a type. */
function scoreId(id: string | null, term: string): number {
  if (!id || !/\d/.test(term)) return 0;
  const compact = id.replace("-", "");
  const wanted = term.replace("-", "");
  if (compact === wanted) return POINTS.id;
  if (id.slice(id.indexOf("-") + 1) === wanted || compact.startsWith(wanted)) return POINTS.idStart;
  return 0;
}

function scoreBody(body: string, term: string): number {
  const index = body.indexOf(term);
  if (index < 0) return 0;
  return body[body.lastIndexOf("\n", index) + 1] === "#" ? POINTS.heading : POINTS.body;
}

/** The fewest edits that turn `term` into some part of `keys`. */
function typosIn(keys: string, term: string): number {
  let previous = Array.from({ length: keys.length + 1 }, () => 0);
  for (let i = 1; i <= term.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= keys.length; j += 1) {
      row[j] = Math.min(
        previous[j] + 1,
        row[j - 1] + 1,
        previous[j - 1] + (term[i - 1] === keys[j - 1] ? 0 : 1),
      );
    }
    previous = row;
  }
  return Math.min(...previous);
}

function rangeIn({ text, keys }: Field, term: Field): TextRange | null {
  const index = text.indexOf(term.text);
  if (index >= 0) return { start: index, end: index + term.text.length };
  const keyIndex = keys.indexOf(term.keys);
  if (keyIndex < 0) return null;
  const owners = keystrokeOwners(text);
  return { start: owners[keyIndex], end: owners[keyIndex + term.keys.length - 1] + 1 };
}

/** Sorted and without overlaps, as rendering needs them. */
function mergeRanges(ranges: TextRange[]): TextRange[] {
  const merged: TextRange[] = [];
  for (const range of ranges.sort((a, b) => a.start - b.start)) {
    const last = merged[merged.length - 1];
    if (last && range.start <= last.end) last.end = Math.max(last.end, range.end);
    else merged.push({ ...range });
  }
  return merged;
}

function excerptAround(body: string, folded: string, term: string): Excerpt | null {
  const index = folded.indexOf(term);
  if (index < 0) return null;
  const lineStart = body.lastIndexOf("\n", index - 1) + 1;
  const lineEnd = body.indexOf("\n", index);
  const start = Math.max(lineStart, index - EXCERPT_BEFORE);
  const end = Math.min(lineEnd < 0 ? body.length : lineEnd, index + term.length + EXCERPT_AFTER);
  const prefix = start > lineStart ? "…" : "";
  const from = index - start + prefix.length;
  return {
    text:
      prefix + body.slice(start, end) + (end < (lineEnd < 0 ? body.length : lineEnd) ? "…" : ""),
    ranges: [{ start: from, end: from + term.length }],
  };
}

/**
 * Searches a snapshot of the notes by scanning all of them.
 * shortcut: no inverted index, worth one when a scan no longer fits in a keystroke (~10,000 notes).
 */
export class SearchEngine {
  private readonly entries: Entry[];

  constructor(notes: readonly SearchNote[]) {
    const byPath = new Map(notes.map((note) => [note.path, note]));
    this.entries = notes.map((note) => {
      const trail = trailOf(note, byPath);
      return {
        note,
        trail,
        title: toField(note.title),
        trailField: toField(trail.join("\n")),
        id: note.id?.toLowerCase() ?? null,
        body: foldText(note.body),
      };
    });
  }

  /** The types that have notes, most notes first. */
  typeCounts(): [MinutiaeObjectType, number][] {
    const counts = new Map<MinutiaeObjectType, number>();
    for (const { note } of this.entries) {
      if (note.type) counts.set(note.type, (counts.get(note.type) ?? 0) + 1);
    }
    return [...counts].sort((a, b) => b[1] - a[1]);
  }

  /** Notes that have every word; near misses in the title only when there are none. */
  search(
    query: string,
    type: MinutiaeObjectType | null,
    boosts: ReadonlyMap<string, number>,
    limit: number,
  ): SearchResult {
    const wanted = foldText(query.trim());
    const terms = wanted.split(/\s+/).filter(Boolean).map(toField);
    if (terms.length === 0) return { hits: [], total: 0 };
    const entries = this.ofType(type);
    let scored = scoreAll(entries, (entry) => scoreEntry(entry, terms, wanted));
    if (scored.length === 0) scored = scoreAll(entries, (entry) => scoreTypos(entry, terms));
    for (const item of scored) item.score += boosts.get(item.entry.note.path) ?? 0;
    return {
      hits: topEntries(scored, limit).map((entry) => toHit(entry, terms)),
      total: scored.length,
    };
  }

  /** What to offer before anything is typed: often picked and recently opened notes. */
  suggest(
    type: MinutiaeObjectType | null,
    { recent, frequency, exclude }: Suggestions,
    limit: number,
  ): SearchHit[] {
    const ranks = new Map(recent.map((path, index) => [path, 1 / (index + 1)]));
    const scored = this.ofType(type)
      .filter(({ note }) => note.path !== exclude)
      .map((entry) => ({
        entry,
        score: (frequency.get(entry.note.path) ?? 0) + (ranks.get(entry.note.path) ?? 0),
      }));
    return topEntries(scored, limit).map((entry) => toHit(entry, []));
  }

  private ofType(type: MinutiaeObjectType | null): Entry[] {
    return type ? this.entries.filter(({ note }) => note.type === type) : this.entries;
  }
}

/** A team holds nearly everything, so it is only named for the notes directly in it. */
function trailOf(note: SearchNote, byPath: ReadonlyMap<string, SearchNote>): string[] {
  const seen = new Set([note.path]);
  const trail: string[] = [];
  let parent = note.parentPath ? byPath.get(note.parentPath) : undefined;
  while (parent && !seen.has(parent.path) && !(parent.type === "team" && trail.length > 0)) {
    seen.add(parent.path);
    trail.unshift(parent.title);
    parent = parent.parentPath ? byPath.get(parent.parentPath) : undefined;
  }
  return trail;
}

interface ScoredEntry {
  entry: Entry;
  score: number;
}

function scoreAll(entries: readonly Entry[], score: (entry: Entry) => number): ScoredEntry[] {
  return entries.map((entry) => ({ entry, score: score(entry) })).filter((item) => item.score > 0);
}

function topEntries(scored: ScoredEntry[], limit: number): Entry[] {
  return scored
    .sort((a, b) => b.score - a.score || b.entry.note.mtime - a.entry.note.mtime)
    .slice(0, limit)
    .map(({ entry }) => entry);
}

/** 0 when a word is missing. */
function scoreEntry(entry: Entry, terms: readonly Field[], wanted: string): number {
  let sum = 0;
  for (const term of terms) {
    const score = Math.max(
      scoreId(entry.id, term.text),
      scoreTitle(entry.title, term),
      scoreTrail(entry.trailField, term),
      scoreBody(entry.body, term.text),
    );
    if (score === 0) return 0;
    sum += score;
  }
  const isExact = entry.title.text === wanted || entry.id === wanted;
  return sum / terms.length + (isExact ? POINTS.exact : 0);
}

function scoreTypos(entry: Entry, terms: readonly Field[]): number {
  let typos = 0;
  for (const term of terms) {
    const allowed = Math.min(MAX_TYPOS, Math.floor(term.keys.length / KEYS_PER_TYPO));
    const found = typosIn(entry.title.keys, term.keys);
    if (found > allowed) return 0;
    typos += found;
  }
  return 1 / (typos + 1);
}

function toHit(entry: Entry, terms: readonly Field[]): SearchHit {
  const titleRanges: TextRange[] = [];
  let excerpt: Excerpt | null = null;
  for (const term of terms) {
    const range = rangeIn(entry.title, term);
    if (range) titleRanges.push(range);
    else if (!scoreId(entry.id, term.text) && !scoreTrail(entry.trailField, term)) {
      excerpt ??= excerptAround(entry.note.body, entry.body, term.text);
    }
  }
  return { note: entry.note, trail: entry.trail, titleRanges: mergeRanges(titleRanges), excerpt };
}
