import { TabBar } from "@minutiae/shared/tabBar";
import { MarkdownView, Menu, Platform, Scope, setIcon } from "obsidian";
import type { App, WorkspaceLeaf } from "obsidian";

import type { ObjectIndex } from "./objectIndex";
import { TABBAR_HOST_CLASS, attachNoteTabHost, detachNoteTabHost } from "./page/pageClasses";
import { handleModTabKeys } from "./tabKeys";
import { type AtlasScope, type AtlasTabs, describeScope } from "./tabs";

export function createAtlasTabBar(
  container: HTMLElement,
  tabs: AtlasTabs,
  objects: ObjectIndex,
): TabBar<AtlasScope> {
  return new TabBar({
    container,
    tabs,
    describeScope: (scope) => describeScope(scope, objects),
    subscribeTitles: (listener) => objects.subscribe(listener),
    renderIcon: setIcon,
    showContextMenu: (event, items) => {
      const menu = new Menu();
      for (const { title, icon, onClick } of items) {
        menu.addItem((item) => item.setTitle(title).setIcon(icon).onClick(onClick));
      }
      menu.showAtMouseEvent(event);
    },
  });
}

/** The tab bar and its keys on the note that an Atlas tab shows; the Atlas view has its own. */
export class NoteTabStrip {
  private view: MarkdownView | null = null;
  private element: HTMLElement | null = null;
  private bar: TabBar<AtlasScope> | null = null;
  private keys: Scope | null = null;

  constructor(
    private readonly app: App,
    private readonly tabs: AtlasTabs,
    private readonly objects: ObjectIndex,
  ) {}

  update(leaf: WorkspaceLeaf | null, isActive: boolean): void {
    const view = leaf?.view instanceof MarkdownView ? leaf.view : null;
    if (view !== this.view) {
      this.removeBar();
      if (view) this.addBar(view);
    } else if (view && this.element) {
      attachNoteTabHost(view.contentEl, this.element);
    }
    if (leaf && view && isActive) this.addKeys(leaf);
    else this.removeKeys();
  }

  destroy(): void {
    this.removeBar();
    this.removeKeys();
  }

  private addBar(view: MarkdownView): void {
    this.view = view;
    this.element = createDiv({ cls: `minutiae-atlas-page ${TABBAR_HOST_CLASS}` });
    attachNoteTabHost(view.contentEl, this.element);
    this.bar = createAtlasTabBar(this.element, this.tabs, this.objects);
    this.bar.mount();
  }

  private removeBar(): void {
    this.bar?.destroy();
    detachNoteTabHost(this.view?.contentEl ?? null, this.element);
    this.view = null;
    this.element = null;
    this.bar = null;
  }

  // Obsidian resets the scope of a Markdown view whenever its find bar closes, so the keys get their own.
  private addKeys(leaf: WorkspaceLeaf): void {
    if (this.keys) return;
    const keys = new Scope(this.app.scope);
    keys.register(null, null, (event) => {
      const handled = handleModTabKeys(event, {
        tabs: this.tabs,
        isMacOS: Platform.isMacOS,
        isViewPinned: () => Boolean(leaf.getViewState().pinned),
      });
      return handled ? false : undefined;
    });
    this.keys = keys;
    this.app.keymap.pushScope(keys);
  }

  private removeKeys(): void {
    if (this.keys) this.app.keymap.popScope(this.keys);
    this.keys = null;
  }
}
