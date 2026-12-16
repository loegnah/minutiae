import {
  type Initiative,
  PROJECT_STATUS_META,
  type Project,
  type ProjectStatus,
  type BoardView,
  type StatusTone,
} from "./model";
import {
  type TrackerScope,
  evaluateBoardViewCount,
  getInitiativeStats,
  getIssuesInScope,
  getProjectStats,
  groupProjectsByStatus,
} from "./query";
import type { TrackerStore } from "./store";

export const SIDEBAR_SECTION_IDS = ["workspace", "views", "initiatives", "projects"] as const;
export type SidebarSectionId = (typeof SIDEBAR_SECTION_IDS)[number];

const SIDEBAR_PROJECT_STATUSES = [
  "progressing",
  "ongoing",
  "paused",
] as const satisfies readonly ProjectStatus[];

export interface TrackerSidebarActions {
  onSelectScope(scope: TrackerScope): void;
  onCreateView(): void;
  onCreateInitiative(): void;
  onCreateProject(defaults: { initiativeId?: string | null; status?: ProjectStatus }): void;
  onCreateIssue(defaults: { projectId?: string | null }): void;
  onContextMenuView?(view: BoardView, event: MouseEvent): void;
  onContextMenuInitiative?(initiative: Initiative, event: MouseEvent): void;
  onContextMenuProject?(project: Project, event: MouseEvent): void;
}

export interface TrackerSidebarOptions {
  container: HTMLElement;
  store: TrackerStore;
  getScope: () => TrackerScope;
  getViews: () => readonly BoardView[];
  subscribeScope?: (listener: () => void) => () => void;
  actions: TrackerSidebarActions;
  renderIcon?: (el: HTMLElement, icon: string) => void;
  collapsedSections?: readonly SidebarSectionId[];
  onCollapsedSectionsChange?: (collapsed: SidebarSectionId[]) => void;
  doc?: Document;
}

interface NavItemSpec {
  icon: string;
  label: string;
  count?: number;
  active: boolean;
  tone?: StatusTone;
  dataset?: Record<string, string>;
  onSelect(): void;
  onContextMenu?(event: MouseEvent): void;
}

interface NavSectionSpec {
  id: SidebarSectionId;
  label: string;
  add?: { title: string; onClick(): void };
  emptyText?: string;
  items: NavItemSpec[];
}

