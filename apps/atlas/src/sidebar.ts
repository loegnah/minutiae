import { setIcon } from "obsidian";

import { type AtlasNavGroup, atlasNav } from "./home/nav";
import type { AtlasScreen } from "./home/types";
import type { ObjectIndex } from "./objectIndex";

export interface AtlasSidebarDeps {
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
      setIcon(createEl(button, "span", "minutiae-atlas-nav-icon"), item.icon);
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

/** The Atlas nav, drawn once in each container that the Explorer gives it. */
export class AtlasSidebar {
  private readonly panes = new Set<HTMLElement>();

  constructor(private readonly deps: AtlasSidebarDeps) {}

  mount(container: HTMLElement): () => void {
    const root = createEl(container, "div", "minutiae-atlas-sidebar-view");
    const brand = createEl(root, "div", "minutiae-atlas-brand");
    createEl(brand, "span", "minutiae-atlas-brand-mark", "A").setAttribute("aria-hidden", "true");
    createEl(brand, "span", "minutiae-atlas-brand-title", "Atlas");
    const pane = createEl(root, "div", "minutiae-atlas-pane");
    this.panes.add(pane);
    this.refresh();
    return () => {
      this.panes.delete(pane);
      root.remove();
    };
  }

  refresh(): void {
    if (this.panes.size === 0) return;
    const groups = atlasNav(this.deps.objects);
    const current = this.deps.currentScreen();
    for (const pane of this.panes) {
      renderAtlasNav(pane, groups, current, (screen, newTab) =>
        this.deps.openScreen(screen, { newTab }),
      );
    }
  }
}
