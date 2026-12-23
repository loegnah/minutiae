import { describe, expect, it } from "bun:test";

import { ATLAS_LEAF_CLASS, AtlasLeafHeader } from "../src/leafHeader";

class FakeLeaf {
  readonly classes = new Set<string>();
  readonly attributes = new Map<string, string>();
  readonly tabHeaderEl = {
    setAttribute: (name: string, value: string) => void this.attributes.set(name, value),
    classList: {
      add: (name: string) => this.classes.add(name),
      remove: (name: string) => this.classes.delete(name),
    } as unknown as DOMTokenList,
  };
  readonly view = { getDisplayText: () => "NOTE-2 Plan" };
  drawn = "";

  getDisplayText(): string {
    return this.view.getDisplayText();
  }

  getIcon(): string {
    return "file";
  }

  updateHeader(): void {
    this.drawn = `${this.getIcon()} ${this.getDisplayText()}`;
    this.tabHeaderEl.setAttribute("data-type", "markdown");
  }
}

describe("AtlasLeafHeader", () => {
  it("keeps the tab named Atlas when Obsidian redraws it, and leaves the note's title alone", () => {
    const leaf = new FakeLeaf();
    new AtlasLeafHeader().update(leaf);
    leaf.updateHeader();
    expect(leaf.drawn).toBe("lucide-map Atlas");
    expect(leaf.classes.has(ATLAS_LEAF_CLASS)).toBe(true);
    expect(leaf.attributes.get("data-type")).toBe("minutiae-atlas-home");
    expect(leaf.view.getDisplayText()).toBe("NOTE-2 Plan");
  });

  it("gives the tab its own name back when the tabs leave it", () => {
    const [first, second] = [new FakeLeaf(), new FakeLeaf()];
    const header = new AtlasLeafHeader();
    header.update(first);
    header.update(second);
    expect(first.drawn).toBe("file NOTE-2 Plan");
    expect(first.classes.size).toBe(0);
    expect(second.drawn).toBe("lucide-map Atlas");
    header.release();
    expect(second.drawn).toBe("file NOTE-2 Plan");
    expect(second.attributes.get("data-type")).toBe("markdown");
  });
});
