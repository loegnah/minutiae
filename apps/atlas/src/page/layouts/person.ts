import { meetingWithPersonPlan } from "../../createPlans";
import { personOverview } from "../../objectGraph";
import { type ObjectRef, refOf } from "../../objectIndex";
import { avatar, layoutGrid, objectList, objectListItem, panel, timeline } from "../blocks";
import { type LayoutContext, type ModelEnv, defineLayout } from "../context";
import { objectHeader } from "../header";
import {
  CREATED_KEY,
  type DatedRef,
  type RefRow,
  decisionRow,
  memoBar,
  rowItems,
  selfLinktext,
  taskButton,
  timelineItems,
  toDated,
} from "./common";

export interface PersonModel {
  /** Meetings the person attended, newest first. */
  meetings: DatedRef[];
  components: ObjectRef[];
  decisions: RefRow[];
}

export function personModel({ object, graph }: ModelEnv): PersonModel {
  const overview = personOverview(graph, object.path);
  return {
    meetings: overview.meetings.map(toDated),
    components: overview.components.map(refOf),
    decisions: overview.decisions.map(decisionRow),
  };
}

function above(ctx: LayoutContext, model: PersonModel, container: HTMLElement): void {
  const { openObject } = ctx.actions;
  objectHeader(container, ctx, {
    hiddenKeys: [CREATED_KEY],
    before: (element) => avatar(element, ctx.object.title, true),
    after: (element) =>
      taskButton(element.createDiv({ cls: "atlas-row" }), {
        label: "+ 이 사람과 미팅",
        primary: true,
        run: () => ctx.actions.createObject(meetingWithPersonPlan(selfLinktext(ctx))),
      }),
  });

  const columns = layoutGrid(container, "side");
  const meetings = panel(columns, { title: "함께한 미팅", count: model.meetings.length });
  timeline(meetings.body, timelineItems(model.meetings, openObject));

  const side = columns.createDiv({ cls: "atlas-stack" });
  const components = panel(side, { title: "담당 component", count: model.components.length });
  objectList(
    components.body,
    model.components.map((ref) => objectListItem(ref, openObject)),
    "담당 component 없음",
  );
  const decisions = panel(side, { title: "관련 decision", count: model.decisions.length });
  objectList(decisions.body, rowItems(model.decisions, openObject), "decision 없음");
  memoBar(container, ctx);
}

export const personLayout = defineLayout<PersonModel>({
  collapseBody: true,
  model: personModel,
  above,
});
