import { SHARED_FRONTMATTER_KEYS } from "@minutiae/shared/frontmatterKeys";

import { stringField } from "../../objectGraph";
import { type AtlasObject, type ObjectRef, refOf } from "../../objectIndex";
import {
  type ListItem,
  type ObjectActions,
  type TimelineItem,
  actionButton,
  collapsedMemo,
  objectListItem,
} from "../blocks";
import type { LayoutContext } from "../context";
import { dateOnly, monthDay } from "../format";

/** The pages leave the created time out, as the mockup does. */
export const CREATED_KEY = SHARED_FRONTMATTER_KEYS.created;
export const STATUS_KEY = "mnt_status";
export const DATE_KEY = "mnt_date";

/** Lists on a hub page show this many rows; the panel count shows them all. */
export const RECENT_LIMIT = 5;
export const PEOPLE_LIMIT = 8;

/** One row of a list: the object, and a badge or a small note at the end. */
export interface RefRow {
  ref: ObjectRef;
  badge?: string;
  via?: string;
}

/** An object with the day it happened, as "2026-12-21". */
export interface DatedRef {
  ref: ObjectRef;
  date: string | null;
}

export function toRow(object: AtlasObject, extra: Omit<RefRow, "ref"> = {}): RefRow {
  return { ref: refOf(object), ...extra };
}

/** The status text of a decision or an issue, lowercase; null when it has none. */
export function statusOf(object: AtlasObject): string | null {
  return stringField(object, STATUS_KEY)?.toLowerCase() ?? null;
}

/** A row that carries the decision's status as a badge. */
export function decisionRow(decision: AtlasObject): RefRow {
  const status = statusOf(decision);
  return toRow(decision, status ? { badge: status } : {});
}

export function toDated(object: AtlasObject): DatedRef {
  return { ref: refOf(object), date: dateOnly(object.frontmatter[DATE_KEY]) };
}

export function rowItems(rows: readonly RefRow[], actions: ObjectActions): ListItem[] {
  return rows.map(({ ref, badge, via }) => objectListItem(ref, actions, { badge, via }));
}

/** Dated rows show the month and day at the end. */
export function datedItems(rows: readonly DatedRef[], actions: ObjectActions): ListItem[] {
  return rows.map(({ ref, date }) =>
    objectListItem(ref, actions, { via: monthDay(date) ?? undefined }),
  );
}

/** The first row is the latest point. */
export function timelineItems(rows: readonly DatedRef[], actions: ObjectActions): TimelineItem[] {
  return rows.map(({ ref, date }, at) => ({
    date: date ?? undefined,
    title: ref.title,
    id: ref.id,
    now: at === 0,
    onOpen: (newLeaf) => actions.openObject(ref.path, newLeaf),
    onContextMenu: actions.showObjectMenu
      ? (event) => actions.showObjectMenu?.(ref.path, event)
      : undefined,
  }));
}

/** The bar at the end of a hub's panels; it shows or hides the note body. */
export function memoBar(container: HTMLElement, ctx: LayoutContext): void {
  collapsedMemo(container, {
    expanded: ctx.body.expanded,
    onToggle: (expanded) => ctx.body.setExpanded(expanded),
  });
}

/** How other notes link to the page's own object. */
export function selfLinktext(ctx: LayoutContext): string {
  return ctx.actions.linktextFor(ctx.object.path, ctx.object.path);
}

/** A creation button: it stays disabled while `run` works, so one click makes one object. */
export function taskButton(
  parent: HTMLElement,
  options: {
    label: string;
    primary?: boolean;
    small?: boolean;
    run: () => Promise<unknown>;
  },
): HTMLButtonElement {
  const { run, ...look } = options;
  const button: HTMLButtonElement = actionButton(parent, {
    ...look,
    onClick: () => {
      button.disabled = true;
      void run()
        .catch((error: unknown) => console.error("Minutiae Atlas: the action failed.", error))
        .finally(() => {
          button.disabled = false;
        });
    },
  });
  return button;
}

export function openInTrackerButton(parent: HTMLElement, ctx: LayoutContext): HTMLButtonElement {
  return actionButton(parent, {
    label: "▣ 트래커에서 열기",
    primary: true,
    onClick: () => ctx.actions.openInTracker(),
  });
}
