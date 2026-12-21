import { ItemView, type WorkspaceLeaf } from "obsidian";

import { type AtlasNavGroup, atlasNav } from "./home/nav";
import type { AtlasScreen } from "./home/types";
import type { ObjectIndex } from "./objectIndex";
import { ATLAS_SIDEBAR_VIEW_TYPE } from "./sidebarSync";

export interface AtlasSidebarViewDeps {
  objects: ObjectIndex;
  currentScreen(): AtlasScreen | null;
  openScreen(screen: AtlasScreen, options: { newTab: boolean }): void;
}

function createEl<K extends keyof HTMLElementTagNameMap>(
  parent: HTMLElement,
  tag: K,
  className: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = parent.ownerDocument.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  parent.appendChild(node);
  return node;
}

export function renderAtlasNav(
  pane: HTMLElement,
  groups: readonly AtlasNavGroup[],
  current: AtlasScreen | null,
  onOpen: (screen: AtlasScreen, newTab: boolean) => void,
): void {
  const sig = JSON.stringify([groups, current]);
  if (pane.getAttribute("data-minutiae-sig") === sig) return;
  pane.setAttribute("data-minutiae-sig", sig);
  pane.replaceChildren();

  const brand = createEl(pane, "div", "minutiae-atlas-brand");
  createEl(brand, "span", "minutiae-atlas-brand-mark", "A");
  createEl(brand, "span", "minutiae-atlas-brand-title", "Atlas");

  for (const group of groups) {
    const section = createEl(pane, "div", "minutiae-atlas-nav-section");
    if (group.label) createEl(section, "div", "minutiae-atlas-nav-heading", group.label);
    for (const item of group.items) {
      const isActive = current !== null && item.screen === current;
      const button = createEl(
        section,
        "button",
        isActive ? "minutiae-atlas-nav-item is-active" : "minutiae-atlas-nav-item",
      );
      button.type = "button";
      button.dataset.screen = item.screen;
      if (isActive) button.setAttribute("aria-current", "page");
      if (item.color) button.style.setProperty("--atlas-type-color", item.color);
      createEl(button, "span", "minutiae-atlas-nav-glyph", item.glyph);
      createEl(button, "span", "minutiae-atlas-nav-label", item.label);
      if (item.count !== null) {
        const count = createEl(button, "span", "minutiae-atlas-nav-count", String(item.count));
        if (item.count === 0) count.classList.add("is-zero");
      }
      button.addEventListener("click", (evt) => onOpen(item.screen, evt.metaKey || evt.ctrlKey));
      button.addEventListener("auxclick", (evt) => {
        if (evt.button === 1) onOpen(item.screen, true);
      });
    }
  }
}

export class AtlasSidebarView extends ItemView {
  private pane: HTMLElement | null = null;

  constructor(
    leaf: WorkspaceLeaf,
    private readonly deps: AtlasSidebarViewDeps,
  ) {
    super(leaf);
  }

  getViewType(): string {
    return ATLAS_SIDEBAR_VIEW_TYPE;
  }

  getDisplayText(): string {
    return "Atlas";
  }

  getIcon(): string {
    return "map";
  }

  async onOpen(): Promise<void> {
    this.contentEl.empty();
    this.contentEl.addClass("minutiae-atlas-sidebar-view");
    this.pane = this.contentEl.createDiv({ cls: "minutiae-atlas-pane" });
    this.register(this.deps.objects.subscribe(() => this.refresh()));
    this.refresh();
  }

  async onClose(): Promise<void> {
    this.pane = null;
  }

  refresh(): void {
    if (!this.pane) return;
    renderAtlasNav(
      this.pane,
      atlasNav(this.deps.objects),
      this.deps.currentScreen(),
      (screen, newTab) => this.deps.openScreen(screen, { newTab }),
    );
  }
}
