import {
  type KeyboardEventLike,
  type TabShortcut,
  isEditableTarget,
  resolveTabShortcut,
} from "@minutiae/shared/keyboard";
import { bindMiddleClick } from "@minutiae/shared/middleClick";
import { type TabHistoryDirection, type TabsState, forgetClosedTabs } from "@minutiae/shared/tabs";

import { type BoardViewSource, createMemoryBoardViewSource } from "./boardView";
import {
  type Choice,
  type ChoiceGlyph,
  ISSUE_PRIORITY_CHOICES,
  ISSUE_PRIORITY_SHORT_CHOICES,
  ISSUE_SORT_CHOICES,
  ISSUE_STATUS_CHOICES,
  LABEL_GLYPH,
  PROJECT_STATUS_CHOICES,
  hierarchyGlyph,
  priorityGlyph,
  statusGlyph,
} from "./choices";
import {
  type Team,
  type FilterClause,
  type FilterOperator,
  INITIATIVE_STATUS_META,
  ISSUE_PRIORITY_META,
  ISSUE_STATUSES,
  ISSUE_STATUS_META,
  ISSUE_SUB_GROUPS,
  ISSUE_SUB_GROUP_LABELS,
  NEXT_INITIATIVE_STATUS,
  NEXT_ISSUE_STATUS,
  NEXT_PROJECT_STATUS,
  type Initiative,
  type Issue,
  type IssueFilterState,
  type IssuePriority,
  type IssueSortField,
  type IssueStatus,
  PROJECT_STATUSES,
  PROJECT_STATUS_META,
  type Project,
  type ProjectFilterState,
  type ProjectStatus,
  type BoardView,
  type StatusEntity,
  type TrackerSnapshot,
  type ViewMode,
  getLabelColor,
} from "./model";
import {
  KANBAN_ISSUE_COLUMNS,
  type TeamInitiativeGroup,
  type HierarchyLane,
  type IssueLane,
  type KanbanIssueColumn,
  type ProjectIssueGroup,
  type ProjectLane,
  type TrackerScope,
  cloneIssueFilters,
  cloneProjectFilters,
  collectAllLabels,
  createEmptyIssueFilters,
  createEmptyProjectFilters,
  filterIssues,
  filterProjects,
  getInitiativeStats,
  getIssuesInScope,
  getOpenIssuesForProject,
  getProjectStats,
  getProjectsForInitiative,
  getVisibleIssueStatuses,
  getVisibleProjectStatuses,
  groupIssuesIntoLanes,
  laneTitle,
  groupInitiativesByTeam,
  groupIssuesByProject,
  groupIssuesByStatus,
  groupProjectsByStatus,
  groupProjectsIntoTeamLanes,
  hasActiveIssueFilters,
  hasActiveProjectFilters,
  pruneIssueFilters,
  pruneProjectFilters,
  resolveInitiativeColor,
  resolveInitiativeForProject,
  resolveProjectColor,
  resolveProjectForIssue,
  groupIssuesByCompletionDay,
  type IssueCardDate,
  resolveIssueCardDate,
  selectRecentDoneIssues,
  sortIssues,
  sortIssuesByCompletion,
} from "./query";
import {
  type NavigationDirection,
  type SelectedTrackerItem,
  type SelectionLayout,
  isInteractiveControlTarget,
  isItemInLayout,
  isSameSelectedItem,
  leaveKeyToOpenPicker,
  moveSelection,
  resolveWorkspaceShortcut,
} from "./shortcuts";
import type { TrackerStore } from "./store";
import { toPlainSummary } from "./summary";
import { trackerScopeKey } from "./tabs";

function isModClick(event: MouseEvent): boolean {
  return event.metaKey || event.ctrlKey;
}

function applyEntityColor(el: HTMLElement, hex: string | null): void {
  if (!hex) return;
  el.classList.add("has-entity-color");
  el.style.setProperty("--mt-entity-color", hex);
}

export interface TrackerWorkspaceActions {
  onCreateTeam?(): void;
  onEditTeam?(team: Team): void;
  onContextMenuTeam?(team: Team, event: MouseEvent): void;
  onCreateInitiative(defaults?: { teamId?: string | null }): void;
  onEditInitiative(initiative: Initiative): void;
  onCreateProject(defaults: { initiativeId?: string | null; status?: ProjectStatus }): void;
  onEditProject(project: Project): void;
  onCreateIssue(defaults: { status?: IssueStatus; projectId?: string | null }): void;
  onEditIssue(issue: Issue): void;
  onDeleteIssue?(issue: Issue): void;
  onCreateView?(): void;
  onSaveAsView?(draft: Partial<Omit<BoardView, "id">>): void;
  onEditView?(view: BoardView): void;
  onShowShortcuts?(): void;
  onQuickStatusMenu?(entity: StatusEntity, anchorEl: HTMLElement): void;
  onQuickPriorityMenu?(issue: Issue, anchorEl: HTMLElement): void;
  onContextMenuInitiative?(initiative: Initiative, event: MouseEvent): void;
  onContextMenuProject?(project: Project, event: MouseEvent): void;
  onContextMenuIssue?(issue: Issue, event: MouseEvent): void;
  onShowIssueArchive?(request: IssueArchiveRequest): void;
}

export type ArchivedIssueStatus = Extract<IssueStatus, "done" | "canceled">;

export interface IssueArchiveRequest {
  status: ArchivedIssueStatus;
  /** Re-reads the store, so an open list follows later edits. */
  getIssues: () => Issue[];
}

/** Renders into `target` and returns a disposer for whatever the renderer keeps alive. */
export type MarkdownRenderFn = (
  target: HTMLElement,
  markdown: string,
  sourcePath: string,
) => () => void;

export interface TrackerWorkspaceOptions {
  container: HTMLElement;
  store: TrackerStore;
  actions: TrackerWorkspaceActions;
  getLabelColors: () => Record<string, string>;
  renderIcon?: (el: HTMLElement, icon: string) => void;
  getScope?: () => TrackerScope;
  /** Each tab keeps its own scroll position; without it there is only one. */
  getTabs?: () => TabsState<TrackerScope>;
  onScopeChange?: (scope: TrackerScope) => void;
  subscribeScope?: (listener: () => void) => () => void;
  /** Cmd/Ctrl-click on a drilldown target calls this instead of replacing the scope. */
  onOpenScopeInNewTab?: (scope: TrackerScope) => void;
  onCycleTab?: (offset: number) => void;
  /** Mod+1 to Mod+9 call this with the number. */
  onActivateTabNumber?: (number: number) => void;
  /** Mod+W calls this; returning false passes the key on so Obsidian closes the view. */
  onCloseActiveTab?: () => boolean;
  /** Returns whether the tab moved; Esc passes the key on when it did not. */
  onTabHistory?: (direction: TabHistoryDirection) => boolean;
  /** Picks Cmd (macOS) or Ctrl as the Mod key of tab shortcuts. */
  isMacOS?: boolean;
  /** Defaults to an in-memory source that forgets view changes on destroy. */
  viewSource?: BoardViewSource;
  /** Summaries fall back to plain text without it. */
  renderMarkdown?: MarkdownRenderFn;
  onError?: (error: unknown) => void;
  bindDocumentKeydown?: boolean;
  doc?: Document;
}

interface BodyScroll {
  scopeKey: string;
  left: number;
  top: number;
  kanban: { left: number; top: number };
  columns: Map<string, number>;
}

interface DropIndicator {
  status: string;
  index: number;
}

interface DraggingItem {
  kind: "issue" | "project";
  id: string;
  /** Set while Kanban groups issues by project; drops stay among cards of the same project and priority. */
  groupKey?: string;
  /** Set while Kanban shows sub-group lanes; a lane follows from the hierarchy, so drops stay in it. */
  laneKey?: string;
}

type IssueFilterField = "status" | "priority" | "labels" | "project" | "initiative" | "team";

const ISSUE_CLAUSE_FIELDS = [
  "status",
  "priority",
  "labels",
  "project",
  "initiative",
  "team",
] as const satisfies readonly IssueFilterField[];

/** Hierarchy clauses a scope already pins down are neither offered nor applied there. */
function issueFilterFieldsForScope(scope: TrackerScope): IssueFilterField[] {
  if (scope.kind === "project") return ["status", "priority", "labels"];
  return [...ISSUE_CLAUSE_FIELDS];
}

function setIssueClause(
  filters: IssueFilterState,
  field: IssueFilterField,
  clause: FilterClause<string> | null,
): void {
  (filters as unknown as Record<IssueFilterField, FilterClause<string> | null>)[field] = clause;
}
type ProjectFilterField = "status" | "initiative" | "team";

type OpenPopover =
  | { kind: "display" }
  | { kind: "filter"; activeField: string | null; pendingOp?: FilterOperator }
  | null;

interface FilterField {
  key: string;
  label: string;
  glyph: ChoiceGlyph;
  options: readonly Choice[];
}

function projectGroupKey(status: IssueStatus, projectId: string): string {
  return `${status}:${projectId}`;
}

function dropBandKey(projectId: string | null, priority: IssuePriority): string {
  return `${projectId ?? ""}:${priority}`;
}

/** `12/10`, with the year only when it is not the current one. */
function formatMonthDay(epochMs: number, now = new Date()): string {
  const day = new Date(epochMs);
  const monthDay = `${day.getMonth() + 1}/${day.getDate()}`;
  return day.getFullYear() === now.getFullYear() ? monthDay : `${day.getFullYear()}/${monthDay}`;
}

/** Cap a lane's Done cell height once it reaches this many items so it scrolls instead of stretching the row. */
const KANBAN_DONE_LANE_SCROLL_THRESHOLD = 6;

const SELECTABLE_DATA_KEY = {
  issue: "issueId",
  project: "projectId",
  initiative: "initiativeId",
} as const satisfies Record<SelectedTrackerItem["kind"], string>;

/** Paused and done cards sit outside project groups and are never positioned by a drop. */
const LOOSE_DROP_BAND = "loose";

/** Where a Kanban card names its project: a footer chip or a faint line above the title. */
type CardProjectPlacement = "none" | "footer" | "meta";

type KanbanStatus = KanbanIssueColumn | "done";

/** Open issues to list under each project, by project id. */
type NestedIssues = ReadonlyMap<string, readonly Issue[]>;

function projectSelectionItems(
  projects: readonly Project[],
  nestedIssues: NestedIssues,
): SelectedTrackerItem[] {
  return projects.flatMap((project): SelectedTrackerItem[] => [
    { kind: "project", id: project.id },
    ...(nestedIssues.get(project.id) ?? []).map((issue) => ({
      kind: "issue" as const,
      id: issue.id,
    })),
  ]);
}

interface KanbanCell {
  status: KanbanStatus;
  body: HTMLElement;
  /** Keyboard-reachable issues in render order; collapsed groups drop out. */
  selectable: Issue[];
}

function kanbanColumnClass(status: KanbanStatus): string {
  return status === "done"
    ? "minutiae-tracker-column minutiae-tracker-done-column"
    : `minutiae-tracker-column is-tone-${ISSUE_STATUS_META[status].tone}`;
}

function projectColumnClass(status: ProjectStatus): string {
  return `minutiae-tracker-column is-tone-${PROJECT_STATUS_META[status].tone}`;
}

function laneScope(lane: HierarchyLane): TrackerScope | null {
  if (lane.kind === "initiative" && lane.entity) {
    return { kind: "initiative", initiativeId: lane.entity.id };
  }
  if (lane.kind === "project" && lane.entity) return { kind: "project", projectId: lane.entity.id };
  return null;
}

export class TrackerWorkspace {
  private readonly doc: Document;
  private readonly container: HTMLElement;
  private readonly store: TrackerStore;
  private readonly actions: TrackerWorkspaceActions;
  private readonly getLabelColors: () => Record<string, string>;
  private readonly renderIcon?: (el: HTMLElement, icon: string) => void;
  private readonly externalGetScope?: () => TrackerScope;
  private readonly getTabs?: () => TabsState<TrackerScope>;
  private readonly externalOnScopeChange?: (scope: TrackerScope) => void;
  private readonly externalSubscribeScope?: (listener: () => void) => () => void;
  private readonly openScopeInNewTab?: (scope: TrackerScope) => void;
  private readonly cycleTab?: (offset: number) => void;
  private readonly activateTabNumber?: (number: number) => void;
  private readonly closeActiveTab?: () => boolean;
  private readonly stepTabHistory?: (direction: TabHistoryDirection) => boolean;
  private readonly isMacOS: boolean;
  private readonly viewSource: BoardViewSource;
  private readonly renderMarkdown?: MarkdownRenderFn;
  private readonly onError: (error: unknown) => void;
  private readonly bindDocumentKeydown: boolean;

  private internalScope: TrackerScope = { kind: "all" };
  private lastRenderedScopeKey = "all";
  private lastRenderedTabId = "";
  private readonly scrollByTab = new Map<string, BodyScroll>();
  private readonly collapsedProjectGroups = new Set<string>();
  private readonly collapsedLanes = new Set<string>();
  private mobileIssueStatus: KanbanStatus | null = null;
  private mobileProjectStatus: ProjectStatus | null = null;
  private openPopover: OpenPopover = null;
  private selectedItem: SelectedTrackerItem | null = null;
  private selectionLayout: SelectionLayout = { kind: "list", items: [] };
  private searchInputEl: HTMLInputElement | null = null;

  private draggingItem: DraggingItem | null = null;
  private dropIndicator: DropIndicator | null = null;
  private unsubscribe: (() => void) | null = null;
  private unsubscribeScope: (() => void) | null = null;
  private outsideClickHandler: ((event: MouseEvent) => void) | null = null;
  private keydownHandler: ((event: KeyboardEvent) => void) | null = null;

  private rootEl!: HTMLElement;
  private headerEl!: HTMLElement;
  private summaryEl!: HTMLElement;
  private renderedSummaryKey: string | null = null;
  private disposeSummary: (() => void) | null = null;
  private toolbarEl!: HTMLElement;
  private bodyEl!: HTMLElement;

  constructor(options: TrackerWorkspaceOptions) {
    this.doc = options.doc ?? options.container.ownerDocument;
    this.container = options.container;
    this.store = options.store;
    this.actions = options.actions;
    this.getLabelColors = options.getLabelColors;
    this.renderIcon = options.renderIcon;
    this.externalGetScope = options.getScope;
    this.getTabs = options.getTabs;
    this.externalOnScopeChange = options.onScopeChange;
    this.externalSubscribeScope = options.subscribeScope;
    this.openScopeInNewTab = options.onOpenScopeInNewTab;
    this.cycleTab = options.onCycleTab;
    this.activateTabNumber = options.onActivateTabNumber;
    this.closeActiveTab = options.onCloseActiveTab;
    this.stepTabHistory = options.onTabHistory;
    this.isMacOS = options.isMacOS ?? false;
    this.viewSource = options.viewSource ?? createMemoryBoardViewSource();
    this.renderMarkdown = options.renderMarkdown;
    this.onError = options.onError ?? (() => {});
    this.bindDocumentKeydown = options.bindDocumentKeydown ?? true;
  }

  private get scope(): TrackerScope {
    return this.externalGetScope ? this.externalGetScope() : this.internalScope;
  }

  private writeScope(scope: TrackerScope): void {
    this.internalScope = scope;
    if (this.externalOnScopeChange) {
      this.externalOnScopeChange(scope);
    }
  }

  private getActiveSavedView(): BoardView | null {
    const scope = this.scope;
    if (scope.kind !== "view") return null;
    return this.viewSource.getSavedViews().find((view) => view.id === scope.viewId) ?? null;
  }

  /** Every board reads and writes one viewer: the open saved view or a built-in default. */
  private getActiveView(): BoardView {
    const saved = this.getActiveSavedView();
    if (saved) return saved;
    const defaults = this.viewSource.getDefaultViews();
    return this.scope.kind === "projects" || this.scope.kind === "initiative"
      ? defaults.projects
      : defaults.issues;
  }

  /** "overview" covers the initiative and team cards, which have no filters or layouts. */
  private getActiveBoardKind(): "issues" | "projects" | "overview" {
    const { kind } = this.scope;
    if (kind === "initiatives" || kind === "teams" || kind === "team") return "overview";
    return this.getActiveView().target;
  }

  private getEffectiveViewMode(): ViewMode {
    return this.getActiveView().viewMode;
  }

  private getEffectiveSortField(): IssueSortField {
    return this.getActiveView().sortField;
  }

  private getEffectiveHiddenStatuses(): string[] {
    return [...this.getActiveView().hiddenStatuses];
  }

  private setEffectiveHiddenStatuses(statuses: string[]): void {
    this.updateActiveView({ hiddenStatuses: statuses });
  }

  private getGroupIssuesByProject(): boolean {
    return this.getActiveView().groupByProject;
  }

  private setGroupIssuesByProject(enabled: boolean): void {
    this.updateActiveView({ groupByProject: enabled });
  }

  private canGroupIssuesByProject(): boolean {
    return (
      this.getActiveBoardKind() === "issues" &&
      this.getEffectiveViewMode() === "kanban" &&
      this.scope.kind !== "project" &&
      this.getActiveView().subGroup !== "project"
    );
  }

  private toggleStatusVisibility(boardKind: "issues" | "projects", status: string): void {
    const current = new Set(this.getEffectiveHiddenStatuses());
    if (current.has(status)) current.delete(status);
    else current.add(status);
    const ordered = (boardKind === "projects" ? PROJECT_STATUSES : ISSUE_STATUSES).filter((s) =>
      current.has(s),
    );
    this.setEffectiveHiddenStatuses(ordered);
  }

  /**
   * Saved views apply their filters as stored. The shared default viewer prunes deleted
   * entities and applies only the clauses its scope offers; the others stay stored for later.
   */
  private getEffectiveIssueFilters(): IssueFilterState {
    const view = this.getActiveView();
    const stored = cloneIssueFilters(view.issueFilters);
    if (this.getActiveSavedView()) return stored;
    const filters = pruneIssueFilters(stored, this.store.getSnapshot());
    const applicable = new Set(issueFilterFieldsForScope(this.scope));
    for (const field of ISSUE_CLAUSE_FIELDS) {
      if (!applicable.has(field)) filters[field] = null;
    }
    return filters;
  }

