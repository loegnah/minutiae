import { TYPE_LOOKS } from "@minutiae/shared/typeLooks";

import { connectedObjects, issueStatusOf } from "../../objectGraph";
import { type AtlasObject, type ObjectRef, refOf } from "../../objectIndex";
import { chip, objectChip, objectList, panel, statusBadge } from "../../page/blocks";
import {
  chipIdOf,
  compareIdsDescending,
  defineIndex,
  linkedObject,
  parentChips,
  refOrNull,
} from "../common";
import { dataTable, emptyCell, linkCell, noticeBar } from "../homeBlocks";
import type { HomeEnv } from "../types";

const OPEN_CHIP = "status:open";
const ATLAS_TYPES = ["decision", "meeting", "note"] as const;

export interface IssueRow {
  ref: ObjectRef;
  status: string;
  project: ObjectRef | null;
  /** The decisions, meetings and notes that link to the issue or that it links to. */
  links: ObjectRef[];
}

export interface IssueIndexModel {
  rows: IssueRow[];
  /** No issue has an Atlas link yet, so the table lists every open issue. */
  fallback: boolean;
}

function projectOf(env: HomeEnv, issue: AtlasObject): AtlasObject | null {
  return linkedObject(env.graph, issue, "mnt_project", "project");
}

function initiativeOfIssue(env: HomeEnv, issue: AtlasObject): AtlasObject | null {
  const project = projectOf(env, issue);
  return project ? linkedObject(env.graph, project, "mnt_initiative", "initiative") : null;
}

function isOpen(issue: AtlasObject): boolean {
  const status = issueStatusOf(issue);
  return status !== "done" && status !== "canceled";
}

function linksOf(env: HomeEnv, issue: AtlasObject): AtlasObject[] {
  return connectedObjects(env.graph, issue.path, ATLAS_TYPES);
}

/** Issues that Atlas objects link to; every open issue when there are none. */
function baseIssues(env: HomeEnv): { issues: AtlasObject[]; fallback: boolean } {
  const all = env.graph.index.list("issue");
  const linked = all.filter((issue) => linksOf(env, issue).length > 0);
  return linked.length > 0
    ? { issues: linked, fallback: false }
    : { issues: all.filter(isOpen), fallback: true };
}

export const issueIndex = defineIndex<IssueIndexModel>({
  type: "issue",
  sort: "ID ↓",
  base: (env) => baseIssues(env).issues,
  chips: (env, base) => [
    { id: OPEN_CHIP, label: "열린 issue", group: "status" },
    ...parentChips("initiative", base, (issue) => initiativeOfIssue(env, issue)),
  ],
  passes: (env, object, chipId) =>
    chipId === OPEN_CHIP
      ? isOpen(object)
      : chipId === chipIdOf("initiative", initiativeOfIssue(env, object)),
  model: (env, objects) => ({
    fallback: baseIssues(env).fallback,
    rows: objects
      .map((issue) => ({
        ref: refOf(issue),
        status: issueStatusOf(issue),
        project: refOrNull(projectOf(env, issue)),
        links: linksOf(env, issue).map(refOf),
      }))
      .sort((a, b) => compareIdsDescending(a.ref, b.ref)),
  }),
  firstPath: (model) => model.rows[0]?.ref.path ?? null,
  render({ actions }, model, container) {
    noticeBar(container, {
      glyph: "▣",
      text: model.fallback
        ? "issue는 트래커가 관리한다. Atlas 객체와 연결된 issue가 아직 없어 열린 issue를 모두 보인다."
        : "issue는 트래커가 관리한다. 여기서는 Atlas 객체와 연결된 issue를 본다.",
      button: { label: "트래커 보드 열기", onClick: () => actions.openInTracker() },
    });
    const { body } = panel(container, { title: "issue", count: model.rows.length });
    if (model.rows.length === 0) {
      objectList(body, [], "일치하는 issue 없음");
      return;
    }
    const open = (ref: ObjectRef) => (newLeaf: boolean) => actions.openObject(ref.path, newLeaf);
    dataTable(
      body,
      ["ID", "제목", "상태", "project", "연결"],
      model.rows.map((row) => ({
        onContextMenu: (event) => actions.showObjectMenu(row.ref.path, event),
        cells: [
          linkCell(row.ref.id ?? "", open(row.ref), "atlas-idc"),
          linkCell(row.ref.title, open(row.ref), "atlas-tt"),
          (cell) => statusBadge(cell, row.status),
          (cell) => {
            if (row.project) objectChip(cell, row.project, actions);
            else emptyCell(cell);
          },
          (cell) => {
            if (row.links.length === 0) emptyCell(cell);
            for (const link of row.links) {
              chip(cell, {
                label: link.id ?? link.title,
                glyph: TYPE_LOOKS[link.type].glyph,
                onOpen: open(link),
                onContextMenu: (event) => actions.showObjectMenu(link.path, event),
              });
            }
          },
        ],
      })),
    );
  },
});
