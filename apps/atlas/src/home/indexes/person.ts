import { personOverview, stringField } from "../../objectGraph";
import { type ObjectRef, refOf } from "../../objectIndex";
import { avatar, makeOpenable, objectList } from "../../page/blocks";
import { dateOnly, monthDay } from "../../page/format";
import { DATE_KEY } from "../../page/layouts/common";
import {
  chipIdOf,
  compareTitles,
  defineIndex,
  linkedObject,
  parentChips,
  refOrNull,
} from "../common";
import { groupHead } from "../homeBlocks";
import { isWithinDays } from "../time";

const RECENT_CHIP = "when:recent";
const RECENT_DAYS = 30;

export interface PersonCardData {
  ref: ObjectRef;
  role: string | null;
  /** "12-21" */
  lastMeeting: string | null;
}

export interface PersonGroup {
  /** Null for people without an organization. */
  organization: ObjectRef | null;
  people: PersonCardData[];
}

export interface PersonIndexModel {
  groups: PersonGroup[];
  count: number;
}

function lastMeetingDay(env: Parameters<typeof personOverview>[0], path: string): string | null {
  const days = personOverview(env, path).meetings.map((meeting) =>
    dateOnly(meeting.frontmatter[DATE_KEY]),
  );
  return days.find((day) => day !== null) ?? null;
}

export const personIndex = defineIndex<PersonIndexModel>({
  type: "person",
  sort: "조직, 이름",
  chips: (env, base) => [
    ...parentChips("organization", base, (person) =>
      linkedObject(env.graph, person, "mnt_organization", "organization"),
    ),
    { id: RECENT_CHIP, label: "최근 만남", group: "when" },
  ],
  passes: (env, object, chipId) => {
    if (chipId === RECENT_CHIP) {
      const day = lastMeetingDay(env.graph, object.path);
      return day !== null && isWithinDays(Date.parse(day), env.now, RECENT_DAYS);
    }
    const organization = linkedObject(env.graph, object, "mnt_organization", "organization");
    return chipId === chipIdOf("organization", organization);
  },
  model: (env, objects) => {
    const groups = new Map<string, PersonGroup>();
    for (const object of objects) {
      const organization = linkedObject(env.graph, object, "mnt_organization", "organization");
      const key = chipIdOf("organization", organization);
      const group = groups.get(key) ?? { organization: refOrNull(organization), people: [] };
      group.people.push({
        ref: refOf(object),
        role: stringField(object, "mnt_role"),
        lastMeeting: monthDay(lastMeetingDay(env.graph, object.path)),
      });
      groups.set(key, group);
    }
    const ordered = [...groups.values()].sort((a, b) =>
      a.organization && b.organization
        ? compareTitles(a.organization, b.organization)
        : Number(a.organization === null) - Number(b.organization === null),
    );
    for (const group of ordered) group.people.sort((a, b) => compareTitles(a.ref, b.ref));
    return { groups: ordered, count: objects.length };
  },
  firstPath: (model) => model.groups[0]?.people[0]?.ref.path ?? null,
  render({ actions }, model, container) {
    if (model.count === 0) {
      objectList(container, [], "일치하는 person 없음");
      return;
    }
    for (const group of model.groups) {
      groupHead(
        container,
        group.organization ? `▦ ${group.organization.title}` : "조직 없음",
        group.people.length,
      );
      const grid = container.createDiv({ cls: "atlas-gallery" });
      for (const person of group.people) {
        const element = grid.createDiv({ cls: "atlas-pcard" });
        avatar(element, person.ref.title, true);
        element.createDiv({ cls: "atlas-card-title", text: person.ref.title });
        if (person.role) element.createDiv({ cls: "atlas-card-sub", text: person.role });
        element.createDiv({
          cls: "atlas-card-caption",
          text: `마지막 미팅 ${person.lastMeeting ?? "—"}`,
        });
        makeOpenable(element, (newLeaf) => actions.openObject(person.ref.path, newLeaf));
      }
    }
  },
});
