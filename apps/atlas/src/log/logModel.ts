import { isoDay, startOfDay } from "../home/time";
import type { HomeEnv } from "../home/types";
import { LOG_DOCUMENT_DAYS, type LogEntry, parseLogDocument } from "./logDocument";

/** `path` is the document the entry is in, which its links are resolved from. */
export interface ShownEntry extends LogEntry {
  path: string;
}

export interface LogDay {
  /** Local `YYYY-MM-DD`. */
  day: string;
  /** The day of the month, which the page shows large. */
  date: number;
  /** "오늘", "어제" or the day of the week. */
  name: string;
  /** "12월", with the year when it is another one. */
  month: string;
  isToday: boolean;
  entries: ShownEntry[];
}

/** The part of one document that is too old to show unasked. */
export interface LogFold {
  path: string;
  label: string;
  count: number;
  days: LogDay[];
}

export interface LogModel {
  folds: LogFold[];
  days: LogDay[];
  /** The document that new entries go to, or the last one. */
  latestPath: string | null;
  /** False while a document is still being read. */
  isComplete: boolean;
}

const WEEKDAYS = "일월화수목금토";

function monthOf(day: string, now: number): string {
  const [year, month] = day.split("-").map(Number);
  return `${year === new Date(now).getFullYear() ? "" : `${year}년 `}${month}월`;
}

function toLogDay(day: string, entries: ShownEntry[], now: number): LogDay {
  const date = new Date(`${day}T00:00:00`);
  const today = isoDay(now);
  const isYesterday = day === isoDay(startOfDay(now, 1));
  const name = day === today ? "오늘" : isYesterday ? "어제" : `${WEEKDAYS[date.getDay()]}요일`;
  return {
    day,
    date: date.getDate(),
    name,
    month: monthOf(day, now),
    isToday: day === today,
    entries,
  };
}

function groupByDay(entries: readonly ShownEntry[], now: number): LogDay[] {
  const days = new Map<string, ShownEntry[]>();
  const ordered = [...entries].sort((a, b) =>
    `${a.day} ${a.time}`.localeCompare(`${b.day} ${b.time}`),
  );
  for (const entry of ordered) {
    const sameDay = days.get(entry.day);
    if (sameDay) sameDay.push(entry);
    else days.set(entry.day, [entry]);
  }
  return [...days].map(([day, items]) => toLogDay(day, items, now));
}

function foldLabel(days: readonly LogDay[]): string {
  const [first, last] = [days[0], days[days.length - 1]];
  const start = `${first.month} ${first.date}일`;
  if (first.day === last.day) return start;
  return `${start} – ${last.month === first.month ? "" : `${last.month} `}${last.date}일`;
}

/** Oldest first. The last days are open whichever document they are in; the rest folds by document. */
export function logModel({ graph, lines, now }: HomeEnv): LogModel {
  const firstOpenDay = isoDay(startOfDay(now, LOG_DOCUMENT_DAYS - 1));
  const documents = graph.index.list("log").map(({ path }) => ({ path, lines: lines(path) }));
  const recent: ShownEntry[] = [];
  const folds: LogFold[] = [];
  for (const document of documents) {
    if (!document.lines) continue;
    const { path } = document;
    const entries = parseLogDocument(document.lines.join("\n")).entries.map((entry) => ({
      ...entry,
      path,
    }));
    recent.push(...entries.filter(({ day }) => day >= firstOpenDay));
    const old = entries.filter(({ day }) => day < firstOpenDay);
    if (old.length === 0) continue;
    const days = groupByDay(old, now);
    folds.push({ path, label: foldLabel(days), count: old.length, days });
  }
  return {
    folds: folds.sort((a, b) => a.days[0].day.localeCompare(b.days[0].day)),
    days: groupByDay(recent, now),
    latestPath: documents.at(-1)?.path ?? null,
    isComplete: documents.every((document) => document.lines !== null),
  };
}
