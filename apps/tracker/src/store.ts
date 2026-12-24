import { normalizeEntityColor } from "@minutiae/shared/entityColors";
import { extractNoteBody, normalizeNoteBody, replaceNoteBody } from "@minutiae/shared/noteBody";
import {
  addObjectManifestIdPrefix,
  addObjectManifestUser,
  isInObjectTypeFolder,
  objectIdPrefix,
  objectManifestPath,
  objectTypeFolder,
  parseObjectManifest,
  serializeObjectManifest,
} from "@minutiae/shared/objectFolders";
import { buildObjectFileName, nextObjectId, parseObjectFileName } from "@minutiae/shared/objectIds";
import type { App, MetadataCache, TFile } from "obsidian";

import {
  type Team,
  type EntityType,
  type Initiative,
  type InitiativeStatus,
  type Issue,
  type IssuePriority,
  type IssueStatus,
  type Project,
  type ProjectStatus,
  type TrackerEntity,
  type TrackerSnapshot,
  DEFAULT_ENTITY_ID_PREFIXES,
  DEFAULT_NEW_ISSUE_STATUS,
  FRONTMATTER_KEYS,
  TRACKER_OBJECT_USER,
  type TrackerEntityBase,
  entityIdAndTitle,
  formatTimestamp,
  normalizeEntityRef,
  normalizeInitiativeStatus,
  normalizeIssuePriority,
  normalizeIssueStatus,
  normalizeLabels,
  normalizeProjectStatus,
  parseEntityFromFrontmatter,
} from "./model";
import {
  type NoteLinkChanges,
  applyNoteLinkChanges,
  hasNoteLinkChanges,
  normalizeNoteLinks,
} from "./noteLinks";
import {
  ORDER_STEP,
  compareIssuesManual,
  compareOrderedManual,
  computeKanbanDrop,
  computeOrderedDrop,
  getEntitiesOfType,
  resolveTeamForInitiative,
  resolveInitiativeForProject,
  resolveProjectForIssue,
} from "./query";

/** Second precision matches the stored text, so a refresh yields the same value. */
function toStoredPrecision(epochMs: number): number {
  return Math.floor(epochMs / 1000) * 1000;
}

function completedAtAfterStatus(
  previous: Pick<Issue, "status" | "completedAt"> | null,
  nextStatus: IssueStatus,
  now: number,
): number | null {
  if (nextStatus !== "done") return null;
  if (previous?.status === "done") return previous.completedAt;
  return toStoredPrecision(now);
}

const WORK_STARTED_STATUSES: ReadonlySet<IssueStatus> = new Set(["progressing", "done"]);

function startedAtAfterStatus(
  previousStartedAt: number | null,
  nextStatus: IssueStatus,
  now: number,
): number | null {
  if (previousStartedAt !== null || !WORK_STARTED_STATUSES.has(nextStatus)) {
    return previousStartedAt;
  }
  return toStoredPrecision(now);
}

type TimestampKey =
  | typeof FRONTMATTER_KEYS.created
  | typeof FRONTMATTER_KEYS.started
  | typeof FRONTMATTER_KEYS.completed;

/** Returns the links as stored afterwards; untouched entries keep their exact form. */
function writeRelatedLinks(
  fm: Record<string, unknown>,
  changes: NoteLinkChanges | undefined,
  current: string[],
): string[] {
  if (!changes || !hasNoteLinkChanges(changes)) return current;
  const next = applyNoteLinkChanges(fm[FRONTMATTER_KEYS.related], changes);
  if (next.length > 0) fm[FRONTMATTER_KEYS.related] = next;
  else delete fm[FRONTMATTER_KEYS.related];
  return normalizeNoteLinks(next);
}

function writeNewRelatedLinks(frontmatter: Record<string, unknown>, links: string[]): void {
  if (links.length > 0) frontmatter[FRONTMATTER_KEYS.related] = links;
}

/** Callers write a field only when it changes, so a hand-written value survives other edits. */
function writeTimestampField(
  fm: Record<string, unknown>,
  key: TimestampKey,
  epochMs: number | null,
): void {
  if (epochMs !== null) fm[key] = formatTimestamp(epochMs);
  else delete fm[key];
}

export const ISSUE_BODY_CONFLICT_MESSAGE =
  "The note body changed outside this modal. Reopen the issue to edit it.";

export interface VaultFileEntry {
  path: string;
  basename: string;
  mtime: number;
  ctime?: number;
  frontmatter: Record<string, unknown> | null;
}

export interface TrackerVaultAdapter {
  listMarkdownFiles(): VaultFileEntry[];
  exists(path: string): boolean;
  ensureFolder(folderPath: string): Promise<void>;
  createFile(path: string, content: string): Promise<VaultFileEntry>;
  updateFrontmatter(path: string, updater: (fm: Record<string, unknown>) => void): Promise<void>;
  /** The note text after the frontmatter block. */
  readBody(path: string): Promise<string>;
  /** Replaces the body atomically and leaves the frontmatter as it is; `update` may throw to abort. */
  processBody(path: string, update: (body: string) => string): Promise<void>;
  deleteFile(path: string): Promise<void>;
  /** Other notes' links to the file follow the new name. */
  renameFile(path: string, newPath: string): Promise<void>;
  /** The text inside `[[...]]` that links `sourcePath` to the note at `targetPath`. */
  linktext(targetPath: string, sourcePath: string): string;
  openFile(path: string, newLeaf?: boolean): Promise<void>;
  /** Any vault file, such as object.json; null when it does not exist. */
  readTextFile(path: string): Promise<string | null>;
  writeTextFile(path: string, content: string): Promise<void>;
}

export interface CreateTeamInput {
  title: string;
  description?: string;
  related?: string[];
  body?: string;
}

/** Related links change by explicit add/remove, so links written elsewhere meanwhile are kept. */
export interface UpdateTeamPatch {
  title?: string;
  description?: string;
  relatedChanges?: NoteLinkChanges;
}

export interface CreateInitiativeInput {
  title: string;
  status?: InitiativeStatus;
  teamId?: string | null;
  description?: string;
  color?: string | null;
  related?: string[];
  body?: string;
}

