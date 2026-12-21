const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];
const DATE_TIME_PATTERN = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}:\d{2}))?/;

export interface DateParts {
  date: string;
  month: number;
  day: number;
  weekday: string;
  time: string | null;
}

export function parseDate(raw: unknown): DateParts | null {
  const match = typeof raw === "string" ? DATE_TIME_PATTERN.exec(raw.trim()) : null;
  if (!match) return null;
  const [, year, month, day, time] = match;
  const at = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  if (at.getUTCMonth() !== Number(month) - 1 || at.getUTCDate() !== Number(day)) return null;
  return {
    date: `${year}-${month}-${day}`,
    month: Number(month),
    day: Number(day),
    weekday: WEEKDAYS[at.getUTCDay()],
    time: time ?? null,
  };
}

/** "2026-12-21T14:00" becomes "2026-12-21 (월) 14:00"; a date without a time has no time part. */
export function formatWhen(raw: unknown): string | null {
  const parts = parseDate(raw);
  if (!parts) return null;
  const day = `${parts.date} (${parts.weekday})`;
  return parts.time ? `${day} ${parts.time}` : day;
}

/** The "2026-12-21" part of a stored date or datetime. */
export function dateOnly(raw: unknown): string | null {
  return parseDate(raw)?.date ?? null;
}

/** "12-21", for rows that have little room. */
export function monthDay(raw: unknown): string | null {
  const parts = parseDate(raw);
  if (!parts) return null;
  return `${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
}

/** "14:00" as "오후 2:00"; the stored time is 24-hour. */
export function clockLabel(time: string): string {
  const [hour, minute] = time.split(":").map(Number);
  const period = hour < 12 ? "오전" : "오후";
  return `${period} ${hour % 12 || 12}:${String(minute).padStart(2, "0")}`;
}

/** Minutes as "45m"; zero, negative and non-numbers have no text. */
export function formatDuration(raw: unknown): string | null {
  return typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? `${Math.round(raw)}m` : null;
}

/** An action item without the markup of its wikilinks: [[A|b]] shows "b" and [[A]] shows "A". */
export function plainTaskText(text: string): string {
  return text
    .replace(/\[\[[^\]|]*\|([^\]]*)\]\]/g, "$1")
    .replace(/\[\[([^\]]*)\]\]/g, "$1")
    .trim();
}
