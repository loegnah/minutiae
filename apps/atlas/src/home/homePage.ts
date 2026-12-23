import { resolveEntityColorHex } from "@minutiae/shared/entityColors";
import { TYPE_LOOKS } from "@minutiae/shared/typeLooks";

import { rankObjects } from "../mention";
import { meetingActionItems } from "../objectGraph";
import { type AtlasObject, type ObjectRef, refOf } from "../objectIndex";
import { layoutGrid, objectList, objectListItem, panel } from "../page/blocks";
import { dateOnly, plainTaskText } from "../page/format";
import { DATE_KEY, statusOf, taskButton } from "../page/layouts/common";
import { OBJECT_TYPES, type ObjectType, TYPE_SCHEMAS } from "../schema";
import { type HomeContext } from "./common";
import { groupHead, tile } from "./homeBlocks";
import { agoLabel, dayCaption, startOfDay } from "./time";
import { TYPE_PLURALS, type HomeEnv } from "./types";

/** The types the home screen offers a create button for. */
export const QUICK_CREATE_TYPES: readonly ObjectType[] = [
  "decision",
  "meeting",
  "note",
  "person",
  "component",
];

/** The tracker owns these two, so their tile points there instead of at recent edits. */
const TRACKER_TYPES: readonly ObjectType[] = ["issue", "project"];

export const RECENT_LIMIT = 6;
export const ACTION_LIMIT = 8;
export const SEARCH_LIMIT = 30;

export interface TileData {
  type: ObjectType;
  count: number;
  caption: string;
}

export interface TileGroup {
  label: string;
  tiles: TileData[];
}

export interface OpenAction {
  text: string;
  meeting: ObjectRef;
}

export interface SearchRow {
  ref: ObjectRef;
  /** The type name, for the end of the row. */
  typeLabel: string;
}

export interface HomeModel {
  total: number;
  modifiedToday: number;
  groups: TileGroup[];
  recent: { ref: ObjectRef; ago: string }[];
  /** Decisions that wait for review, newest first. */
  proposed: ObjectRef[];
  openActions: OpenAction[];
  openActionCount: number;
  /** The ranked matches of the search box; null when the box is empty. */
  results: SearchRow[] | null;
}

function tileCaption(env: HomeEnv, type: ObjectType, objects: readonly AtlasObject[]): string {
  if (TRACKER_TYPES.includes(type)) return "tracker";
  if (objects.length === 0) return "객체 없음";
  const latest = Math.max(...objects.map((object) => env.modifiedAt(object.path)));
  return latest > 0 ? `최근 수정 ${dayCaption(latest, env.now)}` : "객체 있음";
}

const GROUP_LABELS = { doc: "문서형 · 본문 중심", hub: "허브형 · 연결 중심" } as const;

function openActionsOf(env: HomeEnv): OpenAction[] {
  const { graph } = env;
  const meetings = graph.index
    .list("meeting")
    .filter((meeting) => graph.tasks(meeting.path).some((task) => !task.done))
    .sort((a, b) =>
      (dateOnly(b.frontmatter[DATE_KEY]) ?? "").localeCompare(
        dateOnly(a.frontmatter[DATE_KEY]) ?? "",
      ),
    );
  return meetings.flatMap((meeting) => {
    const lines = env.lines(meeting.path);
    return meetingActionItems(graph, meeting.path, (line) => lines?.[line])
      .filter((item) => !item.done)
      .map((item) => ({ text: plainTaskText(item.text), meeting: refOf(meeting) }));
  });
}

