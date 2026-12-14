export const ENTITY_TYPES = ["initiative", "project", "issue"] as const;
export type EntityType = (typeof ENTITY_TYPES)[number];

export const ISSUE_STATUSES = [
  "backlog",
  "todo",
  "paused",
  "progressing",
  "done",
  "canceled",
] as const;
export type IssueStatus = (typeof ISSUE_STATUSES)[number];

export const ISSUE_PRIORITIES = ["none", "urgent", "high", "medium", "low"] as const;
export type IssuePriority = (typeof ISSUE_PRIORITIES)[number];

export const PROJECT_STATUSES = [
  "planned",
  "paused",
  "progressing",
  "ongoing",
  "completed",
  "canceled",
] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const INITIATIVE_STATUSES = ["planned", "active", "completed", "canceled"] as const;
export type InitiativeStatus = (typeof INITIATIVE_STATUSES)[number];

export const VIEW_MODES = ["kanban", "list"] as const;
export type ViewMode = (typeof VIEW_MODES)[number];

export const SAVED_VIEW_TARGETS = ["issues", "projects"] as const;
export type SavedViewTarget = (typeof SAVED_VIEW_TARGETS)[number];

export type FilterOperator = "is" | "is_not";

export interface FilterClause<T extends string = string> {
  operator: FilterOperator;
  values: T[];
}

export interface IssueFilterState {
  search: string;
  status: FilterClause<IssueStatus> | null;
  priority: FilterClause<IssuePriority> | null;
  labels: FilterClause<string> | null;
  project: FilterClause<string> | null;
  initiative: FilterClause<string> | null;
}

export interface ProjectFilterState {
  search: string;
  status: FilterClause<ProjectStatus> | null;
  initiative: FilterClause<string> | null;
}

export type IssueSortField = "manual" | "priority" | "title" | "updated";

export interface SavedView {
  id: string;
  name: string;
  target: SavedViewTarget;
  viewMode: ViewMode;
  sortField: IssueSortField;
  hiddenStatuses: string[];
  issueFilters?: IssueFilterState;
  projectFilters?: ProjectFilterState;
}

export type StatusTone = "muted" | "default" | "warning" | "accent" | "info" | "success" | "danger";

export interface IssueStatusMeta {
  label: string;
  tone: StatusTone;
}

export const ISSUE_STATUS_META: Record<IssueStatus, IssueStatusMeta> = {
  backlog: { label: "Backlog", tone: "muted" },
  todo: { label: "Todo", tone: "default" },
  paused: { label: "Paused", tone: "warning" },
  progressing: { label: "Progressing", tone: "accent" },
  done: { label: "Done", tone: "success" },
  canceled: { label: "Canceled", tone: "danger" },
};

export interface IssuePriorityMeta {
  label: string;
  shortLabel: string;
  rank: number;
}

export const ISSUE_PRIORITY_META: Record<IssuePriority, IssuePriorityMeta> = {
  none: { label: "No priority", shortLabel: "None", rank: 0 },
  low: { label: "Low", shortLabel: "Low", rank: 1 },
  medium: { label: "Medium", shortLabel: "Med", rank: 2 },
  high: { label: "High", shortLabel: "High", rank: 3 },
  urgent: { label: "Urgent", shortLabel: "Urgent", rank: 4 },
};

export interface ProjectStatusMeta {
  label: string;
  tone: StatusTone;
}

export const PROJECT_STATUS_META: Record<ProjectStatus, ProjectStatusMeta> = {
  planned: { label: "Planned", tone: "muted" },
  paused: { label: "Paused", tone: "warning" },
  progressing: { label: "Progressing", tone: "accent" },
  ongoing: { label: "Ongoing", tone: "info" },
  completed: { label: "Completed", tone: "success" },
  canceled: { label: "Canceled", tone: "danger" },
};

export const INITIATIVE_STATUS_LABELS: Record<InitiativeStatus, string> = {
  planned: "Planned",
  active: "Active",
  completed: "Completed",
  canceled: "Canceled",
};

export interface TrackerEntityBase {
  id: string;
  title: string;
  filePath: string;
  basename: string;
  mtime: number;
}

