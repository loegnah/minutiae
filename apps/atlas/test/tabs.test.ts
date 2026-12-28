import { describe, expect, it } from "bun:test";

import type { KeyboardEventLike } from "@minutiae/shared/keyboard";
import { createLocalTabs, getActiveTab, parseTabsState } from "@minutiae/shared/tabs";

import { handleModTabKeys, handleTabKeys } from "../src/tabKeys";
import { atlasScopes, currentScreen, describeScope, renameObjectScope } from "../src/tabs";

function setup({
  isViewPinned = false,
  local = null as unknown,
  legacy = undefined as unknown,
} = {}) {
  const saved = { data: local };
  const store = {
    loadLocalStorage: () => saved.data,
    saveLocalStorage: (_key: string, data: unknown) => {
      saved.data = JSON.parse(JSON.stringify(data));
    },
  };
  const tabs = createLocalTabs(store, "tabs", atlasScopes, legacy);
  const focus = { left: 0 };
  const press = (event: KeyboardEventLike) =>
    handleTabKeys(event, {
      tabs,
      isMacOS: true,
      isViewPinned: () => isViewPinned,
      leaveSearch: () => {
        focus.left += 1;
      },
    });
  const screens = () => tabs.getState().tabs.map((tab) => tab.scope);
  return { tabs, saved, press, screens, focus };
}

const BACK = { key: "[", code: "BracketLeft", metaKey: true };
const FORWARD = { key: "]", code: "BracketRight", metaKey: true };
const CLOSE = { key: "w", code: "KeyW", metaKey: true };
const ESCAPE = { key: "Escape", code: "Escape" };

describe("Atlas tabs", () => {
  it("starts with one Home tab when nothing usable is saved", () => {
    for (const data of [null, {}, { tabs: [{ id: "TAB-1", scope: "book" }] }]) {
      const { tabs } = parseTabsState(atlasScopes, data);
      expect(tabs.map((tab) => tab.scope)).toEqual(["home"]);
    }
  });

  it("restores tabs, history, the pin and the active tab from the saved data", () => {
    const { tabs, saved } = setup();
    tabs.setPinned(tabs.getState().activeTabId, true);
    tabs.navigate("decision");
    tabs.navigate("person");
    const restored = setup({ local: saved.data }).tabs.getState();
    expect(restored).toEqual(tabs.getState());
    expect(restored.tabs.map((tab) => [tab.scope, Boolean(tab.pinned)])).toEqual([
      ["home", true],
      ["person", false],
    ]);
    expect(getActiveTab(restored).back).toEqual(["decision"]);
  });

  it("moves tabs from data.json to this device once, then ignores data.json", () => {
    const legacy = { tabs: [{ id: "TAB-1", scope: "person" }], activeTabId: "TAB-1" };
    const moved = setup({ legacy });
    expect(moved.screens()).toEqual(["person"]);
    expect(moved.saved.data).toEqual(legacy);

    const local = { tabs: [{ id: "TAB-1", scope: "note" }], activeTabId: "TAB-1" };
    expect(setup({ local, legacy }).screens()).toEqual(["note"]);
  });

  it("names tabs as the sidebar names its rows", () => {
    const none = { get: () => null };
    expect(describeScope("home", none)).toEqual({ title: "Home", icon: "house" });
    expect(describeScope("person", none).title).toBe("People");
    expect(describeScope({ object: "minutiae/object/note/NOTE-2 Plan.md" }, none).title).toBe(
      "Plan",
    );
  });

  it("restores object tabs and follows a renamed note through the history", () => {
    const { tabs, saved } = setup();
    tabs.navigate("note");
    tabs.navigate({ object: "a.md" });
    tabs.navigate("person");
    tabs.mapScopes(renameObjectScope("a.md", "b.md"));
    expect(parseTabsState(atlasScopes, saved.data)).toEqual(tabs.getState());
    tabs.step("back");
    expect(tabs.getScope()).toEqual({ object: "b.md" });
    expect(currentScreen(tabs.getState())).toBe("note");
  });
});

