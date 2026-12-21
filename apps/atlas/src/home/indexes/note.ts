import { type ObjectRef, refOf } from "../../objectIndex";
import { objectList, panel } from "../../page/blocks";
import { chipIdOf, compareIdsDescending, defineIndex, linkedObject, parentChips } from "../common";
import { dayCaption, isWithinDays } from "../time";

const RECENT_CHIP = "when:recent";
const RECENT_DAYS = 7;

export interface NoteRow {
  ref: ObjectRef;
  /** "오늘", "어제" or "12-15" */
  modified: string;
  modifiedAt: number;
}

export interface NoteIndexModel {
  rows: NoteRow[];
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
        via: row.modified,
        onOpen: (newLeaf) => actions.openObject(row.ref.path, newLeaf),
      })),
      "일치하는 note 없음",
    );
  },
});
