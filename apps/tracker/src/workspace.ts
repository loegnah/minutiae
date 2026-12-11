import {
  INITIATIVE_STATUS_LABELS,
  ISSUE_PRIORITIES,
  ISSUE_PRIORITY_META,
  ISSUE_STATUSES,
  ISSUE_STATUS_META,
  type Initiative,
  type Issue,
  type IssuePriority,
  type IssueStatus,
  PROJECT_STATUSES,
  PROJECT_STATUS_META,
  type Project,
  type ProjectStatus,
  type TrackerSnapshot,
  type ViewMode,
  getLabelColor,
} from "./model";
import {
  type IssueFilters,
  type IssueSortField,
  type TrackerScope,
  collectAllLabels,
  createEmptyFilters,
  filterIssues,
  getInitiativeStats,
  getIssuesInScope,
  getProjectStats,
  getProjectsForInitiative,
  groupIssuesByStatus,
  groupProjectsByStatus,
  resolveInitiativeForProject,
  resolveProjectForIssue,
  sortIssues,
} from "./query";
import type { TrackerStore } from "./store";

export interface TrackerWorkspaceActions {
  onCreateInitiative(): void;
  onEditInitiative(initiative: Initiative): void;
  onCreateProject(defaults: { initiativeId?: string | null; status?: ProjectStatus }): void;
  onEditProject(project: Project): void;
  onCreateIssue(defaults: { status?: IssueStatus; projectId?: string | null }): void;
  onEditIssue(issue: Issue): void;
  onContextMenuInitiative?(initiative: Initiative, event: MouseEvent): void;
  onContextMenuProject?(project: Project, event: MouseEvent): void;
  onContextMenuIssue?(issue: Issue, event: MouseEvent): void;
}

export interface TrackerWorkspaceOptions {
  container: HTMLElement;
  store: TrackerStore;
  actions: TrackerWorkspaceActions;
  defaultViewMode: ViewMode;
  getLabelColors: () => Record<string, string>;
  onError?: (error: unknown) => void;
  doc?: Document;
}

interface DropIndicator {
  status: string;
  index: number;
}

interface DraggingItem {
  kind: "issue" | "project";
  id: string;
}

interface ProjectFilters {
  search: string;
  initiativeId: string | "unassigned" | null;
}

export class TrackerWorkspace {
  private readonly doc: Document;
  private readonly container: HTMLElement;
  private readonly store: TrackerStore;
  private readonly actions: TrackerWorkspaceActions;
  private readonly getLabelColors: () => Record<string, string>;
  private readonly onError: (error: unknown) => void;

  private scope: TrackerScope = { kind: "all" };
  private viewMode: ViewMode;
  private sortField: IssueSortField = "manual";
  private filters: IssueFilters = createEmptyFilters();
  private projectFilters: ProjectFilters = { search: "", initiativeId: null };

  private draggingItem: DraggingItem | null = null;
  private dropIndicator: DropIndicator | null = null;
  private unsubscribe: (() => void) | null = null;

  private rootEl!: HTMLElement;
  private sidebarEl!: HTMLElement;
  private headerEl!: HTMLElement;
  private toolbarEl!: HTMLElement;
  private bodyEl!: HTMLElement;

  constructor(options: TrackerWorkspaceOptions) {
    this.doc = options.doc ?? options.container.ownerDocument;
    this.container = options.container;
    this.store = options.store;
    this.actions = options.actions;
    this.viewMode = options.defaultViewMode;
    this.getLabelColors = options.getLabelColors;
    this.onError = options.onError ?? (() => {});
  }

  private runAsync(task: () => Promise<unknown>): void {
    void task().catch((error) => this.onError(error));
  }

  mount(): void {
    this.container.innerHTML = "";
    this.rootEl = this.el("div", "minutiae-tracker-root");
    this.sidebarEl = this.el("aside", "minutiae-tracker-sidebar");
    const mainEl = this.el("div", "minutiae-tracker-main");
    this.headerEl = this.el("header", "minutiae-tracker-header");
    this.toolbarEl = this.el("div", "minutiae-tracker-toolbar");
    this.bodyEl = this.el("div", "minutiae-tracker-body");

    mainEl.appendChild(this.headerEl);
    mainEl.appendChild(this.toolbarEl);
    mainEl.appendChild(this.bodyEl);
    this.rootEl.appendChild(this.sidebarEl);
    this.rootEl.appendChild(mainEl);
    this.container.appendChild(this.rootEl);

    this.unsubscribe = this.store.subscribe(() => this.render());
    this.render();
  }

  destroy(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.container.innerHTML = "";
  }

  getScope(): TrackerScope {
    return this.scope;
  }

  getViewMode(): ViewMode {
    return this.viewMode;
  }

  setScope(scope: TrackerScope): void {
    this.scope = scope;
    if (scope.kind !== "all") {
      this.filters.projectId = null;
    }
    this.render();
  }

  setViewMode(mode: ViewMode): void {
    this.viewMode = mode;
    this.render();
  }

  render(): void {
    const snapshot = this.store.getSnapshot();
    this.reconcileState(snapshot);
    this.renderSidebar(snapshot);
    this.renderHeader(snapshot);
    this.renderToolbar(snapshot);
    this.renderBody(snapshot);
  }

  private reconcileState(snapshot: TrackerSnapshot): void {
    const scope = this.scope;
    if (
      scope.kind === "initiative" &&
      !snapshot.initiatives.some((item) => item.id === scope.initiativeId)
    ) {
      this.scope = { kind: "initiatives" };
    } else if (
      scope.kind === "project" &&
      !snapshot.projects.some((item) => item.id === scope.projectId)
    ) {
      this.scope = { kind: "projects" };
    }

    if (this.filters.labels.length > 0) {
      const knownLabels = new Set(collectAllLabels(snapshot.issues).map((l) => l.toLowerCase()));
      this.filters.labels = this.filters.labels.filter((label) =>
        knownLabels.has(label.toLowerCase()),
      );
    }

    if (
      this.filters.projectId !== null &&
      this.filters.projectId !== "unassigned" &&
      !snapshot.projects.some((project) => project.id === this.filters.projectId)
    ) {
      this.filters.projectId = null;
    }

    if (
      this.projectFilters.initiativeId !== null &&
      this.projectFilters.initiativeId !== "unassigned" &&
      !snapshot.initiatives.some((initiative) => initiative.id === this.projectFilters.initiativeId)
    ) {
      this.projectFilters.initiativeId = null;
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

  private hasActiveFilters(): boolean {
    return (
      this.filters.search.trim().length > 0 ||
      this.filters.statuses.length > 0 ||
      this.filters.priorities.length > 0 ||
      this.filters.labels.length > 0 ||
      this.filters.projectId !== null
    );
  }

  private hasActiveProjectFilters(): boolean {
    return (
      this.projectFilters.search.trim().length > 0 || this.projectFilters.initiativeId !== null
    );
  }

  private supportsViewToggle(): boolean {
    return this.isIssueBoardVisible() || this.scope.kind === "projects";
  }

  private bindContextMenu(el: HTMLElement, handler?: (event: MouseEvent) => void): void {
    if (!handler) return;
    el.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      event.stopPropagation();
      handler(event);
    });
  }

  private isIssueBoardVisible(): boolean {
    return (
      this.scope.kind === "all" ||
      this.scope.kind === "inbox" ||
      this.scope.kind === "initiative" ||
      this.scope.kind === "project"
    );
  }