  private updateEffectiveIssueFilters(next: IssueFilterState, rerenderToolbar = true): void {
    const merged = cloneIssueFilters(next);
    if (!this.getActiveSavedView()) {
      const stored = cloneIssueFilters(this.getActiveView().issueFilters);
      const applicable = new Set(issueFilterFieldsForScope(this.scope));
      for (const field of ISSUE_CLAUSE_FIELDS) {
        if (!applicable.has(field)) setIssueClause(merged, field, stored[field]);
      }
    }
    this.updateActiveView({ issueFilters: merged }, rerenderToolbar ? "all" : "keep-toolbar");
  }

  private getEffectiveProjectFilters(): ProjectFilterState {
    const stored = cloneProjectFilters(this.getActiveView().projectFilters);
    if (this.getActiveSavedView()) return stored;
    const filters = pruneProjectFilters(stored, this.store.getSnapshot());
    return this.scope.kind === "initiative"
      ? { ...filters, initiative: null, team: null }
      : filters;
  }

  private updateEffectiveProjectFilters(next: ProjectFilterState, rerenderToolbar = true): void {
    const merged = cloneProjectFilters(next);
    if (this.scope.kind === "initiative") {
      const stored = cloneProjectFilters(this.getActiveView().projectFilters);
      merged.initiative = stored.initiative;
      merged.team = stored.team;
    }
    this.updateActiveView({ projectFilters: merged }, rerenderToolbar ? "all" : "keep-toolbar");
  }

  private updateActiveView(
    patch: Partial<Omit<BoardView, "id" | "name" | "target">>,
    rerender: "all" | "keep-toolbar" = "all",
  ): void {
    this.viewSource.saveView({ ...this.getActiveView(), ...patch });
    if (rerender === "all") {
      this.render();
      return;
    }
    const snapshot = this.store.getSnapshot();
    this.renderHeader(snapshot);
    this.renderBody(snapshot);
  }

  private runAsync(task: () => Promise<unknown>): void {
    void task().catch((error) => this.onError(error));
  }

  mount(): void {
    this.container.innerHTML = "";
    this.rootEl = this.el("div", "minutiae-tracker-root");
    this.rootEl.tabIndex = -1;
    const mainEl = this.el("div", "minutiae-tracker-main");
    this.headerEl = this.el("header", "minutiae-tracker-header");
    this.summaryEl = this.el("div", "minutiae-tracker-summary is-hidden");
    this.renderedSummaryKey = null;
    this.toolbarEl = this.el("div", "minutiae-tracker-toolbar");
    this.bodyEl = this.el("div", "minutiae-tracker-body");

    mainEl.appendChild(this.headerEl);
    mainEl.appendChild(this.summaryEl);
    mainEl.appendChild(this.toolbarEl);
    mainEl.appendChild(this.bodyEl);
    this.rootEl.appendChild(mainEl);
    this.container.appendChild(this.rootEl);

    this.outsideClickHandler = (event: MouseEvent) => {
      if (!this.openPopover) return;
      const target = event.target as Node | null;
      const openWrap = this.rootEl.querySelector(".minutiae-tracker-popover-anchor.is-open");
      if (target && openWrap && openWrap.contains(target)) return;
      this.closePopover();
    };
    this.keydownHandler = this.bindDocumentKeydown
      ? (event: KeyboardEvent) => {
          this.handleKeydown(event);
        }
      : null;
    if (typeof this.doc.addEventListener === "function") {
      this.doc.addEventListener("click", this.outsideClickHandler);
      if (this.keydownHandler) this.doc.addEventListener("keydown", this.keydownHandler);
    }

    this.unsubscribe = this.store.subscribe(() => this.render());
    this.unsubscribeScope = this.externalSubscribeScope
      ? this.externalSubscribeScope(() => {
          this.openPopover = null;
          this.render();
        })
      : null;
    this.render();
  }

  focus(): void {
    this.rootEl?.focus?.();
  }

  destroy(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.unsubscribeScope?.();
    this.unsubscribeScope = null;
    if (typeof this.doc.removeEventListener === "function") {
      if (this.outsideClickHandler) this.doc.removeEventListener("click", this.outsideClickHandler);
      if (this.keydownHandler) this.doc.removeEventListener("keydown", this.keydownHandler);
    }
    this.outsideClickHandler = null;
    this.keydownHandler = null;
    this.openPopover = null;
    this.selectedItem = null;
    this.selectionLayout = { kind: "list", items: [] };
    this.searchInputEl = null;
    this.disposeSummary?.();
    this.disposeSummary = null;
    this.container.innerHTML = "";
  }

  getSelectedItem(): SelectedTrackerItem | null {
    return this.selectedItem;
  }

  handleKeydown(
    event: KeyboardEventLike & { preventDefault?: () => void; stopPropagation?: () => void },
  ): boolean {
    if (leaveKeyToOpenPicker(event)) return false;

    // Tab shortcuts run before the editable guard so they work from search fields, like a browser.
    const tabAction = resolveTabShortcut(event, this.isMacOS);
    if (tabAction && this.executeTabShortcut(tabAction)) {
      event.preventDefault?.();
      return true;
    }

    if (isEditableTarget(event.target)) {
      if (event.key === "Escape" && !event.isComposing) {
        const node = event.target as Node | null;
        if (node && this.rootEl.contains(node)) {
          const focusable = event.target as { blur?: () => void };
          focusable.blur?.();
          event.preventDefault?.();
          return true;
        }
      }
      return false;
    }

    const action = resolveWorkspaceShortcut(event);
    if (!action) return false;

    const handled = this.executeShortcutAction(action, event.target);
    if (handled) {
      if (
        this.openPopover &&
        action !== "toggle-filter" &&
        action !== "toggle-display" &&
        action !== "escape"
      ) {
        this.closePopover();
      }
      event.preventDefault?.();
    }
    return handled;
  }

  private executeTabShortcut(action: TabShortcut): boolean {
    if (typeof action === "number") {
      if (!this.activateTabNumber) return false;
      this.activateTabNumber(action);
      return true;
    }
    if (action === "close-tab") {
      return this.closeActiveTab?.() ?? false;
    }
    if (action === "tab-next" || action === "tab-prev") {
      if (!this.cycleTab) return false;
      this.cycleTab(action === "tab-next" ? 1 : -1);
      return true;
    }
    if (!this.stepTabHistory) return false;
    this.stepTabHistory(action === "tab-back" ? "back" : "forward");
    return true;
  }

  private executeShortcutAction(
    action: ReturnType<typeof resolveWorkspaceShortcut>,
    target: unknown,
  ): boolean {
    if (!action) return false;
    const boardKind = this.getActiveBoardKind();

    switch (action) {
      case "escape": {
        if (this.openPopover) {
          this.closePopover();
          return true;
        }
        if (this.selectedItem) {
          this.setSelectedItem(null, false);
          return true;
        }
        return this.stepTabHistory?.("back") ?? false;
      }
      case "create-issue": {
        this.actions.onCreateIssue({
          projectId: this.scope.kind === "project" ? this.scope.projectId : null,
        });
        return true;
      }
      case "create-project": {
        this.actions.onCreateProject({
          initiativeId: this.scope.kind === "initiative" ? this.scope.initiativeId : null,
        });
        return true;
      }
      case "create-initiative": {
        this.actions.onCreateInitiative(this.scopedInitiativeDefaults());
        return true;
      }
      case "create-view": {
        if (!this.actions.onCreateView) return false;
        this.actions.onCreateView();
        return true;
      }
      case "toggle-view-mode": {
        if (boardKind === "overview") return false;
        this.setViewMode(this.getEffectiveViewMode() === "kanban" ? "list" : "kanban");
        return true;
      }
      case "focus-search": {
        if (boardKind === "overview" || !this.searchInputEl) return false;
        if (this.openPopover) this.closePopover();
        this.searchInputEl.focus?.();
        this.searchInputEl.select?.();
        return true;
      }
      case "toggle-filter": {
        if (boardKind === "overview") return false;
        this.openPopover =
          this.openPopover?.kind === "filter" ? null : { kind: "filter", activeField: null };
        const snap = this.store.getSnapshot();
        this.renderHeader(snap);
        this.renderToolbar(snap);
        return true;
      }
      case "toggle-display": {
        if (boardKind === "overview") return false;
        this.openPopover = this.openPopover?.kind === "display" ? null : { kind: "display" };
        const snap = this.store.getSnapshot();
        this.renderHeader(snap);
        this.renderToolbar(snap);
        return true;
      }
      case "clear-filters": {
        if (boardKind === "overview") return false;
        if (boardKind === "projects") {
          this.updateEffectiveProjectFilters(createEmptyProjectFilters(), true);
        } else {
          this.updateEffectiveIssueFilters(createEmptyIssueFilters(), true);
        }
        return true;
      }
      case "scope-all":
        this.setScope({ kind: "all" });
        return true;
      case "scope-projects":
        this.setScope({ kind: "projects" });
        return true;
      case "scope-initiatives":
        this.setScope({ kind: "initiatives" });
        return true;
      case "next-tab":
      case "prev-tab":
        if (!this.cycleTab) return false;
        this.cycleTab(action === "next-tab" ? 1 : -1);
        return true;
      case "select-next":
        return this.navigateSelection("down");
      case "select-prev":
        return this.navigateSelection("up");
      case "select-left":
        return this.navigateSelection("left");
      case "select-right":
        return this.navigateSelection("right");
      case "open-selected": {
        if (!this.selectedItem || isInteractiveControlTarget(target)) return false;
        const entity = this.resolveSelectedEntity();
        if (!entity) return false;
        if (entity.type === "issue") {
          this.actions.onEditIssue(entity);
        } else if (entity.type === "project") {
          this.setScope({ kind: "project", projectId: entity.id });
        } else {
          this.setScope({ kind: "initiative", initiativeId: entity.id });
        }
        return true;
      }
      case "edit-selected": {
        const entity = this.resolveSelectedEntity();
        if (!entity) return false;
        if (entity.type === "issue") this.actions.onEditIssue(entity);
        else if (entity.type === "project") this.actions.onEditProject(entity);
        else this.actions.onEditInitiative(entity);
        return true;
      }
      case "open-selected-note": {
        const entity = this.resolveSelectedEntity();
        if (!entity) return false;
        this.runAsync(() => this.store.openEntityNote(entity.filePath, true));
        return true;
      }
      case "change-selected-status": {
        if (!this.actions.onQuickStatusMenu) return false;
        const entity = this.resolveSelectedEntity();
        const anchor = this.findSelectedElement(this.selectedItem);
        if (!entity || !anchor) return false;
        if (typeof anchor.scrollIntoView === "function") {
          anchor.scrollIntoView({ block: "nearest", inline: "nearest" });
        }
        this.actions.onQuickStatusMenu(entity, anchor);
        return true;
      }
      case "change-selected-priority": {
        if (!this.actions.onQuickPriorityMenu) return false;
        const entity = this.resolveSelectedEntity();
        const anchor = this.findSelectedElement(this.selectedItem);
        if (!entity || entity.type !== "issue" || !anchor) return false;
        if (typeof anchor.scrollIntoView === "function") {
          anchor.scrollIntoView({ block: "nearest", inline: "nearest" });
        }
        this.actions.onQuickPriorityMenu(entity, anchor);
        return true;
      }
      case "delete-selected-issue": {
        const entity = this.resolveSelectedEntity();
        if (!entity || entity.type !== "issue") return false;
        if (this.actions.onDeleteIssue) {
          this.actions.onDeleteIssue(entity);
        } else {
          this.runAsync(() => this.store.deleteEntity("issue", entity.id));
        }
        return true;
      }
      case "show-help": {
        if (!this.actions.onShowShortcuts) return false;
        this.actions.onShowShortcuts();
        return true;
      }
    }
  }

  private navigateSelection(direction: NavigationDirection): boolean {
    const next = moveSelection(this.selectionLayout, this.selectedItem, direction);
    if (!next) return false;
    this.blurFocusedControl();
    this.setSelectedItem(next, true);
    return true;
  }

  private blurFocusedControl(): void {
    const ownerDoc = (this.rootEl?.ownerDocument ?? this.doc) as { activeElement?: unknown };
    const active = ownerDoc.activeElement;
    if (!active || isEditableTarget(active) || !isInteractiveControlTarget(active)) return;
    (active as { blur?: () => void }).blur?.();
  }

  private resolveSelectedEntity(): StatusEntity | null {
    if (!this.selectedItem) return null;
    const snapshot = this.store.getSnapshot();
    if (this.selectedItem.kind === "issue") {
      return snapshot.issues.find((item) => item.id === this.selectedItem!.id) ?? null;
    }
    if (this.selectedItem.kind === "project") {
      return snapshot.projects.find((item) => item.id === this.selectedItem!.id) ?? null;
    }
    return snapshot.initiatives.find((item) => item.id === this.selectedItem!.id) ?? null;
  }

  private findSelectedElement(item: SelectedTrackerItem | null): HTMLElement | null {
    if (!item) return null;
    const selector =
      item.kind === "issue"
        ? ".minutiae-tracker-card, .minutiae-tracker-list-row, .minutiae-tracker-project-issue"
        : item.kind === "project"
          ? ".minutiae-tracker-project-card, .minutiae-tracker-list-row"
          : ".minutiae-tracker-overview-card";
    const dataKey = SELECTABLE_DATA_KEY[item.kind];
    for (const node of Array.from(this.bodyEl.querySelectorAll(selector))) {
      const el = node as HTMLElement;
      if (el.dataset[dataKey] === item.id) return el;
    }
    return null;
  }

  private setSelectedItem(item: SelectedTrackerItem | null, scrollIntoView: boolean): void {
    this.selectedItem = item;
    this.syncSelectionDom(scrollIntoView);
  }

  /** A re-rendered selected element starts selected, so its colour transition does not replay. */
  private bindSelectable(el: HTMLElement, item: SelectedTrackerItem): void {
    el.dataset[SELECTABLE_DATA_KEY[item.kind]] = item.id;
    if (isSameSelectedItem(this.selectedItem, item)) {
      el.classList.add("is-keyboard-selected");
      el.setAttribute("aria-selected", "true");
    }
  }

