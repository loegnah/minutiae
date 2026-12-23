import { describe, expect, it, spyOn } from "bun:test";

import type { TFile } from "obsidian";

import { onNoteLoad } from "../src/page/noteLoad";

class FakeView {
  text = "";
  async onLoadFile(file: TFile): Promise<void> {
    await Promise.resolve();
    this.text = file.path;
  }
}

function setup() {
  class View extends FakeView {}
  return { prototype: View.prototype, view: new View() };
}

const file = { path: "a.md" } as TFile;

describe("onNoteLoad", () => {
  it("tells the listener before the text arrives", async () => {
    const { prototype, view } = setup();
    const seen: string[] = [];
    onNoteLoad(prototype, (loading) => seen.push(loading.text));
    const loading = view.onLoadFile(file);
    expect(seen).toEqual([""]);
    await loading;
    expect(view.text).toBe("a.md");
  });

  it("still opens the note when the listener fails", async () => {
    const { prototype, view } = setup();
    const logged = spyOn(console, "error").mockImplementation(() => {});
    onNoteLoad(prototype, () => {
      throw new Error("layout");
    });
    await view.onLoadFile(file);
    expect(view.text).toBe("a.md");
    expect(logged).toHaveBeenCalledTimes(1);
    logged.mockRestore();
  });

  it("goes quiet on release without dropping a later wrapper of another plugin", async () => {
    const { prototype, view } = setup();
    const calls: string[] = [];
    const release = onNoteLoad(prototype, () => calls.push("atlas"));
    const releaseOther = onNoteLoad(prototype, () => calls.push("other"));
    release();
    await view.onLoadFile(file);
    expect(calls).toEqual(["other"]);
    releaseOther();
    await view.onLoadFile(file);
    expect(calls).toEqual(["other"]);
    expect(view.text).toBe("a.md");
  });
});
