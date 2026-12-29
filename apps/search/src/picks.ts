import { foldText, toKeystrokes } from "@minutiae/shared/keystrokes";

const HALF_LIFE_MS = 14 * 24 * 60 * 60 * 1000;
/** A single pick fades below this after about three months. */
const FORGET_BELOW = 0.01;
const QUERY_BOOST = 60;
const NOTE_BOOST = 10;
const RELATED_QUERY_WEIGHT = 0.5;

/** How often a note was picked for one query; `query` is empty for picks from the suggestions. */
export interface PickRecord {
  path: string;
  query: string;
  /** Halves every two weeks from `at` on. */
  score: number;
  at: number;
}

function isPickRecord(value: unknown): value is PickRecord {
  if (!value || typeof value !== "object") return false;
  const { path, query, score, at } = value as Record<string, unknown>;
  return (
    typeof path === "string" &&
    typeof query === "string" &&
    Number.isFinite(score) &&
    Number.isFinite(at)
  );
}

function decayed(record: PickRecord, now: number): number {
  return record.score * 2 ** (-Math.max(0, now - record.at) / HALF_LIFE_MS);
}

function queryKey(query: string): string {
  return toKeystrokes(foldText(query.trim()));
}

/** Grows toward 1 with every pick, so no note can run away from the text match. */
function saturate(score: number): number {
  return 1 - 2 ** -score;
}

export function parsePicks(stored: unknown): PickRecord[] {
  return Array.isArray(stored) ? stored.filter(isPickRecord) : [];
}

export function recordPick(
  picks: readonly PickRecord[],
  path: string,
  query: string,
  now: number,
): PickRecord[] {
  const key = queryKey(query);
  const kept: PickRecord[] = [];
  let score = 1;
  for (const pick of picks) {
    if (pick.path === path && pick.query === key) score += decayed(pick, now);
    else if (decayed(pick, now) >= FORGET_BELOW) kept.push(pick);
  }
  kept.push({ path, query: key, score, at: now });
  return kept;
}

export function renamePicks(
  picks: readonly PickRecord[],
  oldPath: string,
  path: string,
): PickRecord[] {
  return picks.map((pick) => (pick.path === oldPath ? { ...pick, path } : pick));
}

/** How often each note was picked lately, whatever the query was. */
export function pickFrequency(picks: readonly PickRecord[], now: number): Map<string, number> {
  const scores = new Map<string, number>();
  for (const pick of picks) {
    scores.set(pick.path, (scores.get(pick.path) ?? 0) + decayed(pick, now));
  }
  return scores;
}

/** Points each note earns for this query; picks for the same query count far more than others. */
export function pickBoosts(
  picks: readonly PickRecord[],
  query: string,
  now: number,
): Map<string, number> {
  const key = queryKey(query);
  const forQuery = new Map<string, number>();
  for (const pick of picks) {
    if (!pick.query || !(pick.query.startsWith(key) || key.startsWith(pick.query))) continue;
    const weight = pick.query === key ? 1 : RELATED_QUERY_WEIGHT;
    forQuery.set(pick.path, (forQuery.get(pick.path) ?? 0) + weight * decayed(pick, now));
  }
  const boosts = new Map<string, number>();
  for (const [path, frequency] of pickFrequency(picks, now)) {
    boosts.set(
      path,
      QUERY_BOOST * saturate(forQuery.get(path) ?? 0) + NOTE_BOOST * saturate(frequency),
    );
  }
  return boosts;
}
