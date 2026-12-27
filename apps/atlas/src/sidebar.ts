import { setIcon } from "obsidian";

import { ATLAS_NAV } from "./home/nav";
import { type AtlasScreen, HOME_SCREEN } from "./home/types";
import { objectKeyOf } from "./objectKeys";
import { type ContextMenuHandler, bindContextMenu } from "./page/blocks";
import type { ObjectType } from "./schema";
import {
  type DefaultViewModel,
  type InitiativeViewModel,
  type ObjectItem,
  SIDEBAR_VIEWS,
  type SidebarModel,
  type SidebarSources,
  type SidebarState,
  type TeamViewModel,
  buildSidebarModel,
} from "./sidebarModel";

/** What the user looks at; `path` is the object note, if one is open. */
export interface SidebarCurrent {
  screen: AtlasScreen | null;
  path: string | null;
}

export interface AtlasSidebarDeps extends SidebarSources {
  current(): SidebarCurrent;
  openScreen(screen: AtlasScreen, newTab: boolean): void;
  openObject(path: string, newTab: boolean): void;
  showObjectMenu(path: string, event: MouseEvent): void;
  addFavorite(): void;
  /** `initiativePath` is null for a record without an initiative. */
  createRecord(type: ObjectType, initiativePath: string | null): void;
  openTracker(): void;
  saveState(state: SidebarState): void;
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

interface ButtonOptions {
  /** Names the button in its pane, so that it keeps the focus through a redraw. */
  key: string;
  onOpen: (newTab: boolean) => void;
  onContextMenu?: ContextMenuHandler;
  text?: string;
  /** For a button that only shows an icon. */
  label?: string;
}

function createButton(parent: HTMLElement, className: string, options: ButtonOptions) {
  const button = createEl(parent, "button", className, options.text);
  button.type = "button";
  button.dataset.key = options.key;
  if (options.label) {
    button.setAttribute("aria-label", options.label);
  }
  button.addEventListener("click", (evt) => options.onOpen(evt.metaKey || evt.ctrlKey));
  button.addEventListener("auxclick", (evt) => {
    if (evt.button === 1) options.onOpen(true);
  });
  bindContextMenu(button, options.onContextMenu);
  return button;
}

function createIconButton(parent: HTMLElement, icon: string, options: ButtonOptions) {
  const button = createButton(parent, "clickable-icon minutiae-atlas-icon-button", options);
  setIcon(button, icon);
  return button;
}

/** Draws one view into the pane; `current` marks the open screen or object. */
class SidebarPainter {
  constructor(
    private readonly pane: HTMLElement,
    private readonly deps: AtlasSidebarDeps,
    private readonly current: SidebarCurrent,
    private readonly setState: (change: Partial<SidebarState>) => void,
    private readonly refresh: () => void,
  ) {}

  paint(model: SidebarModel): void {
    switch (model.view) {
      case "default":
        return this.defaultView(model);
      case "team":
        return this.teamView(model);
      case "initiative":
        return this.initiativeView(model);
    }
  }

  private defaultView({ favorites, recents, counts }: DefaultViewModel): void {
    const favoriteSection = this.section("즐겨찾기");
    createIconButton(favoriteSection.head, "plus", {
      key: "add-favorite",
      label: "즐겨찾기 추가",
      onOpen: () => this.deps.addFavorite(),
    });
    if (favorites.length === 0) this.empty(favoriteSection.root, "자주 여는 객체를 추가하세요");
    else this.tiles(favoriteSection.root, "favorite", favorites, this.openItem);

    if (recents.length > 0) this.rows(this.section("최근 연 객체").root, "recent", recents);

    for (const group of ATLAS_NAV) {
      const { root } = this.section(group.label);
      for (const { screen, icon, label, color } of group.items) {
        this.row(root, {
          key: `screen:${screen}`,
          icon,
          color,
          title: label,
          detail: String(counts[screen]),
          isActive: this.current.screen === screen,
          onOpen: (newTab) => this.deps.openScreen(screen, newTab),
        });
      }
    }
  }

  private teamView({ teams, recentRecords }: TeamViewModel): void {
    for (const { path, title, initiatives } of teams) {
      const { root } = this.section(title, {
        onOpen: path === null ? undefined : (newTab) => this.deps.openObject(path, newTab),
        onContextMenu: path === null ? undefined : (event) => this.deps.showObjectMenu(path, event),
      });
      if (initiatives.length === 0) this.empty(root, "Initiative 없음");
      else {
        this.tiles(root, "initiative", initiatives, (item, newTab) => {
          if (newTab) this.deps.openObject(item.path, true);
          else this.setState({ view: "initiative", initiative: objectKeyOf(item.path) });
        });
      }
    }
    if (recentRecords.length > 0) {
      this.rows(this.section("최근 기록").root, "record", recentRecords);
    }
  }

