export const ENTITY_TYPES = ["area", "initiative", "project", "issue"] as const;
export type EntityType = (typeof ENTITY_TYPES)[number];

export const FRONTMATTER_KEY_PREFIX = "mnt_tracker_";

/** Every frontmatter key the tracker reads or writes; the prefix keeps them apart from other properties. */
export const FRONTMATTER_KEYS = {
  type: "mnt_tracker_type",
  id: "mnt_tracker_id",
  title: "mnt_tracker_title",
  description: "mnt_tracker_description",
  status: "mnt_tracker_status",
  priority: "mnt_tracker_priority",
  labels: "mnt_tracker_labels",
  area: "mnt_tracker_area",
  initiative: "mnt_tracker_initiative",
  project: "mnt_tracker_project",
  color: "mnt_tracker_color",
  order: "mnt_tracker_order",
  created: "mnt_tracker_created",
  started: "mnt_tracker_started",
  completed: "mnt_tracker_completed",
} as const;
export type FrontmatterField = keyof typeof FRONTMATTER_KEYS;
export type FrontmatterKey = (typeof FRONTMATTER_KEYS)[FrontmatterField];

export const ISSUE_STATUSES = [
  "backlog",
  "todo",
  "paused",
  "progressing",
  "done",
  "canceled",
] as const;
export type IssueStatus = (typeof ISSUE_STATUSES)[number];
export const DEFAULT_NEW_ISSUE_STATUS: IssueStatus = "backlog";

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

export const BOARD_VIEW_TARGETS = ["issues", "projects"] as const;
export type BoardViewTarget = (typeof BOARD_VIEW_TARGETS)[number];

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
  area: FilterClause<string> | null;
}

export interface ProjectFilterState {
  search: string;
  status: FilterClause<ProjectStatus> | null;
  initiative: FilterClause<string> | null;
  area: FilterClause<string> | null;
}

export const ISSUE_SORT_FIELDS = ["manual", "priority", "title", "updated"] as const;
export type IssueSortField = (typeof ISSUE_SORT_FIELDS)[number];

export const ISSUE_SUB_GROUPS = ["area", "initiative", "project", "none"] as const;
export type IssueSubGroup = (typeof ISSUE_SUB_GROUPS)[number];

export const ISSUE_SUB_GROUP_LABELS: Record<IssueSubGroup, string> = {
  area: "Area",
  initiative: "Initiative",
  project: "Project",
  none: "No sub-grouping",
};

