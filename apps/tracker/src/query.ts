import { resolveEntityColorHex } from "@minutiae/shared/entityColors";

import {
  type Area,
  type EntityType,
  type FilterClause,
  ISSUE_PRIORITY_META,
  ISSUE_STATUSES,
  type Initiative,
  type Issue,
  type IssueFilterState,
  type IssueSortField,
  type IssueStatus,
  type IssueSubGroup,
  PROJECT_STATUSES,
  type Project,
  type ProjectFilterState,
  type ProjectStatus,
  type BoardView,
  type TrackerEntity,
  type TrackerSnapshot,
} from "./model";

export function getEntitiesOfType(
  snapshot: TrackerSnapshot,
  type: EntityType,
): readonly TrackerEntity[] {
  return {
    area: snapshot.areas,
    initiative: snapshot.initiatives,
    project: snapshot.projects,
    issue: snapshot.issues,
  }[type];
}

export type TrackerScope =
  | { kind: "all" }
  | { kind: "initiatives" }
  | { kind: "projects" }
  | { kind: "initiative"; initiativeId: string }
  | { kind: "project"; projectId: string }
  | { kind: "view"; viewId: string };

export type { IssueFilterState, IssueSortField, ProjectFilterState };

export function createEmptyIssueFilters(): IssueFilterState {
  return {
    search: "",
    status: null,
    priority: null,
    labels: null,
    project: null,
    initiative: null,
    area: null,
  };
}

export function createEmptyProjectFilters(): ProjectFilterState {
  return {
    search: "",
    status: null,
    initiative: null,
    area: null,
  };
}

function cloneClause<T extends string>(clause: FilterClause<T> | null | undefined) {
  return clause ? { operator: clause.operator, values: [...clause.values] } : null;
}

function hasClauseValues(clause: FilterClause<string> | null): boolean {
  return clause !== null && clause.values.length > 0;
}

export function cloneIssueFilters(filters?: IssueFilterState): IssueFilterState {
  if (!filters) return createEmptyIssueFilters();
  return {
    search: filters.search ?? "",
    status: cloneClause(filters.status),
    priority: cloneClause(filters.priority),
    labels: cloneClause(filters.labels),
    project: cloneClause(filters.project),
    initiative: cloneClause(filters.initiative),
    area: cloneClause(filters.area),
  };
}

export function cloneProjectFilters(filters?: ProjectFilterState): ProjectFilterState {
  if (!filters) return createEmptyProjectFilters();
  return {
    search: filters.search ?? "",
    status: cloneClause(filters.status),
    initiative: cloneClause(filters.initiative),
    area: cloneClause(filters.area),
  };
}

export function hasActiveIssueFilters(filters: IssueFilterState): boolean {
  return (
    filters.search.trim().length > 0 ||
    hasClauseValues(filters.status) ||
    hasClauseValues(filters.priority) ||
    hasClauseValues(filters.labels) ||
    hasClauseValues(filters.project) ||
    hasClauseValues(filters.initiative) ||
    hasClauseValues(filters.area)
  );
}

export function hasActiveProjectFilters(filters: ProjectFilterState): boolean {
  return (
    filters.search.trim().length > 0 ||
    hasClauseValues(filters.status) ||
    hasClauseValues(filters.initiative) ||
    hasClauseValues(filters.area)
  );
}

function keepKnownValues<T extends string>(
  clause: FilterClause<T> | null,
  isKnown: (value: T) => boolean,
): FilterClause<T> | null {
  if (!clause) return null;
  const kept = clause.values.filter(isKnown);
  return kept.length > 0 ? { operator: clause.operator, values: kept } : null;
}

/** Drops clause values naming labels or entities that no longer exist. */
export function pruneIssueFilters(
  filters: IssueFilterState,
  snapshot: TrackerSnapshot,
): IssueFilterState {
  const labels = new Set(collectAllLabels(snapshot.issues).map((label) => label.toLowerCase()));
  const projectIds = new Set(snapshot.projects.map((project) => project.id));
  const initiativeIds = new Set(snapshot.initiatives.map((initiative) => initiative.id));
  const areaIds = new Set(snapshot.areas.map((area) => area.id));
  return {
    ...filters,
    area: keepKnownValues(filters.area, (id) => id === "unassigned" || areaIds.has(id)),
    labels: keepKnownValues(filters.labels, (label) => labels.has(label.toLowerCase())),
    project: keepKnownValues(filters.project, (id) => id === "unassigned" || projectIds.has(id)),
    initiative: keepKnownValues(
      filters.initiative,
      (id) => id === "unassigned" || initiativeIds.has(id),
    ),
  };
}

