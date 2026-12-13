import type { Initiative, Project, ProjectStatus, SavedView, TrackerSnapshot } from "./model";
import {
  type TrackerScope,
  evaluateSavedViewCount,
  getInitiativeStats,
  getIssuesInScope,
  getProjectStats,
} from "./query";
import type { TrackerStore } from "./store";

export interface TrackerSidebarActions {
  onSelectScope(scope: TrackerScope): void;
  onCreateView(): void;
  onCreateInitiative(): void;
  onCreateProject(defaults: { initiativeId?: string | null; status?: ProjectStatus }): void;
  onCreateIssue(defaults: { projectId?: string | null }): void;
  onContextMenuView?(view: SavedView, event: MouseEvent): void;
  onContextMenuInitiative?(initiative: Initiative, event: MouseEvent): void;
  onContextMenuProject?(project: Project, event: MouseEvent): void;
}

export interface TrackerSidebarOptions {
  container: HTMLElement;
  store: TrackerStore;
  getScope: () => TrackerScope;
  getViews: () => readonly SavedView[];
  subscribeScope?: (listener: () => void) => () => void;
  actions: TrackerSidebarActions;
  doc?: Document;
}

export class TrackerSidebar {
  private readonly doc: Document;
  private readonly container: HTMLElement;
  private readonly store: TrackerStore;
  private readonly getScope: () => TrackerScope;
  private readonly getViews: () => readonly SavedView[];
  private readonly subscribeScope?: (listener: () => void) => () => void;
  private readonly actions: TrackerSidebarActions;

  private rootEl!: HTMLElement;
  private unsubscribeStore: (() => void) | null = null;
  private unsubscribeScope: (() => void) | null = null;

  constructor(options: TrackerSidebarOptions) {
    this.doc = options.doc ?? options.container.ownerDocument;
    this.container = options.container;
    this.store = options.store;
    this.getScope = options.getScope;
    this.getViews = options.getViews;
    this.subscribeScope = options.subscribeScope;
    this.actions = options.actions;
  }

  mount(): void {
    this.container.innerHTML = "";
    this.rootEl = this.el("div", "minutiae-tracker-sidebar-panel");
    this.container.appendChild(this.rootEl);

    this.unsubscribeStore = this.store.subscribe(() => this.render());
    this.unsubscribeScope = this.subscribeScope ? this.subscribeScope(() => this.render()) : null;
    this.render();
  }

  destroy(): void {
    this.unsubscribeStore?.();
    this.unsubscribeStore = null;
    this.unsubscribeScope?.();
    this.unsubscribeScope = null;
    this.container.innerHTML = "";
  }

  render(): void {
    const snapshot = this.store.getSnapshot();
    const scope = this.getScope();
    const prevScrollTop = this.rootEl.scrollTop;
    this.rootEl.innerHTML = "";

    const brand = this.el("div", "minutiae-tracker-sidebar-brand");
    brand.appendChild(this.el("span", "minutiae-tracker-brand-title", "Tracker"));
    const quickNew = this.el("button", "minutiae-tracker-icon-btn", "+");
    quickNew.type = "button";
    quickNew.title = "New issue (C / Ctrl+Shift+I)";
    quickNew.setAttribute("aria-label", "New issue");
    quickNew.addEventListener("click", () =>
      this.actions.onCreateIssue({
        projectId: scope.kind === "project" ? scope.projectId : null,
      }),
    );
    brand.appendChild(quickNew);
    this.rootEl.appendChild(brand);

    const primaryList = this.el("div", "minutiae-tracker-nav-group");
    primaryList.appendChild(
      this.createNavItem("All Issues", snapshot.issues.length, scope.kind === "all", () =>
        this.actions.onSelectScope({ kind: "all" }),
      ),
    );
    const inboxCount = getIssuesInScope(snapshot, { kind: "inbox" }).length;
    primaryList.appendChild(
      this.createNavItem("Inbox", inboxCount, scope.kind === "inbox", () =>
        this.actions.onSelectScope({ kind: "inbox" }),
      ),
    );
    this.rootEl.appendChild(primaryList);

    this.renderViewsSection(snapshot, scope);
    this.renderInitiativesSection(snapshot, scope);
    this.renderProjectsSection(snapshot, scope);

    this.rootEl.scrollTop = prevScrollTop;
  }

  private renderViewsSection(snapshot: TrackerSnapshot, scope: TrackerScope): void {
    const views = this.getViews();
    const section = this.el("div", "minutiae-tracker-nav-section");
    const header = this.el("div", "minutiae-tracker-nav-section-header");
    header.appendChild(this.el("span", "minutiae-tracker-nav-section-label", "Views"));

    const addBtn = this.el("button", "minutiae-tracker-icon-btn", "+");
    addBtn.type = "button";
    addBtn.title = "New view (Shift+V / Ctrl+Shift+V)";
    addBtn.setAttribute("aria-label", "New view");
    addBtn.addEventListener("click", () => this.actions.onCreateView());
    header.appendChild(addBtn);
    section.appendChild(header);

    if (views.length === 0) {
      section.appendChild(this.el("div", "minutiae-tracker-nav-empty", "No custom views"));
    } else {
      for (const view of views) {
        const count = evaluateSavedViewCount(snapshot, view);
        const active = scope.kind === "view" && scope.viewId === view.id;
        const item = this.createNavItem(view.name, count, active, () =>
          this.actions.onSelectScope({ kind: "view", viewId: view.id }),
        );
        item.dataset.viewId = view.id;
        this.bindContextMenu(
          item,
          this.actions.onContextMenuView
            ? (event) => this.actions.onContextMenuView?.(view, event)
            : undefined,
        );
        section.appendChild(item);
      }
    }
    this.rootEl.appendChild(section);
  }