  private renderSidebar(snapshot: TrackerSnapshot): void {
    const prevScrollTop = this.sidebarEl.scrollTop;
    this.sidebarEl.innerHTML = "";

    const brand = this.el("div", "minutiae-tracker-sidebar-brand");
    brand.appendChild(this.el("span", "minutiae-tracker-brand-title", "Tracker"));
    const quickNew = this.el("button", "minutiae-tracker-icon-btn", "+");
    quickNew.type = "button";
    quickNew.title = "New issue";
    quickNew.setAttribute("aria-label", "New issue");
    quickNew.addEventListener("click", () =>
      this.actions.onCreateIssue({
        projectId: this.scope.kind === "project" ? this.scope.projectId : null,
      }),
    );
    brand.appendChild(quickNew);
    this.sidebarEl.appendChild(brand);

    const primaryList = this.el("div", "minutiae-tracker-nav-group");
    primaryList.appendChild(
      this.createNavItem("All Issues", snapshot.issues.length, this.scope.kind === "all", () =>
        this.setScope({ kind: "all" }),
      ),
    );
    const inboxCount = getIssuesInScope(snapshot, { kind: "inbox" }).length;
    primaryList.appendChild(
      this.createNavItem("Inbox", inboxCount, this.scope.kind === "inbox", () =>
        this.setScope({ kind: "inbox" }),
      ),
    );
    this.sidebarEl.appendChild(primaryList);

    const initSection = this.el("div", "minutiae-tracker-nav-section");
    const initHeader = this.el("div", "minutiae-tracker-nav-section-header");
    const initOverviewBtn = this.el(
      "button",
      `minutiae-tracker-nav-section-title${this.scope.kind === "initiatives" ? " is-active" : ""}`,
      "Initiatives",
    );
    initOverviewBtn.type = "button";
    initOverviewBtn.addEventListener("click", () => this.setScope({ kind: "initiatives" }));
    initHeader.appendChild(initOverviewBtn);
    const addInitBtn = this.el("button", "minutiae-tracker-icon-btn", "+");
    addInitBtn.type = "button";
    addInitBtn.title = "New initiative";
    addInitBtn.addEventListener("click", () => this.actions.onCreateInitiative());
    initHeader.appendChild(addInitBtn);
    initSection.appendChild(initHeader);

    if (snapshot.initiatives.length === 0) {
      initSection.appendChild(this.el("div", "minutiae-tracker-nav-empty", "No initiatives yet"));
    } else {
      for (const initiative of snapshot.initiatives) {
        const stats = getInitiativeStats(initiative, snapshot);
        const active =
          this.scope.kind === "initiative" && this.scope.initiativeId === initiative.id;
        const item = this.createNavItem(initiative.title, stats.totalIssues, active, () =>
          this.setScope({ kind: "initiative", initiativeId: initiative.id }),
        );
        this.bindContextMenu(
          item,
          this.actions.onContextMenuInitiative
            ? (event) => this.actions.onContextMenuInitiative?.(initiative, event)
            : undefined,
        );
        initSection.appendChild(item);
      }
    }
    this.sidebarEl.appendChild(initSection);

    const projectSection = this.el("div", "minutiae-tracker-nav-section");
    const projectHeader = this.el("div", "minutiae-tracker-nav-section-header");
    const projectOverviewBtn = this.el(
      "button",
      `minutiae-tracker-nav-section-title${this.scope.kind === "projects" ? " is-active" : ""}`,
      "Projects",
    );
    projectOverviewBtn.type = "button";
    projectOverviewBtn.addEventListener("click", () => this.setScope({ kind: "projects" }));
    projectHeader.appendChild(projectOverviewBtn);
    const addProjectBtn = this.el("button", "minutiae-tracker-icon-btn", "+");
    addProjectBtn.type = "button";
    addProjectBtn.title = "New project";
    addProjectBtn.addEventListener("click", () =>
      this.actions.onCreateProject({
        initiativeId: this.scope.kind === "initiative" ? this.scope.initiativeId : null,
      }),
    );
    projectHeader.appendChild(addProjectBtn);
    projectSection.appendChild(projectHeader);

    if (snapshot.projects.length === 0) {
      projectSection.appendChild(this.el("div", "minutiae-tracker-nav-empty", "No projects yet"));
    } else {
      for (const project of snapshot.projects) {
        const stats = getProjectStats(project, snapshot);
        const active = this.scope.kind === "project" && this.scope.projectId === project.id;
        const item = this.createNavItem(project.title, stats.total, active, () =>
          this.setScope({ kind: "project", projectId: project.id }),
        );
        this.bindContextMenu(
          item,
          this.actions.onContextMenuProject
            ? (event) => this.actions.onContextMenuProject?.(project, event)
            : undefined,
        );
        projectSection.appendChild(item);
      }
    }
    this.sidebarEl.appendChild(projectSection);
    this.sidebarEl.scrollTop = prevScrollTop;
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

  private renderHeader(snapshot: TrackerSnapshot): void {
    this.headerEl.innerHTML = "";

    const left = this.el("div", "minutiae-tracker-header-left");
    const right = this.el("div", "minutiae-tracker-header-right");

    let title = "All Issues";
    let subtitle = "";
    let activeInitiative: Initiative | null = null;
    let activeProject: Project | null = null;

    if (this.scope.kind === "inbox") {
      title = "Inbox";
      subtitle = "Issues not assigned to a project";
    } else if (this.scope.kind === "initiatives") {
      title = "Initiatives";
      subtitle = `${snapshot.initiatives.length} initiatives`;
    } else if (this.scope.kind === "projects") {
      title = "Projects";
      subtitle = `${snapshot.projects.length} projects`;
    } else if (this.scope.kind === "initiative") {
      const targetId = this.scope.initiativeId;
      activeInitiative = snapshot.initiatives.find((item) => item.id === targetId) ?? null;
      if (activeInitiative) {
        const breadcrumb = this.el("div", "minutiae-tracker-breadcrumb");
        const crumbBtn = this.el("button", "minutiae-tracker-crumb-btn", "Initiatives");
        crumbBtn.type = "button";
        crumbBtn.addEventListener("click", () => this.setScope({ kind: "initiatives" }));
        breadcrumb.appendChild(crumbBtn);
        breadcrumb.appendChild(this.el("span", "minutiae-tracker-crumb-sep", "/"));
        breadcrumb.appendChild(
          this.el("span", "minutiae-tracker-crumb-current", activeInitiative.id),
        );
        left.appendChild(breadcrumb);

        title = activeInitiative.title;
        subtitle = activeInitiative.description;
      }
    } else if (this.scope.kind === "project") {
      const targetId = this.scope.projectId;
      activeProject = snapshot.projects.find((item) => item.id === targetId) ?? null;
      if (activeProject) {
        const parentInitiative = resolveInitiativeForProject(activeProject, snapshot.initiatives);
        const breadcrumb = this.el("div", "minutiae-tracker-breadcrumb");
        const projectsCrumb = this.el("button", "minutiae-tracker-crumb-btn", "Projects");
        projectsCrumb.type = "button";
        projectsCrumb.addEventListener("click", () => this.setScope({ kind: "projects" }));
        breadcrumb.appendChild(projectsCrumb);
        if (parentInitiative) {
          breadcrumb.appendChild(this.el("span", "minutiae-tracker-crumb-sep", "/"));
          const initCrumb = this.el("button", "minutiae-tracker-crumb-btn", parentInitiative.title);
          initCrumb.type = "button";
          initCrumb.addEventListener("click", () =>
            this.setScope({ kind: "initiative", initiativeId: parentInitiative.id }),
          );
          breadcrumb.appendChild(initCrumb);
        }
        breadcrumb.appendChild(this.el("span", "minutiae-tracker-crumb-sep", "/"));
        breadcrumb.appendChild(this.el("span", "minutiae-tracker-crumb-current", activeProject.id));
        left.appendChild(breadcrumb);

        title = activeProject.title;
        subtitle = activeProject.description;
      }
    }

    const titleRow = this.el("div", "minutiae-tracker-title-row");
    titleRow.appendChild(this.el("h2", "minutiae-tracker-title", title));

    if (activeInitiative) {
      const ini = activeInitiative;
      titleRow.appendChild(
        this.el(
          "span",
          `minutiae-tracker-entity-status is-${ini.status}`,
          INITIATIVE_STATUS_LABELS[ini.status],
        ),
      );
      const editBtn = this.el("button", "minutiae-tracker-ghost-btn", "Edit");
      editBtn.type = "button";
      editBtn.addEventListener("click", () => this.actions.onEditInitiative(ini));
      titleRow.appendChild(editBtn);

      const noteBtn = this.el("button", "minutiae-tracker-ghost-btn", "Note ↗");
      noteBtn.type = "button";
      noteBtn.addEventListener("click", () =>
        this.runAsync(() => this.store.openEntityNote(ini.filePath, true)),
      );
      titleRow.appendChild(noteBtn);
    }

    if (activeProject) {
      const prj = activeProject;
      titleRow.appendChild(
        this.el(
          "span",
          `minutiae-tracker-entity-status is-${prj.status}`,
          PROJECT_STATUS_META[prj.status].label,
        ),
      );
      const editBtn = this.el("button", "minutiae-tracker-ghost-btn", "Edit");
      editBtn.type = "button";
      editBtn.addEventListener("click", () => this.actions.onEditProject(prj));
      titleRow.appendChild(editBtn);

      const noteBtn = this.el("button", "minutiae-tracker-ghost-btn", "Note ↗");
      noteBtn.type = "button";
      noteBtn.addEventListener("click", () =>
        this.runAsync(() => this.store.openEntityNote(prj.filePath, true)),
      );
      titleRow.appendChild(noteBtn);
    }

    left.appendChild(titleRow);
    if (subtitle) {
      left.appendChild(this.el("div", "minutiae-tracker-subtitle", subtitle));
    }

    if (this.supportsViewToggle()) {
      const toggle = this.el("div", "minutiae-tracker-view-toggle");
      const kanbanBtn = this.el(
        "button",
        `minutiae-tracker-toggle-btn${this.viewMode === "kanban" ? " is-active" : ""}`,
        "Kanban",
      );
      kanbanBtn.type = "button";
      kanbanBtn.dataset.viewMode = "kanban";
      kanbanBtn.addEventListener("click", () => this.setViewMode("kanban"));

      const listBtn = this.el(
        "button",
        `minutiae-tracker-toggle-btn${this.viewMode === "list" ? " is-active" : ""}`,
        "List",
      );
      listBtn.type = "button";
      listBtn.dataset.viewMode = "list";
      listBtn.addEventListener("click", () => this.setViewMode("list"));

      toggle.appendChild(kanbanBtn);
      toggle.appendChild(listBtn);
      right.appendChild(toggle);
    }

    if (this.scope.kind === "initiatives") {
      const newInitBtn = this.el("button", "minutiae-tracker-primary-btn", "+ New Initiative");
      newInitBtn.type = "button";
      newInitBtn.addEventListener("click", () => this.actions.onCreateInitiative());
      right.appendChild(newInitBtn);
    } else if (this.scope.kind === "projects") {
      const newPrjBtn = this.el("button", "minutiae-tracker-primary-btn", "+ New Project");
      newPrjBtn.type = "button";
      newPrjBtn.addEventListener("click", () => this.actions.onCreateProject({}));
      right.appendChild(newPrjBtn);
    } else {
      if (this.scope.kind === "initiative") {
        const initId = this.scope.initiativeId;
        const addProjectBtn = this.el("button", "minutiae-tracker-secondary-btn", "+ Project");
        addProjectBtn.type = "button";
        addProjectBtn.addEventListener("click", () =>
          this.actions.onCreateProject({ initiativeId: initId }),
        );
        right.appendChild(addProjectBtn);
      }
      const newIssueBtn = this.el("button", "minutiae-tracker-primary-btn", "+ New Issue");
      newIssueBtn.type = "button";
      newIssueBtn.addEventListener("click", () =>
        this.actions.onCreateIssue({
          projectId: this.scope.kind === "project" ? this.scope.projectId : null,
        }),
      );
      right.appendChild(newIssueBtn);
    }

    this.headerEl.appendChild(left);
    this.headerEl.appendChild(right);
  }

  private renderToolbar(snapshot: TrackerSnapshot): void {
    this.toolbarEl.innerHTML = "";
    if (this.scope.kind === "projects") {
      this.toolbarEl.classList.remove("is-hidden");
      this.renderProjectToolbar(snapshot);
      return;
    }
    if (!this.isIssueBoardVisible()) {
      this.toolbarEl.classList.add("is-hidden");
      return;
    }
    this.toolbarEl.classList.remove("is-hidden");

    const searchInput = this.el("input", "minutiae-tracker-search");
    searchInput.type = "search";
    searchInput.placeholder = "Search issues (ID, title, label)...";
    searchInput.value = this.filters.search;
    searchInput.addEventListener("input", () => {
      this.filters.search = searchInput.value;
      this.renderBody(this.store.getSnapshot());
      clearBtn.classList.toggle("is-hidden", !this.hasActiveFilters());
    });
    this.toolbarEl.appendChild(searchInput);

    const statusSelect = this.el("select", "minutiae-tracker-filter-select");
    statusSelect.setAttribute("aria-label", "Filter by status");
    statusSelect.appendChild(this.option("", "All statuses", this.filters.statuses.length === 0));
    for (const status of ISSUE_STATUSES) {
      statusSelect.appendChild(
        this.option(
          status,
          ISSUE_STATUS_META[status].label,
          this.filters.statuses.length === 1 && this.filters.statuses[0] === status,
        ),
      );
    }
    statusSelect.addEventListener("change", () => {
      this.filters.statuses = statusSelect.value ? [statusSelect.value as IssueStatus] : [];
      this.renderBody(this.store.getSnapshot());
      clearBtn.classList.toggle("is-hidden", !this.hasActiveFilters());
    });
    this.toolbarEl.appendChild(statusSelect);

    const prioritySelect = this.el("select", "minutiae-tracker-filter-select");
    prioritySelect.setAttribute("aria-label", "Filter by priority");
    prioritySelect.appendChild(
      this.option("", "All priorities", this.filters.priorities.length === 0),
    );
    for (const priority of ISSUE_PRIORITIES) {
      prioritySelect.appendChild(
        this.option(
          priority,
          ISSUE_PRIORITY_META[priority].label,
          this.filters.priorities.length === 1 && this.filters.priorities[0] === priority,
        ),
      );
    }
    prioritySelect.addEventListener("change", () => {
      this.filters.priorities = prioritySelect.value ? [prioritySelect.value as IssuePriority] : [];
      this.renderBody(this.store.getSnapshot());
      clearBtn.classList.toggle("is-hidden", !this.hasActiveFilters());
    });
    this.toolbarEl.appendChild(prioritySelect);

    const allLabels = collectAllLabels(snapshot.issues);
    const labelSelect = this.el("select", "minutiae-tracker-filter-select");
    labelSelect.setAttribute("aria-label", "Filter by label");
    labelSelect.appendChild(this.option("", "All labels", this.filters.labels.length === 0));
    for (const label of allLabels) {
      labelSelect.appendChild(
        this.option(
          label,
          label,
          this.filters.labels.length === 1 &&
            this.filters.labels[0].toLowerCase() === label.toLowerCase(),
        ),
      );
    }
    labelSelect.addEventListener("change", () => {
      this.filters.labels = labelSelect.value ? [labelSelect.value] : [];
      this.renderBody(this.store.getSnapshot());
      clearBtn.classList.toggle("is-hidden", !this.hasActiveFilters());
    });
    this.toolbarEl.appendChild(labelSelect);

    if (this.scope.kind === "all") {
      const projectSelect = this.el("select", "minutiae-tracker-filter-select");
      projectSelect.setAttribute("aria-label", "Filter by project");
      projectSelect.appendChild(this.option("", "All projects", this.filters.projectId === null));
      projectSelect.appendChild(
        this.option("unassigned", "No project (Inbox)", this.filters.projectId === "unassigned"),
      );
      for (const project of snapshot.projects) {
        projectSelect.appendChild(
          this.option(project.id, project.title, this.filters.projectId === project.id),
        );
      }
      projectSelect.addEventListener("change", () => {
        this.filters.projectId = projectSelect.value ? projectSelect.value : null;
        this.renderBody(this.store.getSnapshot());
        clearBtn.classList.toggle("is-hidden", !this.hasActiveFilters());
      });
      this.toolbarEl.appendChild(projectSelect);
    }

    if (this.viewMode === "list") {
      const sortSelect = this.el("select", "minutiae-tracker-filter-select");
      sortSelect.setAttribute("aria-label", "Sort issues");
      sortSelect.appendChild(
        this.option("manual", "Sort: Status & manual", this.sortField === "manual"),
      );
      sortSelect.appendChild(
        this.option("priority", "Sort: Priority", this.sortField === "priority"),
      );
      sortSelect.appendChild(this.option("title", "Sort: Title", this.sortField === "title"));
      sortSelect.appendChild(
        this.option("updated", "Sort: Recently updated", this.sortField === "updated"),
      );
      sortSelect.addEventListener("change", () => {
        this.sortField = sortSelect.value as IssueSortField;
        this.renderBody(this.store.getSnapshot());
      });
      this.toolbarEl.appendChild(sortSelect);
    }

    const clearBtn = this.el(
      "button",
      `minutiae-tracker-ghost-btn${this.hasActiveFilters() ? "" : " is-hidden"}`,
      "Clear filters",
    );
    clearBtn.type = "button";
    clearBtn.addEventListener("click", () => {
      this.filters = createEmptyFilters();
      this.renderToolbar(this.store.getSnapshot());
      this.renderBody(this.store.getSnapshot());
    });
    this.toolbarEl.appendChild(clearBtn);
  }

  private renderProjectToolbar(snapshot: TrackerSnapshot): void {
    const searchInput = this.el("input", "minutiae-tracker-search");
    searchInput.type = "search";
    searchInput.placeholder = "Search projects (ID, title)...";
    searchInput.value = this.projectFilters.search;
    searchInput.addEventListener("input", () => {
      this.projectFilters.search = searchInput.value;
      this.renderBody(this.store.getSnapshot());
      clearBtn.classList.toggle("is-hidden", !this.hasActiveProjectFilters());
    });
    this.toolbarEl.appendChild(searchInput);

    const initSelect = this.el("select", "minutiae-tracker-filter-select");
    initSelect.setAttribute("aria-label", "Filter projects by initiative");
    initSelect.appendChild(
      this.option("", "All initiatives", this.projectFilters.initiativeId === null),
    );
    initSelect.appendChild(
      this.option("unassigned", "No initiative", this.projectFilters.initiativeId === "unassigned"),
    );
    for (const initiative of snapshot.initiatives) {
      initSelect.appendChild(
        this.option(
          initiative.id,
          initiative.title,
          this.projectFilters.initiativeId === initiative.id,
        ),
      );
    }
    initSelect.addEventListener("change", () => {
      this.projectFilters.initiativeId = initSelect.value ? initSelect.value : null;
      this.renderBody(this.store.getSnapshot());
      clearBtn.classList.toggle("is-hidden", !this.hasActiveProjectFilters());
    });
    this.toolbarEl.appendChild(initSelect);

    const clearBtn = this.el(
      "button",
      `minutiae-tracker-ghost-btn${this.hasActiveProjectFilters() ? "" : " is-hidden"}`,
      "Clear filters",
    );
    clearBtn.type = "button";
    clearBtn.addEventListener("click", () => {
      this.projectFilters = { search: "", initiativeId: null };
      this.renderToolbar(this.store.getSnapshot());
      this.renderBody(this.store.getSnapshot());
    });
    this.toolbarEl.appendChild(clearBtn);
  }

  private option(value: string, text: string, selected: boolean): HTMLOptionElement {
    const opt = this.el("option", undefined, text);
    opt.value = value;
    opt.selected = selected;
    return opt;
  }

  private renderBody(snapshot: TrackerSnapshot): void {
    const prevScrollLeft = this.bodyEl.scrollLeft;
    const prevScrollTop = this.bodyEl.scrollTop;
    const prevKanban = this.bodyEl.querySelector(".minutiae-tracker-kanban") as HTMLElement | null;
    const prevKanbanScrollLeft = prevKanban?.scrollLeft ?? 0;
    const prevColumnScrollTops = new Map<string, number>();
    for (const colBody of Array.from(
      this.bodyEl.querySelectorAll(".minutiae-tracker-column-body"),
    )) {
      const el = colBody as HTMLElement;
      const status = el.dataset.status;
      if (status) prevColumnScrollTops.set(status, el.scrollTop);
    }
    this.bodyEl.innerHTML = "";

    if (this.scope.kind === "initiatives") {
      this.renderInitiativesOverview(snapshot);
      return;
    }

    if (this.scope.kind === "projects") {
      this.renderProjectsView(snapshot, prevKanbanScrollLeft, prevColumnScrollTops);
      this.bodyEl.scrollLeft = prevScrollLeft;
      this.bodyEl.scrollTop = prevScrollTop;
      return;
    }

    if (this.scope.kind === "initiative") {
      const childProjects = getProjectsForInitiative(snapshot, this.scope.initiativeId);
      this.renderInitiativeProjectsStrip(snapshot, childProjects, this.scope.initiativeId);
    }

    const scopedIssues = getIssuesInScope(snapshot, this.scope);
    const filteredIssues = filterIssues(scopedIssues, snapshot.projects, this.filters);

    if (this.viewMode === "kanban") {
      this.renderKanban(snapshot, filteredIssues, prevKanbanScrollLeft, prevColumnScrollTops);
    } else {
      this.renderList(snapshot, filteredIssues);
    }

    this.bodyEl.scrollLeft = prevScrollLeft;
    this.bodyEl.scrollTop = prevScrollTop;
  }

  private renderInitiativesOverview(snapshot: TrackerSnapshot): void {
    if (snapshot.initiatives.length === 0) {
      const empty = this.el("div", "minutiae-tracker-empty-state");
      empty.appendChild(this.el("div", "minutiae-tracker-empty-title", "No initiatives yet"));
      empty.appendChild(
        this.el(
          "div",
          "minutiae-tracker-empty-desc",
          "Group related projects under an initiative to track high-level goals.",
        ),
      );
      const btn = this.el("button", "minutiae-tracker-primary-btn", "+ New Initiative");
      btn.type = "button";
      btn.addEventListener("click", () => this.actions.onCreateInitiative());
      empty.appendChild(btn);
      this.bodyEl.appendChild(empty);
      return;
    }

    const grid = this.el("div", "minutiae-tracker-overview-grid");
    for (const initiative of snapshot.initiatives) {
      const stats = getInitiativeStats(initiative, snapshot);
      const card = this.el("div", "minutiae-tracker-overview-card");
      card.dataset.initiativeId = initiative.id;

      const top = this.el("div", "minutiae-tracker-overview-card-top");
      top.appendChild(this.el("span", "minutiae-tracker-id", initiative.id));
      top.appendChild(
        this.el(
          "span",
          `minutiae-tracker-entity-status is-${initiative.status}`,
          INITIATIVE_STATUS_LABELS[initiative.status],
        ),
      );
      card.appendChild(top);

      card.appendChild(this.el("div", "minutiae-tracker-overview-card-title", initiative.title));
      if (initiative.description) {
        card.appendChild(
          this.el("div", "minutiae-tracker-overview-card-desc", initiative.description),
        );
      }

      card.appendChild(this.createProgressBar(stats.progressPercent));

      const meta = this.el("div", "minutiae-tracker-overview-card-meta");
      meta.appendChild(
        this.el(
          "span",
          undefined,
          `${stats.projectCount} projects · ${stats.doneIssues}/${stats.totalIssues} done (${stats.progressPercent}%)`,
        ),
      );
      const actions = this.el("div", "minutiae-tracker-card-actions");
      const editBtn = this.el("button", "minutiae-tracker-mini-btn", "Edit");
      editBtn.type = "button";
      editBtn.addEventListener("click", (event) => {
        event.stopPropagation();
        this.actions.onEditInitiative(initiative);
      });
      actions.appendChild(editBtn);
      meta.appendChild(actions);
      card.appendChild(meta);

      card.addEventListener("click", () =>
        this.setScope({ kind: "initiative", initiativeId: initiative.id }),
      );
      this.bindContextMenu(
        card,
        this.actions.onContextMenuInitiative
          ? (event) => this.actions.onContextMenuInitiative?.(initiative, event)
          : undefined,
      );
      grid.appendChild(card);
    }
    this.bodyEl.appendChild(grid);
  }

  private filterProjects(snapshot: TrackerSnapshot): Project[] {
    const search = this.projectFilters.search.trim().toLowerCase();
    return snapshot.projects.filter((project) => {
      const parent = resolveInitiativeForProject(project, snapshot.initiatives);
      if (this.projectFilters.initiativeId === "unassigned") {
        if (parent !== null) return false;
      } else if (
        this.projectFilters.initiativeId !== null &&
        parent?.id !== this.projectFilters.initiativeId
      ) {
        return false;
      }
      if (search) {
        const haystack = [
          project.id,
          project.title,
          project.status,
          project.description,
          parent?.title ?? "",
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(search)) return false;
      }
      return true;
    });
  }

  private renderProjectsView(
    snapshot: TrackerSnapshot,
    prevScrollLeft = 0,
    prevColumnScrollTops?: Map<string, number>,
  ): void {
    const projects = this.filterProjects(snapshot);
    if (this.viewMode === "kanban") {
      this.renderProjectsKanban(snapshot, projects, prevScrollLeft, prevColumnScrollTops);
    } else {
      this.renderProjectsList(snapshot, projects);
    }
  }

  private renderProjectsKanban(
    snapshot: TrackerSnapshot,
    projects: readonly Project[],
    prevScrollLeft = 0,
    prevColumnScrollTops?: Map<string, number>,
  ): void {
    const grouped = groupProjectsByStatus(projects);
    const board = this.el("div", "minutiae-tracker-kanban");
    const defaultInitiativeId =
      this.projectFilters.initiativeId && this.projectFilters.initiativeId !== "unassigned"
        ? this.projectFilters.initiativeId
        : null;
    const columnScrollRestores: { el: HTMLElement; top: number }[] = [];

    for (const status of PROJECT_STATUSES) {
      const columnProjects = grouped[status];
      const meta = PROJECT_STATUS_META[status];
      const column = this.el("section", `minutiae-tracker-column is-tone-${meta.tone}`);
      column.dataset.status = status;

      const header = this.el("div", "minutiae-tracker-column-header");
      const titleWrap = this.el("div", "minutiae-tracker-column-title-wrap");
      titleWrap.appendChild(this.el("span", `minutiae-tracker-status-dot is-tone-${meta.tone}`));
      titleWrap.appendChild(this.el("span", "minutiae-tracker-column-title", meta.label));
      titleWrap.appendChild(
        this.el("span", "minutiae-tracker-column-count", String(columnProjects.length)),
      );
      header.appendChild(titleWrap);

      const addBtn = this.el("button", "minutiae-tracker-icon-btn", "+");
      addBtn.type = "button";
      addBtn.title = `Add project to ${meta.label}`;
      addBtn.addEventListener("click", () =>
        this.actions.onCreateProject({ initiativeId: defaultInitiativeId, status }),
      );
      header.appendChild(addBtn);
      column.appendChild(header);

      const body = this.el("div", "minutiae-tracker-column-body");
      body.dataset.status = status;
      this.bindProjectColumnDropZone(body, status);

      for (const project of columnProjects) {
        body.appendChild(this.createProjectKanbanCard(snapshot, project));
      }

      if (columnProjects.length === 0) {
        body.appendChild(this.el("div", "minutiae-tracker-column-empty", "Drop project here"));
      }

      column.appendChild(body);
      board.appendChild(column);
      const savedColumnTop = prevColumnScrollTops?.get(status);
      if (savedColumnTop !== undefined) {
        columnScrollRestores.push({ el: body, top: savedColumnTop });
      }
    }

    this.bodyEl.appendChild(board);
    board.scrollLeft = prevScrollLeft;
    for (const entry of columnScrollRestores) {
      entry.el.scrollTop = entry.top;
    }
  }

  private createProjectKanbanCard(snapshot: TrackerSnapshot, project: Project): HTMLElement {
    const stats = getProjectStats(project, snapshot);
    const parentInitiative = resolveInitiativeForProject(project, snapshot.initiatives);
    const card = this.el("article", "minutiae-tracker-card minutiae-tracker-project-card");
    card.draggable = true;
    card.dataset.projectId = project.id;
    card.dataset.status = project.status;

    card.addEventListener("dragstart", (event) => {
      this.draggingItem = { kind: "project", id: project.id };
      card.classList.add("is-dragging");
      if (event.dataTransfer) {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", project.id);
      }
    });

    card.addEventListener("dragend", () => {
      this.draggingItem = null;
      this.dropIndicator = null;
      card.classList.remove("is-dragging");
      this.clearDropHighlights();
    });

    const top = this.el("div", "minutiae-tracker-card-top");
    top.appendChild(this.el("span", "minutiae-tracker-id", project.id));

    const topRight = this.el("div", "minutiae-tracker-card-top-right");
    const editBtn = this.el("button", "minutiae-tracker-mini-btn", "Edit");
    editBtn.type = "button";
    editBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      this.actions.onEditProject(project);
    });
    topRight.appendChild(editBtn);