export function pruneProjectFilters(
  filters: ProjectFilterState,
  snapshot: TrackerSnapshot,
): ProjectFilterState {
  const initiativeIds = new Set(snapshot.initiatives.map((initiative) => initiative.id));
  const areaIds = new Set(snapshot.areas.map((area) => area.id));
  return {
    ...filters,
    area: keepKnownValues(filters.area, (id) => id === "unassigned" || areaIds.has(id)),
    initiative: keepKnownValues(
      filters.initiative,
      (id) => id === "unassigned" || initiativeIds.has(id),
    ),
  };
}

function matchesSingleValueClause<T extends string>(
  actual: T,
  clause: FilterClause<T> | null,
): boolean {
  if (!clause || clause.values.length === 0) return true;
  const matched = clause.values.includes(actual);
  return clause.operator === "is" ? matched : !matched;
}

function matchesMultiValueClause(
  actualValues: readonly string[],
  clause: FilterClause<string> | null,
): boolean {
  if (!clause || clause.values.length === 0) return true;
  const wanted = new Set(clause.values.map((v) => v.toLowerCase()));
  const matched = actualValues.some((val) => wanted.has(val.toLowerCase()));
  return clause.operator === "is" ? matched : !matched;
}

export interface ProjectStats {
  total: number;
  done: number;
  canceled: number;
  active: number;
  progressPercent: number;
}

export interface InitiativeStats {
  projectCount: number;
  totalIssues: number;
  doneIssues: number;
  canceledIssues: number;
  progressPercent: number;
}

export interface OrderUpdate {
  issueId: string;
  order: number;
}

export interface OrderedItemUpdate {
  id: string;
  order: number;
}

export interface OrderedEntityLike {
  id: string;
  order: number | null;
}

export const ORDER_STEP = 1000;

function stripMarkdownExt(value: string): string {
  return value.toLowerCase().endsWith(".md") ? value.slice(0, -3) : value;
}

function matchesEntityRef(
  entity: { id: string; title: string; basename: string; filePath: string },
  ref: string,
): boolean {
  const target = stripMarkdownExt(ref.trim()).toLowerCase();
  if (!target) return false;
  if (entity.id.toLowerCase() === target) return true;
  if (entity.basename.toLowerCase() === target) return true;
  if (entity.title.toLowerCase() === target) return true;
  if (stripMarkdownExt(entity.filePath).toLowerCase() === target) return true;
  return false;
}

export function resolveInitiativeForProject(
  project: Project,
  initiatives: readonly Initiative[],
): Initiative | null {
  if (!project.initiativeRef) return null;
  return (
    initiatives.find((initiative) => matchesEntityRef(initiative, project.initiativeRef!)) ?? null
  );
}

export function resolveAreaForInitiative(
  initiative: Initiative,
  areas: readonly Area[],
): Area | null {
  if (!initiative.areaRef) return null;
  return areas.find((area) => matchesEntityRef(area, initiative.areaRef!)) ?? null;
}

export function resolveInitiativeColor(initiative: Initiative): string | null {
  return resolveEntityColorHex(initiative.color);
}

/** Projects without an explicit color inherit their parent initiative's color dynamically. */
export function resolveProjectColor(
  project: Project,
  initiatives: readonly Initiative[],
): string | null {
  const own = resolveEntityColorHex(project.color);
  if (own) return own;
  const parent = resolveInitiativeForProject(project, initiatives);
  return parent ? resolveInitiativeColor(parent) : null;
}

export type HierarchySnapshot = Pick<TrackerSnapshot, "areas" | "initiatives" | "projects">;

export interface IssueAncestry {
  project: Project | null;
  initiative: Initiative | null;
  area: Area | null;
}