export interface Initiative extends TrackerEntityBase {
  type: "initiative";
  status: InitiativeStatus;
  description: string;
}

export interface Project extends TrackerEntityBase {
  type: "project";
  status: ProjectStatus;
  initiativeRef: string | null;
  description: string;
  order: number | null;
}

export interface Issue extends TrackerEntityBase {
  type: "issue";
  status: IssueStatus;
  priority: IssuePriority;
  labels: string[];
  projectRef: string | null;
  order: number | null;
  /** Epoch ms of the latest move into `done`; null for other statuses and legacy notes. */
  completedAt: number | null;
}

export type TrackerEntity = Initiative | Project | Issue;

export interface TrackerSnapshot {
  initiatives: Initiative[];
  projects: Project[];
  issues: Issue[];
}

export interface FileMetaLike {
  path: string;
  basename: string;
  mtime: number;
}

const ENTITY_TYPE_SET = new Set<string>(ENTITY_TYPES);
const ISSUE_STATUS_SET = new Set<string>(ISSUE_STATUSES);
const ISSUE_PRIORITY_SET = new Set<string>(ISSUE_PRIORITIES);
const PROJECT_STATUS_SET = new Set<string>(PROJECT_STATUSES);
const INITIATIVE_STATUS_SET = new Set<string>(INITIATIVE_STATUSES);

const DEFAULT_LABEL_PALETTE = [
  "#6366f1",
  "#0ea5e9",
  "#10b981",
  "#f59e0b",
  "#ef4444",
  "#ec4899",
  "#8b5cf6",
  "#14b8a6",
  "#f97316",
  "#84cc16",
] as const;

function readNonEmptyString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function normalizeEntityType(value: unknown): EntityType | null {
  const raw = readNonEmptyString(value)?.toLowerCase();
  if (!raw || !ENTITY_TYPE_SET.has(raw)) return null;
  return raw as EntityType;
}

export function normalizeIssueStatus(value: unknown): IssueStatus {
  const raw = readNonEmptyString(value)?.toLowerCase();
  if (!raw || !ISSUE_STATUS_SET.has(raw)) return "backlog";
  return raw as IssueStatus;
}

export function normalizeIssuePriority(value: unknown): IssuePriority {
  const raw = readNonEmptyString(value)?.toLowerCase();
  if (!raw || !ISSUE_PRIORITY_SET.has(raw)) return "none";
  return raw as IssuePriority;
}

export function normalizeProjectStatus(value: unknown): ProjectStatus {
  const raw = readNonEmptyString(value)?.toLowerCase();
  if (!raw) return "planned";
  if (raw === "always") return "ongoing";
  if (raw === "active") return "progressing";
  if (!PROJECT_STATUS_SET.has(raw)) return "planned";
  return raw as ProjectStatus;
}

export function normalizeInitiativeStatus(value: unknown): InitiativeStatus {
  const raw = readNonEmptyString(value)?.toLowerCase();
  if (!raw || !INITIATIVE_STATUS_SET.has(raw)) return "active";
  return raw as InitiativeStatus;
}

export function normalizeLabels(value: unknown): string[] {
  const rawItems: string[] = [];
  if (Array.isArray(value)) {
    for (const item of value) {
      if (typeof item === "string") rawItems.push(item);
    }
  } else if (typeof value === "string") {
    rawItems.push(...value.split(","));
  }

  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of rawItems) {
    const cleaned = raw.trim().replace(/^#+/, "").trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
  }
  return result;
}

export function normalizeEntityRef(value: unknown): string | null {
  const raw = readNonEmptyString(value);
  if (!raw) return null;

  const wikiMatch = /^\[\[([^\]]+)\]\]$/.exec(raw);
  const inner = wikiMatch ? wikiMatch[1].trim() : raw;
  const withoutAlias = inner.split("|")[0]?.trim() ?? "";
  const withoutHeading = withoutAlias.split("#")[0]?.trim() ?? "";
  return withoutHeading.length > 0 ? withoutHeading : null;
}

export function normalizeTimestamp(value: unknown): number | null {
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.getTime() : null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const raw = readNonEmptyString(value);
  if (!raw) return null;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Local `YYYY-MM-DDTHH:mm:ss`, the shape Obsidian's date & time property reads. */
export function formatTimestamp(epochMs: number): string {
  const date = new Date(epochMs);
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  );
}