    const openBtn = this.el("button", "minutiae-tracker-mini-btn", "↗");
    openBtn.type = "button";
    openBtn.title = "Open note";
    openBtn.setAttribute("aria-label", `Open note ${project.id}`);
    openBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      this.runAsync(() => this.store.openEntityNote(project.filePath, true));
    });
    topRight.appendChild(openBtn);
    top.appendChild(topRight);
    card.appendChild(top);

    card.appendChild(this.el("div", "minutiae-tracker-card-title", project.title));

    if (parentInitiative) {
      const initBtn = this.el("button", "minutiae-tracker-project-pill", parentInitiative.title);
      initBtn.type = "button";
      initBtn.addEventListener("click", (event) => {
        event.stopPropagation();
        this.setScope({ kind: "initiative", initiativeId: parentInitiative.id });
      });
      const tagWrap = this.el("div", "minutiae-tracker-card-footer");
      tagWrap.appendChild(initBtn);
      card.appendChild(tagWrap);
    }

    if (project.description) {
      card.appendChild(this.el("div", "minutiae-tracker-overview-card-desc", project.description));
    }

    card.appendChild(this.createProgressBar(stats.progressPercent));
    card.appendChild(
      this.el(
        "div",
        "minutiae-tracker-overview-card-meta",
        `${stats.done}/${stats.total} done (${stats.progressPercent}%)`,
      ),
    );

    card.addEventListener("click", (event) => {
      if (event.metaKey || event.ctrlKey) {
        this.runAsync(() => this.store.openEntityNote(project.filePath, true));
        return;
      }
      this.setScope({ kind: "project", projectId: project.id });
    });
    this.bindContextMenu(
      card,
      this.actions.onContextMenuProject
        ? (event) => this.actions.onContextMenuProject?.(project, event)
        : undefined,
    );

    return card;
  }

  private bindProjectColumnDropZone(columnBody: HTMLElement, status: ProjectStatus): void {
    columnBody.addEventListener("dragover", (event) => {
      event.preventDefault();
      if (event.dataTransfer) {
        event.dataTransfer.dropEffect = "move";
      }
      const index = this.computeDropIndex(columnBody, event.clientY, "projectId");
      this.dropIndicator = { status, index };
      this.updateDropHighlights(columnBody, index, "projectId");
    });

    columnBody.addEventListener("dragleave", (event) => {
      const related = event.relatedTarget as Node | null;
      if (related && columnBody.contains(related)) return;
      columnBody.classList.remove("is-drag-over");
      for (const card of Array.from(columnBody.querySelectorAll(".minutiae-tracker-card"))) {
        card.classList.remove("is-drop-before", "is-drop-after");
      }
    });

    columnBody.addEventListener("drop", (event) => {
      event.preventDefault();
      const draggedId =
        (this.draggingItem?.kind === "project" ? this.draggingItem.id : null) ??
        event.dataTransfer?.getData("text/plain")?.trim() ??
        "";
      const visibleIds = Array.from(columnBody.querySelectorAll(".minutiae-tracker-card"))
        .map((card) => (card as HTMLElement).dataset.projectId ?? "")
        .filter((id) => id.length > 0 && id !== draggedId);
      const targetIndex =
        this.dropIndicator && this.dropIndicator.status === status
          ? this.dropIndicator.index
          : this.computeDropIndex(columnBody, event.clientY, "projectId");
      this.draggingItem = null;
      this.dropIndicator = null;
      this.clearDropHighlights();

      if (!draggedId) return;
      const beforeProjectId = targetIndex < visibleIds.length ? visibleIds[targetIndex] : null;
      const afterProjectId =
        !beforeProjectId && visibleIds.length > 0 ? visibleIds[visibleIds.length - 1] : null;
      this.runAsync(() =>
        this.store.moveProject(draggedId, status, {
          targetIndex,
          beforeProjectId,
          afterProjectId,
        }),
      );
    });
  }

  private renderProjectsList(snapshot: TrackerSnapshot, projects: readonly Project[]): void {
    const listWrap = this.el("div", "minutiae-tracker-list");
    const defaultInitiativeId =
      this.projectFilters.initiativeId && this.projectFilters.initiativeId !== "unassigned"
        ? this.projectFilters.initiativeId
        : null;

    if (projects.length === 0) {
      const empty = this.el("div", "minutiae-tracker-empty-state");
      empty.appendChild(
        this.el(
          "div",
          "minutiae-tracker-empty-title",
          this.hasActiveProjectFilters() ? "No matching projects" : "No projects yet",
        ),
      );
      if (!this.hasActiveProjectFilters()) {
        const btn = this.el("button", "minutiae-tracker-primary-btn", "+ New Project");
        btn.type = "button";
        btn.addEventListener("click", () =>
          this.actions.onCreateProject({ initiativeId: defaultInitiativeId }),
        );
        empty.appendChild(btn);
      }
      listWrap.appendChild(empty);
      this.bodyEl.appendChild(listWrap);
      return;
    }

    const grouped = groupProjectsByStatus(projects);
    for (const status of PROJECT_STATUSES) {
      const groupProjects = grouped[status];
      if (groupProjects.length === 0) continue;
      const meta = PROJECT_STATUS_META[status];
      const section = this.el("section", "minutiae-tracker-list-group");
      section.dataset.status = status;

      const header = this.el("div", "minutiae-tracker-list-group-header");
      const left = this.el("div", "minutiae-tracker-column-title-wrap");
      left.appendChild(this.el("span", `minutiae-tracker-status-dot is-tone-${meta.tone}`));
      left.appendChild(this.el("span", "minutiae-tracker-column-title", meta.label));
      left.appendChild(
        this.el("span", "minutiae-tracker-column-count", String(groupProjects.length)),
      );
      header.appendChild(left);

      const addBtn = this.el("button", "minutiae-tracker-icon-btn", "+");
      addBtn.type = "button";
      addBtn.title = `Add project to ${meta.label}`;
      addBtn.addEventListener("click", () =>
        this.actions.onCreateProject({ initiativeId: defaultInitiativeId, status }),
      );
      header.appendChild(addBtn);
      section.appendChild(header);

      for (const project of groupProjects) {
        section.appendChild(this.createProjectListRow(snapshot, project));
      }
      listWrap.appendChild(section);
    }

    this.bodyEl.appendChild(listWrap);
  }

  private createProjectListRow(snapshot: TrackerSnapshot, project: Project): HTMLElement {
    const stats = getProjectStats(project, snapshot);
    const parentInitiative = resolveInitiativeForProject(project, snapshot.initiatives);
    const row = this.el("div", "minutiae-tracker-list-row");
    row.dataset.projectId = project.id;

    const statusSelect = this.el("select", "minutiae-tracker-inline-select");
    statusSelect.setAttribute("aria-label", `Status for ${project.id}`);
    for (const status of PROJECT_STATUSES) {
      statusSelect.appendChild(
        this.option(status, PROJECT_STATUS_META[status].label, status === project.status),
      );
    }
    statusSelect.addEventListener("click", (event) => event.stopPropagation());
    statusSelect.addEventListener("change", () => {
      this.runAsync(() =>
        this.store.updateProject(project.id, { status: statusSelect.value as ProjectStatus }),
      );
    });
    row.appendChild(statusSelect);

    row.appendChild(this.el("span", "minutiae-tracker-id", project.id));
    row.appendChild(this.el("span", "minutiae-tracker-list-title", project.title));

    const metaWrap = this.el("div", "minutiae-tracker-list-meta");
    if (parentInitiative) {
      const initBtn = this.el("button", "minutiae-tracker-project-pill", parentInitiative.title);
      initBtn.type = "button";
      initBtn.addEventListener("click", (event) => {
        event.stopPropagation();
        this.setScope({ kind: "initiative", initiativeId: parentInitiative.id });
      });
      metaWrap.appendChild(initBtn);
    }
    metaWrap.appendChild(
      this.el(
        "span",
        "minutiae-tracker-id",
        `${stats.done}/${stats.total} (${stats.progressPercent}%)`,
      ),
    );
    const editBtn = this.el("button", "minutiae-tracker-mini-btn", "Edit");
    editBtn.type = "button";
    editBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      this.actions.onEditProject(project);
    });
    metaWrap.appendChild(editBtn);

    const openBtn = this.el("button", "minutiae-tracker-mini-btn", "↗");
    openBtn.type = "button";
    openBtn.title = "Open note";
    openBtn.setAttribute("aria-label", `Open note ${project.id}`);
    openBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      this.runAsync(() => this.store.openEntityNote(project.filePath, true));
    });
    metaWrap.appendChild(openBtn);
    row.appendChild(metaWrap);

    row.addEventListener("click", () => this.setScope({ kind: "project", projectId: project.id }));
    this.bindContextMenu(
      row,
      this.actions.onContextMenuProject
        ? (event) => this.actions.onContextMenuProject?.(project, event)
        : undefined,
    );
    return row;
  }

  private renderInitiativeProjectsStrip(
    snapshot: TrackerSnapshot,
    projects: readonly Project[],
    initiativeId: string,
  ): void {
    const strip = this.el("div", "minutiae-tracker-strip");
    const stripHeader = this.el("div", "minutiae-tracker-strip-header");
    stripHeader.appendChild(
      this.el("span", "minutiae-tracker-strip-title", `Projects (${projects.length})`),
    );
    const addBtn = this.el("button", "minutiae-tracker-mini-btn", "+ Add project");
    addBtn.type = "button";
    addBtn.addEventListener("click", () => this.actions.onCreateProject({ initiativeId }));
    stripHeader.appendChild(addBtn);
    strip.appendChild(stripHeader);

    if (projects.length === 0) {
      strip.appendChild(
        this.el("div", "minutiae-tracker-strip-empty", "No projects in this initiative yet."),
      );
    } else {
      const list = this.el("div", "minutiae-tracker-strip-list");
      for (const project of projects) {
        list.appendChild(this.createProjectCard(snapshot, project, true));
      }
      strip.appendChild(list);
    }
    this.bodyEl.appendChild(strip);
  }

  private createProjectCard(
    snapshot: TrackerSnapshot,
    project: Project,
    compact = false,
  ): HTMLElement {
    const stats = getProjectStats(project, snapshot);
    const parentInitiative = resolveInitiativeForProject(project, snapshot.initiatives);
    const card = this.el("div", `minutiae-tracker-overview-card${compact ? " is-compact" : ""}`);
    card.dataset.projectId = project.id;

    const top = this.el("div", "minutiae-tracker-overview-card-top");
    top.appendChild(this.el("span", "minutiae-tracker-id", project.id));
    top.appendChild(
      this.el(
        "span",
        `minutiae-tracker-entity-status is-${project.status}`,
        PROJECT_STATUS_META[project.status].label,
      ),
    );
    card.appendChild(top);

    card.appendChild(this.el("div", "minutiae-tracker-overview-card-title", project.title));
    if (!compact && parentInitiative) {
      card.appendChild(
        this.el("div", "minutiae-tracker-parent-tag", `Initiative: ${parentInitiative.title}`),
      );
    }
    if (!compact && project.description) {
      card.appendChild(this.el("div", "minutiae-tracker-overview-card-desc", project.description));
    }

    card.appendChild(this.createProgressBar(stats.progressPercent));

    const meta = this.el("div", "minutiae-tracker-overview-card-meta");
    meta.appendChild(
      this.el("span", undefined, `${stats.done}/${stats.total} done (${stats.progressPercent}%)`),
    );
    const editBtn = this.el("button", "minutiae-tracker-mini-btn", "Edit");
    editBtn.type = "button";
    editBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      this.actions.onEditProject(project);
    });
    meta.appendChild(editBtn);
    card.appendChild(meta);

    card.addEventListener("click", () => this.setScope({ kind: "project", projectId: project.id }));
    this.bindContextMenu(
      card,
      this.actions.onContextMenuProject
        ? (event) => this.actions.onContextMenuProject?.(project, event)
        : undefined,
    );
    return card;
  }

  private createProgressBar(percent: number): HTMLElement {
    const track = this.el("div", "minutiae-tracker-progress");
    const fill = this.el("div", "minutiae-tracker-progress-fill");
    fill.style.width = `${Math.max(0, Math.min(100, percent))}%`;
    track.appendChild(fill);
    return track;
  }

  private renderKanban(
    snapshot: TrackerSnapshot,
    issues: readonly Issue[],
    prevScrollLeft = 0,
    prevColumnScrollTops?: Map<string, number>,
  ): void {
    const grouped = groupIssuesByStatus(issues);
    const board = this.el("div", "minutiae-tracker-kanban");
    const defaultProjectId = this.scope.kind === "project" ? this.scope.projectId : null;
    const columnScrollRestores: { el: HTMLElement; top: number }[] = [];

    for (const status of ISSUE_STATUSES) {
      const columnIssues = grouped[status];
      const meta = ISSUE_STATUS_META[status];
      const column = this.el("section", `minutiae-tracker-column is-tone-${meta.tone}`);
      column.dataset.status = status;

      const header = this.el("div", "minutiae-tracker-column-header");
      const titleWrap = this.el("div", "minutiae-tracker-column-title-wrap");
      titleWrap.appendChild(this.el("span", `minutiae-tracker-status-dot is-tone-${meta.tone}`));
      titleWrap.appendChild(this.el("span", "minutiae-tracker-column-title", meta.label));
      titleWrap.appendChild(
        this.el("span", "minutiae-tracker-column-count", String(columnIssues.length)),
      );
      header.appendChild(titleWrap);

      const addBtn = this.el("button", "minutiae-tracker-icon-btn", "+");
      addBtn.type = "button";
      addBtn.title = `Add issue to ${meta.label}`;
      addBtn.addEventListener("click", () =>
        this.actions.onCreateIssue({ status, projectId: defaultProjectId }),
      );
      header.appendChild(addBtn);
      column.appendChild(header);

      const body = this.el("div", "minutiae-tracker-column-body");
      body.dataset.status = status;
      this.bindColumnDropZone(body, status);

      for (const issue of columnIssues) {
        body.appendChild(this.createKanbanCard(snapshot, issue));
      }

      if (columnIssues.length === 0) {
        body.appendChild(this.el("div", "minutiae-tracker-column-empty", "Drop issue here"));
      }

      column.appendChild(body);
      board.appendChild(column);
      const savedColumnTop = prevColumnScrollTops?.get(status);
      if (savedColumnTop !== undefined) {
        columnScrollRestores.push({ el: body, top: savedColumnTop });
      }
    }

    this.bodyEl.appendChild(board);
    board.scrollLeft = prevScrollLeft;
    for (const entry of columnScrollRestores) {
      entry.el.scrollTop = entry.top;
    }
  }

  private createKanbanCard(snapshot: TrackerSnapshot, issue: Issue): HTMLElement {
    const card = this.el("article", "minutiae-tracker-card");
    card.draggable = true;
    card.dataset.issueId = issue.id;
    card.dataset.status = issue.status;

    card.addEventListener("dragstart", (event) => {
      this.draggingItem = { kind: "issue", id: issue.id };
      card.classList.add("is-dragging");
      if (event.dataTransfer) {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", issue.id);
      }
    });

    card.addEventListener("dragend", () => {
      this.draggingItem = null;
      this.dropIndicator = null;
      card.classList.remove("is-dragging");
      this.clearDropHighlights();
    });

    const top = this.el("div", "minutiae-tracker-card-top");
    top.appendChild(this.el("span", "minutiae-tracker-id", issue.id));

    const topRight = this.el("div", "minutiae-tracker-card-top-right");
    if (issue.priority !== "none") {
      topRight.appendChild(
        this.el(
          "span",
          `minutiae-tracker-priority is-${issue.priority}`,
          ISSUE_PRIORITY_META[issue.priority].shortLabel,
        ),
      );
    }
    const openBtn = this.el("button", "minutiae-tracker-mini-btn", "↗");
    openBtn.type = "button";
    openBtn.title = "Open note";
    openBtn.setAttribute("aria-label", `Open note ${issue.id}`);
    openBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      this.runAsync(() => this.store.openEntityNote(issue.filePath, true));
    });
    topRight.appendChild(openBtn);
    top.appendChild(topRight);
    card.appendChild(top);

    card.appendChild(this.el("div", "minutiae-tracker-card-title", issue.title));

    const project = resolveProjectForIssue(issue, snapshot.projects);
    if (project || issue.labels.length > 0) {
      const footer = this.el("div", "minutiae-tracker-card-footer");
      if (project && this.scope.kind !== "project") {
        const projectBtn = this.el("button", "minutiae-tracker-project-pill", project.title);
        projectBtn.type = "button";
        projectBtn.addEventListener("click", (event) => {
          event.stopPropagation();
          this.setScope({ kind: "project", projectId: project.id });
        });
        footer.appendChild(projectBtn);
      }
      for (const label of issue.labels) {
        footer.appendChild(this.createLabelPill(label));
      }
      card.appendChild(footer);
    }

    card.addEventListener("click", (event) => {
      if (event.metaKey || event.ctrlKey) {
        this.runAsync(() => this.store.openEntityNote(issue.filePath, true));
        return;
      }
      this.actions.onEditIssue(issue);
    });
    this.bindContextMenu(
      card,
      this.actions.onContextMenuIssue
        ? (event) => this.actions.onContextMenuIssue?.(issue, event)
        : undefined,
    );

    return card;
  }

  private bindColumnDropZone(columnBody: HTMLElement, status: IssueStatus): void {
    columnBody.addEventListener("dragover", (event) => {
      event.preventDefault();
      if (event.dataTransfer) {
        event.dataTransfer.dropEffect = "move";
      }
      const index = this.computeDropIndex(columnBody, event.clientY, "issueId");
      this.dropIndicator = { status, index };
      this.updateDropHighlights(columnBody, index, "issueId");
    });

    columnBody.addEventListener("dragleave", (event) => {
      const related = event.relatedTarget as Node | null;
      if (related && columnBody.contains(related)) return;
      columnBody.classList.remove("is-drag-over");
      for (const card of Array.from(columnBody.querySelectorAll(".minutiae-tracker-card"))) {
        card.classList.remove("is-drop-before", "is-drop-after");
      }
    });

    columnBody.addEventListener("drop", (event) => {
      event.preventDefault();
      const draggedId =
        (this.draggingItem?.kind === "issue" ? this.draggingItem.id : null) ??
        event.dataTransfer?.getData("text/plain")?.trim() ??
        "";
      const visibleIds = Array.from(columnBody.querySelectorAll(".minutiae-tracker-card"))
        .map((card) => (card as HTMLElement).dataset.issueId ?? "")
        .filter((id) => id.length > 0 && id !== draggedId);
      const targetIndex =
        this.dropIndicator && this.dropIndicator.status === status
          ? this.dropIndicator.index
          : this.computeDropIndex(columnBody, event.clientY, "issueId");
      this.draggingItem = null;
      this.dropIndicator = null;
      this.clearDropHighlights();

      if (!draggedId) return;
      const beforeIssueId = targetIndex < visibleIds.length ? visibleIds[targetIndex] : null;
      const afterIssueId =
        !beforeIssueId && visibleIds.length > 0 ? visibleIds[visibleIds.length - 1] : null;
      this.runAsync(() =>
        this.store.moveIssue(draggedId, status, {
          targetIndex,
          beforeIssueId,
          afterIssueId,
        }),
      );
    });
  }

  private computeDropIndex(
    columnBody: HTMLElement,
    clientY: number,
    dataKey: "issueId" | "projectId",
  ): number {
    const draggedId = this.draggingItem?.id ?? null;
    const cards = Array.from(columnBody.querySelectorAll(".minutiae-tracker-card")).filter(
      (card) => (card as HTMLElement).dataset[dataKey] !== draggedId,
    );
    if (cards.length === 0) return 0;

    for (let i = 0; i < cards.length; i += 1) {
      const rect = cards[i].getBoundingClientRect();
      const midpoint = rect.top + rect.height / 2;
      if (clientY < midpoint) return i;
    }
    return cards.length;
  }

  private clearDropHighlights(): void {
    for (const el of Array.from(
      this.bodyEl.querySelectorAll(".is-drag-over, .is-drop-before, .is-drop-after"),
    )) {
      el.classList.remove("is-drag-over", "is-drop-before", "is-drop-after");
    }
  }

  private updateDropHighlights(
    columnBody: HTMLElement,
    targetIndex: number,
    dataKey: "issueId" | "projectId",
  ): void {
    this.clearDropHighlights();
    columnBody.classList.add("is-drag-over");
    const draggedId = this.draggingItem?.id ?? null;
    const cards = Array.from(columnBody.querySelectorAll(".minutiae-tracker-card")).filter(
      (card) => (card as HTMLElement).dataset[dataKey] !== draggedId,
    );
    if (cards.length === 0) return;
    if (targetIndex < cards.length) {
      cards[targetIndex].classList.add("is-drop-before");
    } else {
      cards[cards.length - 1].classList.add("is-drop-after");
    }
  }

  private renderList(snapshot: TrackerSnapshot, issues: readonly Issue[]): void {
    const listWrap = this.el("div", "minutiae-tracker-list");
    const defaultProjectId = this.scope.kind === "project" ? this.scope.projectId : null;

    if (issues.length === 0) {
      const empty = this.el("div", "minutiae-tracker-empty-state");
      empty.appendChild(
        this.el(
          "div",
          "minutiae-tracker-empty-title",
          this.hasActiveFilters() ? "No matching issues" : "No issues yet",
        ),
      );
      if (!this.hasActiveFilters()) {
        const btn = this.el("button", "minutiae-tracker-primary-btn", "+ New Issue");
        btn.type = "button";
        btn.addEventListener("click", () =>
          this.actions.onCreateIssue({ projectId: defaultProjectId }),
        );
        empty.appendChild(btn);
      }
      listWrap.appendChild(empty);
      this.bodyEl.appendChild(listWrap);
      return;
    }

    if (this.sortField === "manual") {
      const grouped = groupIssuesByStatus(issues);
      for (const status of ISSUE_STATUSES) {
        const groupIssues = grouped[status];
        if (groupIssues.length === 0) continue;
        const meta = ISSUE_STATUS_META[status];
        const section = this.el("section", "minutiae-tracker-list-group");
        section.dataset.status = status;

        const header = this.el("div", "minutiae-tracker-list-group-header");
        const left = this.el("div", "minutiae-tracker-column-title-wrap");
        left.appendChild(this.el("span", `minutiae-tracker-status-dot is-tone-${meta.tone}`));
        left.appendChild(this.el("span", "minutiae-tracker-column-title", meta.label));
        left.appendChild(
          this.el("span", "minutiae-tracker-column-count", String(groupIssues.length)),
        );
        header.appendChild(left);

        const addBtn = this.el("button", "minutiae-tracker-icon-btn", "+");
        addBtn.type = "button";
        addBtn.title = `Add issue to ${meta.label}`;
        addBtn.addEventListener("click", () =>
          this.actions.onCreateIssue({ status, projectId: defaultProjectId }),
        );
        header.appendChild(addBtn);
        section.appendChild(header);

        for (const issue of groupIssues) {
          section.appendChild(this.createListRow(snapshot, issue));
        }
        listWrap.appendChild(section);
      }
    } else {
      const sorted = sortIssues(issues, this.sortField);
      for (const issue of sorted) {
        listWrap.appendChild(this.createListRow(snapshot, issue));
      }
    }

    this.bodyEl.appendChild(listWrap);
  }

  private createListRow(snapshot: TrackerSnapshot, issue: Issue): HTMLElement {
    const row = this.el("div", "minutiae-tracker-list-row");
    row.dataset.issueId = issue.id;

    const statusSelect = this.el("select", "minutiae-tracker-inline-select");
    statusSelect.setAttribute("aria-label", `Status for ${issue.id}`);
    for (const status of ISSUE_STATUSES) {
      statusSelect.appendChild(
        this.option(status, ISSUE_STATUS_META[status].label, status === issue.status),
      );
    }
    statusSelect.addEventListener("click", (event) => event.stopPropagation());
    statusSelect.addEventListener("change", () => {
      this.runAsync(() =>
        this.store.updateIssue(issue.id, { status: statusSelect.value as IssueStatus }),
      );
    });
    row.appendChild(statusSelect);

    row.appendChild(this.el("span", "minutiae-tracker-id", issue.id));
    row.appendChild(this.el("span", "minutiae-tracker-list-title", issue.title));

    const metaWrap = this.el("div", "minutiae-tracker-list-meta");
    for (const label of issue.labels) {
      metaWrap.appendChild(this.createLabelPill(label));
    }

    const project = resolveProjectForIssue(issue, snapshot.projects);
    if (project && this.scope.kind !== "project") {
      const projectBtn = this.el("button", "minutiae-tracker-project-pill", project.title);
      projectBtn.type = "button";
      projectBtn.addEventListener("click", (event) => {
        event.stopPropagation();
        this.setScope({ kind: "project", projectId: project.id });
      });
      metaWrap.appendChild(projectBtn);
    }

    const prioritySelect = this.el(
      "select",
      `minutiae-tracker-inline-select is-priority-${issue.priority}`,
    );
    prioritySelect.setAttribute("aria-label", `Priority for ${issue.id}`);
    for (const priority of ISSUE_PRIORITIES) {
      prioritySelect.appendChild(
        this.option(
          priority,
          ISSUE_PRIORITY_META[priority].shortLabel,
          priority === issue.priority,
        ),
      );
    }
    prioritySelect.addEventListener("click", (event) => event.stopPropagation());
    prioritySelect.addEventListener("change", () => {
      this.runAsync(() =>
        this.store.updateIssue(issue.id, { priority: prioritySelect.value as IssuePriority }),
      );
    });
    metaWrap.appendChild(prioritySelect);

    const openBtn = this.el("button", "minutiae-tracker-mini-btn", "↗");
    openBtn.type = "button";
    openBtn.title = "Open note";
    openBtn.setAttribute("aria-label", `Open note ${issue.id}`);
    openBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      this.runAsync(() => this.store.openEntityNote(issue.filePath, true));
    });
    metaWrap.appendChild(openBtn);
    row.appendChild(metaWrap);

    row.addEventListener("click", () => this.actions.onEditIssue(issue));
    this.bindContextMenu(
      row,
      this.actions.onContextMenuIssue
        ? (event) => this.actions.onContextMenuIssue?.(issue, event)
        : undefined,
    );
    return row;
  }

  private createLabelPill(label: string): HTMLElement {
    const pill = this.el("button", "minutiae-tracker-label-pill");
    pill.type = "button";
    pill.style.setProperty("--label-color", getLabelColor(label, this.getLabelColors()));
    pill.appendChild(this.el("span", "minutiae-tracker-label-dot"));
    pill.appendChild(this.el("span", undefined, label));
    pill.title = `Filter by label: ${label}`;
    pill.addEventListener("click", (event) => {
      event.stopPropagation();
      const active =
        this.filters.labels.length === 1 &&
        this.filters.labels[0].toLowerCase() === label.toLowerCase();
      this.filters.labels = active ? [] : [label];
      this.renderToolbar(this.store.getSnapshot());
      this.renderBody(this.store.getSnapshot());
    });
    return pill;
  }
}
