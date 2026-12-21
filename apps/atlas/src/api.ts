import type { AtlasApi } from "@minutiae/shared/atlasApi";
import { isAtlasObjectType } from "@minutiae/shared/objectTypes";
import { type App, MarkdownView, type WorkspaceLeaf } from "obsidian";

import { type AtlasLeafSnapshot, resolveAtlasScreen } from "./atlasNavigation";
import { atlasNav } from "./home/nav";
import { isAtlasScreen } from "./home/types";
import { AtlasHomeView, openAtlas } from "./home/view";
import type { ObjectIndex } from "./objectIndex";

export interface PublishedAtlasApi {
  api: AtlasApi;
  /** Tells subscribers that the nav or a shown screen changed. */
  notify(): void;
}

function snapshotLeaf(leaf: WorkspaceLeaf | null): AtlasLeafSnapshot | null {
  if (!leaf) return null;
  if (leaf.view instanceof AtlasHomeView) return { kind: "atlas", screen: leaf.view.current() };
  if (leaf.view instanceof MarkdownView) {
    return { kind: "markdown", filePath: leaf.view.file?.path ?? null };
  }
  return { kind: "other" };
}

export function isAtlasObjectLeaf(leaf: WorkspaceLeaf, objects: Pick<ObjectIndex, "get">): boolean {
  if (!(leaf.view instanceof MarkdownView) || !leaf.view.file) return false;
  const object = objects.get(leaf.view.file.path);
  return !!object && isAtlasObjectType(object.type);
}

export function createAtlasApi(app: App, objects: ObjectIndex): PublishedAtlasApi {
  const listeners = new Set<() => void>();
  const api: AtlasApi = {
    version: 1,
    nav: () => atlasNav(objects),
    screenOf: (leaf) => resolveAtlasScreen(snapshotLeaf(leaf), objects),
    open: async (screen, options) => {
      if (isAtlasScreen(screen)) {
        await openAtlas(app, screen, {
          newTab: options?.newTab,
          reuseObjectLeaf: (leaf) => isAtlasObjectLeaf(leaf, objects),
        });
      }
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return { api, notify: () => listeners.forEach((listener) => listener()) };
}
