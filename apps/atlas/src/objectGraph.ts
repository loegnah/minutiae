import { SHARED_FRONTMATTER_KEYS } from "@minutiae/shared/frontmatterKeys";

import type { AtlasObject, IndexedFile, ObjectIndex } from "./objectIndex";
import type { ObjectType } from "./schema";

/** A note as the graph sees it: the metadata cache entries it needs, as plain data. */
export interface GraphFile extends IndexedFile {
  frontmatterLinks: readonly { key: string; link: string }[];
  /** Links in the body only. */
  links: readonly { link: string }[];
  listItems: readonly { line: number; task?: string }[];
}

/** Resolves link text written in `sourcePath` to a vault path, or null when nothing matches. */
export type LinkResolver = (linkpath: string, sourcePath: string) => string | null;

/** `key` is the frontmatter key that holds the link; null means the link is in the body. */
export interface LinkEdge {
  from: string;
  to: string;
  key: string | null;
}

export interface TaskItem {
  line: number;
  done: boolean;
}

export type ObjectIndexReader = Pick<ObjectIndex, "get" | "list">;

const KEYS = {
  status: "mnt_status",
  date: "mnt_date",
  initiative: "mnt_initiative",
  project: "mnt_project",
  supersedes: "mnt_supersedes",
  attendees: "mnt_attendees",
  component: "mnt_component",
  organization: "mnt_organization",
  owner: "mnt_owner",
  dependsOn: "mnt_depends_on",
  related: SHARED_FRONTMATTER_KEYS.related,
} as const;

// Obsidian reports list items as `key.0`, `key.1`.
function frontmatterKeyOf(cacheKey: string): string {
  return cacheKey.replace(/(\.\d+)+$/, "");
}

