import type { AtlasApi } from "@minutiae/shared/atlasApi";
import type { App } from "obsidian";

import { atlasNav } from "./home/nav";
import { isAtlasScreen } from "./home/types";
import { AtlasHomeView, openAtlas } from "./home/view";
import type { ObjectIndex } from "./objectIndex";

export interface PublishedAtlasApi {
  api: AtlasApi;
  /** Tells subscribers that the nav or a shown screen changed. */
  notify(): void;
}

export function createAtlasApi(app: App, objects: ObjectIndex): PublishedAtlasApi {
  const listeners = new Set<() => void>();
  const api: AtlasApi = {
    version: 1,
    nav: () => atlasNav(objects),
    screenOf: ({ view }) => (view instanceof AtlasHomeView ? view.current() : null),
    open: async (screen, options) => {
      if (isAtlasScreen(screen)) await openAtlas(app, screen, options?.newTab);
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return { api, notify: () => listeners.forEach((listener) => listener()) };
}