  private renderInitiativesSection(snapshot: TrackerSnapshot, scope: TrackerScope): void {
    const section = this.el("div", "minutiae-tracker-nav-section");
    const header = this.el("div", "minutiae-tracker-nav-section-header");
    const overviewBtn = this.el(
      "button",
      `minutiae-tracker-nav-section-title${scope.kind === "initiatives" ? " is-active" : ""}`,
      "Initiatives",
    );
    overviewBtn.type = "button";
    overviewBtn.addEventListener("click", () =>
      this.actions.onSelectScope({ kind: "initiatives" }),
    );
    header.appendChild(overviewBtn);

    const addBtn = this.el("button", "minutiae-tracker-icon-btn", "+");
    addBtn.type = "button";
    addBtn.title = "New initiative (Shift+I / Ctrl+Shift+N)";
    addBtn.addEventListener("click", () => this.actions.onCreateInitiative());
    header.appendChild(addBtn);
    section.appendChild(header);

    if (snapshot.initiatives.length === 0) {
      section.appendChild(this.el("div", "minutiae-tracker-nav-empty", "No initiatives yet"));
    } else {
      for (const initiative of snapshot.initiatives) {
        const stats = getInitiativeStats(initiative, snapshot);
        const active = scope.kind === "initiative" && scope.initiativeId === initiative.id;
        const item = this.createNavItem(initiative.title, stats.totalIssues, active, () =>
          this.actions.onSelectScope({ kind: "initiative", initiativeId: initiative.id }),
        );
        item.dataset.initiativeId = initiative.id;
        this.bindContextMenu(
          item,
          this.actions.onContextMenuInitiative
            ? (event) => this.actions.onContextMenuInitiative?.(initiative, event)
            : undefined,
        );
        section.appendChild(item);
      }
    }
    this.rootEl.appendChild(section);
  }

  private renderProjectsSection(snapshot: TrackerSnapshot, scope: TrackerScope): void {
    const section = this.el("div", "minutiae-tracker-nav-section");
    const header = this.el("div", "minutiae-tracker-nav-section-header");
    const overviewBtn = this.el(
      "button",
      `minutiae-tracker-nav-section-title${scope.kind === "projects" ? " is-active" : ""}`,
      "Projects",
    );
    overviewBtn.type = "button";
    overviewBtn.addEventListener("click", () => this.actions.onSelectScope({ kind: "projects" }));
    header.appendChild(overviewBtn);

    const addBtn = this.el("button", "minutiae-tracker-icon-btn", "+");
    addBtn.type = "button";
    addBtn.title = "New project (Shift+P / Ctrl+Shift+P)";
    addBtn.addEventListener("click", () =>
      this.actions.onCreateProject({
        initiativeId: scope.kind === "initiative" ? scope.initiativeId : null,
      }),
    );
    header.appendChild(addBtn);
    section.appendChild(header);

    if (snapshot.projects.length === 0) {
      section.appendChild(this.el("div", "minutiae-tracker-nav-empty", "No projects yet"));
    } else {
      for (const project of snapshot.projects) {
        const stats = getProjectStats(project, snapshot);
        const active = scope.kind === "project" && scope.projectId === project.id;
        const item = this.createNavItem(project.title, stats.total, active, () =>
          this.actions.onSelectScope({ kind: "project", projectId: project.id }),
        );
        item.dataset.projectId = project.id;
        this.bindContextMenu(
          item,
          this.actions.onContextMenuProject
            ? (event) => this.actions.onContextMenuProject?.(project, event)
            : undefined,
        );
        section.appendChild(item);
      }
    }
    this.rootEl.appendChild(section);
  }

  private createNavItem(
    label: string,
    count: number,
    active: boolean,
    onClick: () => void,
  ): HTMLElement {
    const btn = this.el("button", `minutiae-tracker-nav-item${active ? " is-active" : ""}`);
    btn.type = "button";
    btn.appendChild(this.el("span", "minutiae-tracker-nav-item-label", label));
    btn.appendChild(this.el("span", "minutiae-tracker-nav-item-count", String(count)));
    btn.addEventListener("click", onClick);
    return btn;
  }

  private bindContextMenu(el: HTMLElement, handler?: (event: MouseEvent) => void): void {
    if (!handler) return;
    el.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      event.stopPropagation();
      handler(event);
    });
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