/** Each link is optional, so any level may be null while the ones above it are null too. */
export function resolveIssueAncestry(issue: Issue, snapshot: HierarchySnapshot): IssueAncestry {
  const project = resolveProjectForIssue(issue, snapshot.projects);
  const initiative = project ? resolveInitiativeForProject(project, snapshot.initiatives) : null;
  const area = initiative ? resolveAreaForInitiative(initiative, snapshot.areas) : null;
  return { project, initiative, area };
}

export function getInitiativesForArea(snapshot: TrackerSnapshot, areaId: string): Initiative[] {
  return snapshot.initiatives.filter(
    (initiative) => resolveAreaForInitiative(initiative, snapshot.areas)?.id === areaId,
  );
}

export function resolveProjectForIssue(issue: Issue, projects: readonly Project[]): Project | null {
  if (!issue.projectRef) return null;
  return projects.find((project) => matchesEntityRef(project, issue.projectRef!)) ?? null;
}

export function getProjectsForInitiative(
  snapshot: TrackerSnapshot,
  initiativeId: string,
): Project[] {
  const initiative = snapshot.initiatives.find((item) => item.id === initiativeId);
  if (!initiative) return [];
  return snapshot.projects.filter(
    (project) => resolveInitiativeForProject(project, snapshot.initiatives)?.id === initiative.id,
  );
}

export function getIssuesInScope(snapshot: TrackerSnapshot, scope: TrackerScope): Issue[] {
  if (
    scope.kind === "all" ||
    scope.kind === "initiatives" ||
    scope.kind === "projects" ||
    scope.kind === "view"
  ) {
    return [...snapshot.issues];
  }

  if (scope.kind === "project") {
    return snapshot.issues.filter(
      (issue) => resolveProjectForIssue(issue, snapshot.projects)?.id === scope.projectId,
    );
  }

  const projectIds = new Set(
    getProjectsForInitiative(snapshot, scope.initiativeId).map((project) => project.id),
  );
  return snapshot.issues.filter((issue) => {
    const project = resolveProjectForIssue(issue, snapshot.projects);
    return project !== null && projectIds.has(project.id);
  });
}

export function filterIssues(
  issues: readonly Issue[],
  snapshot: HierarchySnapshot,
  filters: IssueFilterState,
): Issue[] {
  const search = filters.search.trim().toLowerCase();

  return issues.filter((issue) => {
    if (!matchesSingleValueClause(issue.status, filters.status)) return false;
    if (!matchesSingleValueClause(issue.priority, filters.priority)) return false;
    if (!matchesMultiValueClause(issue.labels, filters.labels)) return false;

    const { project, initiative, area } = resolveIssueAncestry(issue, snapshot);
    if (!matchesSingleValueClause(project?.id ?? "unassigned", filters.project)) return false;
    if (!matchesSingleValueClause(initiative?.id ?? "unassigned", filters.initiative)) {
      return false;
    }
    if (!matchesSingleValueClause(area?.id ?? "unassigned", filters.area)) return false;

    if (search) {
      const haystack = [
        issue.id,
        issue.title,
        issue.status,
        issue.priority,
        ...issue.labels,
        project?.id ?? "",
        project?.title ?? "",
        initiative?.id ?? "",
        initiative?.title ?? "",
        area?.title ?? "",
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(search)) return false;
    }

    return true;
  });
}

export function filterProjects(
  projects: readonly Project[],
  snapshot: HierarchySnapshot,
  filters: ProjectFilterState,
): Project[] {
  const search = filters.search.trim().toLowerCase();

  return projects.filter((project) => {
    if (!matchesSingleValueClause(project.status, filters.status)) return false;

    const parent = resolveInitiativeForProject(project, snapshot.initiatives);
    const area = parent ? resolveAreaForInitiative(parent, snapshot.areas) : null;
    if (!matchesSingleValueClause(parent?.id ?? "unassigned", filters.initiative)) return false;
    if (!matchesSingleValueClause(area?.id ?? "unassigned", filters.area)) return false;

    if (search) {
      const haystack = [
        project.id,
        project.title,
        project.status,
        project.description,
        parent?.id ?? "",
        parent?.title ?? "",
        area?.title ?? "",
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(search)) return false;
    }

    return true;
  });
}