export function normalizeOrder(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

const LEADING_ID_PATTERN = /^([A-Za-z][A-Za-z0-9]*-\d+)(?:[\s_-]+(.*))?$/;

function inferIdAndTitle(
  basename: string,
  rawId: unknown,
  rawTitle: unknown,
): { id: string; title: string } {
  const explicitId = readNonEmptyString(rawId);
  const explicitTitle = readNonEmptyString(rawTitle);
  const match = LEADING_ID_PATTERN.exec(basename.trim());

  const id = explicitId ?? (match ? match[1].toUpperCase() : basename.trim());
  if (explicitTitle) return { id, title: explicitTitle };
  if (match && match[2] && match[2].trim().length > 0) {
    return { id, title: match[2].trim() };
  }
  return { id, title: basename.trim() };
}

export function parseEntityFromFrontmatter(
  file: FileMetaLike,
  frontmatter: Record<string, unknown> | null | undefined,
): TrackerEntity | null {
  if (!frontmatter) return null;
  const type = normalizeEntityType(frontmatter.type);
  if (!type) return null;

  const { id, title } = inferIdAndTitle(file.basename, frontmatter.id, frontmatter.title);
  const base: TrackerEntityBase = {
    id,
    title,
    filePath: file.path,
    basename: file.basename,
    mtime: file.mtime,
  };

  if (type === "initiative") {
    return {
      ...base,
      type: "initiative",
      status: normalizeInitiativeStatus(frontmatter.status),
      description: readNonEmptyString(frontmatter.description) ?? "",
    };
  }

  if (type === "project") {
    return {
      ...base,
      type: "project",
      status: normalizeProjectStatus(frontmatter.status),
      initiativeRef: normalizeEntityRef(frontmatter.initiative),
      description: readNonEmptyString(frontmatter.description) ?? "",
      order: normalizeOrder(frontmatter.order),
    };
  }

  return {
    ...base,
    type: "issue",
    status: normalizeIssueStatus(frontmatter.status),
    priority: normalizeIssuePriority(frontmatter.priority),
    labels: normalizeLabels(frontmatter.labels),
    projectRef: normalizeEntityRef(frontmatter.project),
    order: normalizeOrder(frontmatter.order),
    completedAt: normalizeTimestamp(frontmatter.completed),
  };
}

export function normalizePrefix(prefix: string, fallback: string): string {
  const cleaned = prefix
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  return cleaned.length > 0 ? cleaned : fallback;
}

export function nextEntityId(prefix: string, existingIds: readonly string[]): string {
  const normalizedPrefix = normalizePrefix(prefix, "ISS");
  const pattern = new RegExp(`^${normalizedPrefix}-(\\d+)$`, "i");
  let maxNumber = 0;
  for (const id of existingIds) {
    const match = pattern.exec(id.trim());
    if (!match) continue;
    const value = Number.parseInt(match[1], 10);
    if (Number.isFinite(value) && value > maxNumber) maxNumber = value;
  }
  return `${normalizedPrefix}-${maxNumber + 1}`;
}

export function sanitizeFileName(input: string): string {
  return input
    .replace(/[\\/:*?"<>|]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/\.+$/g, "")
    .trim()
    .slice(0, 80)
    .trim();
}

export function buildEntityFileName(id: string, title: string): string {
  const safeId = sanitizeFileName(id);
  const safeTitle = sanitizeFileName(title);
  if (!safeTitle) return `${safeId || "untitled"}.md`;
  if (!safeId) return `${safeTitle}.md`;
  return `${safeId} ${safeTitle}.md`;
}

export function getLabelColor(label: string, customColors?: Record<string, string>): string {
  const key = label.trim().toLowerCase();
  if (customColors) {
    for (const [entryKey, color] of Object.entries(customColors)) {
      if (entryKey.trim().toLowerCase() === key && color.trim().length > 0) {
        return color.trim();
      }
    }
  }

  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return DEFAULT_LABEL_PALETTE[hash % DEFAULT_LABEL_PALETTE.length];
}
