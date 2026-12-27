import { decisionChain } from "../../objectGraph";
import { type ObjectRef, refOf } from "../../objectIndex";
import { objectChip, objectList, panel, statusBadge } from "../../page/blocks";
import { dateOnly, monthDay } from "../../page/format";
import { DATE_KEY, statusOf } from "../../page/layouts/common";
import {
  type HomeContext,
  compareIdsDescending,
  defineIndex,
  linkedObject,
  refOrNull,
} from "../common";
import { dataTable, emptyCell, linkCell, textCell } from "../homeBlocks";

const STATUS_CHIPS = [
  ["proposed", "Proposed"],
  ["accepted", "Accepted"],
  ["superseded", "Superseded"],
] as const;

export interface DecisionRow {
  ref: ObjectRef;
  status: string | null;
  /** "12-21" */
  date: string | null;
  /** "2026-12-21", for sorting. */
  day: string;
  initiative: ObjectRef | null;
  /** The decision this one replaced. */
  replaces: ObjectRef | null;
  /** The decision that replaced this one. */
  replacedBy: ObjectRef | null;
  superseded: boolean;
}

export interface DecisionIndexModel {
  rows: DecisionRow[];
}

/** Newest first; replaced decisions go last. */
function compareRows(a: DecisionRow, b: DecisionRow): number {
  return (
    Number(a.superseded) - Number(b.superseded) ||
    b.day.localeCompare(a.day) ||
    compareIdsDescending(a.ref, b.ref)
  );
}

export const decisionIndex = defineIndex<DecisionIndexModel>({
  type: "decision",
  sort: "날짜 ↓",
  chips: () => STATUS_CHIPS.map(([id, label]) => ({ id, label, group: "status" })),
  passes: (env, object, chipId) => {
    const replaced = decisionChain(env.graph, object.path).supersededBy !== null;
    const status = replaced ? "superseded" : statusOf(object);
    return status === chipId;
  },
  model: (env, objects) => ({
    rows: objects
      .map((object) => {
        const chain = decisionChain(env.graph, object.path);
        const status = statusOf(object);
        const date = object.frontmatter[DATE_KEY];
        return {
          ref: refOf(object),
          status: chain.supersededBy ? "superseded" : status,
          date: monthDay(date),
          day: dateOnly(date) ?? "",
          initiative: refOrNull(linkedObject(env.graph, object, "mnt_initiative", "initiative")),
          replaces: refOrNull(chain.older[0] ?? null),
          replacedBy: refOrNull(chain.supersededBy),
          superseded: status === "superseded" || chain.supersededBy !== null,
        };
      })
      .sort(compareRows),
  }),
  firstPath: (model) => model.rows[0]?.ref.path ?? null,
  render({ actions }, model, container) {
    const { body } = panel(container, { title: "결정 기록", count: model.rows.length });
    if (model.rows.length === 0) {
      objectList(body, [], "일치하는 decision 없음");
      return;
    }
    const open = (ref: ObjectRef) => (newLeaf: boolean) => actions.openObject(ref.path, newLeaf);
    dataTable(
      body,
      ["ID", "제목", "상태", "날짜", "initiative", "대체"],
      model.rows.map((row) => ({
        dim: row.superseded,
        onContextMenu: (event) => actions.showObjectMenu(row.ref.path, event),
        cells: [
          linkCell(row.ref.id ?? "", open(row.ref), "atlas-idc"),
          linkCell(row.ref.title, open(row.ref), "atlas-tt"),
          (cell) => {
            if (row.status) statusBadge(cell, row.status);
            else emptyCell(cell);
          },
          textCell(row.date ?? "—", "atlas-figure-cell"),
          (cell) => {
            if (row.initiative) objectChip(cell, row.initiative, actions);
            else emptyCell(cell);
          },
          (cell) => replacementLinks(cell, row, actions),
        ],
      })),
    );
  },
});

function replacementLinks(
  cell: HTMLElement,
  row: DecisionRow,
  actions: HomeContext["actions"],
): void {
  const links = [
    row.replaces ? { text: `← ${row.replaces.id ?? row.replaces.title}`, ref: row.replaces } : null,
    row.replacedBy
      ? { text: `→ ${row.replacedBy.id ?? row.replacedBy.title}`, ref: row.replacedBy }
      : null,
  ];
  for (const link of links) {
    if (link)
      linkCell(
        link.text,
        (newLeaf) => actions.openObject(link.ref.path, newLeaf),
        "atlas-via-cell",
        (event) => actions.showObjectMenu(link.ref.path, event),
      )(cell);
  }
}