function linkpathOf(link: string): string {
  return link.split(/[#^]/)[0] ?? "";
}

export class ObjectGraph {
  private readonly outgoingByPath = new Map<string, LinkEdge[]>();
  private readonly incomingByPath = new Map<string, LinkEdge[]>();
  private readonly tasksByPath = new Map<string, TaskItem[]>();
  private readonly listeners = new Set<() => void>();

  constructor(
    readonly index: ObjectIndexReader,
    private readonly resolve: LinkResolver,
  ) {}

  /** Replaces everything; the files come from a full vault scan. */
  rebuild(files: readonly GraphFile[]): void {
    this.outgoingByPath.clear();
    this.incomingByPath.clear();
    this.tasksByPath.clear();
    for (const file of files) this.add(file);
    this.changed();
  }

  /** For a file that was added or whose metadata changed. */
  upsert(file: GraphFile): void {
    this.drop(file.path);
    this.add(file);
    this.changed();
  }

  remove(path: string): void {
    const hadIncoming = this.incomingByPath.has(path);
    if (this.drop(path) || hadIncoming) this.changed();
  }

  /** Links other notes hold to the old path move to the new one. */
  rename(oldPath: string, file: GraphFile): void {
    this.drop(oldPath);
    this.retargetIncoming(oldPath, file.path);
    this.drop(file.path);
    this.add(file);
    this.changed();
  }

  outgoing(path: string): readonly LinkEdge[] {
    return this.outgoingByPath.get(path) ?? [];
  }

  incoming(path: string): readonly LinkEdge[] {
    return this.incomingByPath.get(path) ?? [];
  }

  tasks(path: string): readonly TaskItem[] {
    return this.tasksByPath.get(path) ?? [];
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private add(file: GraphFile): void {
    const seen = new Set<string>();
    const edges: LinkEdge[] = [];
    const addEdge = (key: string | null, link: string): void => {
      const linkpath = linkpathOf(link);
      const to = linkpath ? this.resolve(linkpath, file.path) : null;
      if (!to || to === file.path) return;
      const id = JSON.stringify([key, to]);
      if (seen.has(id)) return;
      seen.add(id);
      edges.push({ from: file.path, to, key });
    };
    for (const { key, link } of file.frontmatterLinks) addEdge(frontmatterKeyOf(key), link);
    for (const { link } of file.links) addEdge(null, link);

    this.outgoingByPath.set(file.path, edges);
    for (const edge of edges) this.pushIncoming(edge);

    const tasks = file.listItems
      .filter((item) => item.task !== undefined)
      .map((item) => ({ line: item.line, done: item.task !== " " }));
    if (tasks.length > 0) this.tasksByPath.set(file.path, tasks);
  }

  /** True when the file had any stored data. */
  private drop(path: string): boolean {
    const edges = this.outgoingByPath.get(path);
    this.outgoingByPath.delete(path);
    for (const edge of edges ?? []) {
      const remaining = this.incoming(edge.to).filter((other) => other.from !== path);
      if (remaining.length > 0) this.incomingByPath.set(edge.to, remaining);
      else this.incomingByPath.delete(edge.to);
    }
    const hadTasks = this.tasksByPath.delete(path);
    return edges !== undefined || hadTasks;
  }

  private retargetIncoming(oldPath: string, newPath: string): void {
    const edges = this.incomingByPath.get(oldPath);
    if (!edges) return;
    this.incomingByPath.delete(oldPath);
    for (const edge of edges) {
      const moved = { ...edge, to: newPath };
      const source = this.outgoing(edge.from).map((other) => (other === edge ? moved : other));
      this.outgoingByPath.set(edge.from, source);
      this.pushIncoming(moved);
    }
  }

  private pushIncoming(edge: LinkEdge): void {
    const list = this.incomingByPath.get(edge.to);
    if (list) list.push(edge);
    else this.incomingByPath.set(edge.to, [edge]);
  }

  private changed(): void {
    for (const listener of this.listeners) listener();
  }
}

/** Frontmatter keys to match; null stands for a link in the body. */
type ViaFilter = readonly (string | null)[];

/** Objects of `type` that link to `target`, in index order. */
export function linkedFrom(
  graph: ObjectGraph,
  target: string,
  type: ObjectType,
  via?: ViaFilter,
): AtlasObject[] {
  const sources = new Set(
    graph
      .incoming(target)
      .filter((edge) => !via || via.includes(edge.key))
      .map((edge) => edge.from),
  );
  return graph.index.list(type).filter((object) => sources.has(object.path));
}

/** Objects of `type` that `path` links to through `key`, in link order. */
export function linkedTo(
  graph: ObjectGraph,
  path: string,
  key: string,
  type: ObjectType,
): AtlasObject[] {
  const found = new Map<string, AtlasObject>();
  for (const edge of graph.outgoing(path)) {
    if (edge.key !== key) continue;
    const object = graph.index.get(edge.to);
    if (object?.type === type) found.set(object.path, object);
  }
  return [...found.values()];
}

export function stringField(object: AtlasObject, key: string): string | null {
  const value = object.frontmatter[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function dateOf(object: AtlasObject): number | null {
  const raw = stringField(object, KEYS.date);
  const time = raw === null ? Number.NaN : Date.parse(raw);
  return Number.isNaN(time) ? null : time;
}

/** Undated objects come last; objects with the same date keep their order. */
function sortByDate(objects: readonly AtlasObject[], direction: 1 | -1): AtlasObject[] {
  return objects
    .map((object) => ({ object, time: dateOf(object) }))
    .sort((a, b) => {
      if (a.time === b.time) return 0;
      if (a.time === null) return 1;
      if (b.time === null) return -1;
      return (a.time - b.time) * direction;
    })
    .map(({ object }) => object);
}

function newestFirst(objects: readonly AtlasObject[]): AtlasObject[] {
  return sortByDate(objects, -1);
}

const ISSUE_STATUSES = ["backlog", "todo", "paused", "progressing", "done", "canceled"];
const ISSUE_TODO = ["backlog", "todo"];
const ISSUE_IN_PROGRESS = ["progressing", "paused"];
const PROJECT_STATUSES = ["planned", "paused", "progressing", "ongoing", "completed", "canceled"];
const INITIATIVE_STATUSES = ["planned", "active", "completed", "canceled"];
const ACTIVE_PROJECT_STATUSES = ["progressing", "ongoing", "paused"];

/** Mirrors how the tracker reads a missing or unknown status. */
export function issueStatusOf(issue: AtlasObject): string {
  const status = stringField(issue, KEYS.status)?.toLowerCase();
  return status && ISSUE_STATUSES.includes(status) ? status : "backlog";
}

/** Mirrors the tracker: a missing or unknown status is active. */
export function initiativeStatusOf(initiative: AtlasObject): string {
  const status = stringField(initiative, KEYS.status)?.toLowerCase();
  return status && INITIATIVE_STATUSES.includes(status) ? status : "active";
}

export function projectStatusOf(project: AtlasObject): string {
  const status = stringField(project, KEYS.status)?.toLowerCase();
  if (status === "always") return "ongoing";
  if (status === "active") return "progressing";
  return status && PROJECT_STATUSES.includes(status) ? status : "planned";
}

function isOpenIssue(issue: AtlasObject): boolean {
  const status = issueStatusOf(issue);
  return status !== "done" && status !== "canceled";
}

export interface ProgressCount {
  done: number;
  /** All issues except the canceled ones. */
  total: number;
  /** 0 when there is nothing to count. */
  ratio: number;
}

export function countProgress(issues: readonly AtlasObject[]): ProgressCount {
  const statuses = issues.map(issueStatusOf);
  const done = statuses.filter((status) => status === "done").length;
  const total = statuses.filter((status) => status !== "canceled").length;
  return { done, total, ratio: total === 0 ? 0 : done / total };
}

function issuesOfProject(graph: ObjectGraph, projectPath: string): AtlasObject[] {
  return linkedFrom(graph, projectPath, "issue", [KEYS.project]);
}

/** Follows `step` until it ends or loops; the start is not included. */
function follow(start: string, step: (path: string) => AtlasObject | undefined): AtlasObject[] {
  const visited = new Set([start]);
  const chain: AtlasObject[] = [];
  for (let next = step(start); next && !visited.has(next.path); next = step(next.path)) {
    visited.add(next.path);
    chain.push(next);
  }
  return chain;
}

export interface DecisionChain {
  /** The decisions this one replaced, nearest first. */
  older: AtlasObject[];
  /** The decisions that replaced this one, nearest first. */
  newer: AtlasObject[];
  /** The decision that replaced this one directly; the banner names it. */
  supersededBy: AtlasObject | null;
}

export function decisionChain(graph: ObjectGraph, path: string): DecisionChain {
  const older = follow(path, (from) => linkedTo(graph, from, KEYS.supersedes, "decision")[0]);
  const newer = follow(path, (from) => linkedFrom(graph, from, "decision", [KEYS.supersedes])[0]);
  return { older, newer, supersededBy: newer[0] ?? null };
}

export interface ActionItem {
  line: number;
  done: boolean;
  text: string;
}

const TASK_MARKER = /^\s*(?:[-*+]|\d+[.)])\s+\[[^\]]\]\s*/;

/** Checkbox items of the note; an item whose line the getter cannot return is skipped. */
export function meetingActionItems(
  graph: ObjectGraph,
  path: string,
  lineText: (line: number) => string | undefined,
): ActionItem[] {
  const items: ActionItem[] = [];
  for (const { line, done } of graph.tasks(path)) {
    const raw = lineText(line);
    if (raw !== undefined) items.push({ line, done, text: raw.replace(TASK_MARKER, "").trim() });
  }
  return items;
}

export function meetingAttendees(graph: ObjectGraph, path: string): AtlasObject[] {
  return linkedTo(graph, path, KEYS.attendees, "person");
}

export interface MeetingNeighbors {
  previous: AtlasObject | null;
  next: AtlasObject | null;
}

/** Neighbors among the dated meetings of the same initiative, oldest to newest. */
export function meetingNeighbors(graph: ObjectGraph, path: string): MeetingNeighbors {
  const none = { previous: null, next: null };
  const self = graph.index.get(path);
  const initiative = linkedTo(graph, path, KEYS.initiative, "initiative")[0];
  if (self?.type !== "meeting" || !initiative || dateOf(self) === null) return none;

  const siblings = sortByDate(
    linkedFrom(graph, initiative.path, "meeting", [KEYS.initiative]),
    1,
  ).filter((meeting) => dateOf(meeting) !== null);
  const at = siblings.findIndex((meeting) => meeting.path === path);
  if (at < 0) return none;
  return { previous: siblings[at - 1] ?? null, next: siblings[at + 1] ?? null };
}

/** The projects of the meeting's initiative that are progressing, ongoing or paused. */
export function meetingProjects(graph: ObjectGraph, path: string): AtlasObject[] {
  const initiative = linkedTo(graph, path, KEYS.initiative, "initiative")[0];
  if (!initiative) return [];
  return linkedFrom(graph, initiative.path, "project", [KEYS.initiative]).filter((project) =>
    ACTIVE_PROJECT_STATUSES.includes(projectStatusOf(project)),
  );
}

export interface MeetingOutputs {
  decisions: AtlasObject[];
  issues: AtlasObject[];
}

export function meetingOutputs(graph: ObjectGraph, path: string): MeetingOutputs {
  return {
    decisions: newestFirst(linkedFrom(graph, path, "decision")),
    issues: linkedFrom(graph, path, "issue"),
  };
}

export interface ProjectSummary {
  project: AtlasObject;
  status: string;
  progress: ProgressCount;
}

export interface InitiativeOverview {
  /** Projects that are progressing, ongoing or paused. */
  activeProjects: ProjectSummary[];
  /** Issues of every project of the initiative that are not done or canceled. */
  openIssueCount: number;
  decisions: AtlasObject[];
  components: AtlasObject[];
  meetings: AtlasObject[];
  /** The people who attended its meetings, most meetings first. */
  people: { person: AtlasObject; meetings: number }[];
}

export function initiativeOverview(graph: ObjectGraph, path: string): InitiativeOverview {
  const projects = linkedFrom(graph, path, "project", [KEYS.initiative]);
  const issuesByProject = projects.map((project) => issuesOfProject(graph, project.path));
  const meetings = newestFirst(linkedFrom(graph, path, "meeting", [KEYS.initiative]));

  const attendance = new Map<string, { person: AtlasObject; meetings: number }>();
  for (const meeting of meetings) {
    for (const person of linkedTo(graph, meeting.path, KEYS.attendees, "person")) {
      const entry = attendance.get(person.path) ?? { person, meetings: 0 };
      entry.meetings += 1;
      attendance.set(person.path, entry);
    }
  }

  return {
    activeProjects: projects.flatMap((project, at) => {
      const status = projectStatusOf(project);
      if (!ACTIVE_PROJECT_STATUSES.includes(status)) return [];
      return [{ project, status, progress: countProgress(issuesByProject[at] ?? []) }];
    }),
    openIssueCount: issuesByProject.flat().filter(isOpenIssue).length,
    decisions: newestFirst(linkedFrom(graph, path, "decision", [KEYS.initiative])),
    components: linkedFrom(graph, path, "component", [KEYS.initiative]),
    meetings,
    people: [...attendance.values()].sort((a, b) => b.meetings - a.meetings),
  };
}

export interface ProjectOverview {
  progress: ProgressCount;
  /** Backlog and todo. */
  todo: AtlasObject[];
  /** Progressing and paused. */
  inProgress: AtlasObject[];
  done: AtlasObject[];
  decisions: AtlasObject[];
  meetings: AtlasObject[];
}

export function projectOverview(graph: ObjectGraph, path: string): ProjectOverview {
  const issues = issuesOfProject(graph, path);
  const inGroup = (statuses: readonly string[]) =>
    issues.filter((issue) => statuses.includes(issueStatusOf(issue)));
  return {
    progress: countProgress(issues),
    todo: inGroup(ISSUE_TODO),
    inProgress: inGroup(ISSUE_IN_PROGRESS),
    done: inGroup(["done"]),
    decisions: newestFirst(linkedFrom(graph, path, "decision")),
    meetings: newestFirst(linkedFrom(graph, path, "meeting")),
  };
}

export interface PersonOverview {
  meetings: AtlasObject[];
  components: AtlasObject[];
  decisions: AtlasObject[];
}

export function personOverview(graph: ObjectGraph, path: string): PersonOverview {
  return {
    meetings: newestFirst(linkedFrom(graph, path, "meeting", [KEYS.attendees])),
    components: linkedFrom(graph, path, "component", [KEYS.owner]),
    decisions: newestFirst(linkedFrom(graph, path, "decision")),
  };
}

export interface OrganizationOverview {
  people: AtlasObject[];
  /** Meetings that any of the people attended, newest first. */
  meetings: AtlasObject[];
  /** Initiatives of those meetings, in the order the meetings appear. */
  initiatives: AtlasObject[];
}

export function organizationOverview(graph: ObjectGraph, path: string): OrganizationOverview {
  const people = linkedFrom(graph, path, "person", [KEYS.organization]);
  const attended = new Map<string, AtlasObject>();
  for (const person of people) {
    for (const meeting of linkedFrom(graph, person.path, "meeting", [KEYS.attendees])) {
      attended.set(meeting.path, meeting);
    }
  }
  const meetings = newestFirst([...attended.values()]);
  const initiatives = new Map<string, AtlasObject>();
  for (const meeting of meetings) {
    for (const initiative of linkedTo(graph, meeting.path, KEYS.initiative, "initiative")) {
      initiatives.set(initiative.path, initiative);
    }
  }
  return { people, meetings, initiatives: [...initiatives.values()] };
}

export interface ComponentOverview {
  /** The components this one depends on. */
  dependsOn: AtlasObject[];
  /** The components that depend on this one. */
  dependedBy: AtlasObject[];
  decisions: AtlasObject[];
  /** Issues not done or canceled that link here from the body or through `mnt_related`. */
  openIssues: AtlasObject[];
}

export function componentOverview(graph: ObjectGraph, path: string): ComponentOverview {
  return {
    dependsOn: linkedTo(graph, path, KEYS.dependsOn, "component"),
    dependedBy: linkedFrom(graph, path, "component", [KEYS.dependsOn]),
    decisions: newestFirst(linkedFrom(graph, path, "decision")),
    openIssues: linkedFrom(graph, path, "issue", [null, KEYS.related]).filter(isOpenIssue),
  };
}

/** Objects that the note's body links to, once each, in link order. */
function linkedFromBody(graph: ObjectGraph, path: string): AtlasObject[] {
  const found = new Map<string, AtlasObject>();
  for (const edge of graph.outgoing(path)) {
    const object = edge.key === null ? graph.index.get(edge.to) : null;
    if (object) found.set(object.path, object);
  }
  return [...found.values()];
}

/** Objects of these types are things a decision can change. */
const IMPACT_TYPES: readonly ObjectType[] = ["component", "issue", "project", "initiative"];

export interface DecisionImpact {
  components: AtlasObject[];
  /** Other affected objects that the decision body names. */
  mentioned: AtlasObject[];
}

export function decisionImpact(graph: ObjectGraph, path: string): DecisionImpact {
  const components = linkedTo(graph, path, KEYS.component, "component");
  const listed = new Set(components.map((component) => component.path));
  const mentioned = linkedFromBody(graph, path).filter(
    (object) => IMPACT_TYPES.includes(object.type) && !listed.has(object.path),
  );
  return { components, mentioned };
}

/** Objects linked in either direction, through any key or the body, in index order. */
export function connectedObjects(
  graph: ObjectGraph,
  path: string,
  types?: readonly ObjectType[],
): AtlasObject[] {
  const paths = new Set<string>();
  for (const edge of graph.outgoing(path)) paths.add(edge.to);
  for (const edge of graph.incoming(path)) paths.add(edge.from);
  paths.delete(path);
  return graph.index
    .list()
    .filter((object) => paths.has(object.path) && (!types || types.includes(object.type)));
}