  private syncSelectionDom(scrollIntoView: boolean): void {
    for (const prev of Array.from(this.bodyEl.querySelectorAll(".is-keyboard-selected"))) {
      prev.classList.remove("is-keyboard-selected");
      prev.setAttribute("aria-selected", "false");
    }
    const target = this.findSelectedElement(this.selectedItem);
    if (!target) return;
    target.classList.add("is-keyboard-selected");
    target.setAttribute("aria-selected", "true");
    if (scrollIntoView && typeof target.scrollIntoView === "function") {
      target.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }

  private closePopover(): void {
    if (!this.openPopover) return;
    this.openPopover = null;
    const snapshot = this.store.getSnapshot();
    this.renderHeader(snapshot);
    this.renderToolbar(snapshot);
  }

  getScope(): TrackerScope {
    return this.scope;
  }

  getViewMode(): ViewMode {
    return this.getEffectiveViewMode();
  }

  setScope(scope: TrackerScope): void {
    this.openPopover = null;
    this.writeScope(scope);
    if (!this.externalSubscribeScope) {
      this.render();
    }
  }

  private drillDown(scope: TrackerScope, event: MouseEvent): void {
    if (isModClick(event) && this.openScopeInNewTab) {
      this.openScopeInNewTab(scope);
      return;
    }
    this.setScope(scope);
  }

  setViewMode(mode: ViewMode): void {
    this.updateActiveView({ viewMode: mode });
  }

  render(): void {
    const snapshot = this.store.getSnapshot();
    this.reconcileState(snapshot);
    this.renderHeader(snapshot);
    this.renderSummary(snapshot);
    this.renderToolbar(snapshot);
    this.renderBody(snapshot);
  }

  /** Skips unchanged summaries, so a store update does not flash the rendered Markdown. */
  private renderSummary(snapshot: TrackerSnapshot): void {
    const entity = this.resolveScopeEntity(snapshot);
    const key = entity?.description ? `${entity.filePath}\n${entity.description}` : null;
    if (key === this.renderedSummaryKey) return;
    this.renderedSummaryKey = key;
    this.disposeSummary?.();
    this.disposeSummary = null;
    this.summaryEl.innerHTML = "";
    this.summaryEl.classList.toggle("is-hidden", key === null);
    if (!entity || key === null) return;

    const content = this.el("div", "minutiae-tracker-summary-content markdown-rendered");
    this.summaryEl.appendChild(content);
    if (this.renderMarkdown) {
      this.disposeSummary = this.renderMarkdown(content, entity.description, entity.filePath);
    } else {
      content.textContent = entity.description;
    }
  }

  private resolveScopeEntity(snapshot: TrackerSnapshot): Initiative | Project | null {
    const scope = this.scope;
    if (scope.kind === "initiative") {
      return snapshot.initiatives.find((item) => item.id === scope.initiativeId) ?? null;
    }
    if (scope.kind === "project") {
      return snapshot.projects.find((item) => item.id === scope.projectId) ?? null;
    }
    return null;
  }

  private reconcileState(snapshot: TrackerSnapshot): void {
    const scope = this.scope;
    if (
      scope.kind === "initiative" &&
      !snapshot.initiatives.some((item) => item.id === scope.initiativeId)
    ) {
      this.writeScope({ kind: "initiatives" });
    } else if (scope.kind === "team" && !snapshot.teams.some((item) => item.id === scope.teamId)) {
      this.writeScope({ kind: "teams" });
    } else if (
      scope.kind === "project" &&
      !snapshot.projects.some((item) => item.id === scope.projectId)
    ) {
      this.writeScope({ kind: "projects" });
    } else if (
      scope.kind === "view" &&
      !this.viewSource.getSavedViews().some((view) => view.id === scope.viewId)
    ) {
      this.writeScope({ kind: "all" });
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

  private bindContextMenu(el: HTMLElement, handler?: (event: MouseEvent) => void): void {
    if (!handler) return;
    el.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      event.stopPropagation();
      handler(event);
    });
  }

  private bindStatusAdvance(el: HTMLElement, entity: StatusEntity): void {
    bindMiddleClick(el, (event) => {
      event.stopPropagation();
      this.advanceStatus(entity);
    });
  }

  private advanceStatus(entity: StatusEntity): void {
    if (entity.type === "issue") {
      const next = NEXT_ISSUE_STATUS[entity.status];
      if (next) this.runAsync(() => this.store.moveIssue(entity.id, next));
    } else if (entity.type === "project") {
      const next = NEXT_PROJECT_STATUS[entity.status];
      if (next) this.runAsync(() => this.store.moveProject(entity.id, next));
    } else {
      const next = NEXT_INITIATIVE_STATUS[entity.status];
      if (next) this.runAsync(() => this.store.updateInitiative(entity.id, { status: next }));
    }
  }

  private renderHeader(snapshot: TrackerSnapshot): void {
    this.headerEl.innerHTML = "";

    const left = this.el("div", "minutiae-tracker-header-left");
    const right = this.el("div", "minutiae-tracker-header-right");

    let title = "All Issues";
    let subtitle = "";
    let activeInitiative: Initiative | null = null;
    let activeProject: Project | null = null;
    const activeView = this.getActiveSavedView();
    const boardKind = this.getActiveBoardKind();

    if (this.scope.kind === "initiatives") {
      title = "Initiatives";
      subtitle = `${snapshot.initiatives.length} initiatives`;
    } else if (this.scope.kind === "teams") {
      title = "Teams";
      subtitle = `${snapshot.teams.length} teams`;
    } else if (this.scope.kind === "team") {
      const { teamId } = this.scope;
      const breadcrumb = this.el("div", "minutiae-tracker-breadcrumb");
      const teamsCrumb = this.el("button", "minutiae-tracker-crumb-btn", "Teams");
      teamsCrumb.type = "button";
      teamsCrumb.addEventListener("click", (event) => this.drillDown({ kind: "teams" }, event));
      breadcrumb.appendChild(teamsCrumb);
      breadcrumb.appendChild(this.el("span", "minutiae-tracker-crumb-sep", "/"));
      breadcrumb.appendChild(this.el("span", "minutiae-tracker-crumb-current", teamId));
      left.appendChild(breadcrumb);
      title = snapshot.teams.find((item) => item.id === teamId)?.title ?? teamId;
    } else if (this.scope.kind === "projects") {
      title = "Projects";
      subtitle = `${snapshot.projects.length} projects`;
    } else if (this.scope.kind === "view" && activeView) {
      const breadcrumb = this.el("div", "minutiae-tracker-breadcrumb");
      breadcrumb.appendChild(this.el("span", "minutiae-tracker-crumb-current", "Views"));
      breadcrumb.appendChild(this.el("span", "minutiae-tracker-crumb-sep", "/"));
      breadcrumb.appendChild(
        this.el(
          "span",
          "minutiae-tracker-crumb-current",
          activeView.target === "projects" ? "Projects" : "Issues",
        ),
      );
      left.appendChild(breadcrumb);
      title = activeView.name;
    } else if (this.scope.kind === "initiative") {
      const targetId = this.scope.initiativeId;
      activeInitiative = snapshot.initiatives.find((item) => item.id === targetId) ?? null;
      if (activeInitiative) {
        const breadcrumb = this.el("div", "minutiae-tracker-breadcrumb");
        const crumbBtn = this.el("button", "minutiae-tracker-crumb-btn", "Initiatives");
        crumbBtn.type = "button";
        crumbBtn.addEventListener("click", (event) =>
          this.drillDown({ kind: "initiatives" }, event),
        );
        breadcrumb.appendChild(crumbBtn);
        breadcrumb.appendChild(this.el("span", "minutiae-tracker-crumb-sep", "/"));
        breadcrumb.appendChild(
          this.el("span", "minutiae-tracker-crumb-current", activeInitiative.id),
        );
        left.appendChild(breadcrumb);

        title = activeInitiative.title;
      }
    } else if (this.scope.kind === "project") {
      const targetId = this.scope.projectId;
      activeProject = snapshot.projects.find((item) => item.id === targetId) ?? null;
      if (activeProject) {
        const parentInitiative = resolveInitiativeForProject(activeProject, snapshot.initiatives);
        const breadcrumb = this.el("div", "minutiae-tracker-breadcrumb");
        const projectsCrumb = this.el("button", "minutiae-tracker-crumb-btn", "Projects");
        projectsCrumb.type = "button";
        projectsCrumb.addEventListener("click", (event) =>
          this.drillDown({ kind: "projects" }, event),
        );
        breadcrumb.appendChild(projectsCrumb);
        if (parentInitiative) {
          breadcrumb.appendChild(this.el("span", "minutiae-tracker-crumb-sep", "/"));
          const initCrumb = this.el("button", "minutiae-tracker-crumb-btn", parentInitiative.title);
          initCrumb.type = "button";
          applyEntityColor(initCrumb, resolveInitiativeColor(parentInitiative));
          initCrumb.addEventListener("click", (event) =>
            this.drillDown({ kind: "initiative", initiativeId: parentInitiative.id }, event),
          );
          breadcrumb.appendChild(initCrumb);
        }
        breadcrumb.appendChild(this.el("span", "minutiae-tracker-crumb-sep", "/"));
        breadcrumb.appendChild(this.el("span", "minutiae-tracker-crumb-current", activeProject.id));
        left.appendChild(breadcrumb);

        title = activeProject.title;
      }
    }

    const titleRow = this.el("div", "minutiae-tracker-title-row");
    titleRow.appendChild(this.el("h2", "minutiae-tracker-title", title));

    if (activeView) {
      titleRow.appendChild(
        this.el(
          "span",
          "minutiae-tracker-entity-status is-active",
          activeView.target === "projects" ? "Projects" : "Issues",
        ),
      );
      if (this.actions.onEditView) {
        const editBtn = this.el("button", "minutiae-tracker-ghost-btn", "Edit");
        editBtn.type = "button";
        editBtn.addEventListener("click", () => this.actions.onEditView?.(activeView));
        titleRow.appendChild(editBtn);
      }
    }

    if (activeInitiative) {
      const ini = activeInitiative;
      applyEntityColor(titleRow, resolveInitiativeColor(ini));
      titleRow.appendChild(
        this.el(
          "span",
          `minutiae-tracker-entity-status is-${ini.status}`,
          INITIATIVE_STATUS_META[ini.status].label,
        ),
      );
      const editBtn = this.el("button", "minutiae-tracker-ghost-btn", "Edit");
      editBtn.type = "button";
      editBtn.addEventListener("click", () => this.actions.onEditInitiative(ini));
      titleRow.appendChild(editBtn);
    }

    if (activeProject) {
      const prj = activeProject;
      applyEntityColor(titleRow, resolveProjectColor(prj, snapshot.initiatives));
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
    }

    left.appendChild(titleRow);
    if (subtitle) {
      left.appendChild(this.el("div", "minutiae-tracker-subtitle", subtitle));
    }

    if (boardKind !== "overview") {
      const canceledLink = this.createCanceledLink(snapshot);
      if (canceledLink) right.appendChild(canceledLink);
      right.appendChild(this.createDisplayControl(boardKind));

      const currentMode = this.getEffectiveViewMode();
      const toggle = this.el("div", "minutiae-tracker-view-toggle");
      const kanbanBtn = this.el(
        "button",
        `minutiae-tracker-toggle-btn${currentMode === "kanban" ? " is-active" : ""}`,
        "Kanban",
      );
      kanbanBtn.type = "button";
      kanbanBtn.title = "Kanban view (V)";
      kanbanBtn.dataset.viewMode = "kanban";
      kanbanBtn.addEventListener("click", () => this.setViewMode("kanban"));

      const listBtn = this.el(
        "button",
        `minutiae-tracker-toggle-btn${currentMode === "list" ? " is-active" : ""}`,
        "List",
      );
      listBtn.type = "button";
      listBtn.title = "List view (V)";
      listBtn.dataset.viewMode = "list";
      listBtn.addEventListener("click", () => this.setViewMode("list"));

      toggle.appendChild(kanbanBtn);
      toggle.appendChild(listBtn);
      right.appendChild(toggle);
    }

    if (boardKind === "overview") {
      if (this.actions.onCreateTeam && this.scope.kind !== "team") {
        const newTeamBtn = this.el("button", "minutiae-tracker-secondary-btn", "+ New Team");
        newTeamBtn.type = "button";
        newTeamBtn.dataset.action = "create-team";
        newTeamBtn.addEventListener("click", () => this.actions.onCreateTeam?.());
        right.appendChild(newTeamBtn);
      }
      if (this.scope.kind !== "teams") {
        const newInitBtn = this.el("button", "minutiae-tracker-primary-btn", "+ New Initiative");
        newInitBtn.type = "button";
        newInitBtn.title = "New initiative (Shift+I)";
        newInitBtn.addEventListener("click", () =>
          this.actions.onCreateInitiative(this.scopedInitiativeDefaults()),
        );
        right.appendChild(newInitBtn);
      }
    } else if (boardKind === "projects") {
      const newPrjBtn = this.el("button", "minutiae-tracker-primary-btn", "+ New Project");
      newPrjBtn.type = "button";
      newPrjBtn.title = "New project (Shift+P)";
      newPrjBtn.addEventListener("click", () =>
        this.actions.onCreateProject(this.scopedProjectDefaults()),
      );
      right.appendChild(newPrjBtn);
    } else {
      const newIssueBtn = this.el("button", "minutiae-tracker-primary-btn", "+ New Issue");
      newIssueBtn.type = "button";
      newIssueBtn.title = "New issue (C)";
      newIssueBtn.addEventListener("click", () =>
        this.actions.onCreateIssue({
          projectId: this.scope.kind === "project" ? this.scope.projectId : null,
        }),
      );
      right.appendChild(newIssueBtn);
    }

    if (this.actions.onShowShortcuts) {
      const helpBtn = this.el("button", "minutiae-tracker-icon-btn minutiae-tracker-help-btn", "?");
      helpBtn.type = "button";
      helpBtn.title = "Keyboard shortcuts (?)";
      helpBtn.setAttribute("aria-label", "Keyboard shortcuts");
      helpBtn.dataset.control = "shortcuts-help";
      helpBtn.addEventListener("click", () => this.actions.onShowShortcuts?.());
      right.appendChild(helpBtn);
    }

    this.headerEl.appendChild(left);
    this.headerEl.appendChild(right);
  }

  private createDisplayControl(boardKind: "issues" | "projects"): HTMLElement {
    const hidden = new Set(this.getEffectiveHiddenStatuses());
    const isOpen = this.openPopover?.kind === "display";
    const anchor = this.el("div", `minutiae-tracker-popover-anchor${isOpen ? " is-open" : ""}`);

    const hiddenCount = hidden.size;
    const btnText = hiddenCount > 0 ? `Display · ${hiddenCount} hidden` : "Display";
    const triggerBtn = this.el(
      "button",
      `minutiae-tracker-secondary-btn minutiae-tracker-display-btn${hiddenCount > 0 ? " is-filtered" : ""}`,
      btnText,
    );
    triggerBtn.type = "button";
    triggerBtn.title = "Display options (D)";
    triggerBtn.dataset.control = "display";
    triggerBtn.setAttribute("aria-expanded", String(isOpen));
    triggerBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      this.openPopover = isOpen ? null : { kind: "display" };
      const snapshot = this.store.getSnapshot();
      this.renderHeader(snapshot);
      this.renderToolbar(snapshot);
    });
    anchor.appendChild(triggerBtn);

    if (isOpen) {
      const popover = this.el("div", "minutiae-tracker-popover minutiae-tracker-display-popover");
      popover.addEventListener("click", (event) => event.stopPropagation());

      const head = this.el("div", "minutiae-tracker-popover-header");
      head.appendChild(this.el("span", "minutiae-tracker-popover-title", "Visible statuses"));
      if (hiddenCount > 0) {
        const showAllBtn = this.el("button", "minutiae-tracker-mini-btn", "Show all");
        showAllBtn.type = "button";
        showAllBtn.dataset.action = "show-all-statuses";
        showAllBtn.addEventListener("click", () => {
          this.setEffectiveHiddenStatuses([]);
        });
        head.appendChild(showAllBtn);
      }
      popover.appendChild(head);

      const list = this.el("div", "minutiae-tracker-popover-list");
      const items: readonly Choice[] =
        boardKind === "projects" ? PROJECT_STATUS_CHOICES : ISSUE_STATUS_CHOICES;

      for (const item of items) {
        const visible = !hidden.has(item.value);
        const rowBtn = this.el(
          "button",
          `minutiae-tracker-popover-item${visible ? " is-selected" : ""}`,
        );
        rowBtn.type = "button";
        rowBtn.dataset.toggleStatus = item.value;

        const left = this.el("span", "minutiae-tracker-popover-item-left");
        this.appendChoiceContent(left, item);
        rowBtn.appendChild(left);
        rowBtn.appendChild(this.el("span", "minutiae-tracker-popover-check", visible ? "✓" : ""));

        rowBtn.addEventListener("click", () => {
          this.toggleStatusVisibility(boardKind, item.value);
        });
        list.appendChild(rowBtn);
      }

      popover.appendChild(list);
      if (boardKind === "issues") {
        popover.appendChild(this.createSubGroupSection());
      }
      if (boardKind === "issues" && this.canGroupIssuesByProject()) {
        popover.appendChild(this.createGroupByProjectSwitch());
      }
      if (
        boardKind === "issues" &&
        this.getEffectiveViewMode() === "kanban" &&
        this.actions.onShowIssueArchive
      ) {
        popover.appendChild(this.createIssueArchiveLinks());
      }
      anchor.appendChild(popover);
    }

