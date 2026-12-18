import type { BoardView } from "./model";
import type { TrackerScope } from "./query";
import type { TrackerStore } from "./store";
import {
  type TabHistoryDirection,
  type TrackerTabsState,
  getActiveTab,
  resolveScopeTitle,
} from "./tabs";

export interface TrackerTabBarActions {
  onActivate(tabId: string): void;
  onClose(tabId: string): void;
  onCloseOthers(tabId: string): void;
  onSetPinned(tabId: string, pinned: boolean): void;
  onStepHistory(direction: TabHistoryDirection): void;
}

export interface TrackerTabMenuItem {
  title: string;
  icon: string;
  onClick(): void;
}

export interface TrackerTabBarOptions {
  container: HTMLElement;
  store: TrackerStore;
  getState: () => TrackerTabsState;
  getViews: () => readonly BoardView[];
  subscribe: (listener: () => void) => () => void;
  actions: TrackerTabBarActions;
  renderIcon?: (el: HTMLElement, icon: string) => void;
  /** Shows the tab's right-click menu; Obsidian's Menu in the app. */
  showContextMenu?: (event: MouseEvent, items: readonly TrackerTabMenuItem[]) => void;
  doc?: Document;
}

const MIDDLE_MOUSE_BUTTON = 1;

function scopeIcon(scope: TrackerScope): string {
  if (scope.kind === "all") return "layers";
  if (scope.kind === "projects" || scope.kind === "project") return "box";
  if (scope.kind === "view") return "list-filter";
  return "target";
}

export class TrackerTabBar {
  private readonly doc: Document;
  private readonly container: HTMLElement;
  private readonly store: TrackerStore;
  private readonly getState: () => TrackerTabsState;
  private readonly getViews: () => readonly BoardView[];
  private readonly subscribe: (listener: () => void) => () => void;
  private readonly actions: TrackerTabBarActions;
  private readonly renderIcon?: (el: HTMLElement, icon: string) => void;
  private readonly showContextMenu?: (
    event: MouseEvent,
    items: readonly TrackerTabMenuItem[],
  ) => void;

  private rootEl!: HTMLElement;
  private navEl!: HTMLElement;
  private listEl!: HTMLElement;
  private unsubscribeStore: (() => void) | null = null;
  private unsubscribeTabs: (() => void) | null = null;

  constructor(options: TrackerTabBarOptions) {
    this.doc = options.doc ?? options.container.ownerDocument;
    this.container = options.container;
    this.store = options.store;
    this.getState = options.getState;
    this.getViews = options.getViews;
    this.subscribe = options.subscribe;
    this.actions = options.actions;
    this.renderIcon = options.renderIcon;
    this.showContextMenu = options.showContextMenu;
  }

  mount(): void {
    this.container.innerHTML = "";
    this.rootEl = this.el("div", "minutiae-tracker-tabbar");
    this.navEl = this.el("div", "minutiae-tracker-tabbar-nav");
    this.listEl = this.el("div", "minutiae-tracker-tabbar-tabs");
    this.listEl.setAttribute("role", "tablist");
    this.rootEl.appendChild(this.navEl);
    this.rootEl.appendChild(this.listEl);
    this.container.appendChild(this.rootEl);

    this.unsubscribeStore = this.store.subscribe(() => this.render());
    this.unsubscribeTabs = this.subscribe(() => this.render());
    this.render();
  }

  destroy(): void {
    this.unsubscribeStore?.();
    this.unsubscribeStore = null;
    this.unsubscribeTabs?.();
    this.unsubscribeTabs = null;
    this.container.innerHTML = "";
  }