  private initiativeView({ choices, selectedKey, selected, sections }: InitiativeViewModel): void {
    const chips = createEl(this.pane, "div", "minutiae-atlas-chips");
    for (const { key, path, title, color } of choices) {
      const chip = createButton(chips, "minutiae-atlas-chip", {
        key: `chip:${key}`,
        text: title,
        onOpen: () => this.setState({ initiative: key }),
        onContextMenu: path === null ? undefined : (event) => this.deps.showObjectMenu(path, event),
      });
      if (color) chip.style.setProperty("--atlas-type-color", color);
      chip.setAttribute("aria-pressed", String(key === selectedKey));
    }

    if (selected) {
      this.section(selected.title, {
        count: selected.team,
        onOpen: (newTab) => this.deps.openObject(selected.path, newTab),
        onContextMenu: (event) => this.deps.showObjectMenu(selected.path, event),
      }).root.classList.add("is-title");
    }
    for (const { type, label, items } of sections) {
      const { root, head } = this.section(label, { count: String(items.length) });
      createIconButton(head, "plus", {
        key: `add:${type}`,
        label: `New ${type}`,
        onOpen: () => this.deps.createRecord(type, selected?.path ?? null),
      });
      if (items.length === 0) this.empty(root, "아직 없음");
      else this.rows(root, type, items);
    }

    if (!selected) return;
    const work = createEl(this.pane, "div", "minutiae-atlas-nav-section is-work");
    const [projects, issues] = ATLAS_NAV.flatMap((group) => group.items).filter(
      ({ screen }) => screen === "project" || screen === "issue",
    );
    this.row(work, {
      ...projects,
      key: "projects",
      title: projects.label,
      detail: String(selected.projectCount),
      isActive: false,
      onOpen: (newTab) => this.deps.openObject(selected.path, newTab),
    });
    this.row(work, {
      ...issues,
      key: "issues",
      title: issues.label,
      detail: "Tracker",
      isActive: false,
      onOpen: () => this.deps.openTracker(),
    });
  }

  private section(
    label: string,
    {
      count,
      onOpen,
      onContextMenu,
    }: {
      count?: string;
      onOpen?: (newTab: boolean) => void;
      onContextMenu?: ContextMenuHandler;
    } = {},
  ): { root: HTMLElement; head: HTMLElement } {
    const root = createEl(this.pane, "div", "minutiae-atlas-nav-section");
    const head = createEl(root, "div", "minutiae-atlas-nav-heading");
    if (onOpen) {
      createButton(head, "minutiae-atlas-nav-heading-link", {
        key: `heading:${label}`,
        text: label,
        onOpen,
        onContextMenu,
      });
    } else createEl(head, "span", "minutiae-atlas-nav-heading-label", label);
    if (count) createEl(head, "span", "minutiae-atlas-nav-heading-count", count);
    return { root, head };
  }

  private empty(parent: HTMLElement, text: string): void {
    createEl(parent, "div", "minutiae-atlas-nav-empty", text);
  }

  private readonly openItem = (item: ObjectItem, newTab: boolean): void =>
    this.deps.openObject(item.path, newTab);

  private rows(parent: HTMLElement, group: string, items: readonly ObjectItem[]): void {
    for (const item of items) {
      const row = this.row(parent, {
        ...item,
        key: `${group}:${item.path}`,
        isActive: item.path === this.current.path,
        onOpen: (newTab) => this.openItem(item, newTab),
      });
      bindContextMenu(row, (event) => this.deps.showObjectMenu(item.path, event));
      this.star(row, group, item);
    }
  }

  private row(
    parent: HTMLElement,
    options: {
      key: string;
      icon: string;
      color: string | null;
      title: string;
      detail: string;
      isActive: boolean;
      onOpen: (newTab: boolean) => void;
    },
  ): HTMLElement {
    const row = createEl(parent, "div", "minutiae-atlas-nav-row");
    const button = createButton(row, "minutiae-atlas-nav-item", options);
    this.mark(button, options);
    setIcon(createEl(button, "span", "minutiae-atlas-nav-icon"), options.icon);
    createEl(button, "span", "minutiae-atlas-nav-label", options.title);
    if (options.detail) createEl(button, "span", "minutiae-atlas-nav-detail", options.detail);
    return row;
  }

  private tiles(
    parent: HTMLElement,
    group: string,
    items: readonly ObjectItem[],
    open: (item: ObjectItem, newTab: boolean) => void,
  ): void {
    const grid = createEl(parent, "div", "minutiae-atlas-tiles");
    for (const item of items) {
      const cell = createEl(grid, "div", "minutiae-atlas-nav-row");
      bindContextMenu(cell, (event) => this.deps.showObjectMenu(item.path, event));
      const button = createButton(cell, "minutiae-atlas-tile", {
        key: `${group}:${item.path}`,
        onOpen: (newTab) => open(item, newTab),
      });
      this.mark(button, { ...item, isActive: item.path === this.current.path });
      // The clamped box lays out its children as blocks, so the icon and the text share one child.
      const line = createEl(createEl(button, "span", "minutiae-atlas-tile-title"), "span", "");
      setIcon(createEl(line, "span", "minutiae-atlas-tile-icon"), item.icon);
      line.append(item.title);
      if (item.detail) createEl(button, "span", "minutiae-atlas-tile-foot", item.detail);
      this.star(cell, group, item);
    }
  }