    return anchor;
  }

  /** Reaches done and canceled lists even when the Done column is hidden. */
  private createIssueArchiveLinks(): HTMLElement {
    const section = this.el("div", "minutiae-tracker-popover-section");
    section.appendChild(this.el("span", "minutiae-tracker-popover-title", "Off the board"));
    for (const status of ["done", "canceled"] as const) {
      const meta = ISSUE_STATUS_META[status];
      const rowBtn = this.el("button", "minutiae-tracker-popover-item");
      rowBtn.type = "button";
      rowBtn.dataset.archiveLink = status;
      const left = this.el("span", "minutiae-tracker-popover-item-left");
      left.appendChild(this.el("span", `minutiae-tracker-status-dot is-tone-${meta.tone}`));
      left.appendChild(this.el("span", undefined, `All ${meta.label.toLowerCase()} issues`));
      rowBtn.appendChild(left);
      rowBtn.addEventListener("click", () => {
        this.closePopover();
        this.openIssueArchive(status);
      });
      section.appendChild(rowBtn);
    }
    return section;
  }

  private createSubGroupSection(): HTMLElement {
    const section = this.el("div", "minutiae-tracker-popover-section");
    section.appendChild(this.el("span", "minutiae-tracker-popover-title", "Sub-group rows by"));
    const current = this.getActiveView().subGroup;
    for (const subGroup of ISSUE_SUB_GROUPS) {
      const selected = subGroup === current;
      const rowBtn = this.el(
        "button",
        `minutiae-tracker-popover-item${selected ? " is-selected" : ""}`,
      );
      rowBtn.type = "button";
      rowBtn.dataset.subGroup = subGroup;
      rowBtn.setAttribute("role", "menuitemradio");
      rowBtn.setAttribute("aria-checked", String(selected));
      const left = this.el("span", "minutiae-tracker-popover-item-left");
      left.appendChild(this.el("span", `minutiae-tracker-lane-glyph is-kind-${subGroup}`));
      left.appendChild(this.el("span", undefined, ISSUE_SUB_GROUP_LABELS[subGroup]));
      rowBtn.appendChild(left);
      rowBtn.appendChild(this.el("span", "minutiae-tracker-popover-check", selected ? "✓" : ""));
      rowBtn.addEventListener("click", () => {
        if (!selected) this.updateActiveView({ subGroup });
      });
      section.appendChild(rowBtn);
    }
    return section;
  }

  private createGroupByProjectSwitch(): HTMLElement {
    const section = this.el("div", "minutiae-tracker-popover-section");
    section.appendChild(this.el("span", "minutiae-tracker-popover-title", "Board"));

    const enabled = this.getGroupIssuesByProject();
    const rowBtn = this.el(
      "button",
      `minutiae-tracker-popover-item${enabled ? " is-selected" : ""}`,
    );
    rowBtn.type = "button";
    rowBtn.dataset.action = "toggle-group-by-project";
    rowBtn.setAttribute("role", "switch");
    rowBtn.setAttribute("aria-checked", String(enabled));

    const left = this.el("span", "minutiae-tracker-popover-item-left");
    left.appendChild(this.el("span", "minutiae-tracker-project-glyph is-tone-accent"));
    left.appendChild(this.el("span", undefined, "Group by project"));
    rowBtn.appendChild(left);
    rowBtn.appendChild(this.el("span", `minutiae-tracker-switch${enabled ? " is-on" : ""}`));

    rowBtn.addEventListener("click", () => this.setGroupIssuesByProject(!enabled));
    section.appendChild(rowBtn);
    return section;
  }

  private renderToolbar(snapshot: TrackerSnapshot): void {
    this.toolbarEl.innerHTML = "";
    const boardKind = this.getActiveBoardKind();
    if (boardKind === "overview") {
      this.searchInputEl = null;
      this.toolbarEl.classList.add("is-hidden");
      return;
    }
    this.toolbarEl.classList.remove("is-hidden");

    const isProjects = boardKind === "projects";
    const issueFilters = isProjects ? null : this.getEffectiveIssueFilters();
    const projectFilters = isProjects ? this.getEffectiveProjectFilters() : null;

    const searchInput = this.el("input", "minutiae-tracker-search");
    searchInput.type = "search";
    searchInput.title = "Focus search (/)";
    searchInput.placeholder = isProjects ? "Search projects..." : "Search issues (title, label)...";
    searchInput.value = isProjects ? projectFilters!.search : issueFilters!.search;
    this.searchInputEl = searchInput;
    searchInput.addEventListener("input", () => {
      if (isProjects) {
        const next = cloneProjectFilters(this.getEffectiveProjectFilters());
        next.search = searchInput.value;
        this.updateEffectiveProjectFilters(next, false);
      } else {
        const next = cloneIssueFilters(this.getEffectiveIssueFilters());
        next.search = searchInput.value;
        this.updateEffectiveIssueFilters(next, false);
      }
      this.syncToolbarActionButtons(clearBtn, saveViewBtn, boardKind);
    });
    this.toolbarEl.appendChild(searchInput);

    this.toolbarEl.appendChild(this.createFilterControl(snapshot, boardKind));

    const chipsWrap = this.el("div", "minutiae-tracker-filter-chips");
    if (isProjects && projectFilters) {
      this.appendProjectFilterChips(chipsWrap, snapshot, projectFilters);
    } else if (issueFilters) {
      this.appendIssueFilterChips(chipsWrap, snapshot, issueFilters);
    }
    if (chipsWrap.children.length > 0) {
      this.toolbarEl.appendChild(chipsWrap);
    }

    if (!isProjects && this.getEffectiveViewMode() === "list") {
      const currentSort = this.getEffectiveSortField();
      const sortSelect = this.createChoiceSelect({
        className: "minutiae-tracker-filter-select",
        ariaLabel: "Sort issues",
        choices: ISSUE_SORT_CHOICES,
        selected: currentSort,
        onChange: (sortField) => this.updateActiveView({ sortField }, "keep-toolbar"),
      });
      this.toolbarEl.appendChild(sortSelect);
    }

    const activeFilters = isProjects
      ? hasActiveProjectFilters(projectFilters!)
      : hasActiveIssueFilters(issueFilters!);
    const clearBtn = this.el(
      "button",
      `minutiae-tracker-ghost-btn${activeFilters ? "" : " is-hidden"}`,
      "Clear",
    );
    clearBtn.type = "button";
    clearBtn.title = "Clear filters (Shift+X)";
    clearBtn.addEventListener("click", () => {
      if (isProjects) {
        this.updateEffectiveProjectFilters(createEmptyProjectFilters(), true);
      } else {
        this.updateEffectiveIssueFilters(createEmptyIssueFilters(), true);
      }
    });
    this.toolbarEl.appendChild(clearBtn);

    const canSaveAsView = this.scope.kind !== "view" && Boolean(this.actions.onSaveAsView);
    const showSaveView =
      canSaveAsView && (activeFilters || this.getEffectiveHiddenStatuses().length > 0);
    const saveViewBtn = this.el(
      "button",
      `minutiae-tracker-secondary-btn${showSaveView ? "" : " is-hidden"}`,
      "Save as view",
    );
    saveViewBtn.type = "button";
    saveViewBtn.dataset.action = "save-as-view";
    saveViewBtn.addEventListener("click", () => {
      const { id: _id, name: _name, ...display } = this.getActiveView();
      this.actions.onSaveAsView?.({
        ...display,
        issueFilters:
          boardKind === "issues" ? cloneIssueFilters(this.getEffectiveIssueFilters()) : undefined,
        projectFilters:
          boardKind === "projects"
            ? cloneProjectFilters(this.getEffectiveProjectFilters())
            : undefined,
      });
    });
    this.toolbarEl.appendChild(saveViewBtn);
  }

  private syncToolbarActionButtons(
    clearBtn: HTMLElement,
    saveViewBtn: HTMLElement,
    boardKind: "issues" | "projects",
  ): void {
    const activeFilters =
      boardKind === "projects"
        ? hasActiveProjectFilters(this.getEffectiveProjectFilters())
        : hasActiveIssueFilters(this.getEffectiveIssueFilters());
    clearBtn.classList.toggle("is-hidden", !activeFilters);
    const canSave =
      this.scope.kind !== "view" &&
      Boolean(this.actions.onSaveAsView) &&
      (activeFilters || this.getEffectiveHiddenStatuses().length > 0);
    saveViewBtn.classList.toggle("is-hidden", !canSave);
  }

  private getFilterFieldDefinitions(
    snapshot: TrackerSnapshot,
    boardKind: "issues" | "projects",
  ): FilterField[] {
    const initiativeField: FilterField = {
      key: "initiative",
      label: "Initiative",
      glyph: hierarchyGlyph("initiative"),
      options: [
        { value: "unassigned", label: "No initiative", glyph: hierarchyGlyph("none") },
        ...snapshot.initiatives.map((initiative) => ({
          value: initiative.id,
          label: initiative.title,
          glyph: hierarchyGlyph("initiative"),
          color: resolveInitiativeColor(initiative),
        })),
      ],
    };
    const teamField: FilterField = {
      key: "team",
      label: "Team",
      glyph: hierarchyGlyph("team"),
      options: [
        { value: "unassigned", label: "No team", glyph: hierarchyGlyph("none") },
        ...snapshot.teams.map((team) => ({
          value: team.id,
          label: team.title,
          glyph: hierarchyGlyph("team"),
        })),
      ],
    };

    if (boardKind === "projects") {
      const statusField: FilterField = {
        key: "status",
        label: "Status",
        glyph: statusGlyph("accent"),
        options: PROJECT_STATUS_CHOICES,
      };
      return this.scope.kind === "initiative"
        ? [statusField]
        : [statusField, initiativeField, teamField];
    }

    const fields: FilterField[] = [
      {
        key: "status",
        label: "Status",
        glyph: statusGlyph("accent"),
        options: ISSUE_STATUS_CHOICES,
      },
      {
        key: "priority",
        label: "Priority",
        glyph: priorityGlyph("high"),
        options: ISSUE_PRIORITY_CHOICES,
      },
      {
        key: "labels",
        label: "Label",
        glyph: LABEL_GLYPH,
        options: collectAllLabels(snapshot.issues).map((label) => ({
          value: label,
          label,
          glyph: LABEL_GLYPH,
          color: getLabelColor(label, this.getLabelColors()),
        })),
      },
    ];

    const applicable = new Set(issueFilterFieldsForScope(this.scope));
    if (applicable.has("project")) {
      fields.push({
        key: "project",
        label: "Project",
        glyph: hierarchyGlyph("project"),
        options: [
          { value: "unassigned", label: "No project", glyph: hierarchyGlyph("none") },
          ...snapshot.projects.map((project) => ({
            value: project.id,
            label: project.title,
            glyph: statusGlyph(PROJECT_STATUS_META[project.status].tone),
          })),
        ],
      });
    }
    if (applicable.has("initiative")) fields.push(initiativeField);
    if (applicable.has("team")) fields.push(teamField);

    return fields;
  }

  private getClauseForField(
    boardKind: "issues" | "projects",
    fieldKey: string,
  ): FilterClause<string> | null {
    if (boardKind === "projects") {
      const filters = this.getEffectiveProjectFilters();
      return filters[fieldKey as ProjectFilterField] as FilterClause<string> | null;
    }
    const filters = this.getEffectiveIssueFilters();
    return filters[fieldKey as IssueFilterField] as FilterClause<string> | null;
  }

  private setClauseForField(
    boardKind: "issues" | "projects",
    fieldKey: string,
    clause: FilterClause<string> | null,
  ): void {
    const normalized = clause && clause.values.length > 0 ? clause : null;
    if (boardKind === "projects") {
      const next = cloneProjectFilters(this.getEffectiveProjectFilters());
      if (fieldKey === "status") next.status = normalized as FilterClause<ProjectStatus> | null;
      else if (fieldKey === "initiative") next.initiative = normalized;
      else if (fieldKey === "team") next.team = normalized;
      this.updateEffectiveProjectFilters(next, true);
      return;
    }

    const next = cloneIssueFilters(this.getEffectiveIssueFilters());
    if (fieldKey === "status") next.status = normalized as FilterClause<IssueStatus> | null;
    else if (fieldKey === "priority")
      next.priority = normalized as FilterClause<IssuePriority> | null;
    else if (fieldKey === "labels") next.labels = normalized;
    else if (fieldKey === "project") next.project = normalized;
    else if (fieldKey === "initiative") next.initiative = normalized;
    else if (fieldKey === "team") next.team = normalized;
    this.updateEffectiveIssueFilters(next, true);
  }

  private createFilterControl(
    snapshot: TrackerSnapshot,
    boardKind: "issues" | "projects",
  ): HTMLElement {
    const isOpen = this.openPopover?.kind === "filter";
    const activeFieldKey =
      this.openPopover?.kind === "filter" ? this.openPopover.activeField : null;
    const anchor = this.el("div", `minutiae-tracker-popover-anchor${isOpen ? " is-open" : ""}`);

    const triggerBtn = this.el("button", "minutiae-tracker-secondary-btn", "+ Filter");
    triggerBtn.type = "button";
    triggerBtn.title = "Filter items (F)";
    triggerBtn.dataset.control = "filter";
    triggerBtn.setAttribute("aria-expanded", String(isOpen));
    triggerBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      this.openPopover = isOpen ? null : { kind: "filter", activeField: null };
      const snap = this.store.getSnapshot();
      this.renderHeader(snap);
      this.renderToolbar(snap);
    });
    anchor.appendChild(triggerBtn);

    if (isOpen) {
      const fields = this.getFilterFieldDefinitions(snapshot, boardKind);
      const selectedField = fields.find((f) => f.key === activeFieldKey) ?? null;
      const popover = this.el("div", "minutiae-tracker-popover minutiae-tracker-filter-popover");
      popover.addEventListener("click", (event) => event.stopPropagation());

      if (!selectedField) {
        const head = this.el("div", "minutiae-tracker-popover-header");
        head.appendChild(this.el("span", "minutiae-tracker-popover-title", "Filter by"));
        popover.appendChild(head);

        const list = this.el("div", "minutiae-tracker-popover-list");
        for (const field of fields) {
          const existing = this.getClauseForField(boardKind, field.key);
          const itemBtn = this.el("button", "minutiae-tracker-popover-item");
          itemBtn.type = "button";
          itemBtn.dataset.filterField = field.key;
          const left = this.el("span", "minutiae-tracker-popover-item-left");
          this.appendChoiceContent(left, field);
          itemBtn.appendChild(left);
          if (existing && existing.values.length > 0) {
            itemBtn.appendChild(
              this.el("span", "minutiae-tracker-column-count", String(existing.values.length)),
            );
          }
          itemBtn.addEventListener("click", () => {
            this.openPopover = { kind: "filter", activeField: field.key };
            this.renderToolbar(this.store.getSnapshot());
          });
          list.appendChild(itemBtn);
        }
        popover.appendChild(list);
      } else {
        const currentClause = this.getClauseForField(boardKind, selectedField.key);
        const pendingOp =
          this.openPopover?.kind === "filter" ? this.openPopover.pendingOp : undefined;
        const currentOp: FilterOperator = currentClause?.operator ?? pendingOp ?? "is";
        const selectedValues = new Set(currentClause?.values ?? []);

        const head = this.el("div", "minutiae-tracker-popover-header");
        const backBtn = this.el("button", "minutiae-tracker-mini-btn", `← ${selectedField.label}`);
        backBtn.type = "button";
        backBtn.addEventListener("click", () => {
          this.openPopover = { kind: "filter", activeField: null };
          this.renderToolbar(this.store.getSnapshot());
        });
        head.appendChild(backBtn);

        const opBtn = this.el(
          "button",
          "minutiae-tracker-mini-btn",
          currentOp === "is" ? "is" : "is not",
        );
        opBtn.type = "button";
        opBtn.dataset.action = "toggle-filter-operator";
        opBtn.addEventListener("click", () => {
          const nextOp: FilterOperator = currentOp === "is" ? "is_not" : "is";
          this.openPopover = { kind: "filter", activeField: selectedField.key, pendingOp: nextOp };
          if (selectedValues.size > 0) {
            this.setClauseForField(boardKind, selectedField.key, {
              operator: nextOp,
              values: Array.from(selectedValues),
            });
          } else {
            this.renderToolbar(this.store.getSnapshot());
          }
        });
        head.appendChild(opBtn);
        popover.appendChild(head);

        const list = this.el("div", "minutiae-tracker-popover-list");
        if (selectedField.options.length === 0) {
          list.appendChild(this.el("div", "minutiae-tracker-nav-empty", "No options available"));
        } else {
          for (const option of selectedField.options) {
            const isSelected = selectedValues.has(option.value);
            const optBtn = this.el(
              "button",
              `minutiae-tracker-popover-item${isSelected ? " is-selected" : ""}`,
            );
            optBtn.type = "button";
            optBtn.dataset.filterField = selectedField.key;
            optBtn.dataset.filterValue = option.value;

            const left = this.el("span", "minutiae-tracker-popover-item-left");
            this.appendChoiceContent(left, option);
            optBtn.appendChild(left);
            optBtn.appendChild(
              this.el("span", "minutiae-tracker-popover-check", isSelected ? "✓" : ""),
            );

            optBtn.addEventListener("click", () => {
              const nextValues = new Set(selectedValues);
              if (nextValues.has(option.value)) nextValues.delete(option.value);
              else nextValues.add(option.value);
              this.setClauseForField(
                boardKind,
                selectedField.key,
                nextValues.size > 0
                  ? { operator: currentOp, values: Array.from(nextValues) }
                  : null,
              );
            });
            list.appendChild(optBtn);
          }
        }
        popover.appendChild(list);
      }

      anchor.appendChild(popover);
    }

    return anchor;
  }

  private appendIssueFilterChips(
    container: HTMLElement,
    snapshot: TrackerSnapshot,
    filters: IssueFilterState,
  ): void {
    const projectNames = new Map(snapshot.projects.map((p) => [p.id, p.title]));
    const initNames = new Map(snapshot.initiatives.map((i) => [i.id, i.title]));

    if (filters.status) {
      container.appendChild(
        this.createFilterChip(
          "issues",
          "status",
          "Status",
          filters.status,
          (v) => ISSUE_STATUS_META[v as IssueStatus]?.label ?? v,
        ),
      );
    }
    if (filters.priority) {
      container.appendChild(
        this.createFilterChip(
          "issues",
          "priority",
          "Priority",
          filters.priority,
          (v) => ISSUE_PRIORITY_META[v as IssuePriority]?.shortLabel ?? v,
        ),
      );
    }
    if (filters.labels) {
      container.appendChild(
        this.createFilterChip("issues", "labels", "Label", filters.labels, (v) => v),
      );
    }
    if (filters.project) {
      container.appendChild(
        this.createFilterChip("issues", "project", "Project", filters.project, (v) =>
          v === "unassigned" ? "No project" : (projectNames.get(v) ?? v),
        ),
      );
    }
    if (filters.initiative) {
      container.appendChild(
        this.createFilterChip("issues", "initiative", "Initiative", filters.initiative, (v) =>
          v === "unassigned" ? "No initiative" : (initNames.get(v) ?? v),
        ),
      );
    }
    if (filters.team) {
      container.appendChild(this.createTeamFilterChip("issues", snapshot, filters.team));
    }
  }

  private appendProjectFilterChips(
    container: HTMLElement,
    snapshot: TrackerSnapshot,
    filters: ProjectFilterState,
  ): void {
    const initNames = new Map(snapshot.initiatives.map((i) => [i.id, i.title]));

    if (filters.status) {
      container.appendChild(
        this.createFilterChip(
          "projects",
          "status",
          "Status",
          filters.status,
          (v) => PROJECT_STATUS_META[v as ProjectStatus]?.label ?? v,
        ),
      );
    }
    if (filters.initiative) {
      container.appendChild(
        this.createFilterChip("projects", "initiative", "Initiative", filters.initiative, (v) =>
          v === "unassigned" ? "No initiative" : (initNames.get(v) ?? v),
        ),
      );
    }
    if (filters.team) {
      container.appendChild(this.createTeamFilterChip("projects", snapshot, filters.team));
    }
  }

  private createTeamFilterChip(
    boardKind: "issues" | "projects",
    snapshot: TrackerSnapshot,
    clause: FilterClause<string>,
  ): HTMLElement {
    const teamNames = new Map(snapshot.teams.map((a) => [a.id, a.title]));
    return this.createFilterChip(boardKind, "team", "Team", clause, (v) =>
      v === "unassigned" ? "No team" : (teamNames.get(v) ?? v),
    );
  }

  private createFilterChip(
    boardKind: "issues" | "projects",
    fieldKey: string,
    fieldLabel: string,
    clause: FilterClause<string>,
    formatValue: (value: string) => string,
  ): HTMLElement {
    const chip = this.el("div", "minutiae-tracker-filter-chip");
    chip.dataset.filterChip = fieldKey;

    chip.appendChild(this.el("span", "minutiae-tracker-filter-chip-field", fieldLabel));

    const opBtn = this.el(
      "button",
      "minutiae-tracker-filter-chip-op",
      clause.operator === "is" ? "is" : "is not",
    );
    opBtn.type = "button";
    opBtn.title = "Toggle is / is not";
    opBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      const nextOp: FilterOperator = clause.operator === "is" ? "is_not" : "is";
      this.setClauseForField(boardKind, fieldKey, { operator: nextOp, values: [...clause.values] });
    });
    chip.appendChild(opBtn);

    const formatted = clause.values.map(formatValue);
    const summary =
      formatted.length <= 2 ? formatted.join(", ") : `${formatted[0]} +${formatted.length - 1}`;
    const valBtn = this.el("button", "minutiae-tracker-filter-chip-val", summary);
    valBtn.type = "button";
    valBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      this.openPopover = { kind: "filter", activeField: fieldKey };
      const snap = this.store.getSnapshot();
      this.renderHeader(snap);
      this.renderToolbar(snap);
    });
    chip.appendChild(valBtn);

    const removeBtn = this.el("button", "minutiae-tracker-filter-chip-remove", "×");
    removeBtn.type = "button";
    removeBtn.setAttribute("aria-label", `Remove ${fieldLabel} filter`);
    removeBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      this.setClauseForField(boardKind, fieldKey, null);
    });
    chip.appendChild(removeBtn);

    return chip;
  }

  private createGlyph({ className, icon }: ChoiceGlyph, color: string | null = null): HTMLElement {
    const el = this.el("span", className);
    if (icon) this.renderIcon?.(el, icon);
    applyEntityColor(el, color);
    return el;
  }

  private appendChoiceContent(
    parent: HTMLElement,
    { label, glyph, color }: Pick<Choice, "label" | "glyph" | "color">,
  ): void {
    if (glyph) parent.appendChild(this.createGlyph(glyph, color));
    parent.appendChild(this.el("span", "minutiae-tracker-choice-label", label));
  }

  /** Without customizable-select support the options fall back to their plain text. */
  private createChoiceSelect<T extends string>(options: {
    className: string;
    ariaLabel: string;
    choices: readonly Choice<T>[];
    selected: T;
    onChange: (value: T) => void;
  }): HTMLSelectElement {
    const select = this.el("select", options.className);
    select.setAttribute("aria-label", options.ariaLabel);
    // The browser mirrors the picked option into <selectedcontent>, but only from a leading button.
    const face = this.el("button");
    face.type = "button";
    face.appendChild(this.el("selectedcontent" as keyof HTMLElementTagNameMap));
    select.appendChild(face);
    for (const choice of options.choices) {
      const option = this.el("option");
      option.value = choice.value;
      option.selected = choice.value === options.selected;
      this.appendChoiceContent(option, choice);
      select.appendChild(option);
    }
    select.addEventListener("click", (event) => event.stopPropagation());
    select.addEventListener("change", () => options.onChange(select.value as T));
    return select;
  }

  private renderBody(snapshot: TrackerSnapshot): void {
    const currentScopeKey = trackerScopeKey(this.scope);
    if (currentScopeKey !== this.lastRenderedScopeKey) {
      this.selectedItem = null;
    }

    this.scrollByTab.set(this.lastRenderedTabId, this.captureBodyScroll());
    const tabs = this.getTabs?.();
    if (tabs) forgetClosedTabs(this.scrollByTab, tabs);
    const tabId = tabs?.activeTabId ?? "";
    this.lastRenderedTabId = tabId;
    this.lastRenderedScopeKey = currentScopeKey;
    const saved = this.scrollByTab.get(tabId);
    const prev = saved?.scopeKey === currentScopeKey ? saved : null;
    const prevScrollLeft = prev?.left ?? 0;
    const prevScrollTop = prev?.top ?? 0;
    const prevKanbanScroll = prev?.kanban ?? { left: 0, top: 0 };
    const prevColumnScrollTops = prev?.columns ?? new Map<string, number>();
    this.bodyEl.innerHTML = "";
    this.selectionLayout = { kind: "list", items: [] };

    const boardKind = this.getActiveBoardKind();
    if (boardKind === "overview") {
      if (this.scope.kind === "teams") this.renderTeamsOverview(snapshot);
      else this.renderInitiativesOverview(snapshot);
    } else if (boardKind === "projects") {
      this.renderProjectsView(snapshot, prevKanbanScroll, prevColumnScrollTops);
      this.bodyEl.scrollLeft = prevScrollLeft;
      this.bodyEl.scrollTop = prevScrollTop;
    } else {
      const filteredIssues = this.selectBoardIssues(
        snapshot,
        this.scope,
        this.getEffectiveIssueFilters(),
      );

      if (this.getEffectiveViewMode() === "kanban") {
        this.renderKanban(snapshot, filteredIssues, prevKanbanScroll, prevColumnScrollTops);
      } else {
        this.renderList(snapshot, filteredIssues);
      }

      this.bodyEl.scrollLeft = prevScrollLeft;
      this.bodyEl.scrollTop = prevScrollTop;
    }

    if (this.selectedItem && !isItemInLayout(this.selectionLayout, this.selectedItem)) {
      this.selectedItem = null;
    }
    this.syncSelectionDom(false);
  }

  private captureBodyScroll(): BodyScroll {
    const kanban = this.bodyEl.querySelector(".minutiae-tracker-kanban") as HTMLElement | null;
    const columns = new Map<string, number>();
    for (const colBody of Array.from(
      this.bodyEl.querySelectorAll(".minutiae-tracker-column-body"),
    )) {
      const el = colBody as HTMLElement;
      const status = el.dataset.status;
      if (status) columns.set(status, el.scrollTop);
    }
    return {
      scopeKey: this.lastRenderedScopeKey,
      left: this.bodyEl.scrollLeft,
      top: this.bodyEl.scrollTop,
      kanban: { left: kanban?.scrollLeft ?? 0, top: kanban?.scrollTop ?? 0 },
      columns,
    };
  }

  private renderInitiativesOverview(snapshot: TrackerSnapshot): void {
    if (snapshot.initiatives.length === 0 && snapshot.teams.length === 0) {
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

    const { scope } = this;
    const sections = groupInitiativesByTeam(snapshot.initiatives, snapshot.teams).filter(
      (section) => scope.kind !== "team" || section.team?.id === scope.teamId,
    );
    this.selectionLayout = {
      kind: "grid",
      items: sections.flatMap((section) =>
        section.initiatives.map((initiative) => ({
          kind: "initiative" as const,
          id: initiative.id,
        })),
      ),
    };
    const showTeamHeaders = snapshot.teams.length > 0;
    for (const section of sections) {
      const sectionEl = this.el("section", "minutiae-tracker-team-section");
      sectionEl.dataset.teamId = section.team?.id ?? "";
      if (showTeamHeaders) sectionEl.appendChild(this.createTeamSectionHeader(section));
      if (section.initiatives.length === 0) {
        sectionEl.appendChild(this.el("div", "minutiae-tracker-team-empty", "No initiatives yet"));
      } else {
        const grid = this.el("div", "minutiae-tracker-overview-grid");
        for (const initiative of section.initiatives) {
          grid.appendChild(this.createInitiativeOverviewCard(snapshot, initiative));
        }
        sectionEl.appendChild(grid);
      }
      this.bodyEl.appendChild(sectionEl);
    }
  }

  private scopedInitiativeDefaults(): { teamId: string } | undefined {
    return this.scope.kind === "team" ? { teamId: this.scope.teamId } : undefined;
  }

  private renderTeamsOverview(snapshot: TrackerSnapshot): void {
    if (snapshot.teams.length === 0) {
      const empty = this.el("div", "minutiae-tracker-empty-state");
      empty.appendChild(this.el("div", "minutiae-tracker-empty-title", "No teams yet"));
      empty.appendChild(
        this.el("div", "minutiae-tracker-empty-desc", "Group related initiatives under a team."),
      );
      this.bodyEl.appendChild(empty);
      return;
    }
    const grid = this.el("div", "minutiae-tracker-overview-grid");
    for (const { team, initiatives } of groupInitiativesByTeam(
      snapshot.initiatives,
      snapshot.teams,
    )) {
      if (team) grid.appendChild(this.createTeamOverviewCard(snapshot, team, initiatives));
    }
    this.bodyEl.appendChild(grid);
  }

  private createTeamOverviewCard(
    snapshot: TrackerSnapshot,
    team: Team,
    initiatives: readonly Initiative[],
  ): HTMLElement {
    const card = this.el("div", "minutiae-tracker-overview-card");
    card.dataset.teamId = team.id;

    const top = this.el("div", "minutiae-tracker-overview-card-top");
    top.appendChild(this.el("span", "minutiae-tracker-id", team.id));
    card.appendChild(top);

    // A real button, so the card can be reached and opened from the keyboard.
    const title = this.el("div", "minutiae-tracker-overview-card-title");
    const openBtn = this.el("button", "minutiae-tracker-crumb-btn", team.title);
    openBtn.type = "button";
    title.appendChild(openBtn);
    card.appendChild(title);
    if (team.description) {
      card.appendChild(
        this.el("div", "minutiae-tracker-overview-card-desc", toPlainSummary(team.description)),
      );
    }

    const stats = initiatives.map((initiative) => getInitiativeStats(initiative, snapshot));
    const projects = stats.reduce((sum, item) => sum + item.projectCount, 0);
    const done = stats.reduce((sum, item) => sum + item.doneIssues, 0);
    const total = stats.reduce((sum, item) => sum + item.totalIssues, 0);
    const meta = this.el("div", "minutiae-tracker-overview-card-meta");
    meta.appendChild(
      this.el(
        "span",
        undefined,
        `${initiatives.length} initiatives · ${projects} projects · ${done}/${total} done`,
      ),
    );
    const { onEditTeam, onContextMenuTeam } = this.actions;
    if (onEditTeam) {
      const actions = this.el("div", "minutiae-tracker-card-actions");
      const editBtn = this.el("button", "minutiae-tracker-mini-btn", "Edit");
      editBtn.type = "button";
      editBtn.addEventListener("click", (event) => {
        event.stopPropagation();
        onEditTeam(team);
      });
      actions.appendChild(editBtn);
      meta.appendChild(actions);
    }
    card.appendChild(meta);

    card.addEventListener("click", (event) =>
      this.drillDown({ kind: "team", teamId: team.id }, event),
    );
    this.bindContextMenu(
      card,
      onContextMenuTeam ? (event) => onContextMenuTeam(team, event) : undefined,
    );
    return card;
  }

  private createTeamSectionHeader(section: TeamInitiativeGroup): HTMLElement {
    const { team } = section;
    const header = this.el("div", "minutiae-tracker-team-header");
    header.appendChild(
      this.el("span", `minutiae-tracker-lane-glyph is-kind-${team ? "team" : "none"}`),
    );
    header.appendChild(this.el("span", "minutiae-tracker-team-title", team?.title ?? "No team"));
    header.appendChild(
      this.el("span", "minutiae-tracker-column-count", String(section.initiatives.length)),
    );
    if (!team) return header;

    if (team.description) {
      header.appendChild(this.el("span", "minutiae-tracker-team-desc", team.description));
    }
    const actions = this.el("div", "minutiae-tracker-team-actions");
    const addBtn = this.el("button", "minutiae-tracker-icon-btn", "+");
    addBtn.type = "button";
    addBtn.title = `New initiative in ${team.title}`;
    addBtn.dataset.action = "create-initiative-in-team";
    addBtn.addEventListener("click", () => this.actions.onCreateInitiative({ teamId: team.id }));
    actions.appendChild(addBtn);
    if (this.actions.onEditTeam) {
      const editBtn = this.el("button", "minutiae-tracker-mini-btn", "Edit");
      editBtn.type = "button";
      editBtn.addEventListener("click", () => this.actions.onEditTeam?.(team));
      actions.appendChild(editBtn);
    }
    header.appendChild(actions);
    this.bindContextMenu(
      header,
      this.actions.onContextMenuTeam
        ? (event) => this.actions.onContextMenuTeam?.(team, event)
        : undefined,
    );
    return header;
  }

  private createInitiativeOverviewCard(
    snapshot: TrackerSnapshot,
    initiative: Initiative,
  ): HTMLElement {
    const stats = getInitiativeStats(initiative, snapshot);
    const card = this.el("div", "minutiae-tracker-overview-card");
    this.bindSelectable(card, { kind: "initiative", id: initiative.id });
    this.bindStatusAdvance(card, initiative);
    applyEntityColor(card, resolveInitiativeColor(initiative));

    const top = this.el("div", "minutiae-tracker-overview-card-top");
    top.appendChild(this.el("span", "minutiae-tracker-id", initiative.id));
    top.appendChild(
      this.el(
        "span",
        `minutiae-tracker-entity-status is-${initiative.status}`,
        INITIATIVE_STATUS_META[initiative.status].label,
      ),
    );
    card.appendChild(top);

    card.appendChild(this.el("div", "minutiae-tracker-overview-card-title", initiative.title));
    if (initiative.description) {
      card.appendChild(
        this.el(
          "div",
          "minutiae-tracker-overview-card-desc",
          toPlainSummary(initiative.description),
        ),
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

    card.addEventListener("click", (event) =>
      this.drillDown({ kind: "initiative", initiativeId: initiative.id }, event),
    );
    this.bindContextMenu(
      card,
      this.actions.onContextMenuInitiative
        ? (event) => this.actions.onContextMenuInitiative?.(initiative, event)
        : undefined,
    );
    return card;
  }

  private renderProjectsView(
    snapshot: TrackerSnapshot,
    prevScroll: { left: number; top: number } = { left: 0, top: 0 },
    prevColumnScrollTops?: Map<string, number>,
  ): void {
    const filters = this.getEffectiveProjectFilters();
    const scopedProjects =
      this.scope.kind === "initiative"
        ? getProjectsForInitiative(snapshot, this.scope.initiativeId)
        : snapshot.projects;
    const projects = filterProjects(scopedProjects, snapshot, filters);
    const nestedIssues = this.collectNestedIssues(snapshot, projects);
    if (this.getEffectiveViewMode() === "kanban") {
      this.renderProjectsKanban(snapshot, projects, nestedIssues, prevScroll, prevColumnScrollTops);
    } else {
      this.renderProjectsList(snapshot, projects, nestedIssues);
    }
  }

  private scopedProjectDefaults(): { initiativeId?: string } {
    return this.scope.kind === "initiative" ? { initiativeId: this.scope.initiativeId } : {};
  }

  /** Only an initiative's board lists issues under its projects; elsewhere the map is empty. */
  private collectNestedIssues(
    snapshot: TrackerSnapshot,
    projects: readonly Project[],
  ): NestedIssues {
    if (this.scope.kind !== "initiative") return new Map();
    return new Map(
      projects.map((project) => [project.id, getOpenIssuesForProject(snapshot, project.id)]),
    );
  }

  private createProjectIssueList(issues: readonly Issue[]): HTMLElement {
    const list = this.el("div", "minutiae-tracker-project-issues");
    for (const issue of issues) list.appendChild(this.createProjectIssueCard(issue));
    return list;
  }

  private createProjectIssueCard(issue: Issue): HTMLElement {
    const card = this.el("div", "minutiae-tracker-project-issue");
    this.bindSelectable(card, { kind: "issue", id: issue.id });
    this.bindStatusAdvance(card, issue);
    card.dataset.status = issue.status;

    const meta = ISSUE_STATUS_META[issue.status];
    const badge = this.el(
      "span",
      `minutiae-tracker-card-status-badge is-tone-${meta.tone}`,
      meta.label,
    );
    if (this.actions.onQuickStatusMenu) {
      badge.classList.add("is-clickable");
      badge.title = "Change status";
      badge.addEventListener("click", (event) => {
        event.stopPropagation();
        this.actions.onQuickStatusMenu?.(issue, badge);
      });
    }
    const top = this.el("div", "minutiae-tracker-project-issue-top");
    top.appendChild(badge);
    top.appendChild(this.createPriorityIcon(issue));
    card.appendChild(top);

    const title = this.el("div", "minutiae-tracker-project-issue-title", issue.title);
    title.title = issue.title;
    card.appendChild(title);

    card.addEventListener("click", (event) => {
      event.stopPropagation();
      this.setSelectedItem({ kind: "issue", id: issue.id }, false);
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

  private createAddProjectIssueButton(project: Project): HTMLButtonElement {
    const addBtn = this.el("button", "minutiae-tracker-mini-btn", "+ Issue");
    addBtn.type = "button";
    addBtn.title = `Add issue to ${project.title}`;
    addBtn.dataset.action = "create-project-issue";
    addBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      this.actions.onCreateIssue({ projectId: project.id });
    });
    return addBtn;
  }

  private renderAllStatusesHiddenState(): void {
    const empty = this.el("div", "minutiae-tracker-empty-state");
    empty.appendChild(this.el("div", "minutiae-tracker-empty-title", "All statuses are hidden"));
    const btn = this.el("button", "minutiae-tracker-primary-btn", "Show all statuses");
    btn.type = "button";
    btn.addEventListener("click", () => this.setEffectiveHiddenStatuses([]));
    empty.appendChild(btn);
    this.bodyEl.appendChild(empty);
  }

  private renderProjectsKanban(
    snapshot: TrackerSnapshot,
    projects: readonly Project[],
    nestedIssues: NestedIssues,
    prevScroll: { left: number; top: number } = { left: 0, top: 0 },
    prevColumnScrollTops?: Map<string, number>,
  ): void {
    const visibleStatuses = getVisibleProjectStatuses(this.getEffectiveHiddenStatuses());
    if (visibleStatuses.length === 0) {
      this.renderAllStatusesHiddenState();
      return;
    }

    const grouped = groupProjectsByStatus(projects);
    const lanes = this.resolveProjectLanes(
      snapshot,
      visibleStatuses.flatMap((status) => grouped[status]),
    );
    const activeMobileStatus = this.resolveMobileKanbanStatus(
      this.mobileProjectStatus,
      visibleStatuses,
      (status) => grouped[status].length,
    );
    this.mobileProjectStatus = activeMobileStatus;

    const board = this.el("div", `minutiae-tracker-kanban${lanes ? " is-laned" : ""}`);
    const columnScrollRestores: { el: HTMLElement; top: number }[] = [];
    const initClause = this.getEffectiveProjectFilters().initiative;
    const filteredInitiativeId =
      initClause && initClause.operator === "is" && initClause.values.length === 1
        ? initClause.values[0]
        : null;
    const mobileBar = this.createMobileStatusBar({
      statuses: visibleStatuses.map((status) => ({
        status,
        label: PROJECT_STATUS_META[status].label,
        tone: PROJECT_STATUS_META[status].tone,
        count: grouped[status].length,
      })),
      activeStatus: activeMobileStatus,
      onSelect: (status) => {
        this.mobileProjectStatus = status;
        this.applyMobileKanbanStatus(board, status);
      },
      onAdd: () => {
        const status = this.mobileProjectStatus ?? activeMobileStatus;
        this.actions.onCreateProject({
          initiativeId: filteredInitiativeId,
          ...this.scopedProjectDefaults(),
          status,
        });
      },
      addLabel: "Add project",
    });
    board.appendChild(mobileBar);

    if (lanes) {
      const headerRow = this.el("div", "minutiae-tracker-lane-columns");
      for (const status of visibleStatuses) {
        headerRow.appendChild(this.createProjectKanbanColumn(status, grouped[status].length));
      }
      board.appendChild(headerRow);

      const laneSelections: SelectedTrackerItem[][][] = [];
      for (const lane of lanes) {
        const collapsed = this.collapsedLanes.has(lane.key);
        const laneEl = this.el(
          "section",
          `minutiae-tracker-lane${collapsed ? " is-collapsed" : ""}`,
        );
        laneEl.dataset.laneKey = lane.key;
        laneEl.appendChild(this.createLaneHeader(snapshot, lane, lane.projects.length, collapsed));
        const laneGrouped = groupProjectsByStatus(lane.projects);
        laneEl.dataset.mobileNonEmpty = visibleStatuses
          .filter((status) => laneGrouped[status].length > 0)
          .join(",");
        if (!collapsed) {
          const row = this.el("div", "minutiae-tracker-lane-row");
          for (const status of visibleStatuses) {
            const cell = this.el("div", `${projectColumnClass(status)} minutiae-tracker-lane-cell`);
            cell.dataset.mobileStatus = status;
            cell.appendChild(
              this.createProjectColumnBody(
                snapshot,
                laneGrouped[status],
                status,
                nestedIssues,
                lane.key,
              ),
            );
            row.appendChild(cell);
          }
          laneEl.appendChild(row);
          laneSelections.push(
            visibleStatuses.map((status) =>
              projectSelectionItems(laneGrouped[status], nestedIssues),
            ),
          );
        }
        board.appendChild(laneEl);
      }
      board.appendChild(
        this.el("div", "minutiae-tracker-mobile-lane-empty", "No projects in this status"),
      );
      this.selectionLayout = { kind: "lanes", lanes: laneSelections };
    } else {
      for (const status of visibleStatuses) {
        const body = this.createProjectColumnBody(snapshot, grouped[status], status, nestedIssues);
        const column = this.createProjectKanbanColumn(status, grouped[status].length, body);
        column.dataset.mobileStatus = status;
        board.appendChild(column);
        const savedColumnTop = prevColumnScrollTops?.get(status);
        if (savedColumnTop !== undefined) {
          columnScrollRestores.push({ el: body, top: savedColumnTop });
        }
      }
      this.selectionLayout = {
        kind: "columns",
        columns: visibleStatuses.map((status) =>
          projectSelectionItems(grouped[status], nestedIssues),
        ),
      };
    }

    this.bodyEl.appendChild(board);
    this.applyMobileKanbanStatus(board, activeMobileStatus);
    board.scrollLeft = prevScroll.left;
    board.scrollTop = prevScroll.top;
    for (const entry of columnScrollRestores) {
      entry.el.scrollTop = entry.top;
    }
  }

  /** Null when every project lands in one lane, so a lone header never shows. */
  private resolveProjectLanes(
    snapshot: TrackerSnapshot,
    projects: readonly Project[],
  ): ProjectLane[] | null {
    const lanes = groupProjectsIntoTeamLanes(projects, snapshot);
    return lanes.length > 1 ? lanes : null;
  }

  /** A column header plus, outside lanes, its body; in lanes each row carries its own bodies. */
  private createProjectKanbanColumn(
    status: ProjectStatus,
    projectCount: number,
    body?: HTMLElement,
  ): HTMLElement {
    const meta = PROJECT_STATUS_META[status];
    const column = this.el("section", projectColumnClass(status));
    column.dataset.status = status;

    const header = this.el("div", "minutiae-tracker-column-header");
    const titleWrap = this.el("div", "minutiae-tracker-column-title-wrap");
    titleWrap.appendChild(this.el("span", `minutiae-tracker-status-dot is-tone-${meta.tone}`));
    titleWrap.appendChild(this.el("span", "minutiae-tracker-column-title", meta.label));
    titleWrap.appendChild(this.el("span", "minutiae-tracker-column-count", String(projectCount)));
    header.appendChild(titleWrap);

    const headerActions = this.el("div", "minutiae-tracker-column-actions");
    const hideBtn = this.el("button", "minutiae-tracker-icon-btn minutiae-tracker-col-hide", "−");
    hideBtn.type = "button";
    hideBtn.title = `Hide ${meta.label}`;
    hideBtn.setAttribute("aria-label", `Hide ${meta.label}`);
    hideBtn.dataset.hideStatus = status;
    hideBtn.addEventListener("click", () => this.toggleStatusVisibility("projects", status));
    headerActions.appendChild(hideBtn);

    const initClause = this.getEffectiveProjectFilters().initiative;
    const filteredInitiativeId =
      initClause?.operator === "is" &&
      initClause.values.length === 1 &&
      initClause.values[0] !== "unassigned"
        ? initClause.values[0]
        : null;
    const addBtn = this.el("button", "minutiae-tracker-icon-btn", "+");
    addBtn.type = "button";
    addBtn.title = `Add project to ${meta.label}`;
    addBtn.addEventListener("click", () =>
      this.actions.onCreateProject({
        initiativeId: filteredInitiativeId,
        ...this.scopedProjectDefaults(),
        status,
      }),
    );
    headerActions.appendChild(addBtn);
    header.appendChild(headerActions);
    column.appendChild(header);
    if (body) column.appendChild(body);
    return column;
  }

  private createProjectColumnBody(
    snapshot: TrackerSnapshot,
    projects: readonly Project[],
    status: ProjectStatus,
    nestedIssues: NestedIssues,
    laneKey?: string,
  ): HTMLElement {
    const body = this.el("div", "minutiae-tracker-column-body");
    body.dataset.status = status;
    if (laneKey) body.dataset.laneKey = laneKey;
    this.bindProjectColumnDropZone(body, status);
    for (const project of projects) {
      const card = this.createProjectKanbanCard(snapshot, project, nestedIssues.get(project.id));
      if (laneKey) card.dataset.laneKey = laneKey;
      body.appendChild(card);
    }
    if (projects.length === 0 && !laneKey) {
      body.appendChild(this.el("div", "minutiae-tracker-column-empty", "Drop project here"));
    }
    return body;
  }

  private createProjectKanbanCard(
    snapshot: TrackerSnapshot,
    project: Project,
    nestedIssues?: readonly Issue[],
  ): HTMLElement {
    const stats = getProjectStats(project, snapshot);
    const parentInitiative = this.resolveShownInitiative(snapshot, project);
    const card = this.el("article", "minutiae-tracker-card minutiae-tracker-project-card");
    card.draggable = true;
    this.bindSelectable(card, { kind: "project", id: project.id });
    this.bindStatusAdvance(card, project);
    card.dataset.status = project.status;
    applyEntityColor(card, resolveProjectColor(project, snapshot.initiatives));

    card.addEventListener("dragstart", (event) => {
      this.draggingItem = {
        kind: "project",
        id: project.id,
        laneKey: card.dataset.laneKey,
      };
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
    const topLeft = this.el("div", "minutiae-tracker-card-top-left");
    if (parentInitiative) {
      topLeft.appendChild(this.createInitiativeRef(parentInitiative, { glyph: false }));
    }
    topLeft.appendChild(this.el("span", "minutiae-tracker-id", project.id));
    top.appendChild(topLeft);

    const topRight = this.el("div", "minutiae-tracker-card-top-right");
    if (this.actions.onQuickStatusMenu) {
      topRight.appendChild(
        this.createCardStatusButton(
          project,
          PROJECT_STATUS_META[project.status].label,
          PROJECT_STATUS_META[project.status].tone,
        ),
      );
    }
    if (nestedIssues) topRight.appendChild(this.createAddProjectIssueButton(project));
    const editBtn = this.el("button", "minutiae-tracker-mini-btn", "Edit");
    editBtn.type = "button";
    editBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      this.actions.onEditProject(project);
    });
    topRight.appendChild(editBtn);
    top.appendChild(topRight);
    card.appendChild(top);

    card.appendChild(this.el("div", "minutiae-tracker-card-title", project.title));

    if (project.description) {
      card.appendChild(
        this.el("div", "minutiae-tracker-overview-card-desc", toPlainSummary(project.description)),
      );
    }

    card.appendChild(this.createProgressBar(stats.progressPercent));
    card.appendChild(
      this.el(
        "div",
        "minutiae-tracker-overview-card-meta",
        `${stats.done}/${stats.total} done (${stats.progressPercent}%)`,
      ),
    );
    if (nestedIssues && nestedIssues.length > 0) {
      card.appendChild(this.createProjectIssueList(nestedIssues));
    }

    card.addEventListener("click", (event) =>
      this.drillDown({ kind: "project", projectId: project.id }, event),
    );
    this.bindContextMenu(
      card,
      this.actions.onContextMenuProject
        ? (event) => this.actions.onContextMenuProject?.(project, event)
        : undefined,
    );

    return card;
  }

  /** An initiative's own board does not repeat the initiative on every project. */
  private resolveShownInitiative(snapshot: TrackerSnapshot, project: Project): Initiative | null {
    return this.scope.kind === "initiative"
      ? null
      : resolveInitiativeForProject(project, snapshot.initiatives);
  }

  private bindProjectColumnDropZone(columnBody: HTMLElement, status: ProjectStatus): void {
    columnBody.addEventListener("dragover", (event) => {
      if (!this.isInDraggedLane(columnBody)) return;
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
      if (!this.isInDraggedLane(columnBody)) {
        this.draggingItem = null;
        this.dropIndicator = null;
        this.clearDropHighlights();
        return;
      }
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
      const hasNoLaneNeighbor = columnBody.dataset.laneKey !== undefined && visibleIds.length === 0;
      if (hasNoLaneNeighbor) {
        const currentStatus = this.store
          .getSnapshot()
          .projects.find((project) => project.id === draggedId)?.status;
        if (currentStatus !== status) {
          this.runAsync(() => this.store.moveProject(draggedId, status));
        }
        return;
      }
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

  private renderProjectsList(
    snapshot: TrackerSnapshot,
    projects: readonly Project[],
    nestedIssues: NestedIssues,
  ): void {
    const visibleStatuses = getVisibleProjectStatuses(this.getEffectiveHiddenStatuses());
    if (visibleStatuses.length === 0) {
      this.renderAllStatusesHiddenState();
      return;
    }

    const visibleSet = new Set<ProjectStatus>(visibleStatuses);
    const visibleProjects = projects.filter((p) => visibleSet.has(p.status));
    const listWrap = this.el("div", "minutiae-tracker-list");

    if (visibleProjects.length === 0) {
      const empty = this.el("div", "minutiae-tracker-empty-state");
      empty.appendChild(
        this.el(
          "div",
          "minutiae-tracker-empty-title",
          hasActiveProjectFilters(this.getEffectiveProjectFilters())
            ? "No matching projects"
            : "No projects yet",
        ),
      );
      if (!hasActiveProjectFilters(this.getEffectiveProjectFilters())) {
        const btn = this.el("button", "minutiae-tracker-primary-btn", "+ New Project");
        btn.type = "button";
        btn.addEventListener("click", () =>
          this.actions.onCreateProject(this.scopedProjectDefaults()),
        );
        empty.appendChild(btn);
      }
      listWrap.appendChild(empty);
      this.bodyEl.appendChild(listWrap);
      return;
    }

    const lanes = this.resolveProjectLanes(snapshot, visibleProjects);
    const ordered: Project[] = [];
    if (!lanes) {
      ordered.push(
        ...this.appendListProjects(
          listWrap,
          snapshot,
          visibleProjects,
          visibleStatuses,
          nestedIssues,
        ),
      );
    } else {
      for (const lane of lanes) {
        const collapsed = this.collapsedLanes.has(lane.key);
        const laneEl = this.el(
          "section",
          `minutiae-tracker-lane minutiae-tracker-list-lane${collapsed ? " is-collapsed" : ""}`,
        );
        laneEl.dataset.laneKey = lane.key;
        laneEl.appendChild(this.createLaneHeader(snapshot, lane, lane.projects.length, collapsed));
        if (!collapsed) {
          const laneBody = this.el("div", "minutiae-tracker-list-lane-body");
          ordered.push(
            ...this.appendListProjects(
              laneBody,
              snapshot,
              lane.projects,
              visibleStatuses,
              nestedIssues,
            ),
          );
          laneEl.appendChild(laneBody);
        }
        listWrap.appendChild(laneEl);
      }
    }
    this.selectionLayout = {
      kind: "list",
      items: projectSelectionItems(ordered, nestedIssues),
    };

    this.bodyEl.appendChild(listWrap);
  }

  /** Returns the projects in the order they were rendered. */
  private appendListProjects(
    parent: HTMLElement,
    snapshot: TrackerSnapshot,
    projects: readonly Project[],
    visibleStatuses: readonly ProjectStatus[],
    nestedIssues: NestedIssues,
  ): Project[] {
    const grouped = groupProjectsByStatus(projects);
    for (const status of visibleStatuses) {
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
        this.actions.onCreateProject({ ...this.scopedProjectDefaults(), status }),
      );
      header.appendChild(addBtn);
      section.appendChild(header);

      for (const project of groupProjects) {
        const issues = nestedIssues.get(project.id);
        section.appendChild(this.createProjectListRow(snapshot, project, issues !== undefined));
        if (issues && issues.length > 0) section.appendChild(this.createProjectIssueList(issues));
      }
      parent.appendChild(section);
    }
    return visibleStatuses.flatMap((status) => grouped[status]);
  }

  private createProjectListRow(
    snapshot: TrackerSnapshot,
    project: Project,
    canAddIssue: boolean,
  ): HTMLElement {
    const stats = getProjectStats(project, snapshot);
    const parentInitiative = this.resolveShownInitiative(snapshot, project);
    const row = this.el("div", "minutiae-tracker-list-row");
    this.bindSelectable(row, { kind: "project", id: project.id });
    this.bindStatusAdvance(row, project);
    applyEntityColor(row, resolveProjectColor(project, snapshot.initiatives));

    const statusSelect = this.createChoiceSelect({
      className: "minutiae-tracker-inline-select",
      ariaLabel: `Status for ${project.id}`,
      choices: PROJECT_STATUS_CHOICES,
      selected: project.status,
      onChange: (status) => this.runAsync(() => this.store.updateProject(project.id, { status })),
    });
    row.appendChild(statusSelect);

    row.appendChild(this.el("span", "minutiae-tracker-id", project.id));
    row.appendChild(this.el("span", "minutiae-tracker-list-title", project.title));

    const metaWrap = this.el("div", "minutiae-tracker-list-meta");
    if (parentInitiative) {
      const initBtn = this.createInitiativeRef(parentInitiative);
      metaWrap.appendChild(initBtn);
    }
    metaWrap.appendChild(
      this.el(
        "span",
        "minutiae-tracker-id",
        `${stats.done}/${stats.total} (${stats.progressPercent}%)`,
      ),
    );
    if (canAddIssue) metaWrap.appendChild(this.createAddProjectIssueButton(project));
    const editBtn = this.el("button", "minutiae-tracker-mini-btn", "Edit");
    editBtn.type = "button";
    editBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      this.actions.onEditProject(project);
    });
    metaWrap.appendChild(editBtn);
    row.appendChild(metaWrap);

    row.addEventListener("click", (event) =>
      this.drillDown({ kind: "project", projectId: project.id }, event),
    );
    this.bindContextMenu(
      row,
      this.actions.onContextMenuProject
        ? (event) => this.actions.onContextMenuProject?.(project, event)
        : undefined,
    );
    return row;
  }

  private createProgressBar(percent: number): HTMLElement {
    const track = this.el("div", "minutiae-tracker-progress");
    const fill = this.el("div", "minutiae-tracker-progress-fill");
    fill.style.width = `${Math.max(0, Math.min(100, percent))}%`;
    track.appendChild(fill);
    return track;
  }

  /** Null when sub-grouping is off or every issue lands in one lane, so a lone header never shows. */
  private resolveIssueLanes(
    snapshot: TrackerSnapshot,
    issues: readonly Issue[],
  ): IssueLane[] | null {
    const { subGroup } = this.getActiveView();
    if (subGroup === "none") return null;
    const lanes = groupIssuesIntoLanes(issues, snapshot, subGroup);
    return lanes.length > 1 ? lanes : null;
  }

  private renderKanban(
    snapshot: TrackerSnapshot,
    issues: readonly Issue[],
    prevScroll: { left: number; top: number } = { left: 0, top: 0 },
    prevColumnScrollTops?: Map<string, number>,
  ): void {
    const visibleStatuses = new Set(getVisibleIssueStatuses(this.getEffectiveHiddenStatuses()));
    const statuses: KanbanStatus[] = KANBAN_ISSUE_COLUMNS.filter((status) =>
      visibleStatuses.has(status),
    );
    if (visibleStatuses.has("done")) statuses.push("done");
    if (statuses.length === 0) {
      this.renderAllStatusesHiddenState();
      return;
    }

    const grouped = groupIssuesByStatus(issues);
    const renderedStatuses = new Set<IssueStatus>(statuses);
    if (renderedStatuses.has("todo") && visibleStatuses.has("paused"))
      renderedStatuses.add("paused");
    const lanes = this.resolveIssueLanes(
      snapshot,
      issues.filter((issue) => renderedStatuses.has(issue.status)),
    );
    const issueCountForColumn = (status: KanbanStatus): number =>
      status === "todo" && visibleStatuses.has("paused")
        ? grouped.todo.length + grouped.paused.length
        : grouped[status].length;
    const activeMobileStatus = this.resolveMobileKanbanStatus(
      this.mobileIssueStatus,
      statuses,
      issueCountForColumn,
    );
    this.mobileIssueStatus = activeMobileStatus;

    const board = this.el("div", `minutiae-tracker-kanban${lanes ? " is-laned" : ""}`);
    const mobileBar = this.createMobileStatusBar({
      statuses: statuses.map((status) => ({
        status,
        label:
          status === "todo" && visibleStatuses.has("paused") && grouped.paused.length > 0
            ? `${ISSUE_STATUS_META.todo.label}/${ISSUE_STATUS_META.paused.label}`
            : ISSUE_STATUS_META[status].label,
        tone: status === "done" ? "done" : ISSUE_STATUS_META[status].tone,
        count: issueCountForColumn(status),
      })),
      activeStatus: activeMobileStatus,
      onSelect: (status) => {
        this.mobileIssueStatus = status;
        this.applyMobileKanbanStatus(board, status);
      },
      onAdd: () => {
        const status = this.mobileIssueStatus ?? activeMobileStatus;
        const projectId = this.scope.kind === "project" ? this.scope.projectId : null;
        this.actions.onCreateIssue({ status, projectId });
      },
      addLabel: "Add issue",
    });
    board.appendChild(mobileBar);

    const laneSelections: SelectedTrackerItem[][][] = [];
    const collectSelectable = (cells: readonly KanbanCell[]) => {
      laneSelections.push(
        cells.map((cell) =>
          cell.selectable.map((issue) => ({ kind: "issue" as const, id: issue.id })),
        ),
      );
    };
    const columnScrollRestores: { el: HTMLElement; top: number }[] = [];

    if (lanes) {
      const renderedLanes = lanes.map((lane) => {
        const collapsed = this.collapsedLanes.has(lane.key);
        const cells = collapsed
          ? null
          : this.createKanbanCells(snapshot, lane.issues, statuses, visibleStatuses, lane.key);
        return { lane, collapsed, cells };
      });
      const shownDoneCount = renderedLanes.reduce((sum, entry) => {
        if (entry.cells) {
          const doneCell = entry.cells.find((cell) => cell.status === "done");
          return sum + (doneCell?.selectable.length ?? 0);
        }
        return (
          sum +
          selectRecentDoneIssues(entry.lane.issues.filter((issue) => issue.status === "done"))
            .length
        );
      }, 0);

      const headerRow = this.el("div", "minutiae-tracker-lane-columns");
      for (const status of statuses) {
        headerRow.appendChild(
          this.createKanbanColumn(status, grouped, visibleStatuses, undefined, shownDoneCount),
        );
      }
      board.appendChild(headerRow);
      for (const { lane, collapsed, cells } of renderedLanes) {
        const laneEl = this.el(
          "section",
          `minutiae-tracker-lane${collapsed ? " is-collapsed" : ""}`,
        );
        laneEl.dataset.laneKey = lane.key;
        laneEl.dataset.mobileNonEmpty = statuses
          .filter((status) =>
            lane.issues.some((issue) =>
              status === "todo" && visibleStatuses.has("paused")
                ? issue.status === "todo" || issue.status === "paused"
                : issue.status === status,
            ),
          )
          .join(",");
        laneEl.appendChild(this.createLaneHeader(snapshot, lane, lane.issues.length, collapsed));
        if (cells) {
          const row = this.el("div", "minutiae-tracker-lane-row");
          for (const cell of cells) {
            const scrollCapped =
              cell.status === "done" && cell.selectable.length >= KANBAN_DONE_LANE_SCROLL_THRESHOLD;
            const cellEl = this.el(
              "div",
              `${kanbanColumnClass(cell.status)} minutiae-tracker-lane-cell${scrollCapped ? " is-scroll-capped" : ""}`,
            );
            cellEl.dataset.mobileStatus = cell.status;
            cellEl.appendChild(cell.body);
            row.appendChild(cellEl);
          }
          laneEl.appendChild(row);
          collectSelectable(cells);
        }
        board.appendChild(laneEl);
      }
      board.appendChild(
        this.el("div", "minutiae-tracker-mobile-lane-empty", "No issues in this status"),
      );
    } else {
      const cells = this.createKanbanCells(snapshot, issues, statuses, visibleStatuses);
      const shownDoneCount = cells.find((cell) => cell.status === "done")?.selectable.length ?? 0;
      for (const cell of cells) {
        const column = this.createKanbanColumn(
          cell.status,
          grouped,
          visibleStatuses,
          cell.body,
          shownDoneCount,
        );
        column.dataset.mobileStatus = cell.status;
        board.appendChild(column);
        const savedTop = prevColumnScrollTops?.get(cell.status);
        if (savedTop !== undefined) columnScrollRestores.push({ el: cell.body, top: savedTop });
      }
      collectSelectable(cells);
    }

    this.selectionLayout = lanes
      ? { kind: "lanes", lanes: laneSelections }
      : { kind: "columns", columns: laneSelections[0] ?? [] };
    this.bodyEl.appendChild(board);
    this.applyMobileKanbanStatus(board, activeMobileStatus);
    board.scrollLeft = prevScroll.left;
    board.scrollTop = prevScroll.top;
    for (const entry of columnScrollRestores) {
      entry.el.scrollTop = entry.top;
    }
  }

  /** A column header plus, outside lanes, its body; in lanes each row carries its own bodies. */
  private createKanbanColumn(
    status: KanbanStatus,
    grouped: Record<IssueStatus, Issue[]>,
    visibleStatuses: ReadonlySet<IssueStatus>,
    body?: HTMLElement,
    shownDoneCount = grouped.done.length,
  ): HTMLElement {
    const column = this.el("section", kanbanColumnClass(status));
    column.dataset.status = status;
    const header = this.el("div", "minutiae-tracker-column-header");
    const titleWrap = this.el("div", "minutiae-tracker-column-title-wrap");

    if (status === "done") {
      titleWrap.appendChild(this.el("span", "minutiae-tracker-done-glyph"));
      titleWrap.appendChild(
        this.el("span", "minutiae-tracker-column-title", ISSUE_STATUS_META.done.label),
      );
      titleWrap.appendChild(
        this.el("span", "minutiae-tracker-column-count", String(grouped.done.length)),
      );
    } else {
      const pausedCount =
        status === "todo" && visibleStatuses.has("paused") ? grouped.paused.length : 0;
      const meta = ISSUE_STATUS_META[status];
      const title =
        pausedCount > 0 ? `${meta.label}/${ISSUE_STATUS_META.paused.label}` : meta.label;
      titleWrap.appendChild(this.el("span", `minutiae-tracker-status-dot is-tone-${meta.tone}`));
      titleWrap.appendChild(this.el("span", "minutiae-tracker-column-title", title));
      titleWrap.appendChild(
        this.el(
          "span",
          "minutiae-tracker-column-count",
          String(grouped[status].length + pausedCount),
        ),
      );
    }
    header.appendChild(titleWrap);
    const headerActions = this.el("div", "minutiae-tracker-column-actions");
    headerActions.appendChild(this.createHideStatusButton(status));
    headerActions.appendChild(this.createAddIssueButton(status));
    header.appendChild(headerActions);
    column.appendChild(header);

    if (body) column.appendChild(body);
    if (status === "done") {
      const footer = this.createDoneColumnFooter(grouped.done.length, shownDoneCount);
      if (footer) column.appendChild(footer);
    }
    return column;
  }

  private createKanbanCells(
    snapshot: TrackerSnapshot,
    issues: readonly Issue[],
    statuses: readonly KanbanStatus[],
    visibleStatuses: ReadonlySet<IssueStatus>,
    laneKey?: string,
  ): KanbanCell[] {
    const grouped = groupIssuesByStatus(issues);
    const groupByProject = this.getGroupIssuesByProject() && this.canGroupIssuesByProject();
    const laneShowsInitiative =
      laneKey !== undefined && this.getActiveView().subGroup === "initiative";
    const pausedIssues = visibleStatuses.has("paused")
      ? sortIssues(grouped.paused, "priority")
      : [];
    const showProjectRef = !groupByProject && this.scope.kind !== "project";
    const loosePlacement: CardProjectPlacement = this.scope.kind === "project" ? "none" : "meta";

    return statuses.map((status) => {
      const body = this.el("div", "minutiae-tracker-column-body");
      body.dataset.status = status;
      if (laneKey) body.dataset.laneKey = laneKey;
      let selectableIssues: Issue[];

      if (status === "done") {
        this.bindColumnDropZone(body, "done", false);
        selectableIssues = selectRecentDoneIssues(grouped.done);
        this.appendDoneDays(body, snapshot, selectableIssues, loosePlacement);
        if (selectableIssues.length === 0 && !laneKey) {
          body.appendChild(
            this.el(
              "div",
              "minutiae-tracker-done-empty",
              grouped.done.length > 0
                ? "No issues completed in the last 2 weeks"
                : "Drop an issue here to complete it",
            ),
          );
        }
      } else {
        this.bindColumnDropZone(body, status, true);
        const looseIssues = status === "todo" ? pausedIssues : [];
        const projectGroups: ProjectIssueGroup[] = groupByProject
          ? groupIssuesByProject(sortIssues(grouped[status], "priority"), snapshot.projects)
          : [{ project: null, issues: grouped[status] }];

        for (const issue of looseIssues) {
          const card = this.createKanbanCard(snapshot, issue, loosePlacement);
          card.dataset.groupKey = LOOSE_DROP_BAND;
          body.appendChild(card);
        }
        for (const group of projectGroups) {
          if (group.project) {
            const initiative = laneShowsInitiative
              ? null
              : this.resolveShownInitiative(snapshot, group.project);
            body.appendChild(
              this.createProjectIssueGroup(
                snapshot,
                status,
                group.project,
                initiative,
                group.issues,
              ),
            );
            continue;
          }
          for (const issue of group.issues) {
            const card = this.createKanbanCard(snapshot, issue, showProjectRef ? "footer" : "none");
            if (groupByProject) card.dataset.groupKey = dropBandKey(null, issue.priority);
            body.appendChild(card);
          }
        }
        if (grouped[status].length + looseIssues.length === 0 && !laneKey) {
          body.appendChild(this.el("div", "minutiae-tracker-column-empty", "Drop issue here"));
        }
        selectableIssues = [
          ...looseIssues,
          ...projectGroups
            .filter(
              (group) =>
                !group.project ||
                !this.collapsedProjectGroups.has(projectGroupKey(status, group.project.id)),
            )
            .flatMap((group) => group.issues),
        ];
      }

      if (laneKey) {
        for (const card of Array.from(body.querySelectorAll(".minutiae-tracker-card"))) {
          (card as HTMLElement).dataset.laneKey = laneKey;
        }
      }
      return { status, body, selectable: selectableIssues };
    });
  }

  private createLaneHeader(
    snapshot: TrackerSnapshot,
    lane: HierarchyLane,
    itemCount: number,
    collapsed: boolean,
  ): HTMLElement {
    const title = laneTitle(lane);
    const header = this.el("div", "minutiae-tracker-lane-header");
    if (lane.kind === "initiative" && lane.entity) {
      applyEntityColor(header, resolveInitiativeColor(lane.entity));
    } else if (lane.kind === "project" && lane.entity) {
      applyEntityColor(header, resolveProjectColor(lane.entity, snapshot.initiatives));
    }
    const toggleCollapsed = () => {
      if (collapsed) this.collapsedLanes.delete(lane.key);
      else this.collapsedLanes.add(lane.key);
      this.renderBody(this.store.getSnapshot());
    };
    header.addEventListener("click", toggleCollapsed);

    const toggleBtn = this.el("button", "minutiae-tracker-lane-toggle");
    toggleBtn.type = "button";
    toggleBtn.dataset.action = "toggle-lane";
    toggleBtn.setAttribute("aria-expanded", String(!collapsed));
    toggleBtn.setAttribute("aria-label", `${collapsed ? "Expand" : "Collapse"} ${title}`);
    toggleBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      toggleCollapsed();
    });
    header.appendChild(toggleBtn);
    header.appendChild(
      this.el("span", `minutiae-tracker-lane-glyph is-kind-${lane.entity ? lane.kind : "none"}`),
    );

    const scope = laneScope(lane);
    if (scope) {
      const titleBtn = this.el("button", "minutiae-tracker-lane-title", title);
      titleBtn.type = "button";
      titleBtn.title = `Open ${title}`;
      titleBtn.addEventListener("click", (event) => {
        event.stopPropagation();
        this.drillDown(scope, event);
      });
      header.appendChild(titleBtn);
    } else {
      header.appendChild(this.el("span", "minutiae-tracker-lane-title", title));
    }
    header.appendChild(this.el("span", "minutiae-tracker-column-count", String(itemCount)));

    this.bindContextMenu(header, this.laneContextMenuHandler(lane));
    return header;
  }

  private laneContextMenuHandler(lane: HierarchyLane): ((event: MouseEvent) => void) | undefined {
    if (lane.kind === "team" && lane.entity && this.actions.onContextMenuTeam) {
      const team = lane.entity;
      return (event) => this.actions.onContextMenuTeam?.(team, event);
    }
    if (lane.kind === "initiative" && lane.entity && this.actions.onContextMenuInitiative) {
      const initiative = lane.entity;
      return (event) => this.actions.onContextMenuInitiative?.(initiative, event);
    }
    if (lane.kind === "project" && lane.entity && this.actions.onContextMenuProject) {
      const project = lane.entity;
      return (event) => this.actions.onContextMenuProject?.(project, event);
    }
    return undefined;
  }

  private createHideStatusButton(status: IssueStatus): HTMLButtonElement {
    const label = ISSUE_STATUS_META[status].label;
    const hideBtn = this.el("button", "minutiae-tracker-icon-btn minutiae-tracker-col-hide", "−");
    hideBtn.type = "button";
    hideBtn.title = `Hide ${label}`;
    hideBtn.setAttribute("aria-label", `Hide ${label}`);
    hideBtn.dataset.hideStatus = status;
    hideBtn.addEventListener("click", () => this.toggleStatusVisibility("issues", status));
    return hideBtn;
  }

  private createAddIssueButton(status: IssueStatus): HTMLButtonElement {
    const addBtn = this.el("button", "minutiae-tracker-icon-btn", "+");
    addBtn.type = "button";
    addBtn.title = `Add issue to ${ISSUE_STATUS_META[status].label}`;
    const projectId = this.scope.kind === "project" ? this.scope.projectId : null;
    addBtn.addEventListener("click", () => this.actions.onCreateIssue({ status, projectId }));
    return addBtn;
  }

  /** Same slot as a workflow column, drawn as a log of completed rows grouped by day. */
  private appendDoneDays(
    body: HTMLElement,
    snapshot: TrackerSnapshot,
    recentDone: readonly Issue[],
    projectPlacement: CardProjectPlacement,
  ): void {
    for (const day of groupIssuesByCompletionDay(recentDone)) {
      const dayHeader = this.el("div", "minutiae-tracker-done-day");
      dayHeader.dataset.day = String(day.dayStart);
      dayHeader.appendChild(
        this.el("span", "minutiae-tracker-done-day-label", formatMonthDay(day.dayStart)),
      );
      dayHeader.appendChild(
        this.el(
          "span",
          "minutiae-tracker-done-day-weekday",
          new Date(day.dayStart).toLocaleDateString(undefined, { weekday: "short" }),
        ),
      );
      dayHeader.appendChild(
        this.el("span", "minutiae-tracker-done-day-count", String(day.issues.length)),
      );
      body.appendChild(dayHeader);
      for (const issue of day.issues) {
        const item = this.createKanbanCard(snapshot, issue, projectPlacement);
        item.dataset.groupKey = LOOSE_DROP_BAND;
        body.appendChild(item);
      }
    }
  }

  private createDoneColumnFooter(doneCount: number, shownDoneCount: number): HTMLElement | null {
    if (!this.actions.onShowIssueArchive || doneCount <= shownDoneCount) return null;
    const footer = this.el("div", "minutiae-tracker-done-footer");
    footer.appendChild(
      this.createArchiveButton("done", "minutiae-tracker-done-link", `View all ${doneCount}`),
    );
    return footer;
  }

  /** Canceled has no Kanban column, so the header carries its count. */
  private createCanceledLink(snapshot: TrackerSnapshot): HTMLButtonElement | null {
    if (
      !this.actions.onShowIssueArchive ||
      this.getActiveBoardKind() !== "issues" ||
      this.getEffectiveViewMode() !== "kanban" ||
      this.getEffectiveHiddenStatuses().includes("canceled")
    ) {
      return null;
    }
    const canceledCount = this.selectBoardIssues(
      snapshot,
      this.scope,
      this.getEffectiveIssueFilters(),
    ).filter((issue) => issue.status === "canceled").length;
    if (canceledCount === 0) return null;
    return this.createArchiveButton(
      "canceled",
      "minutiae-tracker-canceled-link",
      `${ISSUE_STATUS_META.canceled.label} ${canceledCount}`,
    );
  }

  private createArchiveButton(
    status: ArchivedIssueStatus,
    className: string,
    text: string,
  ): HTMLButtonElement {
    const btn = this.el("button", className, text);
    btn.type = "button";
    btn.dataset.archiveStatus = status;
    btn.addEventListener("click", () => this.openIssueArchive(status));
    return btn;
  }

  private openIssueArchive(status: ArchivedIssueStatus): void {
    const scope = this.scope;
    const filters = cloneIssueFilters(this.getEffectiveIssueFilters());
    this.actions.onShowIssueArchive?.({
      status,
      getIssues: () => {
        const matching = this.selectBoardIssues(this.store.getSnapshot(), scope, filters).filter(
          (issue) => issue.status === status,
        );
        return status === "done"
          ? sortIssuesByCompletion(matching)
          : sortIssues(matching, "updated");
      },
    });
  }

  private selectBoardIssues(
    snapshot: TrackerSnapshot,
    scope: TrackerScope,
    filters: IssueFilterState,
  ): Issue[] {
    return filterIssues(getIssuesInScope(snapshot, scope), snapshot, filters);
  }

  private createProjectIssueGroup(
    snapshot: TrackerSnapshot,
    status: IssueStatus,
    project: Project,
    initiative: Initiative | null,
    issues: readonly Issue[],
  ): HTMLElement {
    const key = projectGroupKey(status, project.id);
    const collapsed = this.collapsedProjectGroups.has(key);
    const statusMeta = PROJECT_STATUS_META[project.status];
    const group = this.el(
      "div",
      `minutiae-tracker-project-group is-tone-${statusMeta.tone}${collapsed ? " is-collapsed" : ""}`,
    );
    group.dataset.projectGroup = project.id;
    applyEntityColor(group, resolveProjectColor(project, snapshot.initiatives));

    const toggleCollapsed = () => {
      if (collapsed) this.collapsedProjectGroups.delete(key);
      else this.collapsedProjectGroups.add(key);
      this.renderBody(this.store.getSnapshot());
    };

    const header = this.el("div", "minutiae-tracker-project-group-header");
    header.title = [initiative?.title, project.title, statusMeta.label].filter(Boolean).join(" · ");
    header.setAttribute("aria-expanded", String(!collapsed));
    header.addEventListener("click", toggleCollapsed);
    this.bindContextMenu(
      header,
      this.actions.onContextMenuProject
        ? (event) => this.actions.onContextMenuProject?.(project, event)
        : undefined,
    );
    header.appendChild(this.el("span", "minutiae-tracker-project-glyph"));
    if (initiative) header.appendChild(this.createInitiativeRef(initiative, { glyph: false }));

    const titleBtn = this.el("button", "minutiae-tracker-project-group-title", project.title);
    titleBtn.type = "button";
    titleBtn.title = `Show only ${project.title}`;
    titleBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      this.drillDown({ kind: "project", projectId: project.id }, event);
    });
    header.appendChild(titleBtn);

    const statusIcon = this.el(
      "span",
      `minutiae-tracker-status-dot minutiae-tracker-project-group-status is-tone-${statusMeta.tone}`,
    );
    statusIcon.title = statusMeta.label;
    statusIcon.setAttribute("aria-label", statusMeta.label);
    header.appendChild(statusIcon);

    const addBtn = this.el(
      "button",
      "minutiae-tracker-icon-btn minutiae-tracker-project-group-add",
      "+",
    );
    addBtn.type = "button";
    addBtn.dataset.action = "create-project-group-issue";
    addBtn.title = `Add issue to ${project.title}`;
    addBtn.setAttribute("aria-label", addBtn.title);
    addBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      this.actions.onCreateIssue({ status, projectId: project.id });
    });
    header.appendChild(addBtn);
    group.appendChild(header);

    if (!collapsed) {
      const children = this.el("div", "minutiae-tracker-project-group-children");
      for (const issue of issues) {
        const card = this.createKanbanCard(snapshot, issue, "none");
        card.dataset.groupKey = dropBandKey(project.id, issue.priority);
        children.appendChild(card);
      }
      group.appendChild(children);
    }
    return group;
  }

  private createKanbanCard(
    snapshot: TrackerSnapshot,
    issue: Issue,
    projectPlacement: CardProjectPlacement,
  ): HTMLElement {
    const isDone = issue.status === "done";
    const card = this.el("article", "minutiae-tracker-card");
    card.draggable = true;
    this.bindSelectable(card, { kind: "issue", id: issue.id });
    this.bindStatusAdvance(card, issue);
    card.dataset.status = issue.status;

    card.addEventListener("dragstart", (event) => {
      this.draggingItem = {
        kind: "issue",
        id: issue.id,
        groupKey: card.dataset.groupKey,
        laneKey: card.dataset.laneKey,
      };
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

    const project =
      projectPlacement === "none" ? null : resolveProjectForIssue(issue, snapshot.projects);
    const metaProject = projectPlacement === "meta" ? project : null;
    if (metaProject || issue.status === "paused") {
      const meta = this.el("div", "minutiae-tracker-card-meta");
      if (issue.status === "paused") {
        meta.appendChild(
          this.el(
            "span",
            "minutiae-tracker-card-status-badge is-tone-warning",
            ISSUE_STATUS_META.paused.label,
          ),
        );
      }
      if (metaProject) {
        const name = this.el("span", "minutiae-tracker-card-project", metaProject.title);
        name.title = metaProject.title;
        applyEntityColor(name, resolveProjectColor(metaProject, snapshot.initiatives));
        meta.appendChild(name);
      }
      card.appendChild(meta);
    }

    const top = this.el("div", "minutiae-tracker-card-top minutiae-tracker-issue-card-top");
    top.appendChild(this.el("div", "minutiae-tracker-card-title", issue.title));
    if (this.actions.onQuickStatusMenu) {
      top.appendChild(
        this.createCardStatusButton(
          issue,
          ISSUE_STATUS_META[issue.status].label,
          ISSUE_STATUS_META[issue.status].tone,
        ),
      );
    }
    card.appendChild(top);

    const date = resolveIssueCardDate(issue);
    if (isDone) {
      if (date) {
        const footer = this.el("div", "minutiae-tracker-card-footer");
        footer.appendChild(this.createIssueCardDate(date));
        card.appendChild(footer);
      }
    } else {
      const footer = this.el("div", "minutiae-tracker-card-footer");
      footer.appendChild(this.createPriorityIcon(issue));
      if (date) footer.appendChild(this.createIssueCardDate(date));
      if (projectPlacement === "footer" && project) {
        footer.appendChild(this.createProjectRef(project, snapshot));
      }
      card.appendChild(footer);
      if (issue.labels.length > 0) {
        const labels = this.el("div", "minutiae-tracker-card-labels");
        for (const label of issue.labels) labels.appendChild(this.createLabelPill(label));
        card.appendChild(labels);
      }
    }

    card.addEventListener("click", () => {
      this.setSelectedItem({ kind: "issue", id: issue.id }, false);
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

  /** An unordered column only takes status changes; its cards are not positioned. */
  private bindColumnDropZone(columnBody: HTMLElement, status: IssueStatus, ordered: boolean): void {
    columnBody.addEventListener("dragover", (event) => {
      if (!this.isInDraggedLane(columnBody)) return;
      event.preventDefault();
      if (event.dataTransfer) {
        event.dataTransfer.dropEffect = "move";
      }
      if (!ordered) {
        this.clearDropHighlights();
        columnBody.classList.add("is-drag-over");
        return;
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
      if (!this.isInDraggedLane(columnBody)) {
        this.draggingItem = null;
        this.dropIndicator = null;
        this.clearDropHighlights();
        return;
      }
      const draggedId =
        (this.draggingItem?.kind === "issue" ? this.draggingItem.id : null) ??
        event.dataTransfer?.getData("text/plain")?.trim() ??
        "";
      const visibleIds = this.getDropCandidateCards(columnBody, "issueId")
        .map((card) => card.dataset.issueId ?? "")
        .filter((id) => id.length > 0 && id !== draggedId);
      const targetIndex =
        this.dropIndicator && this.dropIndicator.status === status
          ? this.dropIndicator.index
          : this.computeDropIndex(columnBody, event.clientY, "issueId");
      const changesStatusOnly =
        !ordered || (this.draggingItem?.groupKey !== undefined && visibleIds.length === 0);
      this.draggingItem = null;
      this.dropIndicator = null;
      this.clearDropHighlights();

      if (!draggedId) return;
      if (changesStatusOnly) {
        const currentStatus = this.store
          .getSnapshot()
          .issues.find((issue) => issue.id === draggedId)?.status;
        const homeColumn = currentStatus === "paused" ? "todo" : currentStatus;
        if (homeColumn !== status) {
          this.runAsync(() => this.store.moveIssue(draggedId, status));
        }
        return;
      }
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

  private isInDraggedLane(columnBody: HTMLElement): boolean {
    return (this.draggingItem?.laneKey ?? "") === (columnBody.dataset.laneKey ?? "");
  }

  private computeDropIndex(
    columnBody: HTMLElement,
    clientY: number,
    dataKey: "issueId" | "projectId",
  ): number {
    const cards = this.getDropCandidateCards(columnBody, dataKey);
    if (cards.length === 0) return 0;

    for (let i = 0; i < cards.length; i += 1) {
      const rect = cards[i].getBoundingClientRect();
      const midpoint = rect.top + rect.height / 2;
      if (clientY < midpoint) return i;
    }
    return cards.length;
  }

  private getDropCandidateCards(
    columnBody: HTMLElement,
    dataKey: "issueId" | "projectId",
  ): HTMLElement[] {
    const dragging = this.draggingItem;
    if (dragging?.groupKey === LOOSE_DROP_BAND) return [];
    return (
      Array.from(columnBody.querySelectorAll(".minutiae-tracker-card")) as HTMLElement[]
    ).filter(
      (card) =>
        card.dataset[dataKey] !== dragging?.id &&
        (!dragging || card.dataset.groupKey === dragging.groupKey),
    );
  }

  private createIssueCardDate(date: IssueCardDate): HTMLElement {
    const fullDate = (epochMs: number) => new Date(epochMs).toLocaleDateString();
    let text: string;
    let tooltip: string;
    if (date.kind === "worked") {
      const end = formatMonthDay(date.completedAt);
      const start = date.startedAt === null ? null : formatMonthDay(date.startedAt);
      text = start === null || start === end ? end : `${start} ~ ${end}`;
      tooltip =
        (date.startedAt === null ? "" : `Started ${fullDate(date.startedAt)} · `) +
        `Completed ${fullDate(date.completedAt)}`;
    } else {
      text = formatMonthDay(date.at);
      tooltip = `${date.kind === "created" ? "Created" : "Started"} ${fullDate(date.at)}`;
    }
    const el = this.el("span", "minutiae-tracker-card-date", text);
    el.dataset.dateKind = date.kind;
    el.title = tooltip;
    el.setAttribute("aria-label", tooltip);
    return el;
  }

  private createCardStatusButton(
    entity: StatusEntity,
    label: string,
    tone: string,
  ): HTMLButtonElement {
    const btn = this.el("button", "minutiae-tracker-card-status-btn");
    btn.type = "button";
    btn.title = `Change status (${label})`;
    btn.setAttribute("aria-label", `Change status for ${entity.title}`);
    btn.appendChild(this.el("span", `minutiae-tracker-status-dot is-tone-${tone}`));
    btn.appendChild(this.el("span", "minutiae-tracker-card-status-label", label));
    btn.addEventListener("click", (event) => {
      event.stopPropagation();
      this.actions.onQuickStatusMenu?.(entity, btn);
    });
    return btn;
  }

  private resolveMobileKanbanStatus<T extends string>(
    current: T | null,
    statuses: readonly T[],
    countOf: (status: T) => number,
  ): T {
    if (current && statuses.includes(current)) return current;
    const progressing = statuses.find((status) => status === "progressing" && countOf(status) > 0);
    if (progressing) return progressing;
    const firstNonEmpty = statuses.find((status) => countOf(status) > 0);
    return firstNonEmpty ?? statuses[0];
  }

  private createMobileStatusBar<T extends string>(options: {
    statuses: readonly { status: T; label: string; tone: string; count: number }[];
    activeStatus: T;
    onSelect: (status: T) => void;
    onAdd: () => void;
    addLabel: string;
  }): HTMLElement {
    const bar = this.el("div", "minutiae-tracker-mobile-status-bar");
    const tabs = this.el("div", "minutiae-tracker-mobile-status-tabs");
    tabs.setAttribute("role", "tablist");
    tabs.dataset.ignoreSwipe = "true";
    for (const entry of options.statuses) {
      const btn = this.el("button", "minutiae-tracker-mobile-status-tab");
      btn.type = "button";
      btn.dataset.mobileStatus = entry.status;
      btn.setAttribute("role", "tab");
      btn.setAttribute("aria-selected", String(entry.status === options.activeStatus));
      btn.classList.toggle("is-active", entry.status === options.activeStatus);
      btn.appendChild(
        entry.tone === "done"
          ? this.el("span", "minutiae-tracker-done-glyph")
          : this.el("span", `minutiae-tracker-status-dot is-tone-${entry.tone}`),
      );
      btn.appendChild(this.el("span", "minutiae-tracker-mobile-status-label", entry.label));
      btn.appendChild(this.el("span", "minutiae-tracker-mobile-status-count", String(entry.count)));
      btn.addEventListener("click", () => options.onSelect(entry.status));
      tabs.appendChild(btn);
    }
    bar.appendChild(tabs);

    const addBtn = this.el(
      "button",
      "minutiae-tracker-icon-btn minutiae-tracker-mobile-status-add",
      "+",
    );
    addBtn.type = "button";
    addBtn.title = options.addLabel;
    addBtn.setAttribute("aria-label", options.addLabel);
    addBtn.addEventListener("click", () => options.onAdd());
    bar.appendChild(addBtn);
    return bar;
  }

  private applyMobileKanbanStatus(board: HTMLElement, activeStatus: string): void {
    board.dataset.mobileActiveStatus = activeStatus;
    let activeTab: HTMLElement | null = null;
    for (const tab of Array.from(
      board.querySelectorAll(".minutiae-tracker-mobile-status-tab"),
    ) as HTMLElement[]) {
      const active = tab.dataset.mobileStatus === activeStatus;
      tab.classList.toggle("is-active", active);
      tab.setAttribute("aria-selected", String(active));
      if (active) activeTab = tab;
    }
    activeTab?.scrollIntoView?.({ inline: "nearest", block: "nearest" });

    for (const column of Array.from(
      board.querySelectorAll(".minutiae-tracker-column"),
    ) as HTMLElement[]) {
      if (!column.dataset.mobileStatus) continue;
      column.classList.toggle("is-mobile-active", column.dataset.mobileStatus === activeStatus);
    }

    const lanes = Array.from(board.querySelectorAll(".minutiae-tracker-lane")) as HTMLElement[];
    if (lanes.length > 0) {
      let nonEmptyCount = 0;
      for (const lane of lanes) {
        const nonEmptyStatuses = (lane.dataset.mobileNonEmpty ?? "").split(",").filter(Boolean);
        const hasItems = nonEmptyStatuses.includes(activeStatus);
        if (hasItems) nonEmptyCount += 1;
        lane.classList.toggle("is-mobile-empty", !hasItems);
      }
      board.classList.toggle("is-mobile-all-empty", nonEmptyCount === 0);
    }
  }

  private createPriorityIcon(issue: Issue): HTMLElement {
    const label =
      issue.priority === "none"
        ? ISSUE_PRIORITY_META.none.label
        : `Priority: ${ISSUE_PRIORITY_META[issue.priority].label}`;
    const icon = this.createGlyph(priorityGlyph(issue.priority));
    icon.dataset.priority = issue.priority;
    icon.setAttribute("role", "img");
    icon.setAttribute("aria-label", label);
    icon.title = label;
    if (this.actions.onQuickPriorityMenu) {
      icon.classList.add("is-clickable");
      icon.addEventListener("click", (event) => {
        event.stopPropagation();
        this.actions.onQuickPriorityMenu?.(issue, icon);
      });
    }
    return icon;
  }

  private createProjectRef(project: Project, snapshot: TrackerSnapshot): HTMLButtonElement {
    const tone = PROJECT_STATUS_META[project.status].tone;
    const btn = this.createEntityRef(
      `minutiae-tracker-entity-ref is-tone-${tone}`,
      "minutiae-tracker-project-glyph",
      project.title,
      (event) => this.drillDown({ kind: "project", projectId: project.id }, event),
    );
    applyEntityColor(btn, resolveProjectColor(project, snapshot.initiatives));
    return btn;
  }

  private createInitiativeRef(
    initiative: Initiative,
    { glyph = true }: { glyph?: boolean } = {},
  ): HTMLButtonElement {
    const btn = this.createEntityRef(
      "minutiae-tracker-entity-ref",
      glyph ? "minutiae-tracker-initiative-glyph" : null,
      initiative.title,
      (event) => this.drillDown({ kind: "initiative", initiativeId: initiative.id }, event),
    );
    applyEntityColor(btn, resolveInitiativeColor(initiative));
    return btn;
  }

  private createEntityRef(
    className: string,
    glyphClassName: string | null,
    title: string,
    onClick: (event: MouseEvent) => void,
  ): HTMLButtonElement {
    const btn = this.el("button", className);
    btn.type = "button";
    btn.title = title;
    if (glyphClassName) btn.appendChild(this.el("span", glyphClassName));
    btn.appendChild(this.el("span", "minutiae-tracker-entity-ref-title", title));
    btn.addEventListener("click", (event) => {
      event.stopPropagation();
      onClick(event);
    });
    return btn;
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
    const cards = this.getDropCandidateCards(columnBody, dataKey);
    if (cards.length === 0) return;
    if (targetIndex < cards.length) {
      cards[targetIndex].classList.add("is-drop-before");
    } else {
      cards[cards.length - 1].classList.add("is-drop-after");
    }
  }

  private renderList(snapshot: TrackerSnapshot, issues: readonly Issue[]): void {
    const visibleStatuses = getVisibleIssueStatuses(this.getEffectiveHiddenStatuses());
    if (visibleStatuses.length === 0) {
      this.renderAllStatusesHiddenState();
      return;
    }

    const visibleSet = new Set<IssueStatus>(visibleStatuses);
    const visibleIssues = issues.filter((issue) => visibleSet.has(issue.status));
    const listWrap = this.el("div", "minutiae-tracker-list");
    const defaultProjectId = this.scope.kind === "project" ? this.scope.projectId : null;
    const activeFilters = hasActiveIssueFilters(this.getEffectiveIssueFilters());

    if (visibleIssues.length === 0) {
      const empty = this.el("div", "minutiae-tracker-empty-state");
      empty.appendChild(
        this.el(
          "div",
          "minutiae-tracker-empty-title",
          activeFilters ? "No matching issues" : "No issues yet",
        ),
      );
      if (!activeFilters) {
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

    const lanes = this.resolveIssueLanes(snapshot, visibleIssues);
    const ordered: Issue[] = [];
    if (!lanes) {
      ordered.push(
        ...this.appendListIssues(
          listWrap,
          snapshot,
          visibleIssues,
          visibleStatuses,
          defaultProjectId,
        ),
      );
    } else {
      for (const lane of lanes) {
        const collapsed = this.collapsedLanes.has(lane.key);
        const laneEl = this.el(
          "section",
          `minutiae-tracker-lane minutiae-tracker-list-lane${collapsed ? " is-collapsed" : ""}`,
        );
        laneEl.dataset.laneKey = lane.key;
        laneEl.appendChild(this.createLaneHeader(snapshot, lane, lane.issues.length, collapsed));
        if (!collapsed) {
          const laneBody = this.el("div", "minutiae-tracker-list-lane-body");
          ordered.push(
            ...this.appendListIssues(
              laneBody,
              snapshot,
              lane.issues,
              visibleStatuses,
              defaultProjectId,
            ),
          );
          laneEl.appendChild(laneBody);
        }
        listWrap.appendChild(laneEl);
      }
    }
    this.selectionLayout = {
      kind: "list",
      items: ordered.map((issue) => ({ kind: "issue", id: issue.id })),
    };

    this.bodyEl.appendChild(listWrap);
  }

  /** Appends status groups (manual sort) or a flat sorted run; returns issues in render order. */
  private appendListIssues(
    container: HTMLElement,
    snapshot: TrackerSnapshot,
    issues: readonly Issue[],
    visibleStatuses: readonly IssueStatus[],
    defaultProjectId: string | null,
  ): Issue[] {
    const currentSort = this.getEffectiveSortField();
    if (currentSort !== "manual") {
      const sorted = sortIssues(issues, currentSort);
      for (const issue of sorted) {
        container.appendChild(this.createListRow(snapshot, issue));
      }
      return sorted;
    }

    const grouped = groupIssuesByStatus(issues);
    const ordered: Issue[] = [];
    for (const status of visibleStatuses) {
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
      container.appendChild(section);
      ordered.push(...groupIssues);
    }
    return ordered;
  }

  private createListRow(snapshot: TrackerSnapshot, issue: Issue): HTMLElement {
    const row = this.el("div", "minutiae-tracker-list-row");
    this.bindSelectable(row, { kind: "issue", id: issue.id });
    this.bindStatusAdvance(row, issue);

    const statusSelect = this.createChoiceSelect({
      className: "minutiae-tracker-inline-select",
      ariaLabel: `Status for ${issue.id}`,
      choices: ISSUE_STATUS_CHOICES,
      selected: issue.status,
      onChange: (status) => this.runAsync(() => this.store.updateIssue(issue.id, { status })),
    });
    row.appendChild(statusSelect);

    row.appendChild(this.el("span", "minutiae-tracker-list-title", issue.title));

    const metaWrap = this.el("div", "minutiae-tracker-list-meta");
    for (const label of issue.labels) {
      metaWrap.appendChild(this.createLabelPill(label));
    }

    const project = resolveProjectForIssue(issue, snapshot.projects);
    if (project && this.scope.kind !== "project") {
      metaWrap.appendChild(this.createProjectRef(project, snapshot));
    }

    const prioritySelect = this.createChoiceSelect({
      className: `minutiae-tracker-inline-select is-priority-${issue.priority}`,
      ariaLabel: `Priority for ${issue.id}`,
      choices: ISSUE_PRIORITY_SHORT_CHOICES,
      selected: issue.priority,
      onChange: (priority) => this.runAsync(() => this.store.updateIssue(issue.id, { priority })),
    });
    metaWrap.appendChild(prioritySelect);
    row.appendChild(metaWrap);

    row.addEventListener("click", () => {
      this.setSelectedItem({ kind: "issue", id: issue.id }, false);
      this.actions.onEditIssue(issue);
    });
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
      const current = this.getEffectiveIssueFilters();
      const isAlreadyOnlyThis =
        current.labels?.operator === "is" &&
        current.labels.values.length === 1 &&
        current.labels.values[0].toLowerCase() === label.toLowerCase();
      this.setClauseForField(
        "issues",
        "labels",
        isAlreadyOnlyThis ? null : { operator: "is", values: [label] },
      );
    });
    return pill;
  }
}
