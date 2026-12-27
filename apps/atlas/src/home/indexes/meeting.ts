import { meetingAttendees } from "../../objectGraph";
import { type ObjectRef, refOf } from "../../objectIndex";
import { avatarGroup, bindContextMenu, miniTrack, objectList, panel } from "../../page/blocks";
import { clockLabel, dateOnly, parseDate } from "../../page/format";
import { DATE_KEY } from "../../page/layouts/common";
import { chipIdOf, compareIdsDescending, defineIndex, linkedObject, parentChips } from "../common";
import { groupHead, linkCell } from "../homeBlocks";
import { isoDay } from "../time";

const UPCOMING_CHIP = "when:upcoming";
const PAST_CHIP = "when:past";
const UNDATED_MONTH = "날짜 없음";

export interface MeetingRow {
  ref: ObjectRef;
  /** "2026-12-21"; empty when the meeting has no date. */
  day: string;
  /** "12-23" */
  date: string | null;
  /** "화 · 오전 10:00" */
  when: string | null;
  upcoming: boolean;
  attendees: string[];
  actions: { done: number; total: number };
}

export interface MeetingMonth {
  /** "2026년 12월" */
  label: string;
  rows: MeetingRow[];
}

export interface MeetingIndexModel {
  months: MeetingMonth[];
  count: number;
}

function monthLabel(day: string): string {
  return day ? `${day.slice(0, 4)}년 ${Number(day.slice(5, 7))}월` : UNDATED_MONTH;
}

function whenLabel(raw: unknown): string | null {
  const parts = parseDate(raw);
  if (!parts) return null;
  return [parts.weekday, parts.time ? clockLabel(parts.time) : null].filter(Boolean).join(" · ");
}

/** A meeting without a date is not upcoming; a meeting today still is. */
function isUpcoming(day: string, today: string): boolean {
  return day !== "" && day >= today;
}

export const meetingIndex = defineIndex<MeetingIndexModel>({
  type: "meeting",
  sort: "날짜 ↓",
  chips: (env, base) => [
    { id: UPCOMING_CHIP, label: "다가오는", group: "when" },
    { id: PAST_CHIP, label: "지난", group: "when" },
    ...parentChips("initiative", base, (meeting) =>
      linkedObject(env.graph, meeting, "mnt_initiative", "initiative"),
    ),
  ],
  passes: (env, object, chipId) => {
    const day = dateOnly(object.frontmatter[DATE_KEY]) ?? "";
    const upcoming = isUpcoming(day, isoDay(env.now));
    if (chipId === UPCOMING_CHIP) return upcoming;
    if (chipId === PAST_CHIP) return day !== "" && !upcoming;
    const initiative = linkedObject(env.graph, object, "mnt_initiative", "initiative");
    return chipId === chipIdOf("initiative", initiative);
  },
  model: (env, objects) => {
    const today = isoDay(env.now);
    const rows = objects
      .map((object): MeetingRow => {
        const raw = object.frontmatter[DATE_KEY];
        const day = dateOnly(raw) ?? "";
        const tasks = env.graph.tasks(object.path);
        return {
          ref: refOf(object),
          day,
          date: day ? day.slice(5) : null,
          when: whenLabel(raw),
          upcoming: isUpcoming(day, today),
          attendees: meetingAttendees(env.graph, object.path).map((person) => person.title),
          actions: { done: tasks.filter((task) => task.done).length, total: tasks.length },
        };
      })
      .sort((a, b) => b.day.localeCompare(a.day) || compareIdsDescending(a.ref, b.ref));
    const months: MeetingMonth[] = [];
    for (const row of rows) {
      const label = monthLabel(row.day);
      const last = months.at(-1);
      if (last?.label === label) last.rows.push(row);
      else months.push({ label, rows: [row] });
    }
    return { months, count: rows.length };
  },
  firstPath: (model) => model.months[0]?.rows[0]?.ref.path ?? null,
  render({ actions }, model, container) {
    const { body } = panel(container, { title: "미팅 일정", count: model.count });
    if (model.count === 0) {
      objectList(body, [], "일치하는 meeting 없음");
      return;
    }
    const agenda = body.createDiv({ cls: "atlas-agenda" });
    for (const month of model.months) {
      groupHead(agenda, month.label, month.rows.length);
      for (const row of month.rows) {
        const day = agenda.createDiv({ cls: row.upcoming ? "atlas-day is-upcoming" : "atlas-day" });
        bindContextMenu(day, (event) => actions.showObjectMenu(row.ref.path, event));
        const date = day.createDiv({ cls: "atlas-day-date" });
        date.createSpan({ text: row.date ?? "—" });
        if (row.when) date.createEl("small", { text: row.when });
        const meeting = day.createDiv({ cls: "atlas-mtg" });
        linkCell(
          row.ref.title,
          (newLeaf) => actions.openObject(row.ref.path, newLeaf),
          "atlas-mtg-title",
        )(meeting);
        if (row.attendees.length > 0) avatarGroup(meeting, row.attendees);
        // Drawn even when empty, so the attendees line up across rows.
        const state = meeting.createSpan({ cls: "atlas-mtg-state" });
        if (row.actions.total > 0) {
          miniTrack(state, row.actions);
          state.createSpan({ cls: "atlas-faint", text: "액션" });
        } else if (row.upcoming) {
          state.createSpan({ cls: "atlas-badge is-blue", text: "예정" });
        }
      }
    }
  },
});
