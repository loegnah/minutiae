import { describe, expect, it } from "bun:test";

import type { ExplorerPanel } from "@minutiae/shared/explorerApi";
import type { View } from "obsidian";

import { PanelHost } from "../src/panelHost";
import { suspendTreeInput } from "../src/treeInput";

class FakeElement {
  children: FakeElement[] = [];
  className = "";
  textContent = "";
  type = "";
  private parent: FakeElement | null = null;
  private readonly clicks: (() => void)[] = [];
  readonly ownerDocument = { createElement: () => new FakeElement() };
  readonly classList = {
    toggle: (name: string, force: boolean) => {
      const names = this.className.split(" ").filter((other) => other && other !== name);
      this.className = (force ? [...names, name] : names).join(" ");
    },
  };

  setAttribute(): void {}
  append(...nodes: FakeElement[]): void {
    for (const node of nodes) node.parent = this;
    this.children.push(...nodes);
  }
  appendChild(node: FakeElement): void {
    this.append(node);
  }
  prepend(node: FakeElement): void {
    node.parent = this;
    this.children.unshift(node);
  }
  replaceChildren(...nodes: FakeElement[]): void {
    this.children = [];
    this.append(...nodes);
  }
  remove(): void {
    if (this.parent) this.parent.children = this.parent.children.filter((el) => el !== this);
  }
  addEventListener(_type: string, listener: () => void): void {
    this.clicks.push(listener);
  }
  click(): void {
    for (const listener of this.clicks) listener();
  }
  withClass(name: string): FakeElement[] {
    const own = this.className.split(" ").includes(name) ? [this] : [];
    return [...own, ...this.children.flatMap((child) => child.withClass(name))];
  }
}

function setup() {
  const container = new FakeElement();
  const actionButtons = new FakeElement();
  actionButtons.className = "nav-header";
  container.append(actionButtons);
  const events: string[] = [];
  const host = new PanelHost<unknown>(container as unknown as HTMLElement, {
    setIcon: () => {},
    onSelect: (id) => events.push(`select:${id}`),
    onFilesShownChange: (areShown) => events.push(areShown ? "files" : "panel"),
  });
  const panel = (id: string): ExplorerPanel<unknown> => ({
    id,
    label: id,
    icon: id,
    expandsSidebar: false,
    claims: () => false,
    mount: () => {
      events.push(`mount:${id}`);
      return () => events.push(`unmount:${id}`);
    },
  });
  return { container, events, host, atlas: panel("atlas"), tracker: panel("tracker") };
}

describe("PanelHost", () => {
  it("offers no switcher until a plugin adds a panel", () => {
    const h = setup();
    h.host.update([], null);
    expect(h.container.withClass("minutiae-explorer-switcher-item")).toHaveLength(0);
    h.host.update([h.atlas, h.tracker], null);
    const items = h.container.withClass("minutiae-explorer-switcher-item");
    items.forEach((item) => item.click());
    expect(h.events).toEqual(["select:null", "select:atlas", "select:tracker"]);
  });

  it("keeps the switcher above the action buttons of the file tree", () => {
    const h = setup();
    for (const active of [null, "atlas", null]) {
      h.host.update([h.atlas], active);
      expect(h.container.children[0]!.className).toBe("minutiae-explorer-switcher");
      expect(h.container.children[1]!.className).toBe("nav-header");
    }
  });

  it("mounts a panel once and keeps it while another one or the files show", () => {
    const h = setup();
    const panels = [h.atlas, h.tracker];
    h.host.update(panels, "atlas");
    h.host.update(panels, "tracker");
    h.host.update(panels, null);
    h.host.update(panels, "atlas");
    expect(h.events).toEqual(["mount:atlas", "panel", "mount:tracker", "files", "panel"]);
    expect(h.container.withClass("minutiae-explorer-panel")).toHaveLength(2);
    expect(h.container.className).toBe("is-showing-panel");
  });

  it("unmounts the panel of a plugin that unloads", () => {
    const h = setup();
    h.host.update([h.atlas], "atlas");
    h.host.update([], null);
    expect(h.events).toEqual(["mount:atlas", "panel", "unmount:atlas", "files"]);
    expect(h.container.withClass("minutiae-explorer-panel")).toHaveLength(0);
  });
});

describe("suspendTreeInput", () => {
  it("cuts the tree off from shortcuts and the clipboard until it resumes", () => {
    const calls: string[] = [];
    class TreeView {
      scope: unknown = "tree shortcuts";
      handleCut() {
        calls.push("cut");
      }
    }
    const view = new TreeView();
    const resume = suspendTreeInput(view as unknown as View);
    expect(view.scope).toBeNull();
    view.handleCut();
    expect(calls).toEqual([]);
    resume();
    view.handleCut();
    expect(view.scope).toBe("tree shortcuts");
    expect(calls).toEqual(["cut"]);
  });
});
