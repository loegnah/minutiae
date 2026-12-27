import { describe, expect, it } from "bun:test";

import type { AtlasObject } from "../src/objectIndex";
import { type ObjectMenuDeps, buildObjectMenuItems } from "../src/objectMenu";

function makeObject(overrides: Partial<AtlasObject> = {}): AtlasObject {
  return {
    type: "note",
    path: "minutiae/object/note/NOTE-1 Alpha.md",
    basename: "NOTE-1 Alpha",
    id: "NOTE-1",
    title: "Alpha",
    frontmatter: { mnt_object: "note" },
    ...overrides,
  };
}

function makeDeps(overrides: Partial<ObjectMenuDeps> = {}) {
  const calls: string[] = [];
  const deps: ObjectMenuDeps = {
    isPhone: false,
    isFavorite: () => false,
    openObject: (path, newLeaf) => calls.push(`open:${path}:${newLeaf}`),
    openInTracker: () => calls.push("tracker"),
    renameObject: (object) => calls.push(`rename:${object.path}`),
    toggleFavorite: (path) => calls.push(`favorite:${path}`),
    toggleSecret: (object, secret) => calls.push(`secret:${object.path}:${secret}`),
    deleteObject: (object) => calls.push(`delete:${object.path}`),
    ...overrides,
  };
  return { deps, calls };
}

describe("buildObjectMenuItems", () => {
  it("builds standard actions and warning delete for a non-secret, non-favorite note", () => {
    const object = makeObject();
    const { deps, calls } = makeDeps();
    const items = buildObjectMenuItems(object, deps);

    expect(items.map((item) => item.title)).toEqual([
      "Open",
      "Open in new tab",
      "Rename",
      "Add to favorites",
      "Move to Secret",
      "Delete",
    ]);
    const deleteItem = items.at(-1)!;
    expect(deleteItem.warning).toBe(true);
    expect(deleteItem.separatorBefore).toBe(true);

    for (const item of items) item.onClick();
    expect(calls).toEqual([
      `open:${object.path}:false`,
      `open:${object.path}:true`,
      `rename:${object.path}`,
      `favorite:${object.path}`,
      `secret:${object.path}:true`,
      `delete:${object.path}`,
    ]);
  });

  it("flips favorite and secret labels for a favorited key inside secrets/", () => {
    const key = makeObject({
      type: "key",
      path: "minutiae/object/key/secrets/KEY-1 Google.md",
      basename: "KEY-1 Google",
      id: "KEY-1",
      title: "Google",
      frontmatter: { mnt_object: "key" },
    });
    const { deps, calls } = makeDeps({ isFavorite: () => true });
    const items = buildObjectMenuItems(key, deps);

    expect(items.map((item) => item.title)).toContain("Remove from favorites");
    expect(items.map((item) => item.title)).toContain("Remove from Secret");

    items.find((item) => item.title === "Remove from Secret")!.onClick();
    expect(calls).toEqual([`secret:${key.path}:false`]);
  });

  it("includes Open in Tracker for tracker-shared types and omits Open in new tab on phone", () => {
    const issue = makeObject({
      type: "issue",
      path: "minutiae/object/issue/ISS-1 Fix.md",
      basename: "ISS-1 Fix",
      id: "ISS-1",
      title: "Fix",
      frontmatter: { mnt_object: "issue" },
    });
    const { deps, calls } = makeDeps({ isPhone: true });
    const items = buildObjectMenuItems(issue, deps);

    expect(items.map((item) => item.title)).toEqual([
      "Open",
      "Open in Tracker",
      "Rename",
      "Add to favorites",
      "Move to Secret",
      "Delete",
    ]);
    items.find((item) => item.title === "Open in Tracker")!.onClick();
    expect(calls).toEqual(["tracker"]);
  });
});
