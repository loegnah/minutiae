import { linkedObjectPlan } from "../../createPlans";
import { componentOverview, issueStatusOf } from "../../objectGraph";
import { type ObjectRef, refOf } from "../../objectIndex";
import { dependencyDiagram, layoutGrid, objectList, panel } from "../blocks";
import { type LayoutContext, type ModelEnv, defineLayout } from "../context";
import { objectHeader } from "../header";
import {
  CREATED_KEY,
  type RefRow,
  decisionRow,
  memoBar,
  rowItems,
  selfLinktext,
  taskButton,
  toRow,
} from "./common";

export interface ComponentModel {
  dependsOn: ObjectRef[];
  dependedBy: ObjectRef[];
  /** The decisions that link to the component, as its ADRs. */
  decisions: RefRow[];
  openIssues: RefRow[];
}

export function componentModel({ object, graph }: ModelEnv): ComponentModel {
  const overview = componentOverview(graph, object.path);
  return {
    dependsOn: overview.dependsOn.map(refOf),
    dependedBy: overview.dependedBy.map(refOf),
    decisions: overview.decisions.map(decisionRow),
    openIssues: overview.openIssues.map((issue) => toRow(issue, { badge: issueStatusOf(issue) })),
  };
}

function above(ctx: LayoutContext, model: ComponentModel, container: HTMLElement): void {
  const { openObject } = ctx.actions;
  objectHeader(container, ctx, { hiddenKeys: [CREATED_KEY] });

  const dependencies = panel(container, {
    title: "의존 관계",
    count: model.dependsOn.length + model.dependedBy.length,
  });
  dependencyDiagram(
    dependencies.body,
    { dependsOn: model.dependsOn, center: refOf(ctx.object), dependedBy: model.dependedBy },
    openObject,
  );

  const related = layoutGrid(container, "two");
  const decisions = panel(related, {
    title: "ADR",
    count: model.decisions.length,
    actions: (header) =>
      taskButton(header, {
        label: "+ decision",
        small: true,
        run: () =>
          ctx.actions.createObject(
            linkedObjectPlan("decision", "mnt_component", selfLinktext(ctx), true),
          ),
      }),
  });
  objectList(decisions.body, rowItems(model.decisions, openObject), "decision 없음");
  const issues = panel(related, { title: "열린 issue", count: model.openIssues.length });
  objectList(issues.body, rowItems(model.openIssues, openObject), "열린 issue 없음");
  memoBar(container, ctx);
}

export const componentLayout = defineLayout<ComponentModel>({
  collapseBody: true,
  model: componentModel,
  above,
});
