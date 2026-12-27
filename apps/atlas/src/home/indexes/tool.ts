import { stringField } from "../../objectGraph";
import { type ObjectRef, refOf } from "../../objectIndex";
import { card, layoutGrid, objectList } from "../../page/blocks";
import { TOOL_KINDS } from "../../schema";
import { compareTitles, defineIndex, descriptionOf } from "../common";

export interface ToolCard {
  ref: ObjectRef;
  kind: string | null;
  description: string | null;
}

export interface ToolIndexModel {
  cards: ToolCard[];
}

export const toolIndex = defineIndex<ToolIndexModel>({
  type: "tool",
  sort: "이름",
  chips: () => TOOL_KINDS.map((kind) => ({ id: kind, label: kind, group: "kind" })),
  passes: (_env, object, chipId) => stringField(object, "mnt_kind") === chipId,
  model: (_env, objects) => ({
    cards: objects
      .map((object): ToolCard => ({
        ref: refOf(object),
        kind: stringField(object, "mnt_kind"),
        description: descriptionOf(object),
      }))
      .sort((a, b) => compareTitles(a.ref, b.ref)),
  }),
  firstPath: (model) => model.cards[0]?.ref.path ?? null,
  render({ actions }, model, container) {
    if (model.cards.length === 0) {
      objectList(container, [], "일치하는 tool 없음");
      return;
    }
    const grid = layoutGrid(container, "three");
    for (const item of model.cards) {
      const { body } = card(grid, {
        title: item.ref.title,
        id: item.ref.id,
        glyph: "⬡",
        aside: item.kind ?? undefined,
        onOpen: (newLeaf) => actions.openObject(item.ref.path, newLeaf),
        onContextMenu: (event) => actions.showObjectMenu(item.ref.path, event),
      });
      if (item.description) body.createDiv({ cls: "atlas-card-sub", text: item.description });
    }
  },
});