export function homeModel(env: HomeEnv, query: string): HomeModel {
  const objects = env.graph.index.list();
  const times = new Map(objects.map((object) => [object.path, env.modifiedAt(object.path)]));
  const today = startOfDay(env.now);
  const openActions = openActionsOf(env);
  const needle = query.trim();
  return {
    total: objects.length,
    modifiedToday: objects.filter((object) => (times.get(object.path) ?? 0) >= today).length,
    groups: (["doc", "hub"] as const).map((group) => ({
      label: GROUP_LABELS[group],
      tiles: OBJECT_TYPES.filter((type) => TYPE_SCHEMAS[type].group === group).map((type) => {
        const ofType = objects.filter((object) => object.type === type);
        return { type, count: ofType.length, caption: tileCaption(env, type, ofType) };
      }),
    })),
    recent: objects
      .filter((object) => (times.get(object.path) ?? 0) > 0)
      .sort((a, b) => (times.get(b.path) ?? 0) - (times.get(a.path) ?? 0))
      .slice(0, RECENT_LIMIT)
      .map((object) => ({
        ref: refOf(object),
        ago: agoLabel(times.get(object.path) ?? 0, env.now),
      })),
    proposed: env.graph.index
      .list("decision")
      .filter((decision) => statusOf(decision) === "proposed")
      .sort((a, b) =>
        (dateOnly(b.frontmatter[DATE_KEY]) ?? "").localeCompare(
          dateOnly(a.frontmatter[DATE_KEY]) ?? "",
        ),
      )
      .map(refOf),
    openActions: openActions.slice(0, ACTION_LIMIT),
    openActionCount: openActions.length,
    results: needle
      ? rankObjects(objects, needle)
          .slice(0, SEARCH_LIMIT)
          .map((object) => ({ ref: refOf(object), typeLabel: TYPE_LOOKS[object.type].label }))
      : null,
  };
}

export function homeDescription(model: HomeModel): string {
  return `객체 ${model.total}개 · 오늘 수정 ${model.modifiedToday}개`;
}

/** The quick create buttons; the search box and the title stay with the frame. */
export function renderQuickCreate(ctx: HomeContext, container: HTMLElement): void {
  for (const type of QUICK_CREATE_TYPES) {
    taskButton(container, {
      label: `+ ${TYPE_LOOKS[type].glyph} ${TYPE_LOOKS[type].label}`,
      run: () => ctx.actions.createObject({ type, prefill: {} }),
    });
  }
}

function renderResults(ctx: HomeContext, model: HomeModel, container: HTMLElement): void {
  const { body } = panel(container, { title: "검색 결과", count: model.results?.length ?? 0 });
  objectList(
    body,
    (model.results ?? []).map(({ ref, typeLabel }) =>
      objectListItem(ref, ctx.actions.openObject, { via: typeLabel }),
    ),
    "일치하는 객체 없음",
  );
}

export function renderHome(ctx: HomeContext, model: HomeModel, container: HTMLElement): void {
  if (model.results) {
    renderResults(ctx, model, container);
    return;
  }
  const { openObject } = ctx.actions;
  for (const group of model.groups) {
    groupHead(container, group.label);
    const grid = layoutGrid(container, group.tiles.length === 4 ? "four" : "five");
    for (const { type, count, caption } of group.tiles) {
      tile(grid, {
        glyph: TYPE_LOOKS[type].glyph,
        label: TYPE_PLURALS[type],
        count,
        caption,
        color: resolveEntityColorHex(TYPE_LOOKS[type].color),
        onOpen: (newTab) => ctx.go(type, newTab),
      });
    }
  }

  const columns = layoutGrid(container, "wide-side");
  const recent = panel(columns, { title: "최근 수정", count: model.recent.length });
  objectList(
    recent.body,
    model.recent.map(({ ref, ago }) => objectListItem(ref, openObject, { via: ago })),
    "수정한 객체 없음",
  );

  const side = columns.createDiv({ cls: "atlas-stack" });
  const proposed = panel(side, { title: "검토 대기 decision", count: model.proposed.length });
  objectList(
    proposed.body,
    model.proposed.map((ref) => ({
      ...objectListItem(ref, openObject),
      badge: "proposed",
    })),
    "검토 대기 없음",
  );
  const actions = panel(side, { title: "열린 액션 아이템", count: model.openActionCount });
  objectList(
    actions.body,
    model.openActions.map(({ text, meeting }) => ({
      title: `☐ ${text}`,
      via: meeting.id ?? meeting.title,
      onOpen: (newLeaf: boolean) => openObject(meeting.path, newLeaf),
    })),
    "열린 액션 아이템 없음",
  );
}
