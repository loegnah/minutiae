import { describe, expect, it } from "bun:test";

import { HAS_TABBAR_CLASS, attachNoteTabHost, detachNoteTabHost } from "../src/page/pageClasses";

class StubNode {
  readonly classes = new Set<string>();
  readonly children: StubNode[] = [];
  parentElement: StubNode | null = null;

  readonly classList = {
    add: (...names: string[]) => {
      for (const name of names) this.classes.add(name);
    },
    remove: (...names: string[]) => {
      for (const name of names) this.classes.delete(name);
    },
  };

  get firstElementChild(): StubNode | null {
    return this.children[0] ?? null;
  }

  prepend(node: StubNode): void {
    node.remove();
    node.parentElement = this;
    this.children.unshift(node);
  }

  append(node: StubNode): void {
    node.remove();
    node.parentElement = this;
    this.children.push(node);
  }

  remove(): void {
    if (!this.parentElement) return;
    const index = this.parentElement.children.indexOf(this);
    if (index >= 0) this.parentElement.children.splice(index, 1);
    this.parentElement = null;
  }
}

describe("NoteTabStrip host placement", () => {
  it("prepends the tab bar host inside view.contentEl and marks it with has-tabbar", () => {
    const contentEl = new StubNode();
    const editor = new StubNode();
    contentEl.append(editor);
    const host = new StubNode();

    attachNoteTabHost(contentEl, host);

    expect(contentEl.classes.has(HAS_TABBAR_CLASS)).toBe(true);
    expect(contentEl.children).toEqual([host, editor]);
    expect(host.parentElement).toBe(contentEl);
  });

  it("is idempotent when called repeatedly and moves the host back to first child if displaced", () => {
    const contentEl = new StubNode();
    const editor = new StubNode();
    const host = new StubNode();
    contentEl.append(editor);
    contentEl.append(host);

    attachNoteTabHost(contentEl, host);
    attachNoteTabHost(contentEl, host);

    expect(contentEl.children).toEqual([host, editor]);
  });

  it("removes the host and cleans up the has-tabbar class on detach", () => {
    const contentEl = new StubNode();
    const editor = new StubNode();
    contentEl.append(editor);
    const host = new StubNode();

    attachNoteTabHost(contentEl, host);
    detachNoteTabHost(contentEl, host);

    expect(contentEl.classes.has(HAS_TABBAR_CLASS)).toBe(false);
    expect(contentEl.children).toEqual([editor]);
    expect(host.parentElement).toBeNull();
  });
});
