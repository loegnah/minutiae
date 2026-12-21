import { describe, expect, it } from "bun:test";

import {
  ATLAS_OBJECT_USER,
  type ManifestStore,
  registerAtlasInSharedTypes,
} from "../src/objectManifest";

class MemoryManifestStore implements ManifestStore {
  readonly files = new Map<string, string>();
  readonly folders = new Set<string>();

  async exists(path: string): Promise<boolean> {
    return this.files.has(path) || this.folders.has(path);
  }
  async read(path: string): Promise<string> {
    const text = this.files.get(path);
    if (text === undefined) throw new Error(`Missing ${path}`);
    return text;
  }
  async write(path: string, content: string): Promise<void> {
    this.files.set(path, content);
  }
  json(path: string): unknown {
    return JSON.parse(this.files.get(path) ?? "null");
  }
}

describe("registerAtlasInSharedTypes", () => {
  it("adds atlas after tracker and keeps idPrefix", async () => {
    const store = new MemoryManifestStore();
    store.files.set(
      "minutiae/object/issue/object.json",
      JSON.stringify({ usedBy: ["tracker"], idPrefix: "TASK" }),
    );
    const result = await registerAtlasInSharedTypes(store);
    expect(result.updated).toEqual(["issue"]);
    expect(store.json("minutiae/object/issue/object.json")).toEqual({
      usedBy: ["tracker", ATLAS_OBJECT_USER],
      idPrefix: "TASK",
    });
  });

  it("handles all three shared types and leaves a manifest that lists atlas alone", async () => {
    const store = new MemoryManifestStore();
    store.files.set(
      "minutiae/object/initiative/object.json",
      JSON.stringify({ usedBy: ["tracker"], idPrefix: "INI" }),
    );
    store.files.set(
      "minutiae/object/project/object.json",
      JSON.stringify({ usedBy: ["tracker", "atlas"], idPrefix: "PRJ" }),
    );
    store.files.set(
      "minutiae/object/issue/object.json",
      JSON.stringify({ usedBy: ["tracker"], idPrefix: "ISS" }),
    );
    const before = store.files.get("minutiae/object/project/object.json");

    const result = await registerAtlasInSharedTypes(store);
    expect(result.updated).toEqual(["issue", "initiative"]);
    expect(store.files.get("minutiae/object/project/object.json")).toBe(before);
  });

  it("keeps unknown manifest fields", async () => {
    const store = new MemoryManifestStore();
    store.files.set(
      "minutiae/object/project/object.json",
      JSON.stringify({ usedBy: ["tracker"], note: "x" }),
    );
    await registerAtlasInSharedTypes(store, ["project"]);
    expect(store.json("minutiae/object/project/object.json")).toEqual({
      usedBy: ["tracker", "atlas"],
      note: "x",
    });
  });

  it("creates a missing object.json with the default prefix when the folder exists", async () => {
    const store = new MemoryManifestStore();
    store.folders.add("minutiae/object/issue");
    const result = await registerAtlasInSharedTypes(store);
    expect(result.updated).toEqual(["issue"]);
    expect(store.json("minutiae/object/issue/object.json")).toEqual({
      usedBy: ["atlas"],
      idPrefix: "ISS",
    });
  });

  it("creates nothing when the type folder does not exist", async () => {
    const store = new MemoryManifestStore();
    const result = await registerAtlasInSharedTypes(store);
    expect(result.updated).toEqual([]);
    expect(store.files.size).toBe(0);
  });

  it("leaves an invalid object.json alone and reports it", async () => {
    const store = new MemoryManifestStore();
    store.files.set("minutiae/object/issue/object.json", "{ broken");
    const result = await registerAtlasInSharedTypes(store);
    expect(result.invalid).toEqual(["issue"]);
    expect(store.files.get("minutiae/object/issue/object.json")).toBe("{ broken");
  });
});
