import { bindMiddleClick } from "./middleClick";
import { type TabsController, type TabsState, clampTabIndex, getActiveTab } from "./tabs";

/** Not text/plain, or dropping a tab on a note would type its id there. */
const TAB_DRAG_TYPE = "application/x-minutiae-tab";

export interface TabMenuItem {
  title: string;
  icon: string;
  onClick(): void;
}

export interface TabBarOptions<Scope> {
  container: HTMLElement;
  tabs: TabsController<Scope>;
  describeScope: (scope: Scope) => { title: string; icon: string };
  /** For titles that change while the tabs stay the same, such as a renamed project. */
  subscribeTitles?: (listener: () => void) => () => void;
  renderIcon?: (el: HTMLElement, icon: string) => void;
  /** Shows the tab's right-click menu; Obsidian's Menu in the app. */
  showContextMenu?: (event: MouseEvent, items: readonly TabMenuItem[]) => void;
  doc?: Document;
}

/** The tabs of a view, drawn inside it. Styles are in `tabBar.css`, which each app's `styles.css` imports. */
export class TabBar<Scope> {
  private readonly doc: Document;
  private readonly container: HTMLElement;
  private readonly tabs: TabsController<Scope>;
  private readonly describeScope: TabBarOptions<Scope>["describeScope"];
  private readonly subscribeTitles: TabBarOptions<Scope>["subscribeTitles"];
  private readonly renderIcon: TabBarOptions<Scope>["renderIcon"];
  private readonly showContextMenu: TabBarOptions<Scope>["showContextMenu"];

  private rootEl!: HTMLElement;
  private navEl!: HTMLElement;
  private listEl!: HTMLElement;
  private draggingTabId: string | null = null;
  private unsubscribeTitles: (() => void) | null = null;
  private unsubscribeTabs: (() => void) | null = null;

  constructor(options: TabBarOptions<Scope>) {
    this.doc = options.doc ?? options.container.ownerDocument;
    this.container = options.container;
    this.tabs = options.tabs;
    this.describeScope = options.describeScope;
    this.subscribeTitles = options.subscribeTitles;
    this.renderIcon = options.renderIcon;
    this.showContextMenu = options.showContextMenu;
  }

  mount(): void {
    this.container.innerHTML = "";
    this.rootEl = this.el("div", "minutiae-tabbar");
    this.navEl = this.el("div", "minutiae-tabbar-nav");
    this.listEl = this.el("div", "minutiae-tabbar-tabs");
    this.listEl.setAttribute("role", "tablist");
    this.listEl.dataset.ignoreSwipe = "true";
    this.bindDropZone();
    this.rootEl.appendChild(this.navEl);
    this.rootEl.appendChild(this.listEl);
    this.container.appendChild(this.rootEl);

    this.unsubscribeTitles = this.subscribeTitles?.(() => this.render()) ?? null;
    this.unsubscribeTabs = this.tabs.subscribe(() => this.render());
    this.render();
  }

  destroy(): void {
    this.unsubscribeTitles?.();
    this.unsubscribeTitles = null;
    this.unsubscribeTabs?.();
    this.unsubscribeTabs = null;
    this.container.innerHTML = "";
  }

  render(): void {
    const state = this.tabs.getState();
    this.renderHistoryButtons(state);
    this.listEl.innerHTML = "";

    let activeTabEl: HTMLElement | null = null;
    for (const tab of state.tabs) {
      const active = tab.id === state.activeTabId;
      const { title, icon } = this.describeScope(tab.scope);
      const tabEl = this.el("div", "minutiae-tab");
      tabEl.classList.toggle("is-active", active);
      tabEl.classList.toggle("is-pinned", Boolean(tab.pinned));
      tabEl.dataset.tabId = tab.id;
      bindMiddleClick(tabEl, () => this.tabs.close(tab.id));
      this.bindDragSource(tabEl, tab.id);
      if (this.showContextMenu) {
        tabEl.addEventListener("contextmenu", (event) => {
          event.preventDefault();
          this.showContextMenu?.(event, this.createMenuItems(state, tab.id));
        });
      }

      const labelBtn = this.el("button", "minutiae-tab-label");
      labelBtn.type = "button";
      labelBtn.title = title;
      labelBtn.setAttribute("role", "tab");
      labelBtn.setAttribute("aria-selected", String(active));
      if (this.renderIcon) {
        const iconEl = this.el("span", "minutiae-tab-icon");
        this.renderIcon(iconEl, icon);
        labelBtn.appendChild(iconEl);
      }
      labelBtn.appendChild(this.el("span", "minutiae-tab-title", title));
      labelBtn.addEventListener("click", () => this.tabs.activate(tab.id));
      tabEl.appendChild(labelBtn);
      tabEl.appendChild(
        tab.pinned
          ? this.createTabButton("minutiae-tab-pin", `Unpin ${title}`, "pin", "•", () =>
              this.tabs.setPinned(tab.id, false),
            )
          : this.createTabButton("minutiae-tab-close", `Close ${title}`, "x", "×", () =>
              this.tabs.close(tab.id),
            ),
      );

      this.listEl.appendChild(tabEl);
      if (active) activeTabEl = tabEl;
    }
    activeTabEl?.scrollIntoView?.({ inline: "nearest", block: "nearest" });
  }

