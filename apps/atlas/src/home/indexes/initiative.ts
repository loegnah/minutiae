import { initiativeOverview, initiativeStatusOf } from "../../objectGraph";
import { type ObjectRef, refOf } from "../../objectIndex";
import { card, layoutGrid, metaLine, objectList } from "../../page/blocks";
import { dateOnly, monthDay } from "../../page/format";
import { objectSwatch } from "../../page/header";
import { DATE_KEY } from "../../page/layouts/common";
import { compareTitles, defineIndex } from "../common";

const STATUS_CHIPS = [
  ["active", "Active"],
  ["planned", "Planned"],
  ["completed", "Completed"],
] as const;

export interface InitiativeCard {
  ref: ObjectRef;
  status: string;
  color: string | null;
  activeProjects: number;
  openIssues: number;
  /** "12-21" */
  lastMeeting: string | null;
}

export interface InitiativeIndexModel {
  cards: InitiativeCard[];
}

export const initiativeIndex = defineIndex<InitiativeIndexModel>({
  type: "initiative",
  sort: "이름",
  chips: () => STATUS_CHIPS.map(([id, label]) => ({ id, label, group: "status" })),
  passes: (_env, object, chipId) => initiativeStatusOf(object) === chipId,
  model: (env, objects) => ({
    cards: objects
      .map((object): InitiativeCard => {
        const overview = initiativeOverview(env.graph, object.path);
        const latest = overview.meetings.map((meeting) => dateOnly(meeting.frontmatter[DATE_KEY]));
        return {
          ref: refOf(object),
          status: initiativeStatusOf(object),
          color: objectSwatch(object.frontmatter),
          activeProjects: overview.activeProjects.length,
          openIssues: overview.openIssueCount,
          lastMeeting: monthDay(latest.find((day) => day !== null)),
        };
      })
      .sort((a, b) => compareTitles(a.ref, b.ref)),
  }),
  firstPath: (model) => model.cards[0]?.ref.path ?? null,
  render({ actions }, model, container) {
    if (model.cards.length === 0) {
      objectList(container, [], "일치하는 initiative 없음");
      return;
    }
    const grid = layoutGrid(container, "three");
    for (const item of model.cards) {
      const { body } = card(grid, {
        title: item.ref.title,
        id: item.ref.id,
        glyph: "◆",
        status: item.status,
        swatch: item.color,
        onOpen: (newLeaf) => actions.openObject(item.ref.path, newLeaf),
        onContextMenu: (event) => actions.showObjectMenu(item.ref.path, event),
      });
      metaLine(body, [
        `▣ ${item.activeProjects} projects`,
        `● ${item.openIssues} open`,
        `◷ ${item.lastMeeting ?? "—"}`,
      ]);
    }
  },
});
