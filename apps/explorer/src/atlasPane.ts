import { type AtlasApi, type AtlasNavGroup, getAtlasApi } from "@minutiae/shared/atlasApi";
import type { App } from "obsidian";

const PANE_CLASS = "minutiae-atlas-pane";

/** The Atlas nav that stands in for the folder panes while the user looks at Atlas. */
export class AtlasPane {
  readonly el: HTMLElement;
  private api: AtlasApi | null = null;
  private unsubscribe: (() => void) | null = null;

  constructor(
    doc: Document,
    private readonly onAtlasChange: () => void,
  ) {
    this.el = doc.createElement("div");
    this.el.className = PANE_CLASS;
  }

  /** True when the main leaf the user saw last belongs to Atlas. */
  isAtlasActive(app: App): boolean {
    const api = this.connect(app);
    const leaf = app.workspace.getMostRecentLeaf();
    return Boolean(api && leaf && api.screenOf(leaf) !== null);
  }

  /** Draws the nav for the main leaf the user saw last; false when that leaf is not Atlas. */
  sync(app: App): boolean {
    const api = this.connect(app);
    const leaf = app.workspace.getMostRecentLeaf();
    const screen = api && leaf ? api.screenOf(leaf) : null;
    if (!api || screen === null) return false;
    renderAtlasNav(
      this.el,
      api.nav(),
      screen,
      (target, newTab) => void api.open(target, { newTab }),
    );
    return true;
  }

  destroy(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  // Atlas can load after the explorer or be turned off and on, which gives a new API object.
  private connect(app: App): AtlasApi | null {
    const api = getAtlasApi(app);
    if (api === this.api) return api;
    this.destroy();
    this.api = api;
    this.unsubscribe = api?.subscribe(this.onAtlasChange) ?? null;
    return api;
  }
}

function el<K extends keyof HTMLElementTagNameMap>(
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

/** Draws again only when the groups or the current screen changed. */
export function renderAtlasNav(
  pane: HTMLElement,
  groups: readonly AtlasNavGroup[],
  current: string,
  onOpen: (screen: string, newTab: boolean) => void,
): void {
  const sig = JSON.stringify([groups, current]);
  if (pane.getAttribute("data-minutiae-sig") === sig) return;
  pane.setAttribute("data-minutiae-sig", sig);
  pane.replaceChildren();

  const brand = el(pane, "div", "minutiae-atlas-brand");
  el(brand, "span", "minutiae-atlas-brand-mark", "A");
  el(brand, "span", "minutiae-atlas-brand-title", "Atlas");

  for (const group of groups) {
    const section = el(pane, "div", "minutiae-atlas-nav-section");
    if (group.label) el(section, "div", "minutiae-atlas-nav-heading", group.label);
    for (const item of group.items) {
      const isActive = item.screen === current;
      const button = el(
        section,
        "button",
        isActive ? "minutiae-atlas-nav-item is-active" : "minutiae-atlas-nav-item",
      );
      button.type = "button";
      button.dataset.screen = item.screen;
      if (isActive) button.setAttribute("aria-current", "page");
      if (item.color) button.style.setProperty("--atlas-type-color", item.color);
      el(button, "span", "minutiae-atlas-nav-glyph", item.glyph);
      el(button, "span", "minutiae-atlas-nav-label", item.label);
      if (item.count !== null) {
        const count = el(button, "span", "minutiae-atlas-nav-count", String(item.count));
        if (item.count === 0) count.classList.add("is-zero");
      }
      button.addEventListener("click", (evt) => onOpen(item.screen, evt.metaKey || evt.ctrlKey));
      button.addEventListener("auxclick", (evt) => {
        if (evt.button === 1) onOpen(item.screen, true);
      });
    }
  }
}
