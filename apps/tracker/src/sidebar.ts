import { resolveEntityColorHex } from "@minutiae/shared/entityColors";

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
  getProjectStats,
  groupProjectsByStatus,
  resolveInitiativeColor,
  resolveInitiativeForProject,
} from "./query";
import type { TrackerStore } from "./store";

export const SIDEBAR_SECTION_IDS = ["views", "projects"] as const;
export type SidebarSectionId = (typeof SIDEBAR_SECTION_IDS)[number];

const SIDEBAR_PROJECT_STATUSES = [
  "progressing",
  "ongoing",
  "paused",
] as const satisfies readonly ProjectStatus[];

export interface TrackerSidebarActions {
  onSelectScope(scope: TrackerScope): void;
  onOpenScopeInNewTab?(scope: TrackerScope): void;
  onCreateView(): void;
  onCreateInitiative(): void;
  onCreateProject(defaults: { initiativeId?: string | null; status?: ProjectStatus }): void;
  onCreateIssue(defaults: { projectId?: string | null }): void;
  onContextMenuView?(view: BoardView, event: MouseEvent): void;
  onContextMenuInitiative?(initiative: Initiative, event: MouseEvent): void;
  onContextMenuProject?(project: Project, event: MouseEvent): void;
  /** Enables dragging initiatives; targetIndex counts the other initiatives. */
  onMoveInitiative?(initiativeId: string, targetIndex: number): void;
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
  icon?: string;
  label: string;
  status?: { label: string; tone: StatusTone };
  count?: number;
  active: boolean;
  color?: string | null;
  dataset?: Record<string, string>;
  onSelect(event: MouseEvent): void;
  onContextMenu?(event: MouseEvent): void;
  /** Rendered on the right in place of the count on hover. */
  add?: { title: string; onClick(): void };
  /** Rendered indented under this item, like issues under a project group. */
  children?: readonly NavItemSpec[];
  /** Set when the item and its children can be dragged to reorder the section. */
  dragId?: string;
}

interface NavHeadingSpec {
  heading: string;
  children: readonly NavItemSpec[];
}

type NavNode = NavItemSpec | NavHeadingSpec;

