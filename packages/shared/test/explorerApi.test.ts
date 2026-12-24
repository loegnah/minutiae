import { describe, expect, it, mock } from "bun:test";

import type { Plugin } from "obsidian";

import type { ExplorerApi, ExplorerPanel } from "../src/explorerApi";

const notices: string[] = [];
await mock.module("obsidian", () => ({
  Notice: class {
    constructor(message: string) {
      notices.push(message);
    }
  },
}));
const { EXPLORER_API_EVENT, EXPLORER_API_REQUEST_EVENT, connectExplorerPanel } =
  await import("../src/explorerApi");

function setup() {
  const listeners = new Map<string, ((payload?: unknown) => void)[]>();
  const detached: string[] = [];
  const workspace = {
    on: (name: string, listener: (payload?: unknown) => void) => {
      listeners.set(name, [...(listeners.get(name) ?? []), listener]);
      return {};
    },
    trigger: (name: string, payload?: unknown) => {
      for (const listener of listeners.get(name) ?? []) listener(payload);
    },
    onLayoutReady: (callback: () => void) => callback(),
    detachLeavesOfType: (type: string) => detached.push(type),
  };
  const plugin = { app: { workspace }, registerEvent: () => {}, register: () => {} };

  const startExplorer = () => {
    const calls: string[] = [];
    const api: ExplorerApi = {
      addPanel: ({ id }) => {
        calls.push(`add:${id}`);
        return {
          open: async () => void calls.push("open"),
          sync: async () => void calls.push("sync"),
          remove: () => void calls.push("remove"),
        };
      },
    };
    workspace.on(EXPLORER_API_REQUEST_EVENT, () => workspace.trigger(EXPLORER_API_EVENT, api));
    workspace.trigger(EXPLORER_API_EVENT, api);
    return calls;
  };
  const connect = () =>
    connectExplorerPanel(
      plugin as unknown as Plugin,
      { id: "atlas", label: "Atlas" } as ExplorerPanel,
      "old-sidebar",
    );
  return { workspace, detached, startExplorer, connect };
}

describe("connectExplorerPanel", () => {
  it("adds the panel once whichever plugin loads first", async () => {
    const explorerFirst = setup();
    const firstCalls = explorerFirst.startExplorer();
    explorerFirst.connect();
    explorerFirst.workspace.trigger(EXPLORER_API_REQUEST_EVENT);
    expect(firstCalls).toEqual(["add:atlas"]);

    const explorerLast = setup();
    const link = explorerLast.connect();
    const lastCalls = explorerLast.startExplorer();
    await link.open();
    expect(lastCalls).toEqual(["add:atlas", "open"]);
    expect(explorerLast.detached).toEqual(["old-sidebar"]);
  });

  it("tells the user what to turn on when the Explorer is off", async () => {
    const h = setup();
    const link = h.connect();
    const calls = h.startExplorer();
    h.workspace.trigger(EXPLORER_API_EVENT, null);
    await link.open();
    await link.sync();
    expect(calls).toEqual(["add:atlas"]);
    expect(notices).toEqual(["Turn on Minutiae Explorer to see the Atlas sidebar."]);
  });
});
