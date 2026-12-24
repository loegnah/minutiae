import {
  BOARD_VIEW_TARGETS,
  type BoardView,
  type BoardViewTarget,
  ISSUE_SORT_FIELDS,
  ISSUE_STATUSES,
  ISSUE_SUB_GROUPS,
  PROJECT_STATUSES,
  VIEW_MODES,
} from "./model";
import {
  cloneIssueFilters,
  cloneProjectFilters,
  createEmptyIssueFilters,
  createEmptyProjectFilters,
} from "./query";

export const DEFAULT_BOARD_VIEW_IDS = {
  issues: "default-issues",
  projects: "default-projects",
} as const satisfies Record<BoardViewTarget, string>;

export type DefaultBoardViews = Record<BoardViewTarget, BoardView>;

export interface BoardViewState {
  defaultViews: DefaultBoardViews;
  views: BoardView[];
}

/** Where a workspace reads and persists every viewer, built-in or saved. */
export interface BoardViewSource {
  getDefaultViews(): DefaultBoardViews;
  getSavedViews(): readonly BoardView[];
  saveView(view: BoardView): void;
}

export function createDefaultBoardView(target: BoardViewTarget): BoardView {
  return {
    id: DEFAULT_BOARD_VIEW_IDS[target],
    name: target === "issues" ? "Issues" : "Projects",
    target,
    viewMode: "kanban",
    sortField: "manual",
    hiddenStatuses: [],
    groupByProject: true,
    subGroup: "team",
    ...(target === "issues"
      ? { issueFilters: createEmptyIssueFilters() }
      : { projectFilters: createEmptyProjectFilters() }),
  };
}

export function createDefaultBoardViews(): DefaultBoardViews {
  return { issues: createDefaultBoardView("issues"), projects: createDefaultBoardView("projects") };
}

export function isDefaultBoardView(view: BoardView): boolean {
  return view.id === DEFAULT_BOARD_VIEW_IDS[view.target];
}

/** Matches by id; an unknown id is appended as a new saved view. */
export function replaceBoardView(state: BoardViewState, view: BoardView): BoardViewState {
  if (isDefaultBoardView(view)) {
    return { ...state, defaultViews: { ...state.defaultViews, [view.target]: view } };
  }
  const exists = state.views.some((item) => item.id === view.id);
  return {
    ...state,
    views: exists
      ? state.views.map((item) => (item.id === view.id ? view : item))
      : [...state.views, view],
  };
}

export function createMemoryBoardViewSource(initial?: Partial<BoardViewState>): BoardViewSource {
  let state: BoardViewState = {
    defaultViews: initial?.defaultViews ?? createDefaultBoardViews(),
    views: initial?.views ?? [],
  };
  return {
    getDefaultViews: () => state.defaultViews,
    getSavedViews: () => state.views,
    saveView: (view) => {
      state = replaceBoardView(state, view);
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function pick<T extends string>(allowed: readonly T[], value: unknown, fallback: T): T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

function parseBoardView(raw: Record<string, unknown>, base: BoardView): BoardView {
  const statuses: readonly string[] = base.target === "issues" ? ISSUE_STATUSES : PROJECT_STATUSES;
  const hiddenStatuses = Array.isArray(raw.hiddenStatuses)
    ? statuses.filter((status) => (raw.hiddenStatuses as unknown[]).includes(status))
    : base.hiddenStatuses;
  return {
    ...base,
    name: typeof raw.name === "string" && raw.name.trim() ? raw.name : base.name,
    viewMode: pick(VIEW_MODES, raw.viewMode, base.viewMode),
    sortField: pick(ISSUE_SORT_FIELDS, raw.sortField, base.sortField),
    hiddenStatuses,
    groupByProject:
      typeof raw.groupByProject === "boolean" ? raw.groupByProject : base.groupByProject,
    subGroup: pick(ISSUE_SUB_GROUPS, raw.subGroup, base.subGroup),
    ...(base.target === "issues"
      ? { issueFilters: cloneIssueFilters(raw.issueFilters as BoardView["issueFilters"]) }
      : { projectFilters: cloneProjectFilters(raw.projectFilters as BoardView["projectFilters"]) }),
  };
}

function parseSavedView(raw: unknown, legacyGroupByProject: unknown): BoardView | null {
  if (!isRecord(raw) || typeof raw.id !== "string" || !raw.id) return null;
  const target = pick(BOARD_VIEW_TARGETS, raw.target, "issues");
  const base = { ...createDefaultBoardView(target), id: raw.id };
  if (typeof legacyGroupByProject === "boolean") base.groupByProject = legacyGroupByProject;
  const parsed = parseBoardView(raw, base);
  return isDefaultBoardView(parsed) ? null : parsed;
}

/**
 * Reads stored view settings. Data written before default viewers became views keeps
 * its layout through the old top-level fields, which are dropped on the next save.
 */
export function parseBoardViewState(data: Record<string, unknown>): BoardViewState {
  const stored = isRecord(data.defaultViews) ? data.defaultViews : null;
  const legacyIssues = {
    viewMode: data.defaultViewMode,
    hiddenStatuses: data.hiddenIssueStatuses,
    groupByProject: data.groupIssuesByProject,
  };
  const legacyProjects = {
    viewMode: data.defaultViewMode,
    hiddenStatuses: data.hiddenProjectStatuses,
  };
  const storedOrLegacy = (key: BoardViewTarget, legacy: Record<string, unknown>) =>
    stored && isRecord(stored[key]) ? stored[key] : legacy;

  return {
    defaultViews: {
      issues: parseBoardView(
        storedOrLegacy("issues", legacyIssues),
        createDefaultBoardView("issues"),
      ),
      projects: parseBoardView(
        storedOrLegacy("projects", legacyProjects),
        createDefaultBoardView("projects"),
      ),
    },
    views: Array.isArray(data.views)
      ? data.views.flatMap((raw) => parseSavedView(raw, data.groupIssuesByProject) ?? [])
      : [],
  };
}
