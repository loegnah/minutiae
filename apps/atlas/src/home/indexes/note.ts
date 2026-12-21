import { type ObjectRef, refOf } from "../../objectIndex";
import { objectList, panel } from "../../page/blocks";
import { plainTaskText } from "../../page/format";
import { chipIdOf, compareIdsDescending, defineIndex, linkedObject, parentChips } from "../common";
import { dayCaption, isWithinDays } from "../time";

const RECENT_CHIP = "when:recent";
const RECENT_DAYS = 7;
const SNIPPET_LIMIT = 120;

export interface NoteRow {
  ref: ObjectRef;
  /** The first line of the body, without markup. */
  snippet: string;
  /** "오늘", "어제" or "12-15" */
  modified: string;
  modifiedAt: number;
}

export interface NoteIndexModel {
  rows: NoteRow[];
}

/** The first line after the frontmatter that holds text; headings lose their marks. */
export function firstBodyLine(lines: readonly string[] | null): string {
  if (!lines) return "";
  let at = 0;
  if (lines[0]?.trim() === "---") {
    const end = lines.findIndex((line, index) => index > 0 && line.trim() === "---");
    at = end < 0 ? 0 : end + 1;
  }
  for (const line of lines.slice(at)) {
    const text = plainTaskText(line.replace(/^\s*(?:#{1,6}\s+|[-*+]\s+(?:\[.\]\s+)?)/, ""));
    if (text) return text.length > SNIPPET_LIMIT ? `${text.slice(0, SNIPPET_LIMIT)}…` : text;
  }
  return "";
}

export const noteIndex = defineIndex<NoteIndexModel>({
  type: "note",
  sort: "최근 수정 ↓",
  chips: (env, base) => [
    { id: RECENT_CHIP, label: "최근 7일", group: "when" },
    ...parentChips("initiative", base, (note) =>
      linkedObject(env.graph, note, "mnt_initiative", "initiative"),
    ),
  ],
  passes: (env, object, chipId) => {
    if (chipId === RECENT_CHIP)
      return isWithinDays(env.modifiedAt(object.path), env.now, RECENT_DAYS);
    return (
      chipId ===
      chipIdOf("initiative", linkedObject(env.graph, object, "mnt_initiative", "initiative"))
    );
  },
  model: (env, objects) => ({
    rows: objects
      .map((object): NoteRow => {
        const modifiedAt = env.modifiedAt(object.path);
        return {
          ref: refOf(object),
          snippet: firstBodyLine(env.lines(object.path)),
          modified: modifiedAt > 0 ? dayCaption(modifiedAt, env.now) : "—",
          modifiedAt,
        };
      })
      .sort((a, b) => b.modifiedAt - a.modifiedAt || compareIdsDescending(a.ref, b.ref)),
  }),
  firstPath: (model) => model.rows[0]?.ref.path ?? null,
  render({ actions }, model, container) {
    const { body } = panel(container, { title: "노트", count: model.rows.length });
    objectList(
      body,
      model.rows.map((row) => ({
        glyph: "▤",
        id: row.ref.id,
        title: row.ref.title,
        snippet: row.snippet || undefined,
        via: row.modified,
        onOpen: (newLeaf) => actions.openObject(row.ref.path, newLeaf),
      })),
      "일치하는 note 없음",
    );
  },
});
