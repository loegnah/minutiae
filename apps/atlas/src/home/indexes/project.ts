import { projectOverview, projectStatusOf } from "../../objectGraph";
import { type ObjectRef, refOf } from "../../objectIndex";
import { miniTrack, objectList, panel, statusBadge } from "../../page/blocks";
import { chipIdOf, compareTitles, defineIndex, linkedObject, refOrNull } from "../common";
import { dataTable, groupHead, linkCell } from "../homeBlocks";

const STATUS_CHIPS = [
  ["progressing", "진행 중", ["progressing", "ongoing"]],
  ["paused", "Paused", ["paused"]],
  ["completed", "완료", ["completed"]],
] as const;

export interface ProjectRow {
  ref: ObjectRef;
  status: string;
  done: number;
  total: number;
}

export interface ProjectGroup {
  /** Null for projects that belong to no initiative. */
  initiative: ObjectRef | null;
  rows: ProjectRow[];
}

export interface ProjectIndexModel {
  groups: ProjectGroup[];
  count: number;
}

export const projectIndex = defineIndex<ProjectIndexModel>({
  type: "project",
  sort: "initiative, ID",
  chips: () => STATUS_CHIPS.map(([id, label]) => ({ id, label, group: "status" })),
  passes: (_env, object, chipId) =>
    STATUS_CHIPS.some(
      ([id, , statuses]) =>
        id === chipId && (statuses as readonly string[]).includes(projectStatusOf(object)),
    ),
  model: (env, objects) => {
    const groups = new Map<string, ProjectGroup>();
    for (const object of objects) {
      const initiative = linkedObject(env.graph, object, "mnt_initiative", "initiative");
      const key = chipIdOf("initiative", initiative);
      const group = groups.get(key) ?? { initiative: refOrNull(initiative), rows: [] };
      const { progress } = projectOverview(env.graph, object.path);
      group.rows.push({
        ref: refOf(object),
        status: projectStatusOf(object),
        done: progress.done,
        total: progress.total,
      });
      groups.set(key, group);
    }
    const ordered = [...groups.values()].sort((a, b) =>
      a.initiative && b.initiative
        ? compareTitles(a.initiative, b.initiative)
        : Number(a.initiative === null) - Number(b.initiative === null),
    );
    return { groups: ordered, count: objects.length };
  },
  firstPath: (model) => model.groups[0]?.rows[0]?.ref.path ?? null,
  render({ actions }, model, container) {
    const { body } = panel(container, { title: "project", count: model.count });
    if (model.count === 0) {
      objectList(body, [], "일치하는 project 없음");
      return;
    }
    const open = (ref: ObjectRef) => (newLeaf: boolean) => actions.openObject(ref.path, newLeaf);
    for (const group of model.groups) {
      const label = group.initiative ? `◆ ${group.initiative.title}` : "initiative 없음";
      groupHead(body, label, group.rows.length);
      dataTable(
        body,
        ["ID", "제목", "상태", "진행"],
        group.rows.map((row) => ({
          cells: [
            linkCell(row.ref.id ?? "", open(row.ref), "atlas-idc"),
            linkCell(row.ref.title, open(row.ref), "atlas-tt"),
            (cell) => statusBadge(cell, row.status),
            (cell) => miniTrack(cell, row),
          ],
        })),
      );
    }
  },
});
