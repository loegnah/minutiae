import type { WorkspaceLeaf } from "obsidian";

export const ATLAS_PLUGIN_ID = "minutiae-atlas";
export const ATLAS_VIEW_TYPE = "minutiae-atlas-home";

/** One row of the Atlas nav: home or an object type. */
export interface AtlasNavItem {
  /** What `AtlasApi.open` takes: "home" or a type id. */
  screen: string;
  glyph: string;
  label: string;
  /** Hex color of the type; null for home. */
  color: string | null;
  /** Objects of the type; null for home. */
  count: number | null;
}

export interface AtlasNavGroup {
  /** Null for the group that has no heading, as home. */
  label: string | null;
  items: AtlasNavItem[];
}

/** What `minutiae-atlas` exposes as `plugin.api` for other plugins; values are plain JSON. */
export interface AtlasApi {
  readonly version: 1;
  /** Home first, then the types by group. */
  nav(): AtlasNavGroup[];
  /** The screen an Atlas tab or Atlas-supported object note shows; null for any other leaf. */
  screenOf(leaf: WorkspaceLeaf): string | null;
  /** Shows the screen in the Atlas tab the user saw last, reuses an Atlas object note tab when none is open, or opens a new tab. */
  open(screen: string, options?: { newTab?: boolean }): Promise<void>;
  /** Calls back when `nav` or `screenOf` may give another value; returns the unsubscribe. */
  subscribe(listener: () => void): () => void;
}

/** The Atlas API, or null while that plugin is off or speaks another version. */
export function getAtlasApi(app: unknown): AtlasApi | null {
  const plugins = (app as { plugins?: { getPlugin(id: string): unknown } }).plugins;
  const atlas = plugins?.getPlugin(ATLAS_PLUGIN_ID) as { api?: { version?: unknown } } | null;
  const api = atlas?.api;
  return api?.version === 1 ? (api as AtlasApi) : null;
}