export interface UpdateInitiativePatch {
  title?: string;
  status?: InitiativeStatus;
  teamId?: string | null;
  description?: string;
  color?: string | null;
  relatedChanges?: NoteLinkChanges;
}

export interface CreateProjectInput {
  title: string;
  status?: ProjectStatus;
  initiativeId?: string | null;
  description?: string;
  color?: string | null;
  related?: string[];
  body?: string;
}

export interface UpdateProjectPatch {
  title?: string;
  status?: ProjectStatus;
  initiativeId?: string | null;
  description?: string;
  color?: string | null;
  order?: number;
  relatedChanges?: NoteLinkChanges;
}

export interface CreateIssueInput {
  title: string;
  status?: IssueStatus;
  priority?: IssuePriority;
  labels?: string[];
  projectId?: string | null;
  related?: string[];
  body?: string;
}

export interface UpdateIssuePatch {
  title?: string;
  status?: IssueStatus;
  priority?: IssuePriority;
  labels?: string[];
  projectId?: string | null;
  order?: number;
  /** Explicit dates override the automatic ones; null removes the field. */
  createdAt?: number | null;
  startedAt?: number | null;
  /** Ignored unless the issue ends up done. */
  completedAt?: number | null;
  relatedChanges?: NoteLinkChanges;
}

export interface MoveIssuePlacement {
  targetIndex?: number;
  beforeIssueId?: string | null;
  afterIssueId?: string | null;
}

export interface MoveProjectPlacement {
  targetIndex?: number;
  beforeProjectId?: string | null;
  afterProjectId?: string | null;
}

const YAML_UNSAFE_PATTERN = /(^[\s-?:,[\]{}#&*!|>'"%@`]|[:#\n\r\t]|^\s*$|\s$)/;
const YAML_LITERAL_PATTERN = /^(true|false|null|~|[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?)$/i;

export function normalizeVaultPath(path: string): string {
  return path
    .replace(/\\/g, "/")
    .replace(/\/+/g, "/")
    .replace(/^\/+|\/+$/g, "")
    .trim();
}

/** An empty folder means the whole vault. */
export function isFileInFolder(filePath: string, folder: string): boolean {
  const normalizedFolder = normalizeVaultPath(folder);
  if (!normalizedFolder) return true;
  return normalizeVaultPath(filePath).startsWith(`${normalizedFolder}/`);
}

function formatYamlScalar(value: string | number | boolean): string {
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (YAML_UNSAFE_PATTERN.test(value) || YAML_LITERAL_PATTERN.test(value)) {
    return JSON.stringify(value);
  }
  return value;
}

export function serializeFrontmatterNote(
  frontmatter: Record<string, unknown>,
  body?: string,
): string {
  const lines: string[] = ["---"];
  for (const [key, value] of Object.entries(frontmatter)) {
    if (value === undefined || value === null) continue;
    if (Array.isArray(value)) {
      if (value.length === 0) {
        lines.push(`${key}: []`);
      } else {
        lines.push(`${key}:`);
        for (const item of value) {
          if (typeof item === "string" || typeof item === "number" || typeof item === "boolean") {
            lines.push(`  - ${formatYamlScalar(item)}`);
          }
        }
      }
      continue;
    }
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      lines.push(`${key}: ${formatYamlScalar(value)}`);
    }
  }
  lines.push("---");

  const trimmedBody = body?.trimEnd() ?? "";
  if (trimmedBody.length > 0) {
    return `${lines.join("\n")}\n\n${trimmedBody}\n`;
  }
  return `${lines.join("\n")}\n`;
}

type EntityNaming = Pick<TrackerEntityBase, "id" | "title" | "filePath" | "basename">;

function namingOf({ id, title, filePath, basename }: TrackerEntity): EntityNaming {
  return { id, title, filePath, basename };
}

function compareById(a: { id: string }, b: { id: string }): number {
  return a.id.localeCompare(b.id, undefined, { numeric: true, sensitivity: "base" });
}

function isVaultFile(file: unknown): file is TFile {
  return !!file && typeof file === "object" && "extension" in file;
}

function isMarkdownFile(file: unknown): file is TFile {
  return isVaultFile(file) && file.extension === "md";
}

/** Internal Obsidian API: runs the callback once indexing and link resolution are idle. */
interface MetadataCacheIdleHook {
  onCleanCache?(callback: () => void): void;
}

/** Frontmatter read before the initial index finishes can miss entities that exist. */
export function whenMetadataCacheSettled(
  cache: Pick<MetadataCache, "on" | "offref"> & MetadataCacheIdleHook,
  callback: () => void,
): void {
  if (typeof cache.onCleanCache === "function") {
    cache.onCleanCache(callback);
    return;
  }
  const ref = cache.on("resolved", () => {
    cache.offref(ref);
    callback();
  });
}

export function createObsidianVaultAdapter(app: App): TrackerVaultAdapter {
  const resolveMarkdownFile = (path: string): TFile => {
    const found = app.vault.getAbstractFileByPath(normalizeVaultPath(path));
    if (!isMarkdownFile(found)) {
      throw new Error(`Markdown file not found: ${path}`);
    }
    return found;
  };

  return {
    listMarkdownFiles(): VaultFileEntry[] {
      return app.vault.getMarkdownFiles().map((file) => ({
        path: normalizeVaultPath(file.path),
        basename: file.basename,
        mtime: file.stat.mtime,
        ctime: file.stat.ctime,
        frontmatter:
          (app.metadataCache.getFileCache(file)?.frontmatter as
            | Record<string, unknown>
            | undefined) ?? null,
      }));
    },

    exists(path: string): boolean {
      return app.vault.getAbstractFileByPath(normalizeVaultPath(path)) !== null;
    },

    async ensureFolder(folderPath: string): Promise<void> {
      const normalized = normalizeVaultPath(folderPath);
      if (!normalized) return;
      const segments = normalized.split("/");
      let current = "";
      for (const segment of segments) {
        current = current ? `${current}/${segment}` : segment;
        if (!app.vault.getAbstractFileByPath(current)) {
          await app.vault.createFolder(current);
        }
      }
    },

    async createFile(path: string, content: string): Promise<VaultFileEntry> {
      const normalized = normalizeVaultPath(path);
      const created = await app.vault.create(normalized, content);
      return {
        path: normalizeVaultPath(created.path),
        basename: created.basename,
        mtime: created.stat.mtime,
        ctime: created.stat.ctime,
        frontmatter: null,
      };
    },

    async updateFrontmatter(
      path: string,
      updater: (fm: Record<string, unknown>) => void,
    ): Promise<void> {
      const file = resolveMarkdownFile(path);
      await app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
        updater(fm);
      });
    },

    async readBody(path: string): Promise<string> {
      return extractNoteBody(await app.vault.read(resolveMarkdownFile(path)));
    },

    async processBody(path: string, update: (body: string) => string): Promise<void> {
      await app.vault.process(resolveMarkdownFile(path), (content) =>
        replaceNoteBody(content, update(extractNoteBody(content))),
      );
    },

    async deleteFile(path: string): Promise<void> {
      const file = resolveMarkdownFile(path);
      await app.fileManager.trashFile(file);
    },

    async renameFile(path: string, newPath: string): Promise<void> {
      await app.fileManager.renameFile(resolveMarkdownFile(path), normalizeVaultPath(newPath));
    },

    linktext(targetPath: string, sourcePath: string): string {
      return app.metadataCache.fileToLinktext(
        resolveMarkdownFile(targetPath),
        normalizeVaultPath(sourcePath),
        true,
      );
    },

    async openFile(path: string, newLeaf = true): Promise<void> {
      const file = resolveMarkdownFile(path);
      const leaf = app.workspace.getLeaf(newLeaf ? "tab" : false);
      await leaf.openFile(file);
    },

    async readTextFile(path: string): Promise<string | null> {
      const normalized = normalizeVaultPath(path);
      if (!(await app.vault.adapter.exists(normalized))) return null;
      return app.vault.adapter.read(normalized);
    },

    async writeTextFile(path: string, content: string): Promise<void> {
      const normalized = normalizeVaultPath(path);
      const existing = app.vault.getAbstractFileByPath(normalized);
      if (isVaultFile(existing)) await app.vault.modify(existing, content);
      else if (await app.vault.adapter.exists(normalized)) {
        await app.vault.adapter.write(normalized, content);
      } else await app.vault.create(normalized, content);
    },
  };
}

