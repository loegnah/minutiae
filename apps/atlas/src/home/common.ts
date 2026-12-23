import { matchesQuery } from "../mention";
import { linkedTo, stringField } from "../objectGraph";
import type { ObjectGraph } from "../objectGraph";
import { type AtlasObject, type ObjectRef, refOf } from "../objectIndex";
import type { PageActions } from "../page/context";
import type { ObjectType } from "../schema";
import type { AtlasScreen, HomeEnv } from "./types";

/** What a screen needs to act: open objects, make new ones, jump to the tracker, move within Atlas. */
export interface HomeContext {
  actions: PageActions;
  /** Shows another screen in the active tab, or in a tab of its own. */
  go(screen: AtlasScreen, newTab: boolean): void;
}

export interface FilterChip {
  id: string;
  label: string;
  /** Chips of one group are alternatives; the groups narrow each other. */
  group: string;
}

export interface ChipView extends FilterChip {
  on: boolean;
}

export interface IndexState {
  query: string;
  chips: ReadonlySet<string>;
}

/** An index ready to draw. Equal keys mean equal indexes, so the screen keeps the one it has. */
export interface PreparedIndex {
  key: string;
  /** Every object of the type; the title bar shows it. */
  total: number;
  /** The objects the index starts from, before search and chips. */
  candidates: number;
  shown: number;
  /** What the fixed sort is, for the toolbar. */
  sort: string;
  chips: ChipView[];
  /** The row Enter in the search box opens. */
  firstPath: string | null;
  render(ctx: HomeContext, container: HTMLElement): void;
}

export interface TypeIndex {
  type: ObjectType;
  prepare(env: HomeEnv, state: IndexState): PreparedIndex;
}

export interface IndexSpec<Model> {
  type: ObjectType;
  /** The fixed sort, as the toolbar words it. */
  sort: string;
  /** The objects the index starts from; every object of the type by default. */
  base?(env: HomeEnv): readonly AtlasObject[];
  chips?(env: HomeEnv, base: readonly AtlasObject[]): FilterChip[];
  /** Whether the object matches one chip; the chip is of a group that has it on. */
  passes?(env: HomeEnv, object: AtlasObject, chipId: string): boolean;
  /** Plain data for everything the index shows; `objects` already passed search and chips. */
  model(env: HomeEnv, objects: readonly AtlasObject[], base: readonly AtlasObject[]): Model;
  firstPath(model: Model): string | null;
  render(ctx: HomeContext, model: Model, container: HTMLElement): void;
}

function passesChips(
  env: HomeEnv,
  object: AtlasObject,
  active: readonly FilterChip[],
  passes: NonNullable<IndexSpec<unknown>["passes"]>,
): boolean {
  const groups = new Set(active.map((chip) => chip.group));
  return [...groups].every((group) =>
    active.some((chip) => chip.group === group && passes(env, object, chip.id)),
  );
}

export function defineIndex<Model>(spec: IndexSpec<Model>): TypeIndex {
  return {
    type: spec.type,
    prepare(env, state) {
      const base = spec.base?.(env) ?? env.graph.index.list(spec.type);
      const chips = spec.chips?.(env, base) ?? [];
      const active = chips.filter((chip) => state.chips.has(chip.id));
      const passes = spec.passes;
      const objects = base.filter(
        (object) =>
          matchesQuery(object, state.query) &&
          (!passes || passesChips(env, object, active, passes)),
      );
      const model = spec.model(env, objects, base);
      const chipViews = chips.map((chip) => ({ ...chip, on: state.chips.has(chip.id) }));
      const total = env.graph.index.list(spec.type).length;
      return {
        key: JSON.stringify([model, chipViews, total, base.length]),
        total,
        candidates: base.length,
        shown: objects.length,
        sort: spec.sort,
        chips: chipViews,
        firstPath: spec.firstPath(model),
        render: (ctx, container) => spec.render(ctx, model, container),
      };
    },
  };
}

/** The object that `object` links to through `key`, when it has the given type. */
export function linkedObject(
  graph: ObjectGraph,
  object: AtlasObject,
  key: string,
  type: ObjectType,
): AtlasObject | null {
  return linkedTo(graph, object.path, key, type)[0] ?? null;
}

export function chipIdOf(group: string, parent: AtlasObject | null): string {
  return `${group}:${parent?.path ?? ""}`;
}

/** One chip per parent object that some of `objects` points at, by title. */
export function parentChips(
  group: string,
  objects: readonly AtlasObject[],
  parentOf: (object: AtlasObject) => AtlasObject | null,
): FilterChip[] {
  const parents = new Map<string, AtlasObject>();
  for (const object of objects) {
    const parent = parentOf(object);
    if (parent) parents.set(parent.path, parent);
  }
  return [...parents.values()]
    .sort((a, b) => a.title.localeCompare(b.title))
    .map((parent) => ({ id: chipIdOf(group, parent), label: parent.title, group }));
}

/** Newest id first: "ISS-27" before "ISS-9". */
export function compareIdsDescending(a: ObjectRef, b: ObjectRef): number {
  return (b.id ?? "").localeCompare(a.id ?? "", undefined, { numeric: true });
}

export function compareTitles(a: ObjectRef, b: ObjectRef): number {
  return a.title.localeCompare(b.title) || (a.id ?? "").localeCompare(b.id ?? "");
}

export function refOrNull(object: AtlasObject | null): ObjectRef | null {
  return object ? refOf(object) : null;
}

export function descriptionOf(object: AtlasObject): string | null {
  return stringField(object, "mnt_description");
}
