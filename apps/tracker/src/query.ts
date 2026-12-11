import {
  ISSUE_PRIORITY_META,
  ISSUE_STATUSES,
  PROJECT_STATUSES,
  type Initiative,
  type Issue,
  type IssuePriority,
  type IssueStatus,
  type Project,
  type ProjectStatus,
  type TrackerSnapshot,
} from "./model";

export type TrackerScope =
  | { kind: "all" }
  | { kind: "inbox" }
  | { kind: "initiatives" }
  | { kind: "projects" }
  | { kind: "initiative"; initiativeId: string }
  | { kind: "project"; projectId: string };

export type IssueSortField = "manual" | "priority" | "title" | "updated";

export interface IssueFilters {
  search: string;
  statuses: IssueStatus[];
  priorities: IssuePriority[];
  labels: string[];
  projectId: string | "unassigned" | null;
}

export function createEmptyFilters(): IssueFilters {
  return {
    search: "",
    statuses: [],
    priorities: [],
    labels: [],
    projectId: null,
  };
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
  if (scope.kind === "all" || scope.kind === "initiatives" || scope.kind === "projects") {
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
  filters: IssueFilters,
): Issue[] {
  const search = filters.search.trim().toLowerCase();
  const statusSet = filters.statuses.length > 0 ? new Set(filters.statuses) : null;
  const prioritySet = filters.priorities.length > 0 ? new Set(filters.priorities) : null;
  const requiredLabels = filters.labels.map((label) => label.toLowerCase());

  return issues.filter((issue) => {
    if (statusSet && !statusSet.has(issue.status)) return false;
    if (prioritySet && !prioritySet.has(issue.priority)) return false;

    if (requiredLabels.length > 0) {
      const issueLabelSet = new Set(issue.labels.map((label) => label.toLowerCase()));
      for (const label of requiredLabels) {
        if (!issueLabelSet.has(label)) return false;
      }
    }

    if (filters.projectId !== null) {
      const resolved = resolveProjectForIssue(issue, projects);
      if (filters.projectId === "unassigned") {
        if (resolved !== null) return false;
      } else if (resolved?.id !== filters.projectId) {
        return false;
      }
    }

    if (search) {
      const resolvedProject = resolveProjectForIssue(issue, projects);
      const haystack = [
        issue.id,
        issue.title,
        issue.status,
        issue.priority,
        ...issue.labels,
        resolvedProject?.id ?? "",
        resolvedProject?.title ?? "",
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(search)) return false;
    }

    return true;
  });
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
