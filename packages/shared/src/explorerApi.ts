import { type EventRef, type Events, Notice, type Plugin, type WorkspaceLeaf } from "obsidian";

/** Minutiae Explorer sends its API with this workspace event, and null when it unloads. */
export const EXPLORER_API_EVENT = "minutiae-explorer:api";
/** A plugin that loads after Minutiae Explorer asks for the API with this workspace event. */
export const EXPLORER_API_REQUEST_EVENT = "minutiae-explorer:api-request";

/** A sidebar that another plugin draws inside the Explorer tab, in place of the files. */
export interface ExplorerPanel<TLeaf = WorkspaceLeaf> {
  readonly id: string;
  readonly label: string;
  /** A Lucide icon name. */
  readonly icon: string;
  /** Whether focusing a claimed leaf also opens a collapsed left sidebar. */
  readonly expandsSidebar: boolean;
  /** Whether the Explorer shows this panel while `leaf` has the focus. */
  claims(leaf: TLeaf): boolean;
  /** Draws the panel and returns its cleanup; runs once for each Explorer tab. */
  mount(container: HTMLElement): () => void;
}

export interface ExplorerPanelHandle {
  open(): Promise<void>;
  /** Call when the answer of `claims` may have changed without a change of the active leaf. */
  sync(): Promise<void>;
  remove(): void;
}

export interface ExplorerApi<TLeaf = WorkspaceLeaf> {
  addPanel(panel: ExplorerPanel<TLeaf>): ExplorerPanelHandle;
}

interface ExplorerEvents extends Events {
  on(name: typeof EXPLORER_API_EVENT, callback: (api: ExplorerApi | null) => void): EventRef;
  on(name: typeof EXPLORER_API_REQUEST_EVENT, callback: () => void): EventRef;
}

export function explorerEvents(plugin: Plugin): ExplorerEvents {
  return plugin.app.workspace as Events as ExplorerEvents;
}

/** Adds `panel` to the Explorer whichever plugin loads first, and again after the Explorer reloads. */
export function connectExplorerPanel(
  plugin: Plugin,
  panel: ExplorerPanel,
  replacedViewType: string,
): Pick<ExplorerPanelHandle, "open" | "sync"> {
  const { workspace } = plugin.app;
  const events = explorerEvents(plugin);
  let connected: { api: ExplorerApi; handle: ExplorerPanelHandle } | null = null;

  plugin.registerEvent(
    events.on(EXPLORER_API_EVENT, (api) => {
      if (connected?.api === api) return;
      connected = api && { api, handle: api.addPanel(panel) };
    }),
  );
  plugin.register(() => connected?.handle.remove());
  events.trigger(EXPLORER_API_REQUEST_EVENT);
  // Saved layouts still hold the tab that this panel replaced.
  workspace.onLayoutReady(() => workspace.detachLeavesOfType(replacedViewType));

  return {
    async open() {
      if (connected) await connected.handle.open();
      else new Notice(`Turn on Minutiae Explorer to see the ${panel.label} sidebar.`);
    },
    async sync() {
      await connected?.handle.sync();
    },
  };
}
