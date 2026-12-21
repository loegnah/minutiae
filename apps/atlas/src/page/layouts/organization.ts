import { linkedObjectPlan } from "../../createPlans";
import { organizationOverview, stringField } from "../../objectGraph";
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

export interface OrganizationModel {
  people: { ref: ObjectRef; role: string | null }[];
  /** Reached through the people: the initiatives of the meetings they attended. */
  initiatives: ObjectRef[];
  meetings: DatedRef[];
  meetingCount: number;
}

export function organizationModel({ object, graph }: ModelEnv): OrganizationModel {
  const overview = organizationOverview(graph, object.path);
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

function above(ctx: LayoutContext, model: OrganizationModel, container: HTMLElement): void {
  const { openObject } = ctx.actions;
  objectHeader(container, ctx, { hiddenKeys: [CREATED_KEY] });

  const people = panel(container, {
    title: "사람",
    count: model.people.length,
    actions: (header) =>
      taskButton(header, {
        label: "+ 사람",
        small: true,
        run: () =>
          ctx.actions.createObject(
            linkedObjectPlan("person", "mnt_organization", selfLinktext(ctx), false),
          ),
      }),
  });
  if (model.people.length === 0) objectList(people.body, [], "소속 사람 없음");
  const peopleGrid = layoutGrid(people.body, "three");
  for (const { ref, role } of model.people) {
    personCard(peopleGrid, {
      name: ref.title,
      role,
      onOpen: (newLeaf) => openObject(ref.path, newLeaf),
    });
  }

  const related = layoutGrid(container, "two");
  const initiatives = panel(related, { title: "관련 initiative", count: model.initiatives.length });
  objectList(
    initiatives.body,
    model.initiatives.map((ref) => objectListItem(ref, openObject, { via: "via people" })),
    "관련 initiative 없음",
  );
  const meetings = panel(related, { title: "최근 meeting", count: model.meetingCount });
  objectList(meetings.body, datedItems(model.meetings, openObject), "meeting 없음");
  memoBar(container, ctx);
}

export const organizationLayout = defineLayout<OrganizationModel>({
  collapseBody: true,
  model: organizationModel,
  above,
});