  render(): void {
    const snapshot = this.store.getSnapshot();
    const views = this.getViews();
    const state = this.getState();
    this.renderHistoryButtons(state);
    this.listEl.innerHTML = "";

    for (const tab of state.tabs) {
      const active = tab.id === state.activeTabId;
      const title = resolveScopeTitle(tab.scope, snapshot, views);
      const tabEl = this.el("div", "minutiae-tracker-tab");
      tabEl.classList.toggle("is-active", active);
      tabEl.classList.toggle("is-pinned", Boolean(tab.pinned));
      tabEl.dataset.tabId = tab.id;
      tabEl.addEventListener("mousedown", (event) => {
        if (event.button === MIDDLE_MOUSE_BUTTON) event.preventDefault();
      });
      tabEl.addEventListener("auxclick", (event) => {
        if (event.button !== MIDDLE_MOUSE_BUTTON) return;
        event.preventDefault();
        this.actions.onClose(tab.id);
      });
      if (this.showContextMenu) {
        tabEl.addEventListener("contextmenu", (event) => {
          event.preventDefault();
          this.showContextMenu?.(event, this.createMenuItems(state, tab.id));
        });
      }

      const labelBtn = this.el("button", "minutiae-tracker-tab-label");
      labelBtn.type = "button";
      labelBtn.title = title;
      labelBtn.setAttribute("role", "tab");
      labelBtn.setAttribute("aria-selected", String(active));
      if (this.renderIcon) {
        const icon = this.el("span", "minutiae-tracker-tab-icon");
        this.renderIcon(icon, scopeIcon(tab.scope));
        labelBtn.appendChild(icon);
      }
      labelBtn.appendChild(this.el("span", "minutiae-tracker-tab-title", title));
      labelBtn.addEventListener("click", () => this.actions.onActivate(tab.id));
      tabEl.appendChild(labelBtn);
      tabEl.appendChild(
        tab.pinned
          ? this.createTabButton("minutiae-tracker-tab-pin", `Unpin ${title}`, "pin", "•", () =>
              this.actions.onSetPinned(tab.id, false),
            )
          : this.createTabButton("minutiae-tracker-tab-close", `Close ${title}`, "x", "×", () =>
              this.actions.onClose(tab.id),
            ),
      );

      this.listEl.appendChild(tabEl);
    }
  }

  private createTabButton(
    className: string,
    label: string,
    icon: string,
    fallbackText: string,
    onClick: () => void,
  ): HTMLButtonElement {
    const btn = this.el("button", className);
    btn.type = "button";
    btn.title = label;
    btn.setAttribute("aria-label", label);
    if (this.renderIcon) this.renderIcon(btn, icon);
    else btn.textContent = fallbackText;
    btn.addEventListener("click", (event) => {
      event.stopPropagation();
      onClick();
    });
    return btn;
  }

  private createMenuItems(state: TrackerTabsState, tabId: string): TrackerTabMenuItem[] {
    const tab = state.tabs.find((item) => item.id === tabId);
    if (!tab) return [];
    const items: TrackerTabMenuItem[] = tab.pinned
      ? [{ title: "Unpin", icon: "pin-off", onClick: () => this.actions.onSetPinned(tabId, false) }]
      : [
          { title: "Pin", icon: "pin", onClick: () => this.actions.onSetPinned(tabId, true) },
          { title: "Close", icon: "x", onClick: () => this.actions.onClose(tabId) },
        ];
    if (state.tabs.some((item) => item.id !== tabId && !item.pinned)) {
      items.push({
        title: "Close others",
        icon: "x",
        onClick: () => this.actions.onCloseOthers(tabId),
      });
    }
    return items;
  }

  private renderHistoryButtons(state: TrackerTabsState): void {
    const active = getActiveTab(state);
    this.navEl.innerHTML = "";
    const buttons = [
      { direction: "back", label: "Back", icon: "chevron-left", text: "‹", steps: active.back },
      {
        direction: "forward",
        label: "Forward",
        icon: "chevron-right",
        text: "›",
        steps: active.forward,
      },
    ] as const;
    for (const { direction, label, icon, text, steps } of buttons) {
      const btn = this.el("button", "minutiae-tracker-tab-history");
      btn.type = "button";
      btn.title = label;
      btn.setAttribute("aria-label", label);
      btn.dataset.direction = direction;
      btn.disabled = Boolean(active.pinned) || !steps?.length;
      if (this.renderIcon) this.renderIcon(btn, icon);
      else btn.textContent = text;
      btn.addEventListener("click", () => this.actions.onStepHistory(direction));
      this.navEl.appendChild(btn);
    }
  }

  private el<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className?: string,
    text?: string,
  ): HTMLElementTagNameMap[K] {
    const node = this.doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
}
