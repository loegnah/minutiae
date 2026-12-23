import { parseObjectFileName } from "@minutiae/shared/objectIds";
import {
  type TabScopes,
  type TabsController,
  type TabsState,
  getActiveTab,
  parseTabsState,
} from "@minutiae/shared/tabs";
import { TYPE_LOOKS } from "@minutiae/shared/typeLooks";

import { type AtlasScreen, HOME_SCREEN, TYPE_PLURALS, isAtlasScreen } from "./home/types";
import type { ObjectIndex } from "./objectIndex";

const DATA_KEY = "tabs";

/** A tab shows an Atlas screen or the note of an object. */
export type AtlasScope = AtlasScreen | { object: string };
export type AtlasTabs = TabsController<AtlasScope>;

export function objectPathOf(scope: AtlasScope): string | null {
  return typeof scope === "string" ? null : scope.object;
}

function parseScope(raw: unknown): AtlasScope | null {
  if (isAtlasScreen(raw)) return raw;
  const path =
    raw !== null && typeof raw === "object" ? (raw as { object?: unknown }).object : null;
  return typeof path === "string" && path ? { object: path } : null;
}

export const atlasScopes: TabScopes<AtlasScope> = {
  initial: HOME_SCREEN,
  key: (scope) => (typeof scope === "string" ? scope : `object:${scope.object}`),
  parse: parseScope,
};

export function parseAtlasTabs(data: unknown): TabsState<AtlasScope> {
  const raw =
    data !== null && typeof data === "object" ? (data as Record<string, unknown>)[DATA_KEY] : null;
  return parseTabsState(atlasScopes, raw);
}

export function atlasTabsData(state: TabsState<AtlasScope>): Record<string, unknown> {
  return { [DATA_KEY]: state };
}

/** The screen of the active tab, or the one its object was opened from. */
export function currentScreen(state: TabsState<AtlasScope>): AtlasScreen {
  const { scope, back = [] } = getActiveTab(state);
  return [...back, scope].filter(isAtlasScreen).pop() ?? HOME_SCREEN;
}

export function renameObjectScope(oldPath: string, newPath: string) {
  return (scope: AtlasScope): AtlasScope =>
    objectPathOf(scope) === oldPath ? { object: newPath } : scope;
}

export function describeScope(
  scope: AtlasScope,
  objects: Pick<ObjectIndex, "get">,
): { title: string; icon: string } {
  if (scope === HOME_SCREEN) return { title: "Home", icon: "house" };
  if (typeof scope === "string") {
    return { title: TYPE_PLURALS[scope], icon: TYPE_LOOKS[scope].icon };
  }
  const object = objects.get(scope.object);
  if (object) return { title: object.title, icon: TYPE_LOOKS[object.type].icon };
  // A note that was just made is not in the index yet.
  const basename = scope.object.replace(/^.*\//, "").replace(/\.md$/, "");
  return { title: parseObjectFileName(basename).title, icon: "file-text" };
}