export class TrackerSidebar {
  private readonly doc: Document;
  private readonly container: HTMLElement;
  private readonly store: TrackerStore;
  private readonly getScope: () => TrackerScope;
  private readonly getViews: () => readonly BoardView[];
  private readonly subscribeScope?: (listener: () => void) => () => void;
  private readonly actions: TrackerSidebarActions;
  private readonly renderIcon?: (el: HTMLElement, icon: string) => void;
  private readonly onCollapsedSectionsChange?: (collapsed: SidebarSectionId[]) => void;
  private readonly collapsedSections: Set<SidebarSectionId>;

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
    this.renderIcon = options.renderIcon;
    this.onCollapsedSectionsChange = options.onCollapsedSectionsChange;
    this.collapsedSections = new Set(options.collapsedSections ?? []);
  }

  mount(): void {
    this.container.innerHTML = "";
    this.rootEl = this.el("nav", "minutiae-tracker-sidebar-panel");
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

    this.rootEl.appendChild(this.createBrand(scope));

    const primary = this.el("div", "minutiae-tracker-nav-group");
    for (const item of [
      {
        icon: "inbox",
        label: "Inbox",
        count: getIssuesInScope(snapshot, { kind: "inbox" }).length,
        active: scope.kind === "inbox",
        onSelect: () => this.actions.onSelectScope({ kind: "inbox" }),
      },
      {
        icon: "layers",
        label: "All Issues",
        count: snapshot.issues.length,
        active: scope.kind === "all",
        onSelect: () => this.actions.onSelectScope({ kind: "all" }),
      },
    ]) {
      primary.appendChild(this.createNavItem(item));
    }
    this.rootEl.appendChild(primary);

    this.renderSection({
      id: "workspace",
      label: "Workspace",
      items: [
        {
          icon: "target",
          label: "Initiatives",
          count: snapshot.initiatives.length,
          active: scope.kind === "initiatives",
          dataset: { scope: "initiatives" },
          onSelect: () => this.actions.onSelectScope({ kind: "initiatives" }),
        },
        {
          icon: "box",
          label: "Projects",
          count: snapshot.projects.length,
          active: scope.kind === "projects",
          dataset: { scope: "projects" },
          onSelect: () => this.actions.onSelectScope({ kind: "projects" }),
        },
      ],
    });

    this.renderSection({
      id: "views",
      label: "Views",
      add: {
        title: "New view (Shift+V / Ctrl+Shift+V)",
        onClick: () => this.actions.onCreateView(),
      },
      emptyText: "No custom views",
      items: this.getViews().map((view) => ({
        icon: "list-filter",
        label: view.name,
        count: evaluateBoardViewCount(snapshot, view),
        active: scope.kind === "view" && scope.viewId === view.id,
        dataset: { viewId: view.id },
        onSelect: () => this.actions.onSelectScope({ kind: "view", viewId: view.id }),
        onContextMenu: this.actions.onContextMenuView
          ? (event) => this.actions.onContextMenuView?.(view, event)
          : undefined,
      })),
    });

    this.renderSection({
      id: "initiatives",
      label: "Initiatives",
      add: {
        title: "New initiative (Shift+I / Ctrl+Shift+N)",
        onClick: () => this.actions.onCreateInitiative(),
      },
      emptyText: "No initiatives yet",
      items: snapshot.initiatives.map((initiative) => ({
        icon: "target",
        label: initiative.title,
        count: getInitiativeStats(initiative, snapshot).totalIssues,
        active: scope.kind === "initiative" && scope.initiativeId === initiative.id,
        dataset: { initiativeId: initiative.id },
        onSelect: () =>
          this.actions.onSelectScope({ kind: "initiative", initiativeId: initiative.id }),
        onContextMenu: this.actions.onContextMenuInitiative
          ? (event) => this.actions.onContextMenuInitiative?.(initiative, event)
          : undefined,
      })),
    });

    const projectsByStatus = groupProjectsByStatus(snapshot.projects);
    this.renderSection({
      id: "projects",
      label: "Projects",
      add: {
        title: "New project (Shift+P / Ctrl+Shift+P)",
        onClick: () =>
          this.actions.onCreateProject({
            initiativeId: scope.kind === "initiative" ? scope.initiativeId : null,
          }),
      },
      emptyText: "No active projects",
      items: SIDEBAR_PROJECT_STATUSES.flatMap((status) => projectsByStatus[status]).map(
        (project) => ({
          icon: "box",
          label: project.title,
          count: getProjectStats(project, snapshot).total,
          active: scope.kind === "project" && scope.projectId === project.id,
          tone: PROJECT_STATUS_META[project.status].tone,
          dataset: { projectId: project.id },
          onSelect: () => this.actions.onSelectScope({ kind: "project", projectId: project.id }),
          onContextMenu: this.actions.onContextMenuProject
            ? (event) => this.actions.onContextMenuProject?.(project, event)
            : undefined,
        }),
      ),
    });

    this.rootEl.scrollTop = prevScrollTop;
  }

  private createBrand(scope: TrackerScope): HTMLElement {
    const brand = this.el("div", "minutiae-tracker-sidebar-brand");
    const identity = this.el("div", "minutiae-tracker-brand-identity");
    identity.appendChild(this.el("span", "minutiae-tracker-brand-mark", "T"));
    identity.appendChild(this.el("span", "minutiae-tracker-brand-title", "Tracker"));
    brand.appendChild(identity);

    const compose = this.el("button", "minutiae-tracker-icon-btn minutiae-tracker-brand-compose");
    compose.type = "button";
    compose.title = "New issue (C / Ctrl+Shift+I)";
    compose.setAttribute("aria-label", "New issue");
    this.setIcon(compose, "square-pen", "+");
    compose.addEventListener("click", () =>
      this.actions.onCreateIssue({
        projectId: scope.kind === "project" ? scope.projectId : null,
      }),
    );
    brand.appendChild(compose);
    return brand;
  }

  private renderSection(spec: NavSectionSpec): void {
    const collapsed = this.collapsedSections.has(spec.id);
    const section = this.el(
      "div",
      `minutiae-tracker-nav-section${collapsed ? " is-collapsed" : ""}`,
    );
    section.dataset.section = spec.id;

    const header = this.el("div", "minutiae-tracker-nav-section-header");
    const toggle = this.el("button", "minutiae-tracker-nav-section-toggle");
    toggle.type = "button";
    toggle.setAttribute("aria-expanded", String(!collapsed));
    toggle.appendChild(this.el("span", "minutiae-tracker-nav-section-label", spec.label));
    const chevron = this.el("span", "minutiae-tracker-nav-section-chevron");
    this.setIcon(chevron, "chevron-down", "▾");
    toggle.appendChild(chevron);
    toggle.addEventListener("click", () => this.toggleSection(spec.id));
    header.appendChild(toggle);

    if (spec.add) {
      const { title, onClick } = spec.add;
      const addBtn = this.el(
        "button",
        "minutiae-tracker-icon-btn minutiae-tracker-nav-section-add",
      );
      addBtn.type = "button";
      addBtn.title = title;
      addBtn.setAttribute("aria-label", title);
      this.setIcon(addBtn, "plus", "+");
      addBtn.addEventListener("click", onClick);
      header.appendChild(addBtn);
    }
    section.appendChild(header);

    if (!collapsed) {
      const list = this.el("div", "minutiae-tracker-nav-section-items");
      if (spec.items.length === 0 && spec.emptyText) {
        list.appendChild(this.el("div", "minutiae-tracker-nav-empty", spec.emptyText));
      }
      for (const item of spec.items) {
        list.appendChild(this.createNavItem(item));
      }
      section.appendChild(list);
    }
    this.rootEl.appendChild(section);
  }

  private toggleSection(id: SidebarSectionId): void {
    if (this.collapsedSections.has(id)) this.collapsedSections.delete(id);
    else this.collapsedSections.add(id);
    this.onCollapsedSectionsChange?.(
      SIDEBAR_SECTION_IDS.filter((sectionId) => this.collapsedSections.has(sectionId)),
    );
    this.render();
  }

  private createNavItem(spec: NavItemSpec): HTMLElement {
    const btn = this.el("button", `minutiae-tracker-nav-item${spec.active ? " is-active" : ""}`);
    btn.type = "button";
    if (spec.active) btn.setAttribute("aria-current", "page");
    for (const [key, value] of Object.entries(spec.dataset ?? {})) {
      btn.dataset[key] = value;
    }

    const icon = this.el(
      "span",
      `minutiae-tracker-nav-item-icon${spec.tone ? ` is-tone-${spec.tone}` : ""}`,
    );
    this.setIcon(icon, spec.icon);
    btn.appendChild(icon);
    btn.appendChild(this.el("span", "minutiae-tracker-nav-item-label", spec.label));
    if (spec.count !== undefined && spec.count > 0) {
      btn.appendChild(this.el("span", "minutiae-tracker-nav-item-count", String(spec.count)));
    }
    btn.addEventListener("click", () => spec.onSelect());

    const { onContextMenu } = spec;
    if (onContextMenu) {
      btn.addEventListener("contextmenu", (event) => {
        event.preventDefault();
        event.stopPropagation();
        onContextMenu(event);
      });
    }
    return btn;
  }

  private setIcon(el: HTMLElement, icon: string, fallbackText?: string): void {
    if (this.renderIcon) this.renderIcon(el, icon);
    else if (fallbackText !== undefined) el.textContent = fallbackText;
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