  private bindDragSource(tabEl: HTMLElement, tabId: string): void {
    tabEl.draggable = true;
    tabEl.addEventListener("dragstart", (event) => {
      this.draggingTabId = tabId;
      tabEl.classList.add("is-dragging");
      if (event.dataTransfer) {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData(TAB_DRAG_TYPE, tabId);
      }
    });
    tabEl.addEventListener("dragend", () => {
      this.draggingTabId = null;
      tabEl.classList.remove("is-dragging");
      this.clearDropMarks();
    });
  }

  private bindDropZone(): void {
    this.listEl.addEventListener("dragover", (event) => {
      const tabId = this.draggedTabId(event);
      if (!tabId) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
      const others = this.otherTabEls(tabId);
      const index = this.dropIndexAt(event.clientX, tabId);
      this.clearDropMarks();
      if (index < others.length) others[index].classList.add("is-drop-before");
      else others[others.length - 1]?.classList.add("is-drop-after");
    });
    this.listEl.addEventListener("dragleave", (event) => {
      const related = event.relatedTarget as Node | null;
      if (!related || !this.listEl.contains(related)) this.clearDropMarks();
    });
    this.listEl.addEventListener("drop", (event) => {
      const tabId = this.draggedTabId(event);
      if (!tabId) return;
      event.preventDefault();
      const index = this.dropIndexAt(event.clientX, tabId);
      this.draggingTabId = null;
      this.clearDropMarks();
      this.tabs.move(tabId, index);
    });
  }

  /** A redraw during a drag drops its dragend, so the id alone could claim a later file drag. */
  private draggedTabId(event: DragEvent): string | null {
    return event.dataTransfer?.types.includes(TAB_DRAG_TYPE) ? this.draggingTabId : null;
  }

  private dropIndexAt(clientX: number, tabId: string): number {
    const others = this.otherTabEls(tabId);
    const index = others.findIndex((tabEl) => {
      const { left, width } = tabEl.getBoundingClientRect();
      return clientX < left + width / 2;
    });
    return clampTabIndex(this.tabs.getState(), tabId, index === -1 ? others.length : index);
  }

  private otherTabEls(tabId: string): HTMLElement[] {
    return (Array.from(this.listEl.children) as HTMLElement[]).filter(
      (tabEl) => tabEl.dataset.tabId !== tabId,
    );
  }

  private clearDropMarks(): void {
    for (const tabEl of Array.from(this.listEl.children)) {
      tabEl.classList.remove("is-drop-before", "is-drop-after");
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

  private createMenuItems(state: TabsState<Scope>, tabId: string): TabMenuItem[] {
    const tab = state.tabs.find((item) => item.id === tabId);
    if (!tab) return [];
    const items: TabMenuItem[] = tab.pinned
      ? [{ title: "Unpin", icon: "pin-off", onClick: () => this.tabs.setPinned(tabId, false) }]
      : [
          { title: "Pin", icon: "pin", onClick: () => this.tabs.setPinned(tabId, true) },
          { title: "Close", icon: "x", onClick: () => this.tabs.close(tabId) },
        ];
    if (state.tabs.some((item) => item.id !== tabId && !item.pinned)) {
      items.push({
        title: "Close others",
        icon: "x",
        onClick: () => this.tabs.closeOthers(tabId),
      });
    }
    return items;
  }

  private renderHistoryButtons(state: TabsState<Scope>): void {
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
      const btn = this.el("button", "minutiae-tab-history");
      btn.type = "button";
      btn.title = label;
      btn.setAttribute("aria-label", label);
      btn.dataset.direction = direction;
      btn.disabled = Boolean(active.pinned) || !steps?.length;
      if (this.renderIcon) this.renderIcon(btn, icon);
      else btn.textContent = text;
      btn.addEventListener("click", () => this.tabs.step(direction));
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
