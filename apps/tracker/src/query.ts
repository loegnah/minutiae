import {
  type FilterClause,
  ISSUE_PRIORITY_META,
  ISSUE_STATUSES,
  type Initiative,
  type Issue,
  type IssueFilterState,
  type IssueSortField,
  type IssueStatus,
  PROJECT_STATUSES,
  type Project,
  type ProjectFilterState,
  type ProjectStatus,
  type SavedView,
  type TrackerSnapshot,
} from "./model";

export type TrackerScope =
  | { kind: "all" }
  | { kind: "inbox" }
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
  };
}

export function createEmptyProjectFilters(): ProjectFilterState {
  return {
    search: "",
    status: null,
    initiative: null,
  };
}

export function cloneIssueFilters(filters?: IssueFilterState): IssueFilterState {
  if (!filters) return createEmptyIssueFilters();
  return {
    search: filters.search ?? "",
    status: filters.status
      ? { operator: filters.status.operator, values: [...filters.status.values] }
      : null,
    priority: filters.priority
      ? { operator: filters.priority.operator, values: [...filters.priority.values] }
      : null,
    labels: filters.labels
      ? { operator: filters.labels.operator, values: [...filters.labels.values] }
      : null,
    project: filters.project
      ? { operator: filters.project.operator, values: [...filters.project.values] }
      : null,
    initiative: filters.initiative
      ? { operator: filters.initiative.operator, values: [...filters.initiative.values] }
      : null,
  };
}

export function cloneProjectFilters(filters?: ProjectFilterState): ProjectFilterState {
  if (!filters) return createEmptyProjectFilters();
  return {
    search: filters.search ?? "",
    status: filters.status
      ? { operator: filters.status.operator, values: [...filters.status.values] }
      : null,
    initiative: filters.initiative
      ? { operator: filters.initiative.operator, values: [...filters.initiative.values] }
      : null,
  };
}

export function hasActiveIssueFilters(filters: IssueFilterState): boolean {
  return (
    filters.search.trim().length > 0 ||
    (filters.status !== null && filters.status.values.length > 0) ||
    (filters.priority !== null && filters.priority.values.length > 0) ||
    (filters.labels !== null && filters.labels.values.length > 0) ||
    (filters.project !== null && filters.project.values.length > 0) ||
    (filters.initiative !== null && filters.initiative.values.length > 0)
  );
}

export function hasActiveProjectFilters(filters: ProjectFilterState): boolean {
  return (
    filters.search.trim().length > 0 ||
    (filters.status !== null && filters.status.values.length > 0) ||
    (filters.initiative !== null && filters.initiative.values.length > 0)
  );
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

  if (scope.kind === "inbox") {
    return snapshot.issues.filter(
      (issue) => resolveProjectForIssue(issue, snapshot.projects) === null,
    );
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
  projects: readonly Project[],
  filters: IssueFilterState,
  initiatives: readonly Initiative[] = [],
): Issue[] {
  const search = filters.search.trim().toLowerCase();

  return issues.filter((issue) => {
    if (!matchesSingleValueClause(issue.status, filters.status)) return false;
    if (!matchesSingleValueClause(issue.priority, filters.priority)) return false;
    if (!matchesMultiValueClause(issue.labels, filters.labels)) return false;

    const resolvedProject = resolveProjectForIssue(issue, projects);
    if (filters.project && filters.project.values.length > 0) {
      const actualProjectKey = resolvedProject ? resolvedProject.id : "unassigned";
      if (!matchesSingleValueClause(actualProjectKey, filters.project)) return false;
    }

    if (filters.initiative && filters.initiative.values.length > 0) {
      const resolvedInitiative = resolvedProject
        ? resolveInitiativeForProject(resolvedProject, initiatives)
        : null;
      const actualInitKey = resolvedInitiative ? resolvedInitiative.id : "unassigned";
      if (!matchesSingleValueClause(actualInitKey, filters.initiative)) return false;
    }

    if (search) {
      const resolvedInitiative = resolvedProject
        ? resolveInitiativeForProject(resolvedProject, initiatives)
        : null;
      const haystack = [
        issue.id,
        issue.title,
        issue.status,
        issue.priority,
        ...issue.labels,
        resolvedProject?.id ?? "",
        resolvedProject?.title ?? "",
        resolvedInitiative?.id ?? "",
        resolvedInitiative?.title ?? "",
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
  initiatives: readonly Initiative[],
  filters: ProjectFilterState,
): Project[] {
  const search = filters.search.trim().toLowerCase();

  return projects.filter((project) => {
    if (!matchesSingleValueClause(project.status, filters.status)) return false;

    const parent = resolveInitiativeForProject(project, initiatives);
    if (filters.initiative && filters.initiative.values.length > 0) {
      const actualInitKey = parent ? parent.id : "unassigned";
      if (!matchesSingleValueClause(actualInitKey, filters.initiative)) return false;
    }

    if (search) {
      const haystack = [
        project.id,
        project.title,
        project.status,
        project.description,
        parent?.id ?? "",
        parent?.title ?? "",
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

export function evaluateSavedViewCount(snapshot: TrackerSnapshot, view: SavedView): number {
  const hidden = new Set(view.hiddenStatuses);
  if (view.target === "projects") {
    const filtered = filterProjects(
      snapshot.projects,
      snapshot.initiatives,
      view.projectFilters ?? createEmptyProjectFilters(),
    );
    return filtered.filter((project) => !hidden.has(project.status)).length;
  }
  const filtered = filterIssues(
    snapshot.issues,
    snapshot.projects,
    view.issueFilters ?? createEmptyIssueFilters(),
    snapshot.initiatives,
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

export const KANBAN_DONE_LIMIT = 20;

/** Notes without `completed` fall back to their mtime. */
export function completionTimeOf(issue: Issue): number {
  return issue.completedAt ?? issue.mtime;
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
