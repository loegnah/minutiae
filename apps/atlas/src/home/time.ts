const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;

/** Local midnight of the day `daysAgo` days before the day of `now`. */
export function startOfDay(now: number, daysAgo = 0): number {
  const day = new Date(now);
  day.setHours(0, 0, 0, 0);
  day.setDate(day.getDate() - daysAgo);
  return day.getTime();
}

/** "2026-12-21" in local time. */
export function isoDay(time: number): string {
  const day = new Date(time);
  const month = String(day.getMonth() + 1).padStart(2, "0");
  const date = String(day.getDate()).padStart(2, "0");
  return `${day.getFullYear()}-${month}-${date}`;
}

function monthDayOf(time: number): string {
  return isoDay(time).slice(5);
}

/** "오늘", "어제", or "12-15" for older days. */
export function dayCaption(time: number, now: number): string {
  if (time >= startOfDay(now)) return "오늘";
  if (time >= startOfDay(now, 1)) return "어제";
  return monthDayOf(time);
}

/** "10분 전", "3시간 전", "어제", or "12-15"; 0 stands for an unknown time. */
export function agoLabel(time: number, now: number): string {
  if (time <= 0) return "—";
  const age = now - time;
  if (age < MINUTE_MS) return "방금";
  if (age < HOUR_MS) return `${Math.floor(age / MINUTE_MS)}분 전`;
  if (time >= startOfDay(now)) return `${Math.floor(age / HOUR_MS)}시간 전`;
  return dayCaption(time, now);
}

export function isWithinDays(time: number, now: number, days: number): boolean {
  return time > 0 && now - time <= days * DAY_MS;
}