/** One viewer's whole display state; the built-in default boards use this same shape. */
export interface BoardView {
  id: string;
  name: string;
  target: BoardViewTarget;
  viewMode: ViewMode;
  sortField: IssueSortField;
  hiddenStatuses: string[];
  groupByProject: boolean;
  subGroup: IssueSubGroup;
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

/** An ongoing sphere of responsibility (PARA "Area") that groups initiatives; it never completes. */
export interface Area extends TrackerEntityBase {
  type: "area";
  description: string;
}

export interface Initiative extends TrackerEntityBase {
  type: "initiative";
  status: InitiativeStatus;
  areaRef: string | null;
  description: string;
  color: string | null;
  order: number | null;
}

export interface Project extends TrackerEntityBase {
  type: "project";
  status: ProjectStatus;
  initiativeRef: string | null;
  description: string;
  color: string | null;
  order: number | null;
}

export interface Issue extends TrackerEntityBase {
  type: "issue";
  status: IssueStatus;
  priority: IssuePriority;
  labels: string[];
  projectRef: string | null;
  order: number | null;
  /** Epoch ms from `mnt_tracker_created`; legacy notes fall back to the file creation time. */
  createdAt: number | null;
  /** Epoch ms of the first move into progressing or done; kept when the issue moves back. */
  startedAt: number | null;
  /** Epoch ms of the latest move into `done`; null for other statuses and legacy notes. */
  completedAt: number | null;
}

export type TrackerEntity = Area | Initiative | Project | Issue;
/** Entities with a workflow status; areas have none. */
export type StatusEntity = Initiative | Project | Issue;

export interface TrackerSnapshot {
  areas: Area[];
  initiatives: Initiative[];
  projects: Project[];
  issues: Issue[];
}

export interface FileMetaLike {
  path: string;
  basename: string;
  mtime: number;
  ctime?: number;
}

const ENTITY_TYPE_SET = new Set<string>(ENTITY_TYPES);
const ISSUE_STATUS_SET = new Set<string>(ISSUE_STATUSES);
const ISSUE_PRIORITY_SET = new Set<string>(ISSUE_PRIORITIES);
const PROJECT_STATUS_SET = new Set<string>(PROJECT_STATUSES);
const INITIATIVE_STATUS_SET = new Set<string>(INITIATIVE_STATUSES);

export interface EntityColorPreset {
  readonly id: string;
  readonly label: string;
  readonly hex: string;
}

export const ENTITY_COLOR_PRESETS = [
  { id: "crimson", label: "Crimson", hex: "#dc2626" },
  { id: "coral", label: "Coral", hex: "#ef5350" },
  { id: "vermilion", label: "Vermilion", hex: "#ea580c" },
  { id: "orange", label: "Orange", hex: "#f97316" },
  { id: "amber", label: "Amber", hex: "#d97706" },
  { id: "gold", label: "Gold", hex: "#eab308" },
  { id: "lime", label: "Lime", hex: "#84cc16" },
  { id: "moss", label: "Moss", hex: "#4d7c0f" },
  { id: "green", label: "Green", hex: "#16a34a" },
  { id: "emerald", label: "Emerald", hex: "#10b981" },
  { id: "teal", label: "Teal", hex: "#0d9488" },
  { id: "turquoise", label: "Turquoise", hex: "#06b6d4" },
  { id: "sky", label: "Sky", hex: "#38bdf8" },
  { id: "cerulean", label: "Cerulean", hex: "#0284c7" },
  { id: "blue", label: "Blue", hex: "#2563eb" },
  { id: "indigo", label: "Indigo", hex: "#4f46e5" },
  { id: "violet", label: "Violet", hex: "#7c3aed" },
  { id: "purple", label: "Purple", hex: "#a855f7" },
  { id: "berry", label: "Berry", hex: "#a21caf" },
  { id: "magenta", label: "Magenta", hex: "#db2777" },
  { id: "rose", label: "Rose", hex: "#f43f5e" },
  { id: "sienna", label: "Sienna", hex: "#9a3412" },
  { id: "bronze", label: "Bronze", hex: "#a16207" },
  { id: "slate", label: "Slate", hex: "#64748b" },
] as const satisfies readonly EntityColorPreset[];

export type EntityColorPresetId = (typeof ENTITY_COLOR_PRESETS)[number]["id"];

const ENTITY_COLOR_BY_ID: ReadonlyMap<string, EntityColorPreset> = new Map(
  ENTITY_COLOR_PRESETS.map((preset) => [preset.id, preset]),
);

const HEX_COLOR_PATTERN = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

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

export function getEntityColorPreset(value: string | null | undefined): EntityColorPreset | null {
  if (!value) return null;
  return ENTITY_COLOR_BY_ID.get(value.trim().toLowerCase()) ?? null;
}

/** Accepts preset IDs or #rgb/#rrggbb hex values so raw frontmatter cannot inject arbitrary CSS. */
export function normalizeEntityColor(value: unknown): string | null {
  const raw = readNonEmptyString(value)?.toLowerCase();
  if (!raw) return null;
  if (ENTITY_COLOR_BY_ID.has(raw)) return raw;
  return HEX_COLOR_PATTERN.test(raw) ? raw : null;
}

export function resolveEntityColorHex(color: string | null | undefined): string | null {
  const normalized = normalizeEntityColor(color);
  if (!normalized) return null;
  return ENTITY_COLOR_BY_ID.get(normalized)?.hex ?? normalized;
}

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

/** Local `YYYY-MM-DD`, the value an `<input type="date">` holds; empty for null. */
export function formatDateInputValue(epochMs: number | null): string {
  if (epochMs === null) return "";
  return formatTimestamp(epochMs).slice(0, 10);
}

/** Keeps the time of day of `timeSource`, so a re-dated issue keeps its place within the day. */
export function parseDateInputValue(value: string, timeSource: number | null): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const time = timeSource === null ? null : new Date(timeSource);
  return new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    time?.getHours() ?? 0,
    time?.getMinutes() ?? 0,
    time?.getSeconds() ?? 0,
  ).getTime();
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
  const type = normalizeEntityType(frontmatter[FRONTMATTER_KEYS.type]);
  if (!type) return null;

  const { id, title } = inferIdAndTitle(
    file.basename,
    frontmatter[FRONTMATTER_KEYS.id],
    frontmatter[FRONTMATTER_KEYS.title],
  );
  const base: TrackerEntityBase = {
    id,
    title,
    filePath: file.path,
    basename: file.basename,
    mtime: file.mtime,
  };

  if (type === "area") {
    return {
      ...base,
      type: "area",
      description: readNonEmptyString(frontmatter[FRONTMATTER_KEYS.description]) ?? "",
    };
  }

  if (type === "initiative") {
    return {
      ...base,
      type: "initiative",
      status: normalizeInitiativeStatus(frontmatter[FRONTMATTER_KEYS.status]),
      areaRef: normalizeEntityRef(frontmatter[FRONTMATTER_KEYS.area]),
      description: readNonEmptyString(frontmatter[FRONTMATTER_KEYS.description]) ?? "",
      color: normalizeEntityColor(frontmatter[FRONTMATTER_KEYS.color]),
      order: normalizeOrder(frontmatter[FRONTMATTER_KEYS.order]),
    };
  }

  if (type === "project") {
    return {
      ...base,
      type: "project",
      status: normalizeProjectStatus(frontmatter[FRONTMATTER_KEYS.status]),
      initiativeRef: normalizeEntityRef(frontmatter[FRONTMATTER_KEYS.initiative]),
      description: readNonEmptyString(frontmatter[FRONTMATTER_KEYS.description]) ?? "",
      color: normalizeEntityColor(frontmatter[FRONTMATTER_KEYS.color]),
      order: normalizeOrder(frontmatter[FRONTMATTER_KEYS.order]),
    };
  }

  return {
    ...base,
    type: "issue",
    status: normalizeIssueStatus(frontmatter[FRONTMATTER_KEYS.status]),
    priority: normalizeIssuePriority(frontmatter[FRONTMATTER_KEYS.priority]),
    labels: normalizeLabels(frontmatter[FRONTMATTER_KEYS.labels]),
    projectRef: normalizeEntityRef(frontmatter[FRONTMATTER_KEYS.project]),
    order: normalizeOrder(frontmatter[FRONTMATTER_KEYS.order]),
    createdAt: normalizeTimestamp(frontmatter[FRONTMATTER_KEYS.created]) ?? file.ctime ?? null,
    startedAt: normalizeTimestamp(frontmatter[FRONTMATTER_KEYS.started]),
    completedAt: normalizeTimestamp(frontmatter[FRONTMATTER_KEYS.completed]),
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