describe("Atlas tab keys", () => {
  it("walks the history with Mod+brackets and goes back on Escape until there is nothing left", () => {
    const { tabs, press } = setup();
    tabs.navigate("decision");
    tabs.navigate("person");
    expect(press(BACK)).toBe(true);
    expect(tabs.getScope()).toBe("decision");
    expect(press(FORWARD)).toBe(true);
    expect(tabs.getScope()).toBe("person");
    expect(press(ESCAPE)).toBe(true);
    expect(press(ESCAPE)).toBe(true);
    expect(tabs.getScope()).toBe("home");
    expect(press(ESCAPE)).toBe(false);
  });

  it("switches tabs with plain and shifted brackets, also under a Korean input method", () => {
    const { tabs, press } = setup();
    tabs.open("decision");
    expect(press({ key: "]", code: "BracketRight" })).toBe(true);
    expect(tabs.getScope()).toBe("home");
    expect(press({ key: "[" })).toBe(true);
    expect(tabs.getScope()).toBe("decision");
    expect(press({ key: "}", code: "BracketRight", metaKey: true, shiftKey: true })).toBe(true);
    expect(tabs.getScope()).toBe("home");
  });

  it("closes tabs on Mod+W and leaves the last one to Obsidian unless the view is pinned", () => {
    const { tabs, press, screens } = setup();
    tabs.open("decision");
    expect(press(CLOSE)).toBe(true);
    expect(screens()).toEqual(["home"]);
    expect(press(CLOSE)).toBe(false);
    expect(setup({ isViewPinned: true }).press(CLOSE)).toBe(true);
  });

  it("leaves typing in the search box alone but keeps the Mod keys", () => {
    const { tabs, press, focus } = setup();
    tabs.navigate("decision");
    const filled = { tagName: "INPUT", value: "plan" };
    expect(press({ key: "[", code: "BracketLeft", target: filled })).toBe(false);
    expect(press({ ...ESCAPE, target: filled })).toBe(false);
    expect(focus.left).toBe(0);
    expect(press({ ...ESCAPE, target: { ...filled, value: "" } })).toBe(true);
    expect(focus.left).toBe(1);
    expect(tabs.getScope()).toBe("decision");
    expect(press({ ...BACK, target: filled })).toBe(true);
    expect(tabs.getScope()).toBe("home");
  });

  it("jumps to a tab by number, also while a note is edited, and takes numbers without a tab", () => {
    const { tabs, press } = setup();
    tabs.open("decision");
    tabs.open({ object: "a.md" });
    const digit = (number: number) => ({
      key: String(number),
      code: `Digit${number}`,
      metaKey: true,
    });
    const pressInNote = (event: KeyboardEventLike) =>
      handleModTabKeys(event, { tabs, isMacOS: true, isViewPinned: () => false });
    expect(pressInNote(digit(1))).toBe(true);
    expect(tabs.getScope()).toBe("home");
    expect(press(digit(2))).toBe(true);
    expect(tabs.getScope()).toBe("decision");
    expect(press(digit(5))).toBe(true);
    expect(tabs.getScope()).toBe("decision");
    expect(press(digit(9))).toBe(true);
    expect(tabs.getScope()).toEqual({ object: "a.md" });
  });

  it("takes only the Mod keys while a note is edited", () => {
    const { tabs } = setup();
    tabs.navigate({ object: "a.md" });
    const press = (event: KeyboardEventLike) =>
      handleModTabKeys(event, { tabs, isMacOS: true, isViewPinned: () => false });
    expect(press({ key: "[", code: "BracketLeft" })).toBe(false);
    expect(press(ESCAPE)).toBe(false);
    expect(press(BACK)).toBe(true);
    expect(tabs.getScope()).toBe("home");
  });

  it("does not take other keys", () => {
    const { press } = setup();
    expect(press({ key: "a", code: "KeyA" })).toBe(false);
    expect(press({ key: "Escape", code: "Escape", isComposing: true })).toBe(false);
  });
});