export function getVisibleIssueStatuses(hiddenStatuses: readonly string[]): IssueStatus[] {
  const hidden = new Set(hiddenStatuses);
  return ISSUE_STATUSES.filter((status) => !hidden.has(status));
}

export function getVisibleProjectStatuses(hiddenStatuses: readonly string[]): ProjectStatus[] {
  const hidden = new Set(hiddenStatuses);
  return PROJECT_STATUSES.filter((status) => !hidden.has(status));
}

export function evaluateBoardViewCount(snapshot: TrackerSnapshot, view: BoardView): number {
  const hidden = new Set(view.hiddenStatuses);
  if (view.target === "projects") {
    const filtered = filterProjects(
      snapshot.projects,
      snapshot,
      view.projectFilters ?? createEmptyProjectFilters(),
    );
    return filtered.filter((project) => !hidden.has(project.status)).length;
  }
  const filtered = filterIssues(
    snapshot.issues,
    snapshot,
    view.issueFilters ?? createEmptyIssueFilters(),
  );
  return filtered.filter((issue) => !hidden.has(issue.status)).length;
}

export function compareOrderedManual(a: OrderedEntityLike, b: OrderedEntityLike): number {
  const aHasOrder = a.order !== null;
  const bHasOrder = b.order !== null;
  if (aHasOrder && bHasOrder && a.order !== b.order) {
    return a.order! - b.order!;
  }
  if (aHasOrder !== bHasOrder) return aHasOrder ? -1 : 1;
  return a.id.localeCompare(b.id, undefined, { numeric: true, sensitivity: "base" });
}

export function compareIssuesManual(a: Issue, b: Issue): number {
  return compareOrderedManual(a, b);
}

export function sortIssues(issues: readonly Issue[], sortField: IssueSortField): Issue[] {
  const copy = [...issues];
  copy.sort((a, b) => {
    if (sortField === "priority") {
      const diff = ISSUE_PRIORITY_META[b.priority].rank - ISSUE_PRIORITY_META[a.priority].rank;
      return diff !== 0 ? diff : compareIssuesManual(a, b);
    }
    if (sortField === "title") {
      const diff = a.title.localeCompare(b.title, undefined, { sensitivity: "base" });
      return diff !== 0 ? diff : compareIssuesManual(a, b);
    }
    if (sortField === "updated") {
      const diff = b.mtime - a.mtime;
      return diff !== 0 ? diff : compareIssuesManual(a, b);
    }
    return compareIssuesManual(a, b);
  });
  return copy;
}

export function groupIssuesByStatus(issues: readonly Issue[]): Record<IssueStatus, Issue[]> {
  const grouped: Record<IssueStatus, Issue[]> = {
    backlog: [],
    todo: [],
    paused: [],
    progressing: [],
    done: [],
    canceled: [],
  };
  for (const issue of issues) {
    grouped[issue.status].push(issue);
  }
  for (const status of ISSUE_STATUSES) {
    grouped[status].sort(compareIssuesManual);
  }
  return grouped;
}

/** Workflow columns only: paused folds into todo, done gets its own tray, canceled a modal. */
export const KANBAN_ISSUE_COLUMNS = [
  "backlog",
  "todo",
  "progressing",
] as const satisfies readonly IssueStatus[];
export type KanbanIssueColumn = (typeof KANBAN_ISSUE_COLUMNS)[number];

/** Furthest along first. */
export const OPEN_ISSUE_STATUSES = [
  "progressing",
  "paused",
  "todo",
  "backlog",
] as const satisfies readonly IssueStatus[];

export function getOpenIssuesForProject(snapshot: TrackerSnapshot, projectId: string): Issue[] {
  const grouped = groupIssuesByStatus(getIssuesInScope(snapshot, { kind: "project", projectId }));
  return OPEN_ISSUE_STATUSES.flatMap((status) => grouped[status]);
}

/** Statuses of a project that should always have its next issue lined up, in display order. */
export const WAITING_PROJECT_STATUSES = [
  "progressing",
  "ongoing",
  "paused",
] as const satisfies readonly ProjectStatus[];

/** Issues someone has committed to; a project with none of these waits for its next issue. */
const COMMITTED_ISSUE_STATUSES: ReadonlySet<IssueStatus> = new Set(["todo", "progressing"]);