  private mark(
    button: HTMLElement,
    { title, color, isActive }: { title: string; color: string | null; isActive: boolean },
  ): void {
    button.title = title;
    if (color) button.style.setProperty("--atlas-type-color", color);
    if (!isActive) return;
    button.classList.add("is-active");
    button.setAttribute("aria-current", "page");
  }

  private star(parent: HTMLElement, group: string, item: ObjectItem): void {
    const star = createIconButton(parent, "star", {
      key: `star:${group}:${item.path}`,
      label: item.isFavorite ? "즐겨찾기에서 빼기" : "즐겨찾기에 추가",
      onOpen: () => {
        this.deps.favorites.toggle(item.path);
        this.refresh();
      },
    });
    star.classList.add("minutiae-atlas-star");
    star.setAttribute("aria-pressed", String(item.isFavorite));
  }
}

interface MountedSidebar {
  home: HTMLElement;
  rail: HTMLElement;
  pane: HTMLElement;
  /** What the pane shows, to skip a redraw that changes nothing. */
  signature: string;
}

/** The Atlas sidebar, drawn once in each container that the Explorer gives it. */
export class AtlasSidebar {
  private readonly mounted = new Set<MountedSidebar>();

  constructor(
    private readonly deps: AtlasSidebarDeps,
    private state: SidebarState,
  ) {}

  mount(container: HTMLElement): () => void {
    const root = createEl(container, "div", "minutiae-atlas-sidebar-view");
    const brand = createEl(root, "div", "minutiae-atlas-brand");
    const title = createEl(brand, "span", "minutiae-atlas-brand-title");
    title.setAttribute("role", "img");
    title.setAttribute("aria-label", "Atlas");
    const home = createIconButton(brand, "house", {
      key: "home",
      label: "Home",
      onOpen: (newTab) => this.deps.openScreen(HOME_SCREEN, newTab),
    });

    const body = createEl(root, "div", "minutiae-atlas-body");
    const rail = createEl(body, "nav", "minutiae-atlas-rail");
    rail.setAttribute("aria-label", "Atlas sidebar views");
    for (const { id, label, icon } of SIDEBAR_VIEWS) {
      const button = createButton(rail, "minutiae-atlas-rail-item", {
        key: id,
        onOpen: () => this.setState({ view: id }),
      });
      setIcon(createEl(button, "span", "minutiae-atlas-rail-icon"), icon);
      createEl(button, "span", "minutiae-atlas-rail-label", label);
    }
    const pane = createEl(body, "div", "minutiae-atlas-pane");

    const mounted: MountedSidebar = { home, rail, pane, signature: "" };
    this.mounted.add(mounted);
    this.refresh();
    return () => {
      this.mounted.delete(mounted);
      root.remove();
    };
  }

  setState(change: Partial<SidebarState>): void {
    const viewChanged = change.view !== undefined && change.view !== this.state.view;
    this.state = { ...this.state, ...change };
    this.deps.saveState(this.state);
    this.refresh();
    if (viewChanged) for (const { pane } of this.mounted) pane.scrollTop = 0;
  }

  refresh(): void {
    if (this.mounted.size === 0) return;
    const current = this.deps.current();
    const model = buildSidebarModel(this.deps, this.state);
    const signature = JSON.stringify([model, current]);
    for (const mounted of this.mounted) {
      if (mounted.signature === signature) continue;
      mounted.signature = signature;
      this.draw(mounted, model, current);
    }
  }

  private draw({ home, rail, pane }: MountedSidebar, model: SidebarModel, current: SidebarCurrent) {
    home.classList.toggle("is-active", current.screen === HOME_SCREEN);
    for (const button of rail.querySelectorAll<HTMLElement>("button")) {
      button.setAttribute("aria-pressed", String(button.dataset.key === model.view));
    }

    const { activeElement } = pane.ownerDocument;
    const focusedKey = pane.contains(activeElement)
      ? (activeElement as HTMLElement).dataset.key
      : undefined;
    pane.replaceChildren();
    new SidebarPainter(
      pane,
      this.deps,
      current,
      (change) => this.setState(change),
      () => this.refresh(),
    ).paint(model);
    if (focusedKey === undefined) return;
    [...pane.querySelectorAll<HTMLElement>("button")]
      .find((button) => button.dataset.key === focusedKey)
      ?.focus({ preventScroll: true });
  }
}
