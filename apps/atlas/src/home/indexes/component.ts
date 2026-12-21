import { componentOverview } from "../../objectGraph";
import { type ObjectRef, refOf } from "../../objectIndex";
import { card, chip, layoutGrid, metaLine, objectList } from "../../page/blocks";
import { toValueList } from "../../page/wikilink";
import { chipIdOf, compareTitles, defineIndex, linkedObject, parentChips } from "../common";

export interface ComponentCard {
  ref: ObjectRef;
  owner: string | null;
  stack: string[];
  dependsOn: number;
  usedBy: number;
  /** Decisions that link to the component. */
  decisions: number;
}

export interface ComponentIndexModel {
  cards: ComponentCard[];
}

export const componentIndex = defineIndex<ComponentIndexModel>({
  type: "component",
  sort: "이름",
  chips: (env, base) =>
    parentChips("initiative", base, (component) =>
      linkedObject(env.graph, component, "mnt_initiative", "initiative"),
    ),
  passes: (env, object, chipId) =>
    chipId ===
    chipIdOf("initiative", linkedObject(env.graph, object, "mnt_initiative", "initiative")),
  model: (env, objects) => ({
    cards: objects
      .map((object): ComponentCard => {
        const overview = componentOverview(env.graph, object.path);
        return {
          ref: refOf(object),
          owner: linkedObject(env.graph, object, "mnt_owner", "person")?.title ?? null,
          stack: toValueList(object.frontmatter.mnt_stack).map(String),
          dependsOn: overview.dependsOn.length,
          usedBy: overview.dependedBy.length,
          decisions: overview.decisions.length,
        };
      })
      .sort((a, b) => compareTitles(a.ref, b.ref)),
  }),
  firstPath: (model) => model.cards[0]?.ref.path ?? null,
  render({ actions }, model, container) {
    if (model.cards.length === 0) {
      objectList(container, [], "일치하는 component 없음");
      return;
    }
    const grid = layoutGrid(container, "three");
    for (const item of model.cards) {
      const { body } = card(grid, {
        title: item.ref.title,
        id: item.ref.id,
        glyph: "⬡",
        aside: item.owner ? `owner ${item.owner}` : undefined,
        onOpen: (newLeaf) => actions.openObject(item.ref.path, newLeaf),
      });
      if (item.stack.length > 0) {
        const stack = body.createDiv({ cls: "atlas-row" });
        for (const label of item.stack) chip(stack, { label });
      }
      metaLine(body, [
        `→ ${item.dependsOn} deps`,
        `← ${item.usedBy} used by`,
        `◈ ${item.decisions} ADR`,
      ]);
    }
  },
});
