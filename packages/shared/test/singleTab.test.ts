import { describe, expect, it } from "bun:test";

import { LeafScopeHistory, SingleTabController } from "../src/singleTab";
import type { TabScopes } from "../src/tabs";

const scopes: TabScopes<string> = {
  initial: "home",
  key: (scope) => scope,
  parse: (raw) => (typeof raw === "string" && raw !== "gone" ? raw : null),
};

const isList = (scope: string): scope is string => !scope.endsWith(".md");

/** Records and replays view states the way Obsidian's leaf does. */
function setup() {
  const tabs = new SingleTabController(scopes);
  const past: Record<string, unknown>[] = [];
  const future: Record<string, unknown>[] = [];
  const history = new LeafScopeHistory<string>({
    scopes,
    tabs,
    initial: tabs.getScope(),
    isShown: isList,
    setLeafState: (state) => {
      const before = history.getState();
      if (!history.restore(state)) return;
      past.push(before);
      future.length = 0;
    },
  });
  const stop = history.followTabs();
  const go = (from: Record<string, unknown>[], to: Record<string, unknown>[]) => {
    const state = from.pop();
    if (!state) return;
    to.push(history.getState());
    history.restore(state);
  };
  return {
    tabs,
    past,
    history,
    stop,
    back: () => go(past, future),
    forward: () => go(future, past),
  };
}

describe("SingleTabController", () => {
  it("moves its one tab when a scope is opened in a new tab", () => {
    const { tabs } = setup();
    tabs.open("projects");
    tabs.open("issues");
    expect(tabs.getState().tabs).toHaveLength(1);
    expect(tabs.getScope()).toBe("issues");
  });
});

describe("LeafScopeHistory", () => {
  it("moves the tab through the leaf's back and forward", () => {
    const { tabs, back, forward } = setup();
    tabs.navigate("projects");
    tabs.navigate("issues");
    back();
    expect(tabs.getScope()).toBe("projects");
    back();
    expect(tabs.getScope()).toBe("home");
    forward();
    expect(tabs.getScope()).toBe("projects");
  });

  it("adds one entry for each move and none for the same scope or for going back", () => {
    const { tabs, past, back } = setup();
    tabs.navigate("projects");
    tabs.navigate("projects");
    expect(past).toEqual([{ scope: "home" }]);
    back();
    expect(past).toEqual([]);
  });

  it("leaves scopes of another view to that view", () => {
    const { tabs, past, history } = setup();
    tabs.navigate("a.md");
    expect(past).toEqual([]);
    expect(history.current()).toBe("home");
  });

  it("restores a saved scope and ignores state without a usable one", () => {
    const { tabs, history } = setup();
    expect(history.restore({ scope: "issues" })).toBe(true);
    expect(tabs.getScope()).toBe("issues");
    for (const state of [null, {}, { scope: 3 }, { scope: "gone" }]) {
      expect(history.restore(state)).toBe(false);
    }
    expect(tabs.getScope()).toBe("issues");
  });

  it("stops following the tab once the view is closed", () => {
    const { tabs, past, stop } = setup();
    stop();
    tabs.navigate("projects");
    expect(past).toEqual([]);
  });
});