interface NavSectionSpec {
  id: SidebarSectionId;
  label: string;
  add?: { title: string; onClick(): void };
  emptyText?: string;
  items: readonly NavNode[];
  /** Wraps each node with its children so groups can be spaced and dragged as one. */
  grouped?: boolean;
  onReorder?(draggedId: string, targetIndex: number): void;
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
  private draggingId: string | null = null;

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
        icon: "layers",
        label: "Issue",
        count: snapshot.issues.length,
        active: scope.kind === "all",
        dataset: { scope: "all" },
        onSelect: (event: MouseEvent) => this.selectScope({ kind: "all" }, event),
      },
      {
        icon: "box",
        label: "Project",
        count: snapshot.projects.length,
        active: scope.kind === "projects",
        dataset: { scope: "projects" },
        onSelect: (event: MouseEvent) => this.selectScope({ kind: "projects" }, event),
      },
      {
        icon: "target",
        label: "Initiative",
        count: snapshot.initiatives.length,
        active: scope.kind === "initiatives",
        dataset: { scope: "initiatives" },
        onSelect: (event: MouseEvent) => this.selectScope({ kind: "initiatives" }, event),
      },
      {
        icon: "users",
        label: "Team",
        count: snapshot.teams.length,
        active: scope.kind === "teams" || scope.kind === "team",
        dataset: { scope: "teams" },
        onSelect: (event: MouseEvent) => this.selectScope({ kind: "teams" }, event),
      },
    ]) {
      primary.appendChild(this.createNavItem(item));
    }
    this.rootEl.appendChild(primary);

    this.renderSection({
      id: "views",
      label: "Views",
      add: {
        title: "New view (Shift+V)",
        onClick: () => this.actions.onCreateView(),
      },
      emptyText: "No custom views",
      items: this.getViews().map((view) => ({
        icon: "list-filter",
        label: view.name,
        count: evaluateBoardViewCount(snapshot, view),
        active: scope.kind === "view" && scope.viewId === view.id,
        dataset: { viewId: view.id },
        onSelect: (event) => this.selectScope({ kind: "view", viewId: view.id }, event),
        onContextMenu: this.actions.onContextMenuView
          ? (event) => this.actions.onContextMenuView?.(view, event)
          : undefined,
      })),
    });

    const projectItem = (project: Project): NavItemSpec => {
      const status = PROJECT_STATUS_META[project.status];
      return {
        label: project.title,
        status: { label: status.label, tone: status.tone },
        count: getProjectStats(project, snapshot).total,
        active: scope.kind === "project" && scope.projectId === project.id,
        // An inherited initiative color would repeat the parent row's color on every child.
        color: resolveEntityColorHex(project.color),
        dataset: { projectId: project.id },
        onSelect: (event) => {
          if (event.shiftKey && !event.metaKey && !event.ctrlKey) {
            event.preventDefault();
            this.actions.onCreateIssue({ projectId: project.id });
            return;
          }
          this.selectScope({ kind: "project", projectId: project.id }, event);
        },
        onContextMenu: this.actions.onContextMenuProject
          ? (event) => this.actions.onContextMenuProject?.(project, event)
          : undefined,
        add: {
          title: `New issue in ${project.title}`,
          onClick: () => this.actions.onCreateIssue({ projectId: project.id }),
        },
      };
    };
    const projectsByStatus = groupProjectsByStatus(snapshot.projects);
    const activeProjectsByInitiative = new Map<string | null, NavItemSpec[]>();
    for (const project of SIDEBAR_PROJECT_STATUSES.flatMap((status) => projectsByStatus[status])) {
      const initiativeId = resolveInitiativeForProject(project, snapshot.initiatives)?.id ?? null;
      const siblings = activeProjectsByInitiative.get(initiativeId) ?? [];
      siblings.push(projectItem(project));
      activeProjectsByInitiative.set(initiativeId, siblings);
    }
    const orphanProjects = activeProjectsByInitiative.get(null) ?? [];

    this.renderSection({
      id: "projects",
      label: "Projects",
      add: {
        title: "New project (Shift+P)",
        onClick: () =>
          this.actions.onCreateProject({
            initiativeId: scope.kind === "initiative" ? scope.initiativeId : null,
          }),
      },
      emptyText: "No active projects",
      grouped: true,
      onReorder: this.actions.onMoveInitiative
        ? (initiativeId, targetIndex) => this.actions.onMoveInitiative?.(initiativeId, targetIndex)
        : undefined,
      items: [
        ...snapshot.initiatives.map((initiative): NavItemSpec => ({
          label: initiative.title,
          count: getInitiativeStats(initiative, snapshot).totalIssues,
          active: scope.kind === "initiative" && scope.initiativeId === initiative.id,
          color: resolveInitiativeColor(initiative),
          dataset: { initiativeId: initiative.id },
          onSelect: (event) =>
            this.selectScope({ kind: "initiative", initiativeId: initiative.id }, event),
          onContextMenu: this.actions.onContextMenuInitiative
            ? (event) => this.actions.onContextMenuInitiative?.(initiative, event)
            : undefined,
          children: activeProjectsByInitiative.get(initiative.id),
          dragId: this.actions.onMoveInitiative ? initiative.id : undefined,
        })),
        ...(orphanProjects.length > 0
          ? [{ heading: "No initiative", children: orphanProjects }]
          : []),
      ],
    });

    this.rootEl.scrollTop = prevScrollTop;
  }

  private selectScope(scope: TrackerScope, event: MouseEvent): void {
    if ((event.metaKey || event.ctrlKey) && this.actions.onOpenScopeInNewTab) {
      this.actions.onOpenScopeInNewTab(scope);
      return;
    }
    this.actions.onSelectScope(scope);
  }

  private createBrand(scope: TrackerScope): HTMLElement {
    const brand = this.el("div", "minutiae-tracker-sidebar-brand");
    const identity = this.el("div", "minutiae-tracker-brand-identity");
    identity.appendChild(this.el("span", "minutiae-tracker-brand-mark", "T"));
    identity.appendChild(this.el("span", "minutiae-tracker-brand-title", "Tracker"));
    brand.appendChild(identity);

    const compose = this.el("button", "minutiae-tracker-icon-btn minutiae-tracker-brand-compose");
    compose.type = "button";
    compose.title = "New issue (C)";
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
      const list = this.el(
        "div",
        `minutiae-tracker-nav-section-items${spec.grouped ? " is-grouped" : ""}`,
      );
      if (spec.items.length === 0 && spec.emptyText) {
        list.appendChild(this.el("div", "minutiae-tracker-nav-empty", spec.emptyText));
      }
      for (const node of spec.items) {
        const parent = spec.grouped ? this.el("div", "minutiae-tracker-nav-group-item") : list;
        if ("heading" in node) {
          parent.appendChild(this.el("div", "minutiae-tracker-nav-heading", node.heading));
        } else {
          const item = this.createNavItem(node);
          if (node.dragId && parent !== list) this.bindDragSource(item, parent, node.dragId);
          parent.appendChild(item);
        }
        if (node.children?.length) {
          const children = this.el("div", "minutiae-tracker-nav-children");
          for (const child of node.children) children.appendChild(this.createNavItem(child));
          parent.appendChild(children);
        }
        if (parent !== list) list.appendChild(parent);
      }
      if (spec.grouped && spec.onReorder) this.bindDropZone(list, spec.onReorder);
      section.appendChild(list);
    }
    this.rootEl.appendChild(section);
  }

  private bindDragSource(handle: HTMLElement, group: HTMLElement, dragId: string): void {
    group.dataset.dragId = dragId;
    handle.draggable = true;
    handle.addEventListener("dragstart", (event) => {
      this.draggingId = dragId;
      group.classList.add("is-dragging");
      if (event.dataTransfer) {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", dragId);
      }
    });
    handle.addEventListener("dragend", () => {
      this.draggingId = null;
      group.classList.remove("is-dragging");
      this.clearDropMarks(group.parentNode as HTMLElement | null);
    });
  }

  /** Only drags that started in this list are accepted; files dragged in from elsewhere are not. */
  private bindDropZone(
    list: HTMLElement,
    onReorder: (draggedId: string, targetIndex: number) => void,
  ): void {
    const dropIndexAt = (clientY: number) => {
      const groups = this.dragGroups(list).filter(
        (group) => group.dataset.dragId !== this.draggingId,
      );
      const index = groups.findIndex((group) => {
        const rect = group.getBoundingClientRect();
        return clientY < rect.top + rect.height / 2;
      });
      return { groups, index: index === -1 ? groups.length : index };
    };
    list.addEventListener("dragover", (event) => {
      if (!this.draggingId) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
      const { groups, index } = dropIndexAt(event.clientY);
      this.clearDropMarks(list);
      if (index < groups.length) groups[index].classList.add("is-drop-before");
      else groups[groups.length - 1]?.classList.add("is-drop-after");
    });
    list.addEventListener("dragleave", (event) => {
      const related = event.relatedTarget as Node | null;
      if (!related || !list.contains(related)) this.clearDropMarks(list);
    });
    list.addEventListener("drop", (event) => {
      const draggedId = this.draggingId;
      if (!draggedId) return;
      event.preventDefault();
      const { index } = dropIndexAt(event.clientY);
      this.draggingId = null;
      this.clearDropMarks(list);
      onReorder(draggedId, index);
    });
  }

  private dragGroups(list: HTMLElement): HTMLElement[] {
    return Array.from(list.children).filter(
      (child): child is HTMLElement => (child as HTMLElement).dataset.dragId !== undefined,
    );
  }

  private clearDropMarks(list: HTMLElement | null): void {
    if (!list) return;
    for (const group of this.dragGroups(list)) {
      group.classList.remove("is-drop-before", "is-drop-after");
    }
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
    if (spec.color) {
      btn.classList.add("has-entity-color");
      btn.style.setProperty("--mt-entity-color", spec.color);
    }
    for (const [key, value] of Object.entries(spec.dataset ?? {})) {
      btn.dataset[key] = value;
    }

    if (spec.icon) {
      const icon = this.el("span", "minutiae-tracker-nav-item-icon");
      this.setIcon(icon, spec.icon);
      btn.appendChild(icon);
    }
    if (spec.status) {
      const dot = this.el("span", `minutiae-tracker-status-dot is-tone-${spec.status.tone}`);
      dot.title = spec.status.label;
      dot.setAttribute("role", "img");
      dot.setAttribute("aria-label", spec.status.label);
      btn.appendChild(dot);
    }
    btn.appendChild(this.el("span", "minutiae-tracker-nav-item-label", spec.label));
    if (spec.count !== undefined && spec.count > 0) {
      btn.appendChild(this.el("span", "minutiae-tracker-nav-item-count", String(spec.count)));
    }
    btn.addEventListener("click", (event) => spec.onSelect(event));

    const { onContextMenu } = spec;
    if (onContextMenu) {
      btn.addEventListener("contextmenu", (event) => {
        event.preventDefault();
        event.stopPropagation();
        onContextMenu(event);
      });
    }
    if (!spec.add) return btn;
    const row = this.el("div", "minutiae-tracker-nav-row");
    row.appendChild(btn);
    const { title, onClick } = spec.add;
    const addBtn = this.el("button", "minutiae-tracker-icon-btn minutiae-tracker-nav-item-add");
    addBtn.type = "button";
    addBtn.title = title;
    addBtn.setAttribute("aria-label", title);
    this.setIcon(addBtn, "plus", "+");
    addBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      onClick();
    });
    row.appendChild(addBtn);
    return row;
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
