import { resolveEntityColorHex } from "@minutiae/shared/entityColors";
import { SHARED_FRONTMATTER_KEYS } from "@minutiae/shared/frontmatterKeys";
import { TYPE_LOOKS } from "@minutiae/shared/typeLooks";

import { RECORD_TYPES } from "./home/nav";
import { TYPE_PLURALS } from "./home/types";
import { type ObjectGraph, linkedFrom, linkedTo, stringField } from "./objectGraph";
import type { AtlasObject } from "./objectIndex";
import { type ObjectKeys, objectKeyOf } from "./objectKeys";
import { objectSwatch } from "./page/header";
import { OBJECT_TYPES, type ObjectType } from "./schema";

/** The views of the rail, in display order. */
export const SIDEBAR_VIEWS = [
  { id: "default", label: "기본", icon: "layout-grid", commandName: "Default" },
  { id: "team", label: "Team", icon: TYPE_LOOKS.team.icon, commandName: "Team" },
  {
    id: "initiative",
    label: "Initiative",
    icon: TYPE_LOOKS.initiative.icon,
    commandName: "Initiative",
  },
] as const;

export type SidebarViewId = (typeof SIDEBAR_VIEWS)[number]["id"];

/** Selects the records without an initiative; object keys are ids or paths, so none is empty. */
export const UNLINKED = "";

export interface SidebarState {
  view: SidebarViewId;
  /** The key of the initiative to show, `UNLINKED`, or null before the first choice. */
  initiative: string | null;
}

export function parseSidebarState(raw: unknown): SidebarState {
  const { view, initiative } = (raw ?? {}) as Record<string, unknown>;
  return {
    view: SIDEBAR_VIEWS.find(({ id }) => id === view)?.id ?? "default",
    initiative: typeof initiative === "string" ? initiative : null,
  };
}

export interface ObjectItem {
  path: string;
  title: string;
  icon: string;
  color: string | null;
  isFavorite: boolean;
  /** The small text next to the title; empty for none. */
  detail: string;
}

export interface DefaultViewModel {
  view: "default";
  favorites: ObjectItem[];
  recents: ObjectItem[];
  counts: Record<ObjectType, number>;
}

export interface TeamViewModel {
  view: "team";
  /** `path` is null for the initiatives without a team. */
  teams: { path: string | null; title: string; recordCount: number; initiatives: ObjectItem[] }[];
  recentRecords: ObjectItem[];
}

export interface InitiativeViewModel {
  view: "initiative";
  choices: { key: string; title: string; color: string | null }[];
  selectedKey: string;
  /** Null while the records without an initiative are shown. */
  selected: { path: string; title: string; team: string; projectCount: number } | null;
  sections: { type: ObjectType; label: string; items: ObjectItem[] }[];
}

export type SidebarModel = DefaultViewModel | TeamViewModel | InitiativeViewModel;

export interface SidebarSources {
  graph: ObjectGraph;
  favorites: ObjectKeys;
  recents: ObjectKeys;
}

const SHOWN_RECENTS = 5;

/** `YYYY-MM-DD…` of the record, or of its creation; such text sorts by time. */
function recordDate(record: AtlasObject): string {
  const date =
    stringField(record, "mnt_date") ?? stringField(record, SHARED_FRONTMATTER_KEYS.created);
  return date && /^\d{4}-\d{2}-\d{2}/.test(date) ? date : "";
}

function toItem(object: AtlasObject, favorites: ObjectKeys, detail: string): ObjectItem {
  const look = TYPE_LOOKS[object.type];
  return {
    path: object.path,
    title: object.title,
    icon: look.icon,
    color: objectSwatch(object.frontmatter) ?? resolveEntityColorHex(look.color),
    isFavorite: favorites.has(object.path),
    detail,
  };
}

interface LinkedRecord {
  record: AtlasObject;
  initiative: AtlasObject | null;
}

/** Every note, meeting and decision with its initiative, newest first. */
function listRecords(graph: ObjectGraph): LinkedRecord[] {
  return RECORD_TYPES.flatMap((type) => graph.index.list(type))
    .map((record) => ({
      record,
      date: recordDate(record),
      initiative: linkedTo(graph, record.path, "mnt_initiative", "initiative")[0] ?? null,
    }))
    .sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? 1 : -1));
}