/** Only the all-issues board spans several projects; initiative scopes show the projects board. */
export function getWaitingProjects(snapshot: TrackerSnapshot, scope: TrackerScope): Project[] {
  if (scope.kind !== "all") return [];

  const committedProjectIds = new Set<string>();
  for (const issue of snapshot.issues) {
    if (!COMMITTED_ISSUE_STATUSES.has(issue.status)) continue;
    const project = resolveProjectForIssue(issue, snapshot.projects);
    if (project) committedProjectIds.add(project.id);
  }
  return WAITING_PROJECT_STATUSES.flatMap((status) =>
    snapshot.projects
      .filter((project) => project.status === status && !committedProjectIds.has(project.id))
      .sort(compareOrderedManual),
  );
}

export const KANBAN_DONE_LIMIT = 20;
export const KANBAN_DONE_WINDOW_DAYS = 14;
const MS_PER_DAY = 86_400_000;

/** Notes without `completed` fall back to their mtime. */
export function completionTimeOf(issue: Issue): number {
  return issue.completedAt ?? issue.mtime;
}

/** Keeps at most `KANBAN_DONE_LIMIT` issues completed within the last `KANBAN_DONE_WINDOW_DAYS`. */
export function selectRecentDoneIssues(issues: readonly Issue[], now = Date.now()): Issue[] {
  const cutoff = now - KANBAN_DONE_WINDOW_DAYS * MS_PER_DAY;
  return sortIssuesByCompletion(issues)
    .filter((issue) => completionTimeOf(issue) >= cutoff)
    .slice(0, KANBAN_DONE_LIMIT);
}

/** The one date an issue card shows, picked by how far the issue has moved through the workflow. */
export type IssueCardDate =
  | { kind: "created"; at: number }
  | { kind: "started"; at: number }
  | { kind: "worked"; startedAt: number | null; completedAt: number };

const STARTED_DATE_STATUSES: ReadonlySet<IssueStatus> = new Set(["progressing", "paused"]);

/** Notes without `started` show their creation date instead. */
export function resolveIssueCardDate(issue: Issue): IssueCardDate | null {
  if (issue.status === "done") {
    return { kind: "worked", startedAt: issue.startedAt, completedAt: completionTimeOf(issue) };
  }
  if (STARTED_DATE_STATUSES.has(issue.status) && issue.startedAt !== null) {
    return { kind: "started", at: issue.startedAt };
  }
  return issue.createdAt === null ? null : { kind: "created", at: issue.createdAt };
}

/** Most recently completed first. */
export function sortIssuesByCompletion(issues: readonly Issue[]): Issue[] {
  return [...issues].sort(
    (a, b) => completionTimeOf(b) - completionTimeOf(a) || compareIssuesManual(a, b),
  );
}

export interface CompletionDayGroup {
  /** Local midnight of the completion day, epoch ms. */
  dayStart: number;
  issues: Issue[];
}

/** Buckets by local calendar day; days and the issues inside them run most recent first. */
export function groupIssuesByCompletionDay(issues: readonly Issue[]): CompletionDayGroup[] {
  const groups: CompletionDayGroup[] = [];
  for (const issue of sortIssuesByCompletion(issues)) {
    const completed = new Date(completionTimeOf(issue));
    const dayStart = new Date(
      completed.getFullYear(),
      completed.getMonth(),
      completed.getDate(),
    ).getTime();
    const last = groups[groups.length - 1];
    if (last?.dayStart === dayStart) last.issues.push(issue);
    else groups.push({ dayStart, issues: [issue] });
  }
  return groups;
}

export interface ProjectIssueGroup {
  project: Project | null;
  issues: Issue[];
}

/** Keeps each issue's input order; issues without a resolvable project come last. */
export function groupIssuesByProject(
  issues: readonly Issue[],
  projects: readonly Project[],
): ProjectIssueGroup[] {
  const byProjectId = new Map<string, { project: Project; issues: Issue[] }>();
  const unassigned: Issue[] = [];
  for (const issue of issues) {
    const project = resolveProjectForIssue(issue, projects);
    if (!project) {
      unassigned.push(issue);
      continue;
    }
    const group = byProjectId.get(project.id);
    if (group) group.issues.push(issue);
    else byProjectId.set(project.id, { project, issues: [issue] });
  }

  const groups: ProjectIssueGroup[] = [...byProjectId.values()].sort(
    (a, b) =>
      a.project.title.localeCompare(b.project.title, undefined, {
        numeric: true,
        sensitivity: "base",
      }) || a.project.id.localeCompare(b.project.id, undefined, { numeric: true }),
  );
  if (unassigned.length > 0) groups.push({ project: null, issues: unassigned });
  return groups;
}

