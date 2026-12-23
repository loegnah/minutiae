import { describe, expect, it } from "bun:test";

import type { AtlasObject } from "../src/objectIndex";
import { objectHeader, objectSwatch } from "../src/page/header";
import { fakeRoot } from "./fakeDom";
import { makeContext } from "./pageFixtures";

const initiative: AtlasObject = {
  type: "initiative",
  path: "minutiae/object/initiative/INI-6 minutiae.md",
  basename: "INI-6 minutiae",
  id: "INI-6",
  title: "minutiae",
  frontmatter: { mnt_object: "initiative", mnt_color: "violet", mnt_description: "Plugins" },
};

describe("objectHeader", () => {
  it("shows the type, id, title, description and color swatch", () => {
    const root = fakeRoot();
    objectHeader(root, makeContext(initiative).ctx);
    expect(root.find("atlas-type-name").text).toBe("Initiative");
    expect(root.find("atlas-type-glyph").text).toBe("◆");
    expect(root.find("atlas-idtag").text).toBe("INI-6");
    expect(root.find("atlas-title-input").value).toBe("minutiae");
    expect(root.find("atlas-desc-input").value).toBe("Plugins");
    expect(root.find("atlas-swatch").styles.get("--atlas-swatch")).toBe("#7c3aed");
  });

  it("opens the index of the type from the type name", () => {
    const root = fakeRoot();
    const { ctx, typeIndexes } = makeContext(initiative);
    objectHeader(root, ctx);
    const name = root.find("atlas-type-name");
    expect(name.attrs.get("aria-label")).toBe("Atlas에서 Initiative 인덱스 열기");
    name.dispatch("click", { metaKey: false, ctrlKey: false });
    name.dispatch("click", { metaKey: true, ctrlKey: false });
    expect(typeIndexes).toEqual([
      ["initiative", false],
      ["initiative", true],
    ]);
  });

  it("renames on a title change and restores the title when nothing was renamed", async () => {
    const root = fakeRoot();
    const { ctx, renames } = makeContext(initiative);
    objectHeader(root, ctx);
    const input = root.find("atlas-title-input");
    input.value = "taken";
    input.dispatch("change");
    await Promise.resolve();
    await Promise.resolve();
    expect(renames).toEqual(["taken"]);
    expect(input.value).toBe("minutiae");
  });

  it("writes only the description key and skips an unchanged one", () => {
    const root = fakeRoot();
    const { ctx, writes } = makeContext(initiative);
    objectHeader(root, ctx);
    const input = root.find("atlas-desc-input");
    input.dispatch("change");
    input.value = "New text";
    input.dispatch("change");
    input.value = "";
    input.dispatch("change");
    expect(writes).toEqual([
      ["mnt_description", { kind: "set", value: "New text" }],
      ["mnt_description", { kind: "clear" }],
    ]);
  });

  it("writes a choice change to its own key", () => {
    const decision: AtlasObject = {
      ...initiative,
      type: "decision",
      path: "minutiae/object/decision/DEC-3 Keep ids.md",
      basename: "DEC-3 Keep ids",
      id: "DEC-3",
      title: "Keep ids",
      frontmatter: { mnt_object: "decision", mnt_status: "proposed" },
    };
    const root = fakeRoot();
    const { ctx, writes } = makeContext(decision);
    objectHeader(root, ctx);
    const select = root.findAll("atlas-select")[0];
    select.value = "accepted";
    select.dispatch("change");
    expect(writes).toEqual([["mnt_status", { kind: "set", value: "accepted" }]]);
  });

  it("puts a lock on read-only fields and no editor", () => {
    const root = fakeRoot();
    objectHeader(root, makeContext(initiative).ctx);
    expect(root.findAll("atlas-lock").length).toBeGreaterThan(0);
    const created = root.all().find((element) => element.text === "created");
    expect(created).toBeDefined();
  });

  it("calls the before and after slots", () => {
    const root = fakeRoot();
    objectHeader(root, makeContext(initiative).ctx, {
      before: (element) => element.createSpan({ cls: "slot-before" }),
      after: (element) => element.createSpan({ cls: "slot-after" }),
    });
    expect(root.findAll("slot-before")).toHaveLength(1);
    expect(root.findAll("slot-after")).toHaveLength(1);
  });
});

describe("objectSwatch", () => {
  it("resolves preset ids and hex colors and drops anything else", () => {
    expect(objectSwatch({ mnt_color: "teal" })).toBe("#0d9488");
    expect(objectSwatch({ mnt_color: "#ABC" })).toBe("#abc");
    expect(objectSwatch({ mnt_color: "red; x" })).toBeNull();
    expect(objectSwatch({})).toBeNull();
  });
});