function teamOf(graph: ObjectGraph, initiative: AtlasObject): AtlasObject | null {
  return linkedTo(graph, initiative.path, "mnt_team", "team")[0] ?? null;
}

function defaultView({ graph, favorites, recents }: SidebarSources): DefaultViewModel {
  const plainItem = (object: AtlasObject) => toItem(object, favorites, "");
  const counts = Object.fromEntries(
    OBJECT_TYPES.map((type) => [type, graph.index.list(type).length]),
  ) as Record<ObjectType, number>;
  return {
    view: "default",
    favorites: favorites.resolve(graph.index).map(plainItem),
    recents: recents
      .resolve(graph.index)
      .filter(({ path }) => !favorites.has(path))
      .slice(0, SHOWN_RECENTS)
      .map(plainItem),
    counts,
  };
}

function teamView({ graph, favorites }: SidebarSources): TeamViewModel {
  const records = listRecords(graph);
  const recordCounts = new Map<string, number>();
  for (const { initiative } of records) {
    if (initiative) {
      recordCounts.set(initiative.path, (recordCounts.get(initiative.path) ?? 0) + 1);
    }
  }

  const initiatives = graph.index
    .list("initiative")
    .map((initiative) => ({ initiative, team: teamOf(graph, initiative)?.path ?? null }));
  const groups = [
    ...graph.index.list("team").map(({ path, title }) => ({ path, title })),
    { path: null, title: "팀 없음" },
  ];
  return {
    view: "team",
    teams: groups.flatMap(({ path, title }) => {
      const members = initiatives.filter(({ team }) => team === path);
      if (path === null && members.length === 0) return [];
      const countOf = (initiative: AtlasObject) => recordCounts.get(initiative.path) ?? 0;
      return {
        path,
        title,
        recordCount: members.reduce((sum, { initiative }) => sum + countOf(initiative), 0),
        initiatives: members.map(({ initiative }) => {
          const count = countOf(initiative);
          return toItem(initiative, favorites, count > 0 ? `기록 ${count}` : "기록 없음");
        }),
      };
    }),
    recentRecords: records
      .slice(0, SHOWN_RECENTS)
      .map(({ record, initiative }) => toItem(record, favorites, initiative?.title ?? "")),
  };
}

function initiativeView(
  { graph, favorites }: SidebarSources,
  wantedKey: string | null,
): InitiativeViewModel {
  const records = listRecords(graph);
  const initiatives = graph.index.list("initiative");
  const choices = initiatives.map((initiative) => ({
    key: objectKeyOf(initiative.path),
    title: initiative.title,
    color: toItem(initiative, favorites, "").color,
  }));
  if (choices.length === 0 || records.some(({ initiative }) => !initiative)) {
    choices.push({ key: UNLINKED, title: "연결 없음", color: null });
  }

  const selectedKey = (choices.find(({ key }) => key === wantedKey) ?? choices[0]).key;
  const selected = initiatives.find(({ path }) => objectKeyOf(path) === selectedKey) ?? null;
  const shown = records.filter(({ initiative }) => initiative?.path === selected?.path);
  return {
    view: "initiative",
    choices,
    selectedKey,
    selected: selected && {
      path: selected.path,
      title: selected.title,
      team: teamOf(graph, selected)?.title ?? "",
      projectCount: linkedFrom(graph, selected.path, "project", ["mnt_initiative"]).length,
    },
    sections: RECORD_TYPES.map((type) => ({
      type,
      label: TYPE_PLURALS[type],
      items: shown
        .filter(({ record }) => record.type === type)
        .map(({ record }) => toItem(record, favorites, recordDate(record).slice(5, 10))),
    })),
  };
}

export function buildSidebarModel(sources: SidebarSources, state: SidebarState): SidebarModel {
  switch (state.view) {
    case "default":
      return defaultView(sources);
    case "team":
      return teamView(sources);
    case "initiative":
      return initiativeView(sources, state.initiative);
  }
}