export type LaneSubGroup = Exclude<IssueSubGroup, "none">;

type AreaLane = { kind: "area"; key: string; entity: Area | null };

export type HierarchyLane =
  | AreaLane
  | { kind: "initiative"; key: string; entity: Initiative | null }
  | { kind: "project"; key: string; entity: Project | null };

export type IssueLane = HierarchyLane & { issues: Issue[] };
export type ProjectLane = AreaLane & { projects: Project[] };

export const LANE_FALLBACK_TITLES: Record<LaneSubGroup, string> = {
  area: "No area",
  initiative: "No initiative",
  project: "No project",
};

export function laneTitle(lane: HierarchyLane): string {
  return lane.entity?.title ?? LANE_FALLBACK_TITLES[lane.kind];
}

function compareLanes(a: HierarchyLane, b: HierarchyLane): number {
  if (!a.entity || !b.entity) return a.entity ? -1 : b.entity ? 1 : 0;
  return (
    a.entity.title.localeCompare(b.entity.title, undefined, {
      numeric: true,
      sensitivity: "base",
    }) || a.entity.id.localeCompare(b.entity.id, undefined, { numeric: true })
  );
}

/** Keeps each issue's input order; lanes run by title with the unassigned lane last. */
export function groupIssuesIntoLanes(
  issues: readonly Issue[],
  snapshot: HierarchySnapshot,
  subGroup: LaneSubGroup,
): IssueLane[] {
  const lanes = new Map<string, IssueLane>();
  for (const issue of issues) {
    const entity = resolveIssueAncestry(issue, snapshot)[subGroup];
    const key = `${subGroup}:${entity?.id ?? ""}`;
    const lane = lanes.get(key);
    if (lane) lane.issues.push(issue);
    else lanes.set(key, { kind: subGroup, key, entity, issues: [issue] } as IssueLane);
  }
  return [...lanes.values()].sort(compareLanes);
}

/** Lanes run like issue lanes; their keys differ, so each board collapses its own. */
export function groupProjectsIntoAreaLanes(
  projects: readonly Project[],
  snapshot: HierarchySnapshot,
): ProjectLane[] {
  const lanes = new Map<string, ProjectLane>();
  for (const project of projects) {
    const initiative = resolveInitiativeForProject(project, snapshot.initiatives);
    const entity = initiative ? resolveAreaForInitiative(initiative, snapshot.areas) : null;
    const key = `project-area:${entity?.id ?? ""}`;
    const lane = lanes.get(key);
    if (lane) lane.projects.push(project);
    else lanes.set(key, { kind: "area", key, entity, projects: [project] });
  }
  return [...lanes.values()].sort(compareLanes);
}

export interface AreaInitiativeGroup {
  area: Area | null;
  initiatives: Initiative[];
}

/** One group per area in snapshot order, including empty ones; unassigned initiatives come last. */
export function groupInitiativesByArea(
  initiatives: readonly Initiative[],
  areas: readonly Area[],
): AreaInitiativeGroup[] {
  const groups = new Map<string, AreaInitiativeGroup>(
    areas.map((area) => [area.id, { area, initiatives: [] }]),
  );
  const unassigned: Initiative[] = [];
  for (const initiative of initiatives) {
    const area = resolveAreaForInitiative(initiative, areas);
    if (area) groups.get(area.id)!.initiatives.push(initiative);
    else unassigned.push(initiative);
  }
  const result = [...groups.values()];
  if (unassigned.length > 0) result.push({ area: null, initiatives: unassigned });
  return result;
}

