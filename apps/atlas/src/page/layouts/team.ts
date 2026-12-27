import { linkedObjectPlan } from "../../createPlans";
import { teamOverview, stringField } from "../../objectGraph";
import { type ObjectRef, refOf } from "../../objectIndex";
import { layoutGrid, objectList, objectListItem, panel, personCard } from "../blocks";
import { type LayoutContext, type ModelEnv, defineLayout } from "../context";
import { objectHeader } from "../header";
import {
  CREATED_KEY,
  type DatedRef,
  RECENT_LIMIT,
  datedItems,
  memoBar,
  selfLinktext,
  taskButton,
  toDated,
} from "./common";

export interface TeamModel {
  people: { ref: ObjectRef; role: string | null }[];
  initiatives: ObjectRef[];
  meetings: DatedRef[];
  meetingCount: number;
}

export function teamModel({ object, graph }: ModelEnv): TeamModel {
  const overview = teamOverview(graph, object.path);
  return {
    people: overview.people.map((person) => ({
      ref: refOf(person),
      role: stringField(person, "mnt_role"),
    })),
    initiatives: overview.initiatives.map(refOf),
    meetings: overview.meetings.slice(0, RECENT_LIMIT).map(toDated),
    meetingCount: overview.meetings.length,
  };
}

function above(ctx: LayoutContext, model: TeamModel, container: HTMLElement): void {
  objectHeader(container, ctx, { hiddenKeys: [CREATED_KEY] });

  const people = panel(container, {
    title: "사람",
    count: model.people.length,
    actions: (header) =>
      taskButton(header, {
        label: "+ 사람",
        small: true,
        run: () =>
          ctx.actions.createObject(linkedObjectPlan("person", "mnt_team", selfLinktext(ctx))),
      }),
  });
  if (model.people.length === 0) objectList(people.body, [], "소속 사람 없음");
  const peopleGrid = layoutGrid(people.body, "three");
  for (const { ref, role } of model.people) {
    personCard(peopleGrid, {
      name: ref.title,
      role,
      onOpen: (newLeaf) => ctx.actions.openObject(ref.path, newLeaf),
      onContextMenu: (event) => ctx.actions.showObjectMenu(ref.path, event),
    });
  }

  const related = layoutGrid(container, "two");
  const initiatives = panel(related, { title: "담당 initiative", count: model.initiatives.length });
  objectList(
    initiatives.body,
    model.initiatives.map((ref) => objectListItem(ref, ctx.actions)),
    "담당 initiative 없음",
  );
  const meetings = panel(related, { title: "최근 meeting", count: model.meetingCount });
  objectList(meetings.body, datedItems(model.meetings, ctx.actions), "meeting 없음");
  memoBar(container, ctx);
}

export const teamLayout = defineLayout<TeamModel>({
  collapseBody: true,
  model: teamModel,
  above,
});
