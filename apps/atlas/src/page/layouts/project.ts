import { projectOverview, projectStatusOf } from "../../objectGraph";
import { type AtlasObject, refOf } from "../../objectIndex";
import {
  type KanbanColumn,
  kanban,
  layoutGrid,
  lockTag,
  objectList,
  panel,
  progressPercent,
  progressTrack,
  statusBadge,
} from "../blocks";
import { type LayoutContext, type ModelEnv, defineLayout } from "../context";
import { objectHeader } from "../header";
import {
  CREATED_KEY,
  type DatedRef,
  type RefRow,
  STATUS_KEY,
  datedItems,
  decisionRow,
  memoBar,
  openInTrackerButton,
  rowItems,
  toDated,
} from "./common";

/** Cards one issue column shows; the rest is counted. */
const COLUMN_LIMIT = 5;

export interface ProjectModel {
  status: string;
  done: number;
  total: number;
  percent: number;
  columns: KanbanColumn[];
  issueCount: number;
  decisions: RefRow[];
  meetings: DatedRef[];
}

function column(title: string, issues: readonly AtlasObject[], newestFirst = false): KanbanColumn {
  const ordered = newestFirst ? [...issues].reverse() : issues;
  return {
    title,
    count: issues.length,
    cards: ordered.slice(0, COLUMN_LIMIT).map(refOf),
    hidden: Math.max(0, issues.length - COLUMN_LIMIT),
  };
}

export function projectModel({ object, graph }: ModelEnv): ProjectModel {
  const overview = projectOverview(graph, object.path);
  const columns = [
    column("Todo", overview.todo),
    column("In Progress", overview.inProgress),
    column("Done", overview.done, true),
  ];
  return {
    status: projectStatusOf(object),
    done: overview.progress.done,
    total: overview.progress.total,
    percent: progressPercent(overview.progress.done, overview.progress.total),
    columns,
    issueCount: columns.reduce((sum, { count }) => sum + count, 0),
    decisions: overview.decisions.map(decisionRow),
    meetings: overview.meetings.map(toDated),
  };
}

function above(ctx: LayoutContext, model: ProjectModel, container: HTMLElement): void {
  const { openObject } = ctx.actions;
  objectHeader(container, ctx, {
    hiddenKeys: [CREATED_KEY, STATUS_KEY, "mnt_color"],
    before: (element) => {
      statusBadge(element, model.status);
      lockTag(element, "tracker");
    },
    after: (element) => {
      const row = element.createDiv({ cls: "atlas-row is-loose" });
      progressTrack(row.createDiv({ cls: "atlas-grow" }), model.percent, true);
      row.createSpan({ cls: "atlas-figure is-strong", text: `${model.done}/${model.total}` });
      openInTrackerButton(row, ctx);
    },
  });

  const issues = panel(container, {
    title: "issue",
    count: model.issueCount,
    actions: (header) => header.createSpan({ cls: "atlas-lock", text: "read-only" }),
  });
  kanban(issues.body, model.columns, openObject);

  const related = layoutGrid(container, "two");
  const decisions = panel(related, { title: "decision", count: model.decisions.length });
  objectList(decisions.body, rowItems(model.decisions, openObject), "decision 없음");
  const meetings = panel(related, { title: "meeting", count: model.meetings.length });
  objectList(meetings.body, datedItems(model.meetings, openObject), "meeting 없음");
  memoBar(container, ctx);
}

export const projectLayout = defineLayout<ProjectModel>({
  collapseBody: true,
  model: projectModel,
  above,
});