export function groupProjectsByStatus(
  projects: readonly Project[],
): Record<ProjectStatus, Project[]> {
  const grouped: Record<ProjectStatus, Project[]> = {
    planned: [],
    paused: [],
    progressing: [],
    ongoing: [],
    completed: [],
    canceled: [],
  };
  for (const project of projects) {
    grouped[project.status].push(project);
  }
  for (const status of PROJECT_STATUSES) {
    grouped[status].sort(compareOrderedManual);
  }
  return grouped;
}

export function collectAllLabels(issues: readonly Issue[]): string[] {
  const seen = new Set<string>();
  const labels: string[] = [];
  for (const issue of issues) {
    for (const label of issue.labels) {
      const key = label.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      labels.push(label);
    }
  }
  labels.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
  return labels;
}

export function getProjectStats(project: Project, snapshot: TrackerSnapshot): ProjectStats {
  const projectIssues = snapshot.issues.filter(
    (issue) => resolveProjectForIssue(issue, snapshot.projects)?.id === project.id,
  );
  const total = projectIssues.length;
  const done = projectIssues.filter((issue) => issue.status === "done").length;
  const canceled = projectIssues.filter((issue) => issue.status === "canceled").length;
  const active = projectIssues.filter(
    (issue) => issue.status === "progressing" || issue.status === "todo",
  ).length;
  const denominator = total - canceled;
  const progressPercent = denominator > 0 ? Math.round((done / denominator) * 100) : 0;
  return { total, done, canceled, active, progressPercent };
}

export function getInitiativeStats(
  initiative: Initiative,
  snapshot: TrackerSnapshot,
): InitiativeStats {
  const projects = getProjectsForInitiative(snapshot, initiative.id);
  const projectIds = new Set(projects.map((project) => project.id));
  const issues = snapshot.issues.filter((issue) => {
    const resolved = resolveProjectForIssue(issue, snapshot.projects);
    return resolved !== null && projectIds.has(resolved.id);
  });
  const totalIssues = issues.length;
  const doneIssues = issues.filter((issue) => issue.status === "done").length;
  const canceledIssues = issues.filter((issue) => issue.status === "canceled").length;
  const denominator = totalIssues - canceledIssues;
  const progressPercent = denominator > 0 ? Math.round((doneIssues / denominator) * 100) : 0;
  return {
    projectCount: projects.length,
    totalIssues,
    doneIssues,
    canceledIssues,
    progressPercent,
  };
}

export function computeOrderedDrop<T extends OrderedEntityLike>(
  columnItems: readonly T[],
  draggedId: string,
  targetIndex: number,
): OrderedItemUpdate[] {
  const sorted = [...columnItems].sort(compareOrderedManual);
  const remaining = sorted.filter((item) => item.id !== draggedId);
  const clampedIndex = Math.max(0, Math.min(targetIndex, remaining.length));

  if (remaining.length === 0) {
    return [{ id: draggedId, order: ORDER_STEP }];
  }

  const prev = clampedIndex > 0 ? remaining[clampedIndex - 1] : null;
  const next = clampedIndex < remaining.length ? remaining[clampedIndex] : null;

  const canUsePrev = prev === null || prev.order !== null;
  const canUseNext = next === null || next.order !== null;

  if (canUsePrev && canUseNext) {
    if (prev === null && next !== null && next.order !== null) {
      return [{ id: draggedId, order: next.order - ORDER_STEP }];
    }
    if (next === null && prev !== null && prev.order !== null) {
      return [{ id: draggedId, order: prev.order + ORDER_STEP }];
    }
    if (prev !== null && next !== null && prev.order !== null && next.order !== null) {
      const gap = next.order - prev.order;
      if (gap >= 2) {
        return [{ id: draggedId, order: Math.floor((prev.order + next.order) / 2) }];
      }
    }
  }

  const reorderedIds = remaining.map((item) => item.id);
  reorderedIds.splice(clampedIndex, 0, draggedId);
  return reorderedIds.map((id, index) => ({
    id,
    order: (index + 1) * ORDER_STEP,
  }));
}

export function computeKanbanDrop(
  columnIssues: readonly Issue[],
  draggedIssueId: string,
  targetIndex: number,
): OrderUpdate[] {
  return computeOrderedDrop(columnIssues, draggedIssueId, targetIndex).map((update) => ({
    issueId: update.id,
    order: update.order,
  }));
}
