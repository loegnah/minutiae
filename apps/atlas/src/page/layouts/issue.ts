import { connectedObjects, issueStatusOf, stringField } from "../../objectGraph";
import { type ObjectRef, refOf } from "../../objectIndex";
import { chip, lockTag, objectList, objectListItem, panel, statusBadge } from "../blocks";
import { type LayoutContext, type ModelEnv, defineLayout } from "../context";
import { objectHeader } from "../header";
import { toValueList } from "../wikilink";
import { CREATED_KEY, openInTrackerButton } from "./common";

const TRACKER_OWNER = "tracker";

export interface IssueModel {
  /** The decisions, meetings and notes that link to this issue or that it links to. */
  documents: ObjectRef[];
}

export function issueModel({ object, graph }: ModelEnv): IssueModel {
  return {
    documents: connectedObjects(graph, object.path, ["decision", "meeting", "note"]).map(refOf),
  };
}

function trackerBadge(cell: HTMLElement, status: string): void {
  statusBadge(cell, status);
  lockTag(cell, TRACKER_OWNER);
}

function above(ctx: LayoutContext, _model: IssueModel, container: HTMLElement): void {
  const { object } = ctx;
  objectHeader(container, ctx, {
    hiddenKeys: [CREATED_KEY],
    cells: {
      mnt_status: (cell) => trackerBadge(cell, issueStatusOf(object)),
      mnt_priority: (cell) =>
        trackerBadge(cell, stringField(object, "mnt_priority")?.toLowerCase() ?? "none"),
      mnt_labels: (cell, row) => {
        const labels = toValueList(row.value).map(String);
        if (labels.length === 0) cell.createSpan({ cls: "atlas-value is-empty", text: "—" });
        for (const label of labels) chip(cell, { label });
        lockTag(cell, TRACKER_OWNER);
      },
    },
    after: (element) => {
      const row = element.createDiv({ cls: "atlas-row" });
      row.createSpan({ cls: "atlas-hint", text: "트래커 필드는 트래커에서 바꾼다" });
      row.createSpan({ cls: "atlas-spacer" });
      openInTrackerButton(row, ctx);
    },
  });
}

function below(ctx: LayoutContext, model: IssueModel, container: HTMLElement): void {
  const { body } = panel(container, { title: "연결된 문서", count: model.documents.length });
  objectList(
    body,
    model.documents.map((ref) => objectListItem(ref, ctx.actions.openObject)),
    "연결된 문서 없음",
  );
}

export const issueLayout = defineLayout<IssueModel>({ model: issueModel, above, below });
