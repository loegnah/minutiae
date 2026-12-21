import { organizationOverview } from "../../objectGraph";
import { type ObjectRef, refOf } from "../../objectIndex";
import { avatarGroup, card, layoutGrid, metaLine, objectList } from "../../page/blocks";
import { compareTitles, defineIndex, descriptionOf } from "../common";

export interface OrganizationCard {
  ref: ObjectRef;
  description: string | null;
  people: string[];
  /** Meetings that people of the organization attended. */
  meetings: number;
}

export interface OrganizationIndexModel {
  cards: OrganizationCard[];
}

export const organizationIndex = defineIndex<OrganizationIndexModel>({
  type: "organization",
  sort: "이름",
  model: (env, objects) => ({
    cards: objects
      .map((object): OrganizationCard => {
        const overview = organizationOverview(env.graph, object.path);
        return {
          ref: refOf(object),
          description: descriptionOf(object),
          people: overview.people.map((person) => person.title),
          meetings: overview.meetings.length,
        };
      })
      .sort((a, b) => compareTitles(a.ref, b.ref)),
  }),
  firstPath: (model) => model.cards[0]?.ref.path ?? null,
  render({ actions }, model, container) {
    if (model.cards.length === 0) {
      objectList(container, [], "일치하는 organization 없음");
      return;
    }
    const grid = layoutGrid(container, "three");
    for (const item of model.cards) {
      const { body } = card(grid, {
        title: item.ref.title,
        id: item.ref.id,
        glyph: "▦",
        onOpen: (newLeaf) => actions.openObject(item.ref.path, newLeaf),
      });
      if (item.description) body.createDiv({ cls: "atlas-card-sub", text: item.description });
      if (item.people.length > 0) avatarGroup(body, item.people);
      else body.createDiv({ cls: "atlas-card-sub", text: "사람 없음" });
      metaLine(body, [`◷ 최근 미팅 ${item.meetings}`]);
    }
  },
});
