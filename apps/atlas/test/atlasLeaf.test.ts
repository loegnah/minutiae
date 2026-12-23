import { describe, expect, it } from "bun:test";

import { TabsController, createTabsState } from "@minutiae/shared/tabs";

import { AtlasLeafSync, type ShownInLeaf } from "../src/atlasLeaf";
import { type AtlasScope, atlasScopes, objectPathOf } from "../src/tabs";

interface Leaf {
  shown: ShownInLeaf;
}

const note = (path: string, isObject = true): ShownInLeaf => ({ kind: "note", path, isObject });
const object = (path: string): AtlasScope => ({ object: path });

function setup(...shown: ShownInLeaf[]) {
  const leaves: Leaf[] = shown.map((item) => ({ shown: item }));
  const state = { recent: leaves[0] ?? null, ignoredShows: 0, missing: new Set<string>() };
  const shows: AtlasScope[] = [];
  const labelled: (Leaf | null)[] = [];
  const tabs = new TabsController(atlasScopes, createTabsState(atlasScopes));
  const sync: AtlasLeafSync<Leaf> = new AtlasLeafSync<Leaf>(tabs, {
    leaves: () => leaves,
    recent: () => state.recent,
    shown: (leaf) => leaf.shown,
    show: async (leaf, scope) => {
      shows.push(scope);
      await Promise.resolve();
      if (state.ignoredShows > 0) {
        state.ignoredShows -= 1;
        return true;
      }
      const path = objectPathOf(scope);
      if (path !== null && state.missing.has(path)) return false;
      leaf.shown = path === null ? { kind: "atlas" } : note(path);
      return true;
    },
    onSettled: () => labelled.push(sync.current()),
  });
  tabs.subscribe(() => void sync.showActive());
  const settle = () => sync.showActive();
  return { leaves, state, shows, labelled, tabs, sync, settle };
}

describe("AtlasLeafSync", () => {
  it("opens an object in the leaf of the list and goes back to the list", async () => {
    const { leaves, tabs, settle } = setup({ kind: "atlas" });
    tabs.navigate("note");
    tabs.navigate(object("a.md"));
    await settle();
    expect(leaves).toEqual([{ shown: note("a.md") }]);
    tabs.step("back");
    await settle();
    expect(leaves[0].shown).toEqual({ kind: "atlas" });
    expect(tabs.getScope()).toBe("note");
  });

  it("ends on the last request when tabs switch while the leaf is still changing", async () => {
    const { leaves, tabs, settle } = setup({ kind: "atlas" });
    tabs.navigate(object("a.md"));
    tabs.open(object("b.md"));
    tabs.open(object("c.md"));
    await settle();
    expect(leaves[0].shown).toEqual(note("c.md"));
  });

  it("tries again when Obsidian ignores the change", async () => {
    const { leaves, state, tabs, settle } = setup({ kind: "atlas" });
    state.ignoredShows = 2;
    tabs.navigate(object("a.md"));
    await settle();
    expect(leaves[0].shown).toEqual(note("a.md"));
  });

  it("fills a leaf that was adopted right after the tabs moved without one", async () => {
    const { leaves, tabs, sync } = setup();
    tabs.navigate("person");
    const leaf: Leaf = { shown: { kind: "other" } };
    leaves.push(leaf);
    sync.adopt(leaf);
    await sync.showActive();
    expect(leaf.shown).toEqual({ kind: "atlas" });
  });

  it("follows a link inside the note, and Obsidian's own back as a step back", async () => {
    const { leaves, tabs, sync, settle } = setup({ kind: "atlas" });
    tabs.navigate("note");
    tabs.navigate(object("a.md"));
    await settle();
    leaves[0].shown = note("b.md");
    sync.followLeaf();
    expect(tabs.getScope()).toEqual(object("b.md"));
    await settle();
    leaves[0].shown = note("a.md");
    sync.followLeaf();
    await settle();
    leaves[0].shown = { kind: "atlas" };
    sync.followLeaf();
    expect(tabs.getScope()).toBe("note");
    expect(tabs.getState().tabs[0].back).toEqual(["home"]);
    expect(tabs.getState().tabs[0].forward).toHaveLength(2);
  });

  it("lets go of a leaf that shows an ordinary note and takes it back when the object returns", async () => {
    const { leaves, tabs, sync, settle } = setup({ kind: "atlas" });
    tabs.navigate(object("a.md"));
    await settle();
    leaves[0].shown = note("memo.md", false);
    sync.followLeaf();
    expect(sync.current()).toBeNull();
    expect(sync.carriesTabs(leaves[0])).toBe(false);
    leaves[0].shown = note("a.md");
    sync.followLeaf();
    expect(sync.current()).toBe(leaves[0]);
    expect(tabs.getScope()).toEqual(object("a.md"));
  });

  it("settles as soon as the leaf has the requested note, before Obsidian finishes opening it", async () => {
    const { leaves, labelled, tabs, sync, settle } = setup({ kind: "atlas" });
    tabs.navigate(object("a.md"));
    sync.followLeaf();
    expect(labelled).toEqual([]);
    leaves[0].shown = note("a.md");
    sync.followLeaf();
    expect(labelled).toEqual([leaves[0]]);
    await settle();
    expect(tabs.getScope()).toEqual(object("a.md"));
  });

  it("keeps the leaf as Atlas while a followed link is still loading", async () => {
    const { leaves, labelled, tabs, sync, settle } = setup({ kind: "atlas" });
    tabs.navigate(object("a.md"));
    await settle();
    labelled.length = 0;
    leaves[0].shown = { kind: "loading" };
    sync.followLeaf();
    expect(sync.carriesTabs(leaves[0])).toBe(true);
    leaves[0].shown = note("b.md");
    sync.followLeaf();
    await settle();
    expect(tabs.getScope()).toEqual(object("b.md"));
    expect(new Set(labelled)).toEqual(new Set([leaves[0]]));
  });

  it("leaves notes in other leaves alone", async () => {
    const { leaves, state, tabs, sync, settle } = setup({ kind: "atlas" }, note("x.md"));
    state.recent = leaves[1];
    sync.followLeaf();
    expect(sync.carriesTabs(leaves[1])).toBe(false);
    tabs.navigate(object("a.md"));
    await settle();
    expect(leaves.map((leaf) => leaf.shown)).toEqual([note("a.md"), note("x.md")]);
  });

  it("drops a tab whose note is gone", async () => {
    const { leaves, state, tabs, settle } = setup({ kind: "atlas" });
    state.missing.add("gone.md");
    tabs.open(object("gone.md"));
    await settle();
    expect(tabs.getState().tabs.map((tab) => tab.scope)).toEqual(["home"]);
    expect(leaves[0].shown).toEqual({ kind: "atlas" });
  });
});