export class TrackerStore {
  private snapshot: TrackerSnapshot = { teams: [], initiatives: [], projects: [], issues: [] };
  private readonly listeners = new Set<(snapshot: TrackerSnapshot) => void>();
  private readonly pendingDeletes = new Set<string>();

  constructor(private readonly adapter: TrackerVaultAdapter) {}

  getSnapshot(): TrackerSnapshot {
    return this.snapshot;
  }

  subscribe(listener: (snapshot: TrackerSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  refresh(): TrackerSnapshot {
    const teams: Team[] = [];
    const initiatives: Initiative[] = [];
    const projects: Project[] = [];
    const issues: Issue[] = [];

    for (const file of this.adapter.listMarkdownFiles()) {
      const entity = parseEntityFromFrontmatter(file, file.frontmatter);
      if (!entity) continue;
      if (entity.type === "team") teams.push(entity);
      else if (entity.type === "initiative") initiatives.push(entity);
      else if (entity.type === "project") projects.push(entity);
      else issues.push(entity);
    }

    teams.sort(compareById);
    initiatives.sort(compareOrderedManual);
    projects.sort(compareById);
    issues.sort(compareIssuesManual);

    this.snapshot = { teams, initiatives, projects, issues };
    this.emit();
    return this.snapshot;
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener(this.snapshot);
    }
  }

  /** Creates the type folder and lists the tracker and an `idPrefix` in its object.json; other fields stay. */
  private async ensureObjectFolder(
    type: EntityType,
  ): Promise<{ folder: string; idPrefix: string }> {
    const folder = objectTypeFolder(type);
    await this.adapter.ensureFolder(folder);
    const manifestPath = objectManifestPath(type);
    const text = await this.adapter.readTextFile(manifestPath);
    const manifest = text === null ? null : parseObjectManifest(text);
    if (text !== null && manifest === null) {
      throw new Error(`${manifestPath} is not valid; fix it and try again.`);
    }
    const withUser = addObjectManifestUser(manifest, TRACKER_OBJECT_USER) ?? manifest;
    const next = addObjectManifestIdPrefix(withUser, DEFAULT_ENTITY_ID_PREFIXES[type]) ?? withUser;
    if (next && next !== manifest) {
      await this.adapter.writeTextFile(manifestPath, serializeObjectManifest(next));
    }
    return { folder, idPrefix: objectIdPrefix(next, DEFAULT_ENTITY_ID_PREFIXES[type]) };
  }

  /** Every note in the type folder counts, so an id is never reused even for a note the tracker skips. */
  private async allocateEntityFile(
    type: EntityType,
    title: string,
  ): Promise<{ id: string; filePath: string }> {
    const { folder, idPrefix } = await this.ensureObjectFolder(type);
    const basenames = this.adapter
      .listMarkdownFiles()
      .filter((file) => isInObjectTypeFolder(file.path, type))
      .map((file) => file.basename);
    const id = nextObjectId(idPrefix, basenames);
    return { id, filePath: this.allocateUniquePath(folder, buildObjectFileName(id, title)) };
  }

  /** A wikilink to the entity's note, or the ref as given when no entity has that id. */
  private relationValue(type: EntityType, ref: string, sourcePath: string): string {
    const target = getEntitiesOfType(this.snapshot, type).find((item) => item.id === ref);
    return target ? `[[${this.adapter.linktext(target.filePath, sourcePath)}]]` : ref;
  }

  /** Writes or removes a relation key; resolves the ref as a later refresh reads it. */
  private writeRelation(
    fm: Record<string, unknown>,
    type: "team" | "initiative" | "project",
    ref: string | null,
    sourcePath: string,
  ): string | null {
    if (!ref) {
      delete fm[FRONTMATTER_KEYS[type]];
      return null;
    }
    const value = this.relationValue(type, ref, sourcePath);
    fm[FRONTMATTER_KEYS[type]] = value;
    return normalizeEntityRef(value);
  }

  /**
   * The title lives only in the file name, so a new title renames the note in its folder.
   * Callers await only a real rename, so an edit that keeps the title settles as before.
   */
  private planTitleRename(entity: TrackerEntity, title: string): EntityNaming | null {
    if (title === entity.title) return null;
    const folder = entity.filePath.slice(0, entity.filePath.lastIndexOf("/") + 1);
    const fileName = buildObjectFileName(parseObjectFileName(entity.basename).id, title);
    const filePath = `${folder}${fileName}`;
    if (filePath === entity.filePath) return null;
    if (this.adapter.exists(filePath)) {
      throw new Error(`Cannot rename the note: ${filePath} already exists.`);
    }
    const basename = fileName.slice(0, -".md".length);
    return { ...entityIdAndTitle(basename), filePath, basename };
  }

  private allocateUniquePath(folder: string, fileName: string): string {
    const base = fileName.endsWith(".md") ? fileName.slice(0, -3) : fileName;
    let candidate = `${folder}/${base}.md`;
    let suffix = 2;
    while (this.adapter.exists(candidate)) {
      candidate = `${folder}/${base} (${suffix}).md`;
      suffix += 1;
    }
    return candidate;
  }

  private nextTailOrderForStatus<T extends { status: string; order: number | null }>(
    items: readonly T[],
    status: string,
  ): number {
    let maxOrder = 0;
    for (const item of items) {
      if (item.status !== status || item.order === null) continue;
      if (item.order > maxOrder) maxOrder = item.order;
    }
    return maxOrder + ORDER_STEP;
  }

  async createTeam(input: CreateTeamInput): Promise<Team> {
    const title = input.title.trim();
    if (!title) throw new Error("Team title cannot be empty.");

    const description = input.description?.trim() ?? "";

    const related = normalizeNoteLinks(input.related ?? []);
    const { id, filePath } = await this.allocateEntityFile("team", title);

    const frontmatter: Record<string, unknown> = {
      [FRONTMATTER_KEYS.object]: "team",
    };
    if (description) frontmatter[FRONTMATTER_KEYS.description] = description;
    writeNewRelatedLinks(frontmatter, related);

    const created = await this.adapter.createFile(
      filePath,
      serializeFrontmatterNote(frontmatter, input.body),
    );
    const team: Team = {
      type: "team",
      id,
      title: entityIdAndTitle(created.basename).title,
      description,
      related,
      filePath: created.path,
      basename: created.basename,
      mtime: created.mtime,
    };
    this.snapshot = {
      ...this.snapshot,
      teams: [...this.snapshot.teams, team].sort(compareById),
    };
    this.emit();
    return team;
  }

  async updateTeam(id: string, patch: UpdateTeamPatch): Promise<Team | null> {
    const existing = this.snapshot.teams.find((item) => item.id === id);
    if (!existing) return null;

    const nextTitle =
      patch.title !== undefined ? patch.title.trim() || existing.title : existing.title;
    const nextDescription =
      patch.description !== undefined ? patch.description.trim() : existing.description;

    const renamed = this.planTitleRename(existing, nextTitle);
    if (renamed) await this.adapter.renameFile(existing.filePath, renamed.filePath);
    const naming = renamed ?? namingOf(existing);
    let nextRelated = existing.related;
    await this.adapter.updateFrontmatter(naming.filePath, (fm) => {
      fm[FRONTMATTER_KEYS.object] = "team";
      if (nextDescription) fm[FRONTMATTER_KEYS.description] = nextDescription;
      else delete fm[FRONTMATTER_KEYS.description];
      nextRelated = writeRelatedLinks(fm, patch.relatedChanges, existing.related);
    });

    const updated: Team = {
      ...existing,
      ...naming,
      description: nextDescription,
      related: nextRelated,
      mtime: Date.now(),
    };
    this.snapshot = {
      ...this.snapshot,
      teams: this.snapshot.teams.map((item) => (item.id === id ? updated : item)).sort(compareById),
    };
    this.emit();
    return updated;
  }

  async createInitiative(input: CreateInitiativeInput): Promise<Initiative> {
    const title = input.title.trim();
    if (!title) throw new Error("Initiative title cannot be empty.");

    const status = normalizeInitiativeStatus(input.status ?? "active");
    const description = input.description?.trim() ?? "";
    const color = normalizeEntityColor(input.color);

    const related = normalizeNoteLinks(input.related ?? []);
    const { id, filePath } = await this.allocateEntityFile("initiative", title);

    const frontmatter: Record<string, unknown> = {
      [FRONTMATTER_KEYS.object]: "initiative",
      [FRONTMATTER_KEYS.status]: status,
    };
    const teamRef = this.writeRelation(frontmatter, "team", input.teamId?.trim() || null, filePath);
    if (description) frontmatter[FRONTMATTER_KEYS.description] = description;
    if (color) frontmatter[FRONTMATTER_KEYS.color] = color;
    writeNewRelatedLinks(frontmatter, related);

    const created = await this.adapter.createFile(
      filePath,
      serializeFrontmatterNote(frontmatter, input.body),
    );
    const initiative: Initiative = {
      type: "initiative",
      id,
      title: entityIdAndTitle(created.basename).title,
      status,
      teamRef,
      description,
      color,
      order: null,
      related,
      filePath: created.path,
      basename: created.basename,
      mtime: created.mtime,
    };
    this.snapshot = {
      ...this.snapshot,
      initiatives: [...this.snapshot.initiatives, initiative].sort(compareOrderedManual),
    };
    this.emit();
    return initiative;
  }

  async updateInitiative(id: string, patch: UpdateInitiativePatch): Promise<Initiative | null> {
    const existing = this.snapshot.initiatives.find((item) => item.id === id);
    if (!existing) return null;

    const nextTitle =
      patch.title !== undefined ? patch.title.trim() || existing.title : existing.title;
    const nextStatus =
      patch.status !== undefined ? normalizeInitiativeStatus(patch.status) : existing.status;
    const nextDescription =
      patch.description !== undefined ? patch.description.trim() : existing.description;
    const nextColor =
      patch.color !== undefined ? normalizeEntityColor(patch.color) : existing.color;

    const renamed = this.planTitleRename(existing, nextTitle);
    if (renamed) await this.adapter.renameFile(existing.filePath, renamed.filePath);
    const naming = renamed ?? namingOf(existing);
    let nextRelated = existing.related;
    let nextTeamRef = existing.teamRef;
    await this.adapter.updateFrontmatter(naming.filePath, (fm) => {
      fm[FRONTMATTER_KEYS.object] = "initiative";
      fm[FRONTMATTER_KEYS.status] = nextStatus;
      // Untouched links keep their stored form, since teamRef is normalized.
      if (patch.teamId !== undefined) {
        nextTeamRef = this.writeRelation(fm, "team", patch.teamId?.trim() || null, naming.filePath);
      }
      if (nextDescription) fm[FRONTMATTER_KEYS.description] = nextDescription;
      else delete fm[FRONTMATTER_KEYS.description];
      if (patch.color !== undefined) {
        if (nextColor) fm[FRONTMATTER_KEYS.color] = nextColor;
        else delete fm[FRONTMATTER_KEYS.color];
      }
      nextRelated = writeRelatedLinks(fm, patch.relatedChanges, existing.related);
    });

    const updated: Initiative = {
      ...existing,
      ...naming,
      status: nextStatus,
      teamRef: nextTeamRef,
      description: nextDescription,
      color: nextColor,
      related: nextRelated,
      mtime: Date.now(),
    };
    this.snapshot = {
      ...this.snapshot,
      initiatives: this.snapshot.initiatives
        .map((item) => (item.id === id ? updated : item))
        .sort(compareOrderedManual),
    };
    this.emit();
    return updated;
  }

  /** targetIndex counts the other initiatives in their current order. */
  async moveInitiative(initiativeId: string, targetIndex: number): Promise<Initiative | null> {
    const initiativeById = new Map(this.snapshot.initiatives.map((item) => [item.id, item]));
    if (!initiativeById.has(initiativeId)) return null;

    const orderUpdates = computeOrderedDrop(this.snapshot.initiatives, initiativeId, targetIndex);
    try {
      for (const update of orderUpdates) {
        const target = initiativeById.get(update.id);
        if (!target) continue;
        await this.adapter.updateFrontmatter(target.filePath, (fm) => {
          fm[FRONTMATTER_KEYS.object] = "initiative";
          fm[FRONTMATTER_KEYS.order] = update.order;
        });
      }
    } catch (error) {
      this.refresh();
      throw error;
    }

    const now = Date.now();
    const orderById = new Map(orderUpdates.map((update) => [update.id, update.order]));
    const nextInitiatives = this.snapshot.initiatives
      .map((item) => {
        const order = orderById.get(item.id);
        return order === undefined ? item : { ...item, order, mtime: now };
      })
      .sort(compareOrderedManual);
    this.snapshot = { ...this.snapshot, initiatives: nextInitiatives };
    this.emit();
    return nextInitiatives.find((item) => item.id === initiativeId) ?? null;
  }

  async createProject(input: CreateProjectInput): Promise<Project> {
    const title = input.title.trim();
    if (!title) throw new Error("Project title cannot be empty.");

    const status = normalizeProjectStatus(input.status ?? "planned");
    const description = input.description?.trim() ?? "";
    const color = normalizeEntityColor(input.color);
    const order = this.nextTailOrderForStatus(this.snapshot.projects, status);

    const related = normalizeNoteLinks(input.related ?? []);
    const { id, filePath } = await this.allocateEntityFile("project", title);

    const frontmatter: Record<string, unknown> = {
      [FRONTMATTER_KEYS.object]: "project",
      [FRONTMATTER_KEYS.status]: status,
      [FRONTMATTER_KEYS.order]: order,
    };
    const initiativeRef = this.writeRelation(
      frontmatter,
      "initiative",
      input.initiativeId?.trim() || null,
      filePath,
    );
    if (description) frontmatter[FRONTMATTER_KEYS.description] = description;
    if (color) frontmatter[FRONTMATTER_KEYS.color] = color;
    writeNewRelatedLinks(frontmatter, related);

    const created = await this.adapter.createFile(
      filePath,
      serializeFrontmatterNote(frontmatter, input.body),
    );
    const project: Project = {
      type: "project",
      id,
      title: entityIdAndTitle(created.basename).title,
      status,
      initiativeRef,
      description,
      color,
      order,
      related,
      filePath: created.path,
      basename: created.basename,
      mtime: created.mtime,
    };
    this.snapshot = {
      ...this.snapshot,
      projects: [...this.snapshot.projects, project].sort(compareById),
    };
    this.emit();
    return project;
  }

  async updateProject(id: string, patch: UpdateProjectPatch): Promise<Project | null> {
    const existing = this.snapshot.projects.find((item) => item.id === id);
    if (!existing) return null;

    const nextTitle =
      patch.title !== undefined ? patch.title.trim() || existing.title : existing.title;
    const nextStatus =
      patch.status !== undefined ? normalizeProjectStatus(patch.status) : existing.status;
    const nextDescription =
      patch.description !== undefined ? patch.description.trim() : existing.description;
    const nextColor =
      patch.color !== undefined ? normalizeEntityColor(patch.color) : existing.color;
    const nextOrder =
      patch.order !== undefined
        ? patch.order
        : nextStatus !== existing.status
          ? this.nextTailOrderForStatus(this.snapshot.projects, nextStatus)
          : existing.order;

    const renamed = this.planTitleRename(existing, nextTitle);
    if (renamed) await this.adapter.renameFile(existing.filePath, renamed.filePath);
    const naming = renamed ?? namingOf(existing);
    let nextRelated = existing.related;
    let nextInitiativeRef = existing.initiativeRef;
    await this.adapter.updateFrontmatter(naming.filePath, (fm) => {
      fm[FRONTMATTER_KEYS.object] = "project";
      fm[FRONTMATTER_KEYS.status] = nextStatus;
      if (patch.initiativeId !== undefined) {
        nextInitiativeRef = this.writeRelation(
          fm,
          "initiative",
          patch.initiativeId?.trim() || null,
          naming.filePath,
        );
      }
      if (nextDescription) fm[FRONTMATTER_KEYS.description] = nextDescription;
      else delete fm[FRONTMATTER_KEYS.description];
      if (patch.color !== undefined) {
        if (nextColor) fm[FRONTMATTER_KEYS.color] = nextColor;
        else delete fm[FRONTMATTER_KEYS.color];
      }
      if (nextOrder !== null) fm[FRONTMATTER_KEYS.order] = nextOrder;
      nextRelated = writeRelatedLinks(fm, patch.relatedChanges, existing.related);
    });

    const updated: Project = {
      ...existing,
      ...naming,
      status: nextStatus,
      initiativeRef: nextInitiativeRef,
      description: nextDescription,
      color: nextColor,
      order: nextOrder,
      related: nextRelated,
      mtime: Date.now(),
    };
    this.snapshot = {
      ...this.snapshot,
      projects: this.snapshot.projects
        .map((item) => (item.id === id ? updated : item))
        .sort(compareById),
    };
    this.emit();
    return updated;
  }

  async moveProject(
    projectId: string,
    targetStatus: ProjectStatus,
    placement?: number | MoveProjectPlacement,
  ): Promise<Project | null> {
    const existing = this.snapshot.projects.find((item) => item.id === projectId);
    if (!existing) return null;

    const status = normalizeProjectStatus(targetStatus);
    const columnProjects = this.snapshot.projects
      .filter((item) => item.status === status)
      .sort(compareOrderedManual);
    const remaining = columnProjects.filter((item) => item.id !== projectId);

    let dropIndex = remaining.length;
    if (typeof placement === "number") {
      dropIndex = placement;
    } else if (placement) {
      if (placement.beforeProjectId) {
        const idx = remaining.findIndex((item) => item.id === placement.beforeProjectId);
        if (idx >= 0) dropIndex = idx;
      } else if (placement.afterProjectId) {
        const idx = remaining.findIndex((item) => item.id === placement.afterProjectId);
        if (idx >= 0) dropIndex = idx + 1;
      } else if (placement.targetIndex !== undefined) {
        dropIndex = placement.targetIndex;
      }
    }

    const orderUpdates = computeOrderedDrop(columnProjects, projectId, dropIndex);
    const orderById = new Map(orderUpdates.map((update) => [update.id, update.order]));

    const projectById = new Map(this.snapshot.projects.map((item) => [item.id, item]));
    try {
      for (const update of orderUpdates) {
        const target = projectById.get(update.id);
        if (!target) continue;
        await this.adapter.updateFrontmatter(target.filePath, (fm) => {
          fm[FRONTMATTER_KEYS.object] = "project";
          if (target.id === projectId) fm[FRONTMATTER_KEYS.status] = status;
          fm[FRONTMATTER_KEYS.order] = update.order;
        });
      }
    } catch (error) {
      this.refresh();
      throw error;
    }

    const now = Date.now();
    let movedProject: Project | null = null;
    const nextProjects = this.snapshot.projects.map((item) => {
      const newOrder = orderById.get(item.id);
      if (item.id === projectId) {
        movedProject = {
          ...item,
          status,
          order: newOrder ?? item.order,
          mtime: now,
        };
        return movedProject;
      }
      if (newOrder !== undefined) {
        return { ...item, order: newOrder, mtime: now };
      }
      return item;
    });

    nextProjects.sort(compareById);
    this.snapshot = { ...this.snapshot, projects: nextProjects };
    this.emit();
    return movedProject;
  }

  async createIssue(input: CreateIssueInput): Promise<Issue> {
    const title = input.title.trim();
    if (!title) throw new Error("Issue title cannot be empty.");

    const status = normalizeIssueStatus(input.status ?? DEFAULT_NEW_ISSUE_STATUS);
    const priority = normalizeIssuePriority(input.priority ?? "none");
    const labels = normalizeLabels(input.labels ?? []);
    const order = this.nextTailOrderForStatus(this.snapshot.issues, status);
    const now = Date.now();
    const createdAt = toStoredPrecision(now);
    const startedAt = startedAtAfterStatus(null, status, now);
    const completedAt = completedAtAfterStatus(null, status, now);

    const related = normalizeNoteLinks(input.related ?? []);
    const { id, filePath } = await this.allocateEntityFile("issue", title);

    const frontmatter: Record<string, unknown> = {
      [FRONTMATTER_KEYS.object]: "issue",
      [FRONTMATTER_KEYS.status]: status,
      [FRONTMATTER_KEYS.priority]: priority,
      [FRONTMATTER_KEYS.labels]: labels,
      [FRONTMATTER_KEYS.order]: order,
    };
    const projectRef = this.writeRelation(
      frontmatter,
      "project",
      input.projectId?.trim() || null,
      filePath,
    );
    writeNewRelatedLinks(frontmatter, related);
    writeTimestampField(frontmatter, FRONTMATTER_KEYS.created, createdAt);
    if (startedAt !== null) writeTimestampField(frontmatter, FRONTMATTER_KEYS.started, startedAt);
    if (completedAt !== null)
      writeTimestampField(frontmatter, FRONTMATTER_KEYS.completed, completedAt);

    const created = await this.adapter.createFile(
      filePath,
      serializeFrontmatterNote(frontmatter, input.body),
    );
    const issue: Issue = {
      type: "issue",
      id,
      title: entityIdAndTitle(created.basename).title,
      status,
      priority,
      labels,
      projectRef,
      order,
      createdAt,
      startedAt,
      completedAt,
      related,
      filePath: created.path,
      basename: created.basename,
      mtime: created.mtime,
    };
    this.snapshot = {
      ...this.snapshot,
      issues: [...this.snapshot.issues, issue].sort(compareIssuesManual),
    };
    this.emit();
    return issue;
  }

  async updateIssue(id: string, patch: UpdateIssuePatch): Promise<Issue | null> {
    const existing = this.snapshot.issues.find((item) => item.id === id);
    if (!existing) return null;

    const nextTitle =
      patch.title !== undefined ? patch.title.trim() || existing.title : existing.title;
    const nextStatus =
      patch.status !== undefined ? normalizeIssueStatus(patch.status) : existing.status;
    const nextPriority =
      patch.priority !== undefined ? normalizeIssuePriority(patch.priority) : existing.priority;
    const nextLabels = patch.labels !== undefined ? normalizeLabels(patch.labels) : existing.labels;
    const nextOrder =
      patch.order !== undefined
        ? patch.order
        : nextStatus !== existing.status
          ? this.nextTailOrderForStatus(this.snapshot.issues, nextStatus)
          : existing.order;
    const statusChanged = nextStatus !== existing.status;
    const now = Date.now();
    const nextCreatedAt = patch.createdAt !== undefined ? patch.createdAt : existing.createdAt;
    const nextStartedAt =
      patch.startedAt !== undefined
        ? patch.startedAt
        : statusChanged
          ? startedAtAfterStatus(existing.startedAt, nextStatus, now)
          : existing.startedAt;
    const explicitCompleted = patch.completedAt !== undefined && nextStatus === "done";
    const nextCompletedAt = explicitCompleted
      ? (patch.completedAt ?? null)
      : statusChanged
        ? completedAtAfterStatus(existing, nextStatus, now)
        : existing.completedAt;

    const renamed = this.planTitleRename(existing, nextTitle);
    if (renamed) await this.adapter.renameFile(existing.filePath, renamed.filePath);
    const naming = renamed ?? namingOf(existing);
    let nextRelated = existing.related;
    let nextProjectRef = existing.projectRef;
    await this.adapter.updateFrontmatter(naming.filePath, (fm) => {
      fm[FRONTMATTER_KEYS.object] = "issue";
      fm[FRONTMATTER_KEYS.status] = nextStatus;
      if (patch.createdAt !== undefined)
        writeTimestampField(fm, FRONTMATTER_KEYS.created, nextCreatedAt);
      if (nextStartedAt !== existing.startedAt)
        writeTimestampField(fm, FRONTMATTER_KEYS.started, nextStartedAt);
      if (statusChanged || explicitCompleted) {
        writeTimestampField(fm, FRONTMATTER_KEYS.completed, nextCompletedAt);
      }
      fm[FRONTMATTER_KEYS.priority] = nextPriority;
      fm[FRONTMATTER_KEYS.labels] = nextLabels;
      if (patch.projectId !== undefined) {
        nextProjectRef = this.writeRelation(
          fm,
          "project",
          patch.projectId?.trim() || null,
          naming.filePath,
        );
      }
      if (nextOrder !== null) fm[FRONTMATTER_KEYS.order] = nextOrder;
      nextRelated = writeRelatedLinks(fm, patch.relatedChanges, existing.related);
    });

    const updated: Issue = {
      ...existing,
      ...naming,
      status: nextStatus,
      priority: nextPriority,
      labels: nextLabels,
      projectRef: nextProjectRef,
      order: nextOrder,
      createdAt: nextCreatedAt,
      startedAt: nextStartedAt,
      completedAt: nextCompletedAt,
      related: nextRelated,
      mtime: now,
    };
    this.snapshot = {
      ...this.snapshot,
      issues: this.snapshot.issues
        .map((item) => (item.id === id ? updated : item))
        .sort(compareIssuesManual),
    };
    this.emit();
    return updated;
  }

  async moveIssue(
    issueId: string,
    targetStatus: IssueStatus,
    placement?: number | MoveIssuePlacement,
  ): Promise<Issue | null> {
    const existing = this.snapshot.issues.find((item) => item.id === issueId);
    if (!existing) return null;

    const status = normalizeIssueStatus(targetStatus);
    const columnIssues = this.snapshot.issues
      .filter((item) => item.status === status)
      .sort(compareIssuesManual);
    const remaining = columnIssues.filter((item) => item.id !== issueId);

    let dropIndex = remaining.length;
    if (typeof placement === "number") {
      dropIndex = placement;
    } else if (placement) {
      if (placement.beforeIssueId) {
        const idx = remaining.findIndex((item) => item.id === placement.beforeIssueId);
        if (idx >= 0) dropIndex = idx;
      } else if (placement.afterIssueId) {
        const idx = remaining.findIndex((item) => item.id === placement.afterIssueId);
        if (idx >= 0) dropIndex = idx + 1;
      } else if (placement.targetIndex !== undefined) {
        dropIndex = placement.targetIndex;
      }
    }

    // Done is shown by completion time, so renumbering it would only bump every done note's mtime.
    const orderUpdates =
      status === "done"
        ? [{ issueId, order: this.nextTailOrderForStatus(remaining, status) }]
        : computeKanbanDrop(columnIssues, issueId, dropIndex);
    const orderById = new Map(orderUpdates.map((update) => [update.issueId, update.order]));

    const statusChanged = existing.status !== status;
    const startedAt = statusChanged
      ? startedAtAfterStatus(existing.startedAt, status, Date.now())
      : existing.startedAt;
    const completedAt = statusChanged
      ? completedAtAfterStatus(existing, status, Date.now())
      : existing.completedAt;

    const issueById = new Map(this.snapshot.issues.map((item) => [item.id, item]));
    try {
      for (const update of orderUpdates) {
        const target = issueById.get(update.issueId);
        if (!target) continue;
        await this.adapter.updateFrontmatter(target.filePath, (fm) => {
          fm[FRONTMATTER_KEYS.object] = "issue";
          if (target.id === issueId) {
            fm[FRONTMATTER_KEYS.status] = status;
            if (startedAt !== existing.startedAt)
              writeTimestampField(fm, FRONTMATTER_KEYS.started, startedAt);
            if (statusChanged) writeTimestampField(fm, FRONTMATTER_KEYS.completed, completedAt);
          }
          fm[FRONTMATTER_KEYS.order] = update.order;
        });
      }
    } catch (error) {
      this.refresh();
      throw error;
    }

    const now = Date.now();
    let movedIssue: Issue | null = null;
    const nextIssues = this.snapshot.issues.map((item) => {
      const newOrder = orderById.get(item.id);
      if (item.id === issueId) {
        movedIssue = {
          ...item,
          status,
          startedAt,
          completedAt,
          order: newOrder ?? item.order,
          mtime: now,
        };
        return movedIssue;
      }
      if (newOrder !== undefined) {
        return { ...item, order: newOrder, mtime: now };
      }
      return item;
    });

    nextIssues.sort(compareIssuesManual);
    this.snapshot = { ...this.snapshot, issues: nextIssues };
    this.emit();
    return movedIssue;
  }

  async deleteEntity(type: EntityType, id: string): Promise<boolean> {
    const deleteKey = `${type}:${id}`;
    if (this.pendingDeletes.has(deleteKey)) return false;
    this.pendingDeletes.add(deleteKey);
    try {
      if (type === "team") {
        const target = this.snapshot.teams.find((item) => item.id === id);
        if (!target) return false;
        const linkedInitiatives = this.snapshot.initiatives.filter(
          (initiative) => resolveTeamForInitiative(initiative, this.snapshot.teams) === target,
        );
        await this.adapter.deleteFile(target.filePath);
        await this.clearFrontmatterLink(linkedInitiatives, FRONTMATTER_KEYS.team);
        const unlinkedIds = new Set(linkedInitiatives.map((initiative) => initiative.id));
        const now = Date.now();
        this.snapshot = {
          ...this.snapshot,
          teams: this.snapshot.teams.filter((item) => item.id !== id),
          initiatives: this.snapshot.initiatives.map((initiative) =>
            unlinkedIds.has(initiative.id)
              ? { ...initiative, teamRef: null, mtime: now }
              : initiative,
          ),
        };
        this.emit();
        return true;
      }

      if (type === "initiative") {
        const target = this.snapshot.initiatives.find((item) => item.id === id);
        if (!target) return false;
        const linkedProjects = this.snapshot.projects.filter(
          (project) => resolveInitiativeForProject(project, this.snapshot.initiatives) === target,
        );
        await this.adapter.deleteFile(target.filePath);
        await this.clearFrontmatterLink(linkedProjects, FRONTMATTER_KEYS.initiative);
        const unlinkedIds = new Set(linkedProjects.map((project) => project.id));
        const now = Date.now();
        this.snapshot = {
          ...this.snapshot,
          initiatives: this.snapshot.initiatives.filter((item) => item.id !== id),
          projects: this.snapshot.projects.map((project) =>
            unlinkedIds.has(project.id) ? { ...project, initiativeRef: null, mtime: now } : project,
          ),
        };
        this.emit();
        return true;
      }

      if (type === "project") {
        const target = this.snapshot.projects.find((item) => item.id === id);
        if (!target) return false;
        const linkedIssues = this.snapshot.issues.filter(
          (issue) => resolveProjectForIssue(issue, this.snapshot.projects) === target,
        );
        await this.adapter.deleteFile(target.filePath);
        await this.clearFrontmatterLink(linkedIssues, FRONTMATTER_KEYS.project);
        const unlinkedIds = new Set(linkedIssues.map((issue) => issue.id));
        const now = Date.now();
        this.snapshot = {
          ...this.snapshot,
          projects: this.snapshot.projects.filter((item) => item.id !== id),
          issues: this.snapshot.issues.map((issue) =>
            unlinkedIds.has(issue.id) ? { ...issue, projectRef: null, mtime: now } : issue,
          ),
        };
        this.emit();
        return true;
      }

      const target = this.snapshot.issues.find((item) => item.id === id);
      if (!target) return false;
      await this.adapter.deleteFile(target.filePath);
      this.snapshot = {
        ...this.snapshot,
        issues: this.snapshot.issues.filter((item) => item.id !== id),
      };
      this.emit();
      return true;
    } finally {
      this.pendingDeletes.delete(deleteKey);
    }
  }

  private async clearFrontmatterLink(
    entities: readonly { filePath: string }[],
    key:
      | typeof FRONTMATTER_KEYS.project
      | typeof FRONTMATTER_KEYS.initiative
      | typeof FRONTMATTER_KEYS.team,
  ): Promise<void> {
    const failedPaths: string[] = [];
    for (const entity of entities) {
      try {
        await this.adapter.updateFrontmatter(entity.filePath, (fm) => {
          delete fm[key];
        });
      } catch {
        failedPaths.push(entity.filePath);
      }
    }
    if (failedPaths.length > 0) {
      this.refresh();
      throw new Error(`Could not remove the "${key}" link from: ${failedPaths.join(", ")}`);
    }
  }

  async readEntityBody(type: EntityType, id: string): Promise<string> {
    const entity = this.requireEntity(type, id);
    return normalizeNoteBody(await this.adapter.readBody(entity.filePath));
  }

  /**
   * Writes the body only when the note still holds `expectedBody`, so an edit made in the
   * note meanwhile is not overwritten. Resolves the body as stored.
   */
  async updateEntityBody(
    type: EntityType,
    id: string,
    expectedBody: string,
    nextBody: string,
  ): Promise<string> {
    const entity = this.requireEntity(type, id);
    const expected = normalizeNoteBody(expectedBody);
    const next = normalizeNoteBody(nextBody);
    await this.adapter.processBody(entity.filePath, (current) => {
      if (normalizeNoteBody(current) !== expected) {
        throw new Error(ISSUE_BODY_CONFLICT_MESSAGE);
      }
      return next;
    });
    return next;
  }

  private requireEntity(type: EntityType, id: string): TrackerEntity {
    const entity = getEntitiesOfType(this.snapshot, type).find((item) => item.id === id);
    if (!entity) throw new Error(`${type[0].toUpperCase()}${type.slice(1)} no longer exists.`);
    return entity;
  }

  async openEntityNote(filePath: string, newLeaf = true): Promise<void> {
    await this.adapter.openFile(filePath, newLeaf);
  }
}
