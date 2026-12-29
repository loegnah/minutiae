import { extractNoteBody, normalizeNoteBody } from "@minutiae/shared/noteBody";

import { isoDay } from "../home/time";
import { stringField } from "../objectGraph";
import type { AtlasObject } from "../objectIndex";

/** The days one log document covers, the day of its creation included. */
export const LOG_DOCUMENT_DAYS = 10;

export interface LogEntry {
  /** Local `YYYY-MM-DD`. */
  day: string;
  /** Local `HH:mm`. */
  time: string;
  title: string;
  body: string;
}

const ENTRY_HEADING = /^## (\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}) (.+)$/;
const FENCE = /^ {0,3}(`{3,}(?!.*`)|~{3,})(.*)$/;

function isRealTime(day: string, time: string): boolean {
  const date = new Date(`${day}T${time}Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(`${day}T${time}`);
}

function parseHeading(line: string): Omit<LogEntry, "body"> | null {
  const [, day, time, title] = ENTRY_HEADING.exec(line) ?? [];
  return day && isRealTime(day, time) ? { day, time, title: title.trim() } : null;
}

/** The code fence that is open after `line`, given the one open before it. */
function fenceAfter(line: string, open: string | null): string | null {
  const [, marks, info] = FENCE.exec(line) ?? [];
  if (!marks) return open;
  if (open === null) return marks;
  const closes = marks[0] === open[0] && marks.length >= open.length && info.trim() === "";
  return closes ? null : open;
}

export interface LogDocument {
  /** Text above the first entry; the format has none, but a person can type there. */
  preamble: string;
  entries: LogEntry[];
}

export function parseLogDocument(content: string): LogDocument {
  const preamble: string[] = [];
  const parsed: { heading: Omit<LogEntry, "body">; lines: string[] }[] = [];
  let fence: string | null = null;
  for (const line of extractNoteBody(content).split(/\r?\n/)) {
    const heading = fence === null ? parseHeading(line) : null;
    if (heading) {
      parsed.push({ heading, lines: [] });
      continue;
    }
    fence = fenceAfter(line, fence);
    (parsed.at(-1)?.lines ?? preamble).push(line);
  }
  return {
    preamble: normalizeNoteBody(preamble.join("\n")),
    entries: parsed.map(({ heading, lines }) => ({
      ...heading,
      body: normalizeNoteBody(lines.join("\n")),
    })),
  };
}

/** Lowers a line that would start an entry of its own by one heading level. */
function keepInOneEntry(body: string): string {
  let fence: string | null = null;
  return body
    .split(/\r?\n/)
    .map((line) => {
      const startsEntry = fence === null && parseHeading(line) !== null;
      fence = fenceAfter(line, fence);
      return startsEntry ? `#${line}` : line;
    })
    .join("\n");
}

/** Changes with the text of a document, so that a writer can tell it from the one it has read. */
export function logRevision(content: string): string {
  const text = extractNoteBody(content);
  let hash = 0x811c9dc5;
  for (let at = 0; at < text.length; at += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(at), 0x01000193) >>> 0;
  }
  return `r${text.length.toString(36)}-${hash.toString(36)}`;
}

export function formatLogEntry(title: string, body: string, now: number): string {
  const date = new Date(now);
  const time = [date.getHours(), date.getMinutes()]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
  const heading = `## ${isoDay(now)} ${time} ${title.replace(/\s+/g, " ").trim()}`;
  const text = keepInOneEntry(normalizeNoteBody(body));
  return text ? `${heading}\n\n${text}` : heading;
}

/** Closes a code fence that was left open, which would swallow the new heading. */
export function appendLogEntry(content: string, entry: string): string {
  const text = content.trimEnd();
  const openFence = text
    .split(/\r?\n/)
    .reduce<string | null>((open, line) => fenceAfter(line, open), null);
  return `${text}${openFence ? `\n${openFence}` : ""}\n\n${entry}\n`;
}

function creationTime(document: AtlasObject): string {
  return stringField(document, "mnt_created") ?? "";
}

/** The newest document while its days include `now`; null when a new document must start. */
export function currentLogDocument(
  documents: readonly AtlasObject[],
  now: number,
): AtlasObject | null {
  const newest = documents.reduce<AtlasObject | null>(
    (latest, document) =>
      latest && creationTime(latest) > creationTime(document) ? latest : document,
    null,
  );
  if (!newest) return null;
  const end = new Date(`${creationTime(newest).slice(0, 10)}T00:00:00`);
  end.setDate(end.getDate() + LOG_DOCUMENT_DAYS);
  return now < end.getTime() ? newest : null;
}
