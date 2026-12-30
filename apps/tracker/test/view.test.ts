import { describe, expect, it } from "bun:test";

import { TabBar } from "@minutiae/shared/tabBar";
import { TabsController, type TabsState, createTabsState } from "@minutiae/shared/tabs";

import {
  type BoardViewSource,
  createDefaultBoardView,
  createDefaultBoardViews,
  createMemoryBoardViewSource,
} from "../src/boardView";
import { PROJECT_STATUSES, type BoardView, type IssueStatus } from "../src/model";
import { type TrackerScope, createEmptyIssueFilters } from "../src/query";
import { type SidebarSectionId, TrackerSidebar } from "../src/sidebar";
import {
  TrackerStore,
  type TrackerVaultAdapter,
  type VaultFileEntry,
  normalizeVaultPath,
} from "../src/store";
import { resolveScopeTitle, scopeIcon, trackerScopes } from "../src/tabs";
import {
  type IssueArchiveRequest,
  type MarkdownRenderFn,
  TrackerWorkspace,
  type TrackerWorkspaceActions,
} from "../src/workspace";
import { trackerFrontmatter } from "./memoryVault";
type Listener = (event: Record<string, unknown>) => void;

class MockClassList {
  private readonly items = new Set<string>();
  constructor(private readonly sync: () => void) {}

  setFromString(raw: string): void {
    this.items.clear();
    for (const token of raw.split(/\s+/)) {
      if (token) this.items.add(token);
    }
  }

  toString(): string {
    return Array.from(this.items).join(" ");
  }

  add(...tokens: string[]): void {
    for (const token of tokens) {
      if (token) this.items.add(token);
    }
    this.sync();
  }

  remove(...tokens: string[]): void {
    for (const token of tokens) this.items.delete(token);
    this.sync();
  }

  toggle(token: string, force?: boolean): boolean {
    const shouldAdd = force !== undefined ? force : !this.items.has(token);
    if (shouldAdd) this.items.add(token);
    else this.items.delete(token);
    this.sync();
    return shouldAdd;
  }

  contains(token: string): boolean {
    return this.items.has(token);
  }
}

class MockElement {
  readonly tagName: string;
  readonly children: MockElement[] = [];
  readonly dataset: Record<string, string> = {};
  readonly attributes = new Map<string, string>();
  readonly style = {
    width: "",
    props: new Map<string, string>(),
    setProperty(name: string, value: string) {
      this.props.set(name, value);
    },
  };
  readonly classList: MockClassList;
  parentNode: MockElement | null = null;
  textContent = "";
  value = "";
  type = "";
  placeholder = "";
  title = "";
  selected = false;
  disabled = false;
  draggable = false;
  isConnectedRoot = false;
  focused = false;
  selectedText = false;
  scrolledIntoView = 0;
  private _scrollTop = 0;
  private _scrollLeft = 0;
  mockRect = { top: 0, height: 60, left: 0, width: 60 };
  private readonly listeners = new Map<string, Listener[]>();

  focus(): void {
    this.focused = true;
    this.ownerDocument.activeElement = this;
  }

  blur(): void {
    this.focused = false;
    if (this.ownerDocument.activeElement === this) {
      this.ownerDocument.activeElement = null;
    }
  }

  select(): void {
    this.selectedText = true;
  }

  scrollIntoView(): void {
    this.scrolledIntoView += 1;
  }

  get isConnected(): boolean {
    if (this.isConnectedRoot) return true;
    return this.parentNode?.isConnected ?? false;
  }

  get scrollTop(): number {
    return this._scrollTop;
  }

  set scrollTop(value: number) {
    if (this.isConnected) this._scrollTop = value;
  }

  get scrollLeft(): number {
    return this._scrollLeft;
  }

  set scrollLeft(value: number) {
    if (this.isConnected) this._scrollLeft = value;
  }

  constructor(
    tagName: string,
    readonly ownerDocument: MockDocument,
  ) {
    this.tagName = tagName.toUpperCase();
    this.classList = new MockClassList(() => {});
  }

  get className(): string {
    return this.classList.toString();
  }

  set className(value: string) {
    this.classList.setFromString(value);
  }

  set innerHTML(value: string) {
    if (value === "") {
      for (const child of this.children) child.parentNode = null;
      this.children.length = 0;
      this.textContent = "";
    }
  }

  appendChild(child: MockElement): MockElement {
    child.parentNode = this;
    this.children.push(child);
    if (this.tagName === "SELECT" && child.tagName === "OPTION" && child.selected) {
      this.value = child.value;
    }
    return child;
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  contains(target: MockElement | null): boolean {
    let cur = target;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentNode;
    }
    return false;
  }

  getBoundingClientRect(): { top: number; height: number; left: number; width: number } {
    if (this.parentNode) {
      const idx = this.parentNode.children.indexOf(this);
      return { top: idx * 80, height: 60, left: idx * 80, width: 60 };
    }
    return this.mockRect;
  }

  addEventListener(type: string, listener: Listener): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  dispatch(type: string, event: Record<string, unknown> = {}): void {
    const fullEvent = {
      preventDefault() {},
      stopPropagation() {},
      ...event,
    };
    for (const listener of this.listeners.get(type) ?? []) {
      listener(fullEvent);
    }
  }

  matchesSelector(selector: string): boolean {
    const parts = selector.split(",").map((part) => part.trim());
    return parts.some((part) => {
      const attrRegex = /\[([^=\]]+)="([^"]+)"\]/g;
      const base = part.replace(attrRegex, "");
      let match: RegExpExecArray | null;
      while ((match = attrRegex.exec(part)) !== null) {
        const [, attrName, attrVal] = match;
        if (attrName.startsWith("data-")) {
          const dataKey = attrName
            .slice(5)
            .replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
          if (this.dataset[dataKey] !== attrVal) return false;
        } else if (this.getAttribute(attrName) !== attrVal) {
          return false;
        }
      }
      if (!base) return true;
      if (base.startsWith(".")) {
        return base
          .slice(1)
          .split(".")
          .every((cls) => this.classList.contains(cls));
      }
      return this.tagName.toLowerCase() === base.toLowerCase();
    });
  }

  querySelectorAll(selector: string): MockElement[] {
    const out: MockElement[] = [];
    const walk = (node: MockElement) => {
      for (const child of node.children) {
        if (child.matchesSelector(selector)) out.push(child);
        walk(child);
      }
    };
    walk(this);
    return out;
  }

  querySelector(selector: string): MockElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
}

class MockDocument {
  activeElement: MockElement | null = null;
  private readonly listeners = new Map<string, Listener[]>();

  createElement(tag: string): MockElement {
    return new MockElement(tag, this);
  }

  addEventListener(type: string, listener: Listener): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, listener: Listener): void {
    const list = this.listeners.get(type);
    if (!list) return;
    this.listeners.set(
      type,
      list.filter((item) => item !== listener),
    );
  }

  dispatch(type: string, event: Record<string, unknown> = {}): { defaultPrevented: boolean } {
    let defaultPrevented = false;
    const fullEvent = {
      preventDefault() {
        defaultPrevented = true;
      },
      stopPropagation() {},
      ...event,
    };
    for (const listener of this.listeners.get(type) ?? []) {
      listener(fullEvent);
    }
    return { defaultPrevented };
  }
}

class SimpleVaultAdapter implements TrackerVaultAdapter {
  private readonly files = new Map<string, VaultFileEntry>();
  private clock = 1;

  seed(path: string, frontmatter: Record<string, unknown>): void {
    const normalized = normalizeVaultPath(path);
    const name = normalized.split("/").pop() ?? normalized;
    this.files.set(normalized, {
      path: normalized,
      basename: name.replace(/\.md$/, ""),
      mtime: ++this.clock,
      frontmatter: { ...frontmatter },
    });
  }

  listMarkdownFiles(): VaultFileEntry[] {
    return Array.from(this.files.values()).map((entry) => ({
      ...entry,
      frontmatter: entry.frontmatter ? { ...entry.frontmatter } : null,
    }));
  }

  exists(path: string): boolean {
    return this.files.has(normalizeVaultPath(path));
  }

  async ensureFolder(): Promise<void> {}

  async createFile(path: string): Promise<VaultFileEntry> {
    const normalized = normalizeVaultPath(path);
    const name = normalized.split("/").pop() ?? normalized;
    const entry: VaultFileEntry = {
      path: normalized,
      basename: name.replace(/\.md$/, ""),
      mtime: ++this.clock,
      frontmatter: {},
    };
    this.files.set(normalized, entry);
    return entry;
  }

  async updateFrontmatter(
    path: string,
    updater: (fm: Record<string, unknown>) => void,
  ): Promise<void> {
    const entry = this.files.get(normalizeVaultPath(path));
    if (!entry) throw new Error(`Missing ${path}`);
    entry.frontmatter = entry.frontmatter ?? {};
    updater(entry.frontmatter);
    entry.mtime = ++this.clock;
  }

  async readBody(): Promise<string> {
    return "";
  }

  async processBody(): Promise<void> {}

  async deleteFile(path: string): Promise<void> {
    this.files.delete(normalizeVaultPath(path));
  }

  async renameFile(path: string, newPath: string): Promise<void> {
    const entry = this.files.get(normalizeVaultPath(path));
    if (!entry) throw new Error(`Missing ${path}`);
    this.files.delete(entry.path);
    this.seed(newPath, entry.frontmatter ?? {});
  }

  linktext(targetPath: string): string {
    return (normalizeVaultPath(targetPath).split("/").pop() ?? targetPath).replace(/\.md$/, "");
  }

  async readTextFile(): Promise<string | null> {
    return null;
  }

  async writeTextFile(): Promise<void> {}

  readonly openedFiles: string[] = [];

  async openFile(path: string): Promise<void> {
    this.openedFiles.push(path);
  }
}

function createWorkspaceHarness(
  extraActions: Partial<TrackerWorkspaceActions> = {},
  viewSource?: BoardViewSource,
  renderMarkdown?: MarkdownRenderFn,
  getTabs?: () => TabsState<TrackerScope>,
) {
  const doc = new MockDocument();
  const container = doc.createElement("div");
  container.isConnectedRoot = true;
  const vault = new SimpleVaultAdapter();

  vault.seed(
    "minutiae/object/initiative/INI-1 Core.md",
    trackerFrontmatter({
      type: "initiative",
      status: "active",
    }),
  );
  vault.seed(
    "minutiae/object/project/PRJ-1 Board.md",
    trackerFrontmatter({
      type: "project",
      initiative: "INI-1",
      status: "progressing",
      order: 1000,
    }),
  );
  vault.seed(
    "minutiae/object/project/PRJ-2 Other.md",
    trackerFrontmatter({
      type: "project",
      status: "ongoing",
      order: 1000,
    }),
  );
  vault.seed(
    "minutiae/object/issue/ISS-1 First task.md",
    trackerFrontmatter({
      type: "issue",
      status: "todo",
      priority: "high",
      labels: ["kanban"],
      project: "PRJ-1",
      order: 1000,
    }),
  );
  vault.seed(
    "minutiae/object/issue/ISS-2 Other task.md",
    trackerFrontmatter({
      type: "issue",
      status: "todo",
      priority: "low",
      labels: ["docs"],
      project: "PRJ-2",
      order: 2000,
    }),
  );
  vault.seed(
    "minutiae/object/issue/ISS-3 Third task.md",
    trackerFrontmatter({
      type: "issue",
      status: "todo",
      priority: "urgent",
      labels: ["kanban", "ux"],
      project: "PRJ-1",
      order: 3000,
    }),
  );
  vault.seed(
    "minutiae/object/issue/ISS-4 Backlog item.md",
    trackerFrontmatter({
      type: "issue",
      status: "backlog",
      priority: "none",
      labels: [],
      order: 1000,
    }),
  );

  const store = new TrackerStore(vault);
  store.refresh();

  const errors: unknown[] = [];
  const contextMenus: { kind: string; id: string }[] = [];
  const workspace = new TrackerWorkspace({
    container: container as unknown as HTMLElement,
    store,
    viewSource,
    renderMarkdown,
    getTabs,
    getLabelColors: () => ({}),
    onError: (error) => errors.push(error),
    doc: doc as unknown as Document,
    actions: {
      onCreateInitiative() {},
      onEditInitiative() {},
      onCreateProject() {},
      onEditProject() {},
      onCreateIssue() {},
      onEditIssue() {},
      onContextMenuInitiative(initiative) {
        contextMenus.push({ kind: "initiative", id: initiative.id });
      },
      onContextMenuProject(project) {
        contextMenus.push({ kind: "project", id: project.id });
      },
      onContextMenuIssue(issue) {
        contextMenus.push({ kind: "issue", id: issue.id });
      },
      ...extraActions,
    },
  });
  workspace.mount();

  return { container, store, workspace, vault, errors, contextMenus };
}

describe("TrackerWorkspace DOM rendering and interactions", () => {
  it("renders the four Kanban columns and moves cards via HTML5 drag-and-drop", async () => {
    const { container, store } = createWorkspaceHarness();

    const columns = container.querySelectorAll(".minutiae-tracker-column");
    expect(columns.map((col) => col.dataset.status)).toEqual([
      "backlog",
      "todo",
      "progressing",
      "done",
    ]);

    const draggedCard = container.querySelector('.minutiae-tracker-card[data-issue-id="ISS-4"]')!;
    const progressingBody = container.querySelector(
      '.minutiae-tracker-column-body[data-status="progressing"]',
    )!;

    let payload = "";
    const dataTransfer = {
      effectAllowed: "",
      dropEffect: "",
      setData: (_type: string, value: string) => {
        payload = value;
      },
      getData: () => payload,
    };

    draggedCard.dispatch("dragstart", { dataTransfer });
    progressingBody.dispatch("dragover", { clientY: 10, dataTransfer });
    expect(progressingBody.classList.contains("is-drag-over")).toBe(true);

    progressingBody.dispatch("drop", { clientY: 10, dataTransfer });
    await Promise.resolve();

    const moved = store.getSnapshot().issues.find((item) => item.id === "ISS-4")!;
    expect(moved.status).toBe("progressing");
    const updatedProgressingCards = container
      .querySelector('.minutiae-tracker-column-body[data-status="progressing"]')!
      .querySelectorAll(".minutiae-tracker-card");
    expect(updatedProgressingCards.map((card) => card.dataset.issueId)).toEqual(["ISS-4"]);
  });

  it("reorders cards accurately inside a project-scoped Kanban column", async () => {
    const { container, workspace, store } = createWorkspaceHarness();
    workspace.setScope({ kind: "project", projectId: "PRJ-1" });

    const todoBody = container.querySelector('.minutiae-tracker-column-body[data-status="todo"]')!;
    expect(
      todoBody.querySelectorAll(".minutiae-tracker-card").map((card) => card.dataset.issueId),
    ).toEqual(["ISS-1", "ISS-3"]);

    const card3 = todoBody.querySelector('.minutiae-tracker-card[data-issue-id="ISS-3"]')!;
    const dataTransfer = {
      effectAllowed: "",
      dropEffect: "",
      setData() {},
      getData: () => "ISS-3",
    };

    // Drag ISS-3 above ISS-1 (top=0, height=60 -> midpoint=30, clientY=5 drops before ISS-1).
    card3.dispatch("dragstart", { dataTransfer });
    todoBody.dispatch("dragover", { clientY: 5, dataTransfer });
    todoBody.dispatch("drop", { clientY: 5, dataTransfer });
    await Promise.resolve();

    const updatedTodoBody = container.querySelector(
      '.minutiae-tracker-column-body[data-status="todo"]',
    )!;
    expect(
      updatedTodoBody
        .querySelectorAll(".minutiae-tracker-card")
        .map((card) => card.dataset.issueId),
    ).toEqual(["ISS-3", "ISS-1"]);
    const iss3 = store.getSnapshot().issues.find((i) => i.id === "ISS-3")!;
    const iss1 = store.getSnapshot().issues.find((i) => i.id === "ISS-1")!;
    expect(iss3.order!).toBeLessThan(iss1.order!);
  });

  it("switches to List view, updates status and priority inline, and filters by search and label", async () => {
    const { container, workspace, store } = createWorkspaceHarness();

    const listToggle = container.querySelector(
      '.minutiae-tracker-toggle-btn[data-view-mode="list"]',
    )!;
    listToggle.dispatch("click");
    expect(workspace.getViewMode()).toBe("list");

    const row = container.querySelector('.minutiae-tracker-list-row[data-issue-id="ISS-1"]')!;
    const statusSelect = row.querySelector('select[aria-label="Status for ISS-1"]')!;
    statusSelect.value = "paused";
    statusSelect.dispatch("change");
    await Promise.resolve();

    const prioritySelect = container
      .querySelector('.minutiae-tracker-list-row[data-issue-id="ISS-1"]')!
      .querySelector('select[aria-label="Priority for ISS-1"]')!;
    prioritySelect.value = "urgent";
    prioritySelect.dispatch("change");
    await Promise.resolve();

    const updated = store.getSnapshot().issues.find((i) => i.id === "ISS-1")!;
    expect(updated.status).toBe("paused");
    expect(updated.priority).toBe("urgent");

    // Open Linear-style + Filter popover -> Status -> paused
    container.querySelector('button[data-control="filter"]')!.dispatch("click");
    container.querySelector('button[data-filter-field="status"]')!.dispatch("click");
    container
      .querySelector('button[data-filter-field="status"][data-filter-value="paused"]')!
      .dispatch("click");
    expect(
      container.querySelectorAll(".minutiae-tracker-list-row").map((el) => el.dataset.issueId),
    ).toEqual(["ISS-1"]);

    // Flip operator on the active Status filter chip from `is` -> `is not`
    const statusChipOp = container
      .querySelector('.minutiae-tracker-filter-chip[data-filter-chip="status"]')!
      .querySelector(".minutiae-tracker-filter-chip-op")!;
    statusChipOp.dispatch("click");
    expect(
      container
        .querySelectorAll(".minutiae-tracker-list-row")
        .map((el) => el.dataset.issueId)
        .includes("ISS-1"),
    ).toBe(false);

    // Remove the Status filter chip
    container
      .querySelector('.minutiae-tracker-filter-chip[data-filter-chip="status"]')!
      .querySelector(".minutiae-tracker-filter-chip-remove")!
      .dispatch("click");

    const searchInput = container.querySelector(".minutiae-tracker-search")!;
    searchInput.value = "Backlog";
    searchInput.dispatch("input");

    const visibleRows = container.querySelectorAll(".minutiae-tracker-list-row");
    expect(visibleRows.map((el) => el.dataset.issueId)).toEqual(["ISS-4"]);
  });

  it("renders Initiatives and Projects overview scopes and drills down into an initiative", () => {
    const { container, workspace } = createWorkspaceHarness();

    workspace.setScope({ kind: "initiatives" });
    const initCard = container.querySelector(
      '.minutiae-tracker-overview-card[data-initiative-id="INI-1"]',
    )!;
    expect(initCard).not.toBeNull();

    initCard.dispatch("click");
    expect(workspace.getScope()).toEqual({ kind: "initiative", initiativeId: "INI-1" });
    expect(
      container.querySelectorAll(".minutiae-tracker-card").map((card) => card.dataset.projectId),
    ).toEqual(["PRJ-1"]);
  });

  it("lists teams, opens one with only its initiatives, and returns to the list when it is deleted", async () => {
    const { container, workspace, store } = createWorkspaceHarness();
    const team = await store.createTeam({ title: "Work" });
    await store.createTeam({ title: "Empty" });
    await store.updateInitiative("INI-1", { teamId: team.id });
    await store.createInitiative({ title: "Loose" });

    workspace.setScope({ kind: "teams" });
    const cards = container.querySelectorAll(".minutiae-tracker-overview-card");
    expect(cards.map((card) => card.dataset.teamId)).toEqual(["TEAM-1", "TEAM-2"]);
    expect(
      cards[1].querySelector(".minutiae-tracker-overview-card-meta")!.querySelector("span")!
        .textContent,
    ).toBe("0 initiatives · 0 projects · 0/0 done");

    cards[0].dispatch("click");
    expect(workspace.getScope()).toEqual({ kind: "team", teamId: "TEAM-1" });
    expect(
      container
        .querySelectorAll(".minutiae-tracker-overview-card")
        .map((card) => card.dataset.initiativeId),
    ).toEqual(["INI-1"]);

    await store.deleteEntity("team", team.id);
    expect(workspace.getScope()).toEqual({ kind: "teams" });
  });

  it("preserves Kanban horizontal scroll and column scroll across store updates", async () => {
    const { container, store } = createWorkspaceHarness();

    const board = container.querySelector(".minutiae-tracker-kanban")!;
    const todoBody = container.querySelector('.minutiae-tracker-column-body[data-status="todo"]')!;
    board.scrollLeft = 420;
    todoBody.scrollTop = 140;

    await store.moveIssue("ISS-4", "done", 0);

    const nextBoard = container.querySelector(".minutiae-tracker-kanban")!;
    const nextTodoBody = container.querySelector(
      '.minutiae-tracker-column-body[data-status="todo"]',
    )!;
    expect(nextBoard.scrollLeft).toBe(420);
    expect(nextTodoBody.scrollTop).toBe(140);
  });

  it("keeps the scroll position of each tab", () => {
    let ids = ["TAB-1", "TAB-2"];
    let tabId = "TAB-1";
    const harness = createWorkspaceHarness({}, undefined, undefined, () => ({
      tabs: ids.map((id) => ({ id, scope: { kind: "all" } })),
      activeTabId: tabId,
    }));
    const column = () =>
      harness.container.querySelector('.minutiae-tracker-column-body[data-status="todo"]')!;

    column().scrollTop = 140;
    tabId = "TAB-2";
    harness.workspace.render();
    expect(column().scrollTop).toBe(0);

    column().scrollTop = 30;
    tabId = "TAB-1";
    harness.workspace.render();
    expect(column().scrollTop).toBe(140);

    // A new tab that reuses a closed tab's id starts at the top.
    ids = ["TAB-1"];
    harness.workspace.render();
    ids = ["TAB-1", "TAB-2"];
    tabId = "TAB-2";
    harness.workspace.render();
    expect(column().scrollTop).toBe(0);
  });

  it("prunes stale label and deleted project filters when the snapshot changes", async () => {
    const { container, store } = createWorkspaceHarness();

    container.querySelector('button[data-control="filter"]')!.dispatch("click");
    container.querySelector('button[data-filter-field="labels"]')!.dispatch("click");
    container
      .querySelector('button[data-filter-field="labels"][data-filter-value="docs"]')!
      .dispatch("click");
    expect(
      container.querySelectorAll(".minutiae-tracker-card").map((c) => c.dataset.issueId),
    ).toEqual(["ISS-2"]);

    await store.updateIssue("ISS-2", { labels: [] });
    expect(container.querySelectorAll(".minutiae-tracker-card").length).toBe(4);

    // Close currently open filter popover, then re-open to select Project filter
    container.querySelector('button[data-control="filter"]')!.dispatch("click");
    container.querySelector('button[data-control="filter"]')!.dispatch("click");
    container.querySelector('button[data-filter-field="project"]')!.dispatch("click");
    container
      .querySelector('button[data-filter-field="project"][data-filter-value="PRJ-2"]')!
      .dispatch("click");
    expect(
      container.querySelectorAll(".minutiae-tracker-card").map((c) => c.dataset.issueId),
    ).toEqual(["ISS-2"]);

    await store.deleteEntity("project", "PRJ-2");
    expect(container.querySelectorAll(".minutiae-tracker-card").length).toBe(4);
  });

  it("hides statuses cleanly without collapsed strips and restores them via the Display popover", () => {
    const { container } = createWorkspaceHarness();

    container.querySelector('button[data-hide-status="progressing"]')!.dispatch("click");
    expect(
      container.querySelectorAll(".minutiae-tracker-column").map((col) => col.dataset.status),
    ).toEqual(["backlog", "todo", "done"]);
    expect(container.querySelector('button[data-control="display"]')!.textContent).toBe(
      "Display · 1 hidden",
    );

    // Open Display popover, hide `backlog`, then restore all via Show all
    container.querySelector('button[data-control="display"]')!.dispatch("click");
    container.querySelector('button[data-toggle-status="backlog"]')!.dispatch("click");
    expect(
      container.querySelectorAll(".minutiae-tracker-column").map((col) => col.dataset.status),
    ).toEqual(["todo", "done"]);

    container.querySelector('button[data-action="show-all-statuses"]')!.dispatch("click");
    expect(
      container.querySelectorAll(".minutiae-tracker-column").map((col) => col.dataset.status),
    ).toEqual(["backlog", "todo", "progressing", "done"]);
  });

  it("routes async move errors to onError instead of leaking unhandled rejections", async () => {
    const { container, vault, errors } = createWorkspaceHarness();

    await vault.deleteFile("minutiae/object/issue/ISS-4 Backlog item.md");

    const draggedCard = container.querySelector('.minutiae-tracker-card[data-issue-id="ISS-4"]')!;
    const doneBody = container.querySelector('.minutiae-tracker-column-body[data-status="done"]')!;
    const dataTransfer = {
      effectAllowed: "",
      dropEffect: "",
      setData() {},
      getData: () => "ISS-4",
    };

    draggedCard.dispatch("dragstart", { dataTransfer });
    doneBody.dispatch("drop", { clientY: 10, dataTransfer });
    await Promise.resolve();
    await Promise.resolve();

    expect(errors).toHaveLength(1);
    expect(container.querySelector('.minutiae-tracker-card[data-issue-id="ISS-4"]')).toBeNull();
  });

  it("renders Projects as a 6-column Kanban board with drag-and-drop and supports Project List view", async () => {
    const { container, workspace, store } = createWorkspaceHarness();
    workspace.setScope({ kind: "projects" });

    const columns = container.querySelectorAll(".minutiae-tracker-column");
    expect(columns.map((col) => col.dataset.status)).toEqual([...PROJECT_STATUSES]);

    const projectCard = container.querySelector('.minutiae-tracker-card[data-project-id="PRJ-1"]')!;
    const ongoingBody = container.querySelector(
      '.minutiae-tracker-column-body[data-status="ongoing"]',
    )!;
    const dataTransfer = {
      effectAllowed: "",
      dropEffect: "",
      setData() {},
      getData: () => "PRJ-1",
    };

    projectCard.dispatch("dragstart", { dataTransfer });
    ongoingBody.dispatch("dragover", { clientY: 5, dataTransfer });
    ongoingBody.dispatch("drop", { clientY: 5, dataTransfer });
    await Promise.resolve();

    const movedProject = store.getSnapshot().projects.find((p) => p.id === "PRJ-1")!;
    expect(movedProject.status).toBe("ongoing");

    const updatedOngoingCards = container
      .querySelector('.minutiae-tracker-column-body[data-status="ongoing"]')!
      .querySelectorAll(".minutiae-tracker-card");
    expect(updatedOngoingCards.map((card) => card.dataset.projectId)).toEqual(["PRJ-1", "PRJ-2"]);

    workspace.setViewMode("list");
    const statusSelect = container.querySelector('select[aria-label="Status for PRJ-1"]')!;
    statusSelect.value = "completed";
    statusSelect.dispatch("change");
    await Promise.resolve();
    expect(store.getSnapshot().projects.find((p) => p.id === "PRJ-1")!.status).toBe("completed");
  });

  it("invokes right-click context menu handlers for issues, projects, and initiatives", () => {
    const { container, workspace, contextMenus } = createWorkspaceHarness();

    container
      .querySelector('.minutiae-tracker-card[data-issue-id="ISS-1"]')!
      .dispatch("contextmenu");

    workspace.setScope({ kind: "projects" });
    container
      .querySelector('.minutiae-tracker-card[data-project-id="PRJ-1"]')!
      .dispatch("contextmenu");

    workspace.setScope({ kind: "initiatives" });
    container
      .querySelector('.minutiae-tracker-overview-card[data-initiative-id="INI-1"]')!
      .dispatch("contextmenu");

    expect(contextMenus).toEqual([
      { kind: "issue", id: "ISS-1" },
      { kind: "project", id: "PRJ-1" },
      { kind: "initiative", id: "INI-1" },
    ]);
  });

  it("renders without an embedded sidebar or open-note arrow buttons, and syncs with TrackerSidebar", () => {
    const doc = new MockDocument();
    const mainContainer = doc.createElement("div");
    mainContainer.isConnectedRoot = true;
    const sidebarContainer = doc.createElement("div");
    sidebarContainer.isConnectedRoot = true;

    const vault = new SimpleVaultAdapter();
    vault.seed(
      "minutiae/object/initiative/INI-1 Core.md",
      trackerFrontmatter({
        type: "initiative",
        status: "active",
      }),
    );
    vault.seed(
      "minutiae/object/project/PRJ-1 Board.md",
      trackerFrontmatter({
        type: "project",
        initiative: "INI-1",
        status: "progressing",
        order: 1000,
      }),
    );
    vault.seed(
      "minutiae/object/issue/ISS-1 Task.md",
      trackerFrontmatter({
        type: "issue",
        status: "todo",
        priority: "high",
        labels: ["ux"],
        project: "PRJ-1",
        order: 1000,
      }),
    );

    const store = new TrackerStore(vault);
    store.refresh();

    const savedViews: BoardView[] = [
      {
        id: "VIEW-1",
        name: "High Priority",
        target: "issues",
        viewMode: "kanban",
        sortField: "manual",
        hiddenStatuses: ["backlog", "canceled"],
        groupByProject: true,
        subGroup: "team",
        issueFilters: {
          ...createEmptyIssueFilters(),
          priority: { operator: "is", values: ["high", "urgent"] },
        },
      },
    ];
    const viewSource = createMemoryBoardViewSource({ views: savedViews });
    let sharedScope: TrackerScope = { kind: "all" };
    const scopeListeners = new Set<() => void>();
    const setSharedScope = (next: TrackerScope) => {
      sharedScope = next;
      for (const listener of scopeListeners) listener();
    };
    const subscribeScope = (listener: () => void) => {
      scopeListeners.add(listener);
      return () => scopeListeners.delete(listener);
    };

    const sidebarContextMenus: { kind: string; id: string }[] = [];
    const workspace = new TrackerWorkspace({
      container: mainContainer as unknown as HTMLElement,
      store,
      getLabelColors: () => ({}),
      getScope: () => sharedScope,
      onScopeChange: setSharedScope,
      subscribeScope,
      viewSource,
      doc: doc as unknown as Document,
      actions: {
        onCreateInitiative() {},
        onEditInitiative() {},
        onCreateProject() {},
        onEditProject() {},
        onCreateIssue() {},
        onEditIssue() {},
      },
    });
    workspace.mount();

    const sidebar = new TrackerSidebar({
      container: sidebarContainer as unknown as HTMLElement,
      store,
      getScope: () => sharedScope,
      getViews: () => viewSource.getSavedViews(),
      subscribeScope,
      doc: doc as unknown as Document,
      actions: {
        onSelectScope: setSharedScope,
        onCreateView() {},
        onCreateInitiative() {},
        onCreateProject() {},
        onCreateIssue() {},
        onContextMenuView(view) {
          sidebarContextMenus.push({ kind: "view", id: view.id });
        },
        onContextMenuInitiative(initiative) {
          sidebarContextMenus.push({ kind: "initiative", id: initiative.id });
        },
        onContextMenuProject(project) {
          sidebarContextMenus.push({ kind: "project", id: project.id });
        },
      },
    });
    sidebar.mount();

    expect(mainContainer.querySelector(".minutiae-tracker-sidebar")).toBeNull();
    expect(
      sidebarContainer.querySelector('.minutiae-tracker-nav-section[data-section="workspace"]'),
    ).toBeNull();
    expect(
      sidebarContainer
        .querySelector(".minutiae-tracker-nav-rail")!
        .querySelectorAll(".minutiae-tracker-nav-item-label")
        .map((label) => label.textContent),
    ).toEqual(["Issue", "Project", "Initiative", "Team"]);
    expect(
      sidebarContainer
        .querySelectorAll(".minutiae-tracker-nav-item-label")
        .map((label) => label.textContent),
    ).not.toContain("Inbox");
    sidebarContainer
      .querySelector('.minutiae-tracker-nav-item[data-scope="initiatives"]')!
      .dispatch("click");
    expect(workspace.getScope()).toEqual({ kind: "initiatives" });
    sidebarContainer
      .querySelector('.minutiae-tracker-nav-item[data-scope="teams"]')!
      .dispatch("click");
    expect(workspace.getScope()).toEqual({ kind: "teams" });
    sidebarContainer
      .querySelector('.minutiae-tracker-nav-item[data-scope="projects"]')!
      .dispatch("click");
    expect(workspace.getScope()).toEqual({ kind: "projects" });
    sidebarContainer
      .querySelector('.minutiae-tracker-nav-item[data-scope="all"]')!
      .dispatch("click");
    expect(workspace.getScope()).toEqual({ kind: "all" });
    expect(
      mainContainer.querySelectorAll("button").some((btn) => btn.textContent.includes("↗")),
    ).toBe(false);

    // Click custom view in sidebar -> renders only visible statuses & filtered issues
    const viewNavBtn = sidebarContainer.querySelector(
      '.minutiae-tracker-nav-item[data-view-id="VIEW-1"]',
    )!;
    viewNavBtn.dispatch("click");
    expect(workspace.getScope()).toEqual({ kind: "view", viewId: "VIEW-1" });
    expect(
      mainContainer.querySelectorAll(".minutiae-tracker-column").map((c) => c.dataset.status),
    ).toEqual(["todo", "progressing", "done"]);
    expect(
      mainContainer.querySelectorAll(".minutiae-tracker-card").map((c) => c.dataset.issueId),
    ).toEqual(["ISS-1"]);
    viewNavBtn.dispatch("contextmenu");

    const board = mainContainer.querySelector(".minutiae-tracker-kanban")!;
    board.scrollLeft = 360;

    const projectNavBtn = sidebarContainer.querySelector(
      '.minutiae-tracker-nav-item[data-project-id="PRJ-1"]',
    )!;
    const projectsSection = sidebarContainer.querySelector(
      '.minutiae-tracker-nav-section[data-section="projects"]',
    )!;
    expect(
      projectsSection.querySelector('.minutiae-tracker-nav-item[data-initiative-id="INI-1"]'),
    ).not.toBeNull();
    expect(
      projectsSection
        .querySelector(".minutiae-tracker-nav-children")!
        .querySelector('.minutiae-tracker-nav-item[data-project-id="PRJ-1"]'),
    ).toBe(projectNavBtn);
    const statusDot = projectNavBtn.querySelector(".minutiae-tracker-status-dot")!;
    expect(statusDot.classList.contains("is-tone-accent")).toBe(true);
    expect(statusDot.getAttribute("aria-label")).toBe("Progressing");
    expect(projectNavBtn.querySelector(".minutiae-tracker-nav-item-icon")).toBeNull();
    expect(
      projectsSection
        .querySelector('.minutiae-tracker-nav-item[data-initiative-id="INI-1"]')!
        .querySelector(".minutiae-tracker-nav-item-icon"),
    ).toBeNull();
    projectNavBtn.dispatch("click");
    expect(workspace.getScope()).toEqual({ kind: "project", projectId: "PRJ-1" });
    expect(mainContainer.querySelector(".minutiae-tracker-kanban")!.scrollLeft).toBe(0);

    projectNavBtn.dispatch("contextmenu");
    sidebarContainer
      .querySelector('.minutiae-tracker-nav-item[data-initiative-id="INI-1"]')!
      .dispatch("contextmenu");
    expect(sidebarContextMenus).toEqual([
      { kind: "view", id: "VIEW-1" },
      { kind: "project", id: "PRJ-1" },
      { kind: "initiative", id: "INI-1" },
    ]);
  });

  it("lists only progressing, ongoing, and paused projects in the sidebar, by status then board order", async () => {
    const doc = new MockDocument();
    const container = doc.createElement("div");
    container.isConnectedRoot = true;
    const vault = new SimpleVaultAdapter();
    for (const [id, status, order] of [
      ["PRJ-1", "paused", 1000],
      ["PRJ-2", "ongoing", 1000],
      ["PRJ-3", "progressing", 2000],
      ["PRJ-4", "progressing", 1000],
      ["PRJ-5", "planned", 1000],
      ["PRJ-6", "completed", 1000],
      ["PRJ-7", "canceled", 1000],
    ] as const) {
      vault.seed(
        `minutiae/object/project/${id}.md`,
        trackerFrontmatter({ type: "project", status, order }),
      );
    }
    const store = new TrackerStore(vault);
    store.refresh();
    const sidebar = new TrackerSidebar({
      container: container as unknown as HTMLElement,
      store,
      getScope: () => ({ kind: "all" }),
      getViews: () => [],
      doc: doc as unknown as Document,
      actions: {
        onSelectScope() {},
        onCreateView() {},
        onCreateInitiative() {},
        onCreateProject() {},
        onCreateIssue() {},
      },
    });
    sidebar.mount();
    const projectsSection = () =>
      container.querySelector('.minutiae-tracker-nav-section[data-section="projects"]')!;
    const listedProjectIds = () =>
      Array.from(projectsSection().querySelectorAll(".minutiae-tracker-nav-item")).map(
        (item) => item.dataset.projectId,
      );

    expect(listedProjectIds()).toEqual(["PRJ-4", "PRJ-3", "PRJ-2", "PRJ-1"]);
    expect(projectsSection().querySelector(".minutiae-tracker-nav-heading")!.textContent).toBe(
      "No initiative",
    );

    await store.moveProject("PRJ-3", "progressing", 0);
    expect(listedProjectIds()).toEqual(["PRJ-3", "PRJ-4", "PRJ-2", "PRJ-1"]);

    for (const id of ["PRJ-1", "PRJ-2", "PRJ-3", "PRJ-4"]) {
      await store.updateProject(id, { status: "completed" });
    }
    expect(listedProjectIds()).toEqual([]);
    expect(projectsSection().querySelector(".minutiae-tracker-nav-empty")!.textContent).toBe(
      "No active projects",
    );
    sidebar.destroy();
  });

  it("opens a new issue for a Shift-clicked sidebar project without changing scope", () => {
    const doc = new MockDocument();
    const container = doc.createElement("div");
    container.isConnectedRoot = true;
    const vault = new SimpleVaultAdapter();
    vault.seed(
      "minutiae/object/project/PRJ-1 Board.md",
      trackerFrontmatter({ type: "project", status: "progressing", order: 1000 }),
    );
    const store = new TrackerStore(vault);
    store.refresh();

    const selectedScopes: TrackerScope[] = [];
    const openedTabs: TrackerScope[] = [];
    const createdIssues: { projectId?: string | null }[] = [];
    const sidebar = new TrackerSidebar({
      container: container as unknown as HTMLElement,
      store,
      getScope: () => ({ kind: "all" }),
      getViews: () => [],
      doc: doc as unknown as Document,
      actions: {
        onSelectScope: (scope) => selectedScopes.push(scope),
        onOpenScopeInNewTab: (scope) => openedTabs.push(scope),
        onCreateView() {},
        onCreateInitiative() {},
        onCreateProject() {},
        onCreateIssue: (defaults) => createdIssues.push(defaults),
      },
    });
    sidebar.mount();

    const projectBtn = container.querySelector(
      '.minutiae-tracker-nav-item[data-project-id="PRJ-1"]',
    )!;
    let prevented = false;
    projectBtn.dispatch("click", {
      shiftKey: true,
      preventDefault() {
        prevented = true;
      },
    });
    expect(prevented).toBe(true);
    expect(createdIssues).toEqual([{ projectId: "PRJ-1" }]);
    expect(selectedScopes).toEqual([]);
    expect(openedTabs).toEqual([]);

    projectBtn.dispatch("click", { shiftKey: true, metaKey: true });
    expect(createdIssues).toEqual([{ projectId: "PRJ-1" }]);
    expect(openedTabs).toEqual([{ kind: "project", projectId: "PRJ-1" }]);

    projectBtn.dispatch("click", { shiftKey: true, ctrlKey: true });
    expect(openedTabs).toEqual([
      { kind: "project", projectId: "PRJ-1" },
      { kind: "project", projectId: "PRJ-1" },
    ]);

    projectBtn.dispatch("click");
    expect(selectedScopes).toEqual([{ kind: "project", projectId: "PRJ-1" }]);

    const addIssueBtn = projectBtn.parentNode!.querySelector(".minutiae-tracker-nav-item-add")!;
    expect(addIssueBtn.getAttribute("aria-label")).toBe("New issue in Board");
    expect(addIssueBtn.parentNode).not.toBe(projectBtn);
    let stopped = false;
    addIssueBtn.dispatch("click", {
      stopPropagation() {
        stopped = true;
      },
    });
    expect(stopped).toBe(true);
    expect(createdIssues).toEqual([{ projectId: "PRJ-1" }, { projectId: "PRJ-1" }]);
    expect(selectedScopes).toEqual([{ kind: "project", projectId: "PRJ-1" }]);
    sidebar.destroy();
  });

  it("collapses sidebar sections, reports the collapsed set, and restores it on remount", () => {
    const doc = new MockDocument();
    const container = doc.createElement("div");
    container.isConnectedRoot = true;
    const vault = new SimpleVaultAdapter();
    vault.seed(
      "minutiae/object/project/PRJ-1 Board.md",
      trackerFrontmatter({
        type: "project",
        status: "progressing",
        order: 1000,
      }),
    );
    const store = new TrackerStore(vault);
    store.refresh();

    const reported: SidebarSectionId[][] = [];
    const mountSidebar = (collapsedSections: SidebarSectionId[]) => {
      const sidebar = new TrackerSidebar({
        container: container as unknown as HTMLElement,
        store,
        getScope: () => ({ kind: "all" }),
        getViews: () => [],
        doc: doc as unknown as Document,
        collapsedSections,
        onCollapsedSectionsChange: (collapsed) => reported.push(collapsed),
        actions: {
          onSelectScope() {},
          onCreateView() {},
          onCreateInitiative() {},
          onCreateProject() {},
          onCreateIssue() {},
        },
      });
      sidebar.mount();
      return sidebar;
    };
    const projectItem = () =>
      container.querySelector('.minutiae-tracker-nav-item[data-project-id="PRJ-1"]');
    const projectsToggle = () =>
      container
        .querySelector('.minutiae-tracker-nav-section[data-section="projects"]')!
        .querySelector(".minutiae-tracker-nav-section-toggle")!;

    const first = mountSidebar([]);
    expect(projectItem()).not.toBeNull();
    expect(projectsToggle().getAttribute("aria-expanded")).toBe("true");

    projectsToggle().dispatch("click");
    expect(projectItem()).toBeNull();
    expect(projectsToggle().getAttribute("aria-expanded")).toBe("false");
    expect(reported).toEqual([["projects"]]);
    first.destroy();

    const second = mountSidebar(reported[0]);
    expect(projectItem()).toBeNull();
    projectsToggle().dispatch("click");
    expect(projectItem()).not.toBeNull();
    expect(reported).toEqual([["projects"], []]);
    second.destroy();
  });

  it("handles workspace shortcuts, protects editable inputs, and works under Korean IME codes", () => {
    const { store } = createWorkspaceHarness();
    const doc = new MockDocument();
    const container = doc.createElement("div");
    container.isConnectedRoot = true;

    const events: string[] = [];
    const workspace = new TrackerWorkspace({
      container: container as unknown as HTMLElement,
      store,
      getLabelColors: () => ({}),
      doc: doc as unknown as Document,
      actions: {
        onCreateInitiative() {
          events.push("create-initiative");
        },
        onEditInitiative() {},
        onCreateProject(defaults) {
          events.push(`create-project:${defaults.initiativeId ?? "none"}`);
        },
        onEditProject() {},
        onCreateIssue(defaults) {
          events.push(`create-issue:${defaults.projectId ?? "none"}`);
        },
        onEditIssue() {},
        onCreateView() {
          events.push("create-view");
        },
        onShowShortcuts() {
          events.push("show-help");
        },
      },
    });
    workspace.mount();

    // Creation shortcuts (including Korean IME key with physical code)
    expect(doc.dispatch("keydown", { key: "ㅊ", code: "KeyC" }).defaultPrevented).toBe(true);
    expect(
      doc.dispatch("keydown", { key: "P", code: "KeyP", shiftKey: true }).defaultPrevented,
    ).toBe(true);
    expect(
      doc.dispatch("keydown", { key: "I", code: "KeyI", shiftKey: true }).defaultPrevented,
    ).toBe(true);
    expect(
      doc.dispatch("keydown", { key: "V", code: "KeyV", shiftKey: true }).defaultPrevented,
    ).toBe(true);
    expect(
      doc.dispatch("keydown", { key: "?", code: "Slash", shiftKey: true }).defaultPrevented,
    ).toBe(true);
    expect(events).toEqual([
      "create-issue:none",
      "create-project:none",
      "create-initiative",
      "create-view",
      "show-help",
    ]);

    // View mode, Display popover, Filter popover, and search focus + Escape blur
    expect(workspace.getViewMode()).toBe("kanban");
    doc.dispatch("keydown", { key: "v", code: "KeyV" });
    expect(workspace.getViewMode()).toBe("list");

    doc.dispatch("keydown", { key: "d", code: "KeyD" });
    expect(container.querySelector(".minutiae-tracker-display-popover")).not.toBeNull();
    doc.dispatch("keydown", { key: "Escape", code: "Escape" });
    expect(container.querySelector(".minutiae-tracker-display-popover")).toBeNull();

    doc.dispatch("keydown", { key: "f", code: "KeyF" });
    expect(container.querySelector(".minutiae-tracker-filter-popover")).not.toBeNull();

    doc.dispatch("keydown", { key: "/", code: "Slash" });
    const searchInput = container.querySelector(".minutiae-tracker-search")!;
    expect(searchInput.focused).toBe(true);
    expect(searchInput.selectedText).toBe(true);
    expect(container.querySelector(".minutiae-tracker-filter-popover")).toBeNull();

    // Typing single keys while focused in search input must NOT trigger shortcuts
    const beforeCount = events.length;
    expect(
      doc.dispatch("keydown", { key: "c", code: "KeyC", target: searchInput }).defaultPrevented,
    ).toBe(false);
    expect(
      doc.dispatch("keydown", { key: "d", code: "KeyD", target: searchInput }).defaultPrevented,
    ).toBe(false);
    expect(events.length).toBe(beforeCount);

    // Escape during IME composition inside search input must NOT blur it
    expect(
      doc.dispatch("keydown", {
        key: "Escape",
        code: "Escape",
        isComposing: true,
        target: searchInput,
      }).defaultPrevented,
    ).toBe(false);
    expect(searchInput.focused).toBe(true);

    // Escape outside IME composition blurs search input
    expect(
      doc.dispatch("keydown", { key: "Escape", code: "Escape", target: searchInput })
        .defaultPrevented,
    ).toBe(true);
    expect(searchInput.focused).toBe(false);

    // Scope switching 1-3 and Shift+X filter clearing
    searchInput.value = "First";
    searchInput.dispatch("input");
    expect(container.querySelectorAll(".minutiae-tracker-list-row").length).toBe(1);
    doc.dispatch("keydown", { key: "X", code: "KeyX", shiftKey: true });
    expect(container.querySelectorAll(".minutiae-tracker-list-row").length).toBe(4);

    doc.dispatch("keydown", { key: "2", code: "Digit2" });
    expect(workspace.getScope()).toEqual({ kind: "projects" });
    doc.dispatch("keydown", { key: "3", code: "Digit3" });
    expect(workspace.getScope()).toEqual({ kind: "initiatives" });
    doc.dispatch("keydown", { key: "1", code: "Digit1" });
    expect(workspace.getScope()).toEqual({ kind: "all" });
    doc.dispatch("keydown", { key: "4", code: "Digit4" });
    expect(workspace.getScope()).toEqual({ kind: "all" });

    workspace.destroy();
  });

  it("steps back in tab history on Escape only after the popover, search focus, and selection are dismissed", () => {
    const { store } = createWorkspaceHarness();
    const doc = new MockDocument();
    const container = doc.createElement("div");
    container.isConnectedRoot = true;
    const tabs = new TabsController(trackerScopes, createTabsState(trackerScopes));
    const workspace = new TrackerWorkspace({
      container: container as unknown as HTMLElement,
      store,
      bindDocumentKeydown: false,
      getLabelColors: () => ({}),
      getScope: () => tabs.getScope(),
      onScopeChange: (scope) => tabs.navigate(scope),
      subscribeScope: (listener) => tabs.subscribe(listener),
      onTabHistory: (direction) => tabs.step(direction),
      doc: doc as unknown as Document,
      actions: {
        onCreateInitiative() {},
        onEditInitiative() {},
        onCreateProject() {},
        onEditProject() {},
        onCreateIssue() {},
        onEditIssue() {},
      },
    });
    workspace.mount();
    const pressEscape = (extra: { repeat?: boolean; target?: unknown } = {}) =>
      workspace.handleKeydown({ key: "Escape", code: "Escape", ...extra });

    const visited: TrackerScope[] = [
      { kind: "all" },
      { kind: "projects" },
      { kind: "project", projectId: "PRJ-1" },
      { kind: "initiatives" },
      { kind: "initiative", initiativeId: "INI-1" },
    ];
    for (const scope of visited.slice(1)) workspace.setScope(scope);
    for (const scope of visited.slice(0, -1).reverse()) {
      expect(pressEscape()).toBe(true);
      expect(workspace.getScope()).toEqual(scope);
    }
    expect(pressEscape()).toBe(false);
    expect(workspace.getScope()).toEqual({ kind: "all" });

    const project: TrackerScope = { kind: "project", projectId: "PRJ-1" };
    workspace.setScope(project);
    workspace.handleKeydown({ key: "d", code: "KeyD" });
    pressEscape();
    expect(container.querySelector(".minutiae-tracker-display-popover")).toBeNull();
    expect(workspace.getScope()).toEqual(project);

    workspace.handleKeydown({ key: "/", code: "Slash" });
    const searchInput = container.querySelector(".minutiae-tracker-search")!;
    pressEscape({ target: searchInput });
    expect(searchInput.focused).toBe(false);
    expect(workspace.getScope()).toEqual(project);

    workspace.handleKeydown({ key: "j", code: "KeyJ" });
    expect(workspace.getSelectedItem()).not.toBeNull();
    pressEscape();
    expect(workspace.getSelectedItem()).toBeNull();
    expect(workspace.getScope()).toEqual(project);

    // A held Escape that just closed a modal keeps repeating into the board.
    expect(pressEscape({ repeat: true })).toBe(false);
    expect(workspace.getScope()).toEqual(project);

    pressEscape();
    expect(workspace.getScope()).toEqual({ kind: "all" });
    workspace.destroy();
  });

  it("navigates cards/rows via j/k/h/l, preserves selection across moves, and runs Enter/e/o/s/p", async () => {
    const { store, vault } = createWorkspaceHarness();
    await store.moveIssue("ISS-2", "progressing");

    const doc = new MockDocument();
    const container = doc.createElement("div");
    container.isConnectedRoot = true;

    const edited: string[] = [];
    const quickStatus: string[] = [];
    const quickPriority: string[] = [];

    const workspace = new TrackerWorkspace({
      container: container as unknown as HTMLElement,
      store,
      bindDocumentKeydown: false,
      getLabelColors: () => ({}),
      doc: doc as unknown as Document,
      actions: {
        onCreateInitiative() {},
        onEditInitiative(initiative) {
          edited.push(initiative.id);
        },
        onCreateProject() {},
        onEditProject(project) {
          edited.push(project.id);
        },
        onCreateIssue() {},
        onEditIssue(issue) {
          edited.push(issue.id);
        },
        onQuickStatusMenu(entity) {
          quickStatus.push(entity.id);
        },
        onQuickPriorityMenu(issue) {
          quickPriority.push(issue.id);
        },
      },
    });
    workspace.mount();

    // Document listener is disabled when bindDocumentKeydown is false (View.scope drives handleKeydown)
    expect(doc.dispatch("keydown", { key: "j", code: "KeyJ" }).defaultPrevented).toBe(false);
    expect(workspace.getSelectedItem()).toBeNull();

    // First j selects first card in first non-empty column (backlog: ISS-4)
    expect(workspace.handleKeydown({ key: "j", code: "KeyJ" })).toBe(true);
    expect(workspace.getSelectedItem()).toEqual({ kind: "issue", id: "ISS-4" });
    expect(
      container
        .querySelector('.minutiae-tracker-card[data-issue-id="ISS-4"]')!
        .classList.contains("is-keyboard-selected"),
    ).toBe(true);

    // l moves right to todo (urgent ISS-3 leads its project group), j moves to ISS-1, l skips empty paused to progressing (ISS-2)
    workspace.handleKeydown({ key: "l", code: "KeyL" });
    expect(workspace.getSelectedItem()).toEqual({ kind: "issue", id: "ISS-3" });
    workspace.handleKeydown({ key: "j", code: "KeyJ" });
    expect(workspace.getSelectedItem()).toEqual({ kind: "issue", id: "ISS-1" });
    workspace.handleKeydown({ key: "l", code: "KeyL" });
    expect(workspace.getSelectedItem()).toEqual({ kind: "issue", id: "ISS-2" });

    // Moving ISS-2 to done keeps ISS-2 selected after store re-render
    await store.moveIssue("ISS-2", "done");
    expect(workspace.getSelectedItem()).toEqual({ kind: "issue", id: "ISS-2" });
    expect(
      container
        .querySelector('.minutiae-tracker-card[data-issue-id="ISS-2"]')!
        .classList.contains("is-keyboard-selected"),
    ).toBe(true);

    // Enter / e / o / s / p on selected issue (s/p scroll anchor into view before opening menu)
    const selectedCard = container.querySelector('.minutiae-tracker-card[data-issue-id="ISS-2"]')!;
    const beforeScrolls = selectedCard.scrolledIntoView;
    expect(workspace.handleKeydown({ key: "Enter", code: "Enter" })).toBe(true);
    expect(workspace.handleKeydown({ key: "e", code: "KeyE" })).toBe(true);
    expect(workspace.handleKeydown({ key: "o", code: "KeyO" })).toBe(true);
    expect(workspace.handleKeydown({ key: "s", code: "KeyS" })).toBe(true);
    expect(workspace.handleKeydown({ key: "p", code: "KeyP" })).toBe(true);
    expect(selectedCard.scrolledIntoView).toBe(beforeScrolls + 2);
    expect(edited).toEqual(["ISS-2", "ISS-2"]);
    expect(vault.openedFiles).toEqual(["minutiae/object/issue/ISS-2 Other task.md"]);
    expect(quickStatus).toEqual(["ISS-2"]);
    expect(quickPriority).toEqual(["ISS-2"]);

    // Focusing an external button (e.g. Obsidian view header button) is blurred by j/k navigation
    const externalHeaderBtn = doc.createElement("button");
    externalHeaderBtn.focus();
    expect(doc.activeElement).toBe(externalHeaderBtn);
    expect(
      workspace.handleKeydown({ key: "Enter", code: "Enter", target: externalHeaderBtn }),
    ).toBe(false);
    workspace.handleKeydown({ key: "k", code: "KeyK" });
    expect(doc.activeElement).toBeNull();

    // Escape clears selection
    expect(workspace.handleKeydown({ key: "Escape", code: "Escape" })).toBe(true);
    expect(workspace.getSelectedItem()).toBeNull();

    // Switch to Projects (2): first non-empty column is progressing (PRJ-1); e edits, p is no-op, Enter drills into project
    workspace.handleKeydown({ key: "2", code: "Digit2" });
    workspace.handleKeydown({ key: "j", code: "KeyJ" });
    expect(workspace.getSelectedItem()).toEqual({ kind: "project", id: "PRJ-1" });
    expect(workspace.handleKeydown({ key: "p", code: "KeyP" })).toBe(false);
    expect(workspace.handleKeydown({ key: "e", code: "KeyE" })).toBe(true);
    expect(edited).toContain("PRJ-1");
    expect(workspace.handleKeydown({ key: "Enter", code: "Enter" })).toBe(true);
    expect(workspace.getScope()).toEqual({ kind: "project", projectId: "PRJ-1" });
    expect(workspace.getSelectedItem()).toBeNull();

    workspace.destroy();
  });

  it("ignores stale project filters when switching from All Issues to a project via external scope change", () => {
    const { store } = createWorkspaceHarness();
    const doc = new MockDocument();
    const container = doc.createElement("div");
    container.isConnectedRoot = true;

    let sharedScope: TrackerScope = { kind: "all" };
    const listeners = new Set<() => void>();
    const setExternalScope = (next: TrackerScope) => {
      sharedScope = next;
      for (const listener of listeners) listener();
    };

    const workspace = new TrackerWorkspace({
      container: container as unknown as HTMLElement,
      store,
      viewSource: createMemoryBoardViewSource({
        defaultViews: {
          ...createDefaultBoardViews(),
          issues: { ...createDefaultBoardView("issues"), viewMode: "list" },
        },
      }),
      getLabelColors: () => ({}),
      getScope: () => sharedScope,
      onScopeChange: setExternalScope,
      subscribeScope: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      doc: doc as unknown as Document,
      actions: {
        onCreateInitiative() {},
        onEditInitiative() {},
        onCreateProject() {},
        onEditProject() {},
        onCreateIssue() {},
        onEditIssue() {},
      },
    });
    workspace.mount();

    container.querySelector('[data-control="filter"]')!.dispatch("click");
    container.querySelector('[data-filter-field="project"]')!.dispatch("click");
    container.querySelector('[data-filter-value="PRJ-1"]')!.dispatch("click");
    expect(
      container.querySelectorAll(".minutiae-tracker-list-row").map((row) => row.dataset.issueId),
    ).toEqual(["ISS-1", "ISS-3"]);

    setExternalScope({ kind: "project", projectId: "PRJ-2" });
    expect(
      container.querySelectorAll(".minutiae-tracker-list-row").map((row) => row.dataset.issueId),
    ).toEqual(["ISS-2"]);

    workspace.destroy();
  });

  it("hides issue IDs on Kanban cards and List rows while preserving data-issue-id and priority badges", () => {
    const { container, workspace } = createWorkspaceHarness();

    const kanbanCard = container.querySelector('.minutiae-tracker-card[data-issue-id="ISS-1"]')!;
    expect(kanbanCard.querySelector(".minutiae-tracker-id")).toBeNull();
    expect(kanbanCard.querySelector(".minutiae-tracker-card-title")!.textContent).toBe(
      "First task",
    );
    expect(kanbanCard.querySelector(".minutiae-tracker-priority-icon")!.dataset.priority).toBe(
      "high",
    );

    workspace.setViewMode("list");
    const listRow = container.querySelector('.minutiae-tracker-list-row[data-issue-id="ISS-1"]')!;
    expect(listRow.querySelector(".minutiae-tracker-id")).toBeNull();
    expect(listRow.querySelector(".minutiae-tracker-list-title")!.textContent).toBe("First task");

    workspace.destroy();
  });

  it("deletes only a selected issue on Ctrl+Shift+Backspace and ignores editable inputs or projects", async () => {
    const { store } = createWorkspaceHarness();
    const doc = new MockDocument();
    const container = doc.createElement("div");
    container.isConnectedRoot = true;

    const deletedViaCallback: string[] = [];
    const workspace = new TrackerWorkspace({
      container: container as unknown as HTMLElement,
      store,
      bindDocumentKeydown: false,
      getLabelColors: () => ({}),
      doc: doc as unknown as Document,
      actions: {
        onCreateInitiative() {},
        onEditInitiative() {},
        onCreateProject() {},
        onEditProject() {},
        onCreateIssue() {},
        onEditIssue() {},
        onDeleteIssue(issue) {
          deletedViaCallback.push(issue.id);
          void store.deleteEntity("issue", issue.id);
        },
      },
    });
    workspace.mount();

    const deleteEvent = {
      key: "Backspace",
      code: "Backspace",
      ctrlKey: true,
      shiftKey: true,
    };

    // Nothing selected -> returns false
    expect(workspace.handleKeydown(deleteEvent)).toBe(false);

    // Select first issue (ISS-4) and press Ctrl+Shift+Backspace inside search input -> ignored
    workspace.handleKeydown({ key: "j", code: "KeyJ" });
    expect(workspace.getSelectedItem()).toEqual({ kind: "issue", id: "ISS-4" });
    const searchInput = container.querySelector(".minutiae-tracker-search")!;
    expect(workspace.handleKeydown({ ...deleteEvent, target: searchInput })).toBe(false);
    expect(deletedViaCallback).toEqual([]);

    // Press Ctrl+Shift+Backspace on selected issue -> deletes issue
    expect(workspace.handleKeydown(deleteEvent)).toBe(true);
    await Promise.resolve();
    expect(deletedViaCallback).toEqual(["ISS-4"]);
    expect(store.getSnapshot().issues.some((i) => i.id === "ISS-4")).toBe(false);

    // Selecting a project and pressing Ctrl+Shift+Backspace -> ignored (issues only)
    workspace.handleKeydown({ key: "2", code: "Digit2" });
    workspace.handleKeydown({ key: "j", code: "KeyJ" });
    expect(workspace.getSelectedItem()).toEqual({ kind: "project", id: "PRJ-1" });
    expect(workspace.handleKeydown(deleteEvent)).toBe(false);
    expect(store.getSnapshot().projects.some((p) => p.id === "PRJ-1")).toBe(true);

    workspace.destroy();
  });
});

describe("TrackerWorkspace project grouping on the issue Kanban", () => {
  const issueIdsIn = (el: MockElement) =>
    el.querySelectorAll(".minutiae-tracker-card").map((card) => card.dataset.issueId);

  it("nests every project's issues under a project header, including single-issue projects", () => {
    const { container } = createWorkspaceHarness();
    const todoBody = container.querySelector('.minutiae-tracker-column-body[data-status="todo"]')!;

    const groups = todoBody.querySelectorAll(".minutiae-tracker-project-group");
    expect(groups.map((group) => group.dataset.projectGroup)).toEqual(["PRJ-1", "PRJ-2"]);
    expect(
      groups.map(
        (group) => group.querySelector(".minutiae-tracker-project-group-title")!.textContent,
      ),
    ).toEqual(["Board", "Other"]);
    expect(issueIdsIn(groups[0])).toEqual(["ISS-3", "ISS-1"]);
    expect(issueIdsIn(groups[1])).toEqual(["ISS-2"]);
    expect(
      todoBody
        .querySelectorAll(".minutiae-tracker-card")
        .filter((card) => card.querySelector(".minutiae-tracker-entity-ref")),
    ).toHaveLength(0);

    const backlogBody = container.querySelector(
      '.minutiae-tracker-column-body[data-status="backlog"]',
    )!;
    expect(backlogBody.querySelectorAll(".minutiae-tracker-project-group")).toHaveLength(0);
    expect(issueIdsIn(backlogBody)).toEqual(["ISS-4"]);
  });

  it("turns grouping off from the Display popover and shows project refs on cards instead", () => {
    const { container } = createWorkspaceHarness();
    container.querySelector('button[data-control="display"]')!.dispatch("click");
    const toggle = container.querySelector('button[data-action="toggle-group-by-project"]')!;
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    toggle.dispatch("click");

    const todoBody = container.querySelector('.minutiae-tracker-column-body[data-status="todo"]')!;
    expect(todoBody.querySelectorAll(".minutiae-tracker-project-group")).toHaveLength(0);
    expect(issueIdsIn(todoBody)).toEqual(["ISS-1", "ISS-2", "ISS-3"]);
    expect(
      todoBody
        .querySelectorAll(".minutiae-tracker-entity-ref-title")
        .map((title) => title.textContent),
    ).toEqual(["Board", "Other", "Board"]);
    expect(
      container
        .querySelector('button[data-action="toggle-group-by-project"]')!
        .getAttribute("aria-checked"),
    ).toBe("false");
  });

  const groupHeader = (container: MockElement, projectId: string) =>
    container
      .querySelector('.minutiae-tracker-column-body[data-status="todo"]')!
      .querySelector(`.minutiae-tracker-project-group[data-project-group="${projectId}"]`)!
      .querySelector(".minutiae-tracker-project-group-header")!;
  const headerInitiative = (container: MockElement, projectId: string) =>
    groupHeader(container, projectId).querySelector(".minutiae-tracker-entity-ref-title")
      ?.textContent ?? null;

  it("adds an issue to the group's project and column from the header button", () => {
    const created: { status?: string; projectId?: string | null }[] = [];
    const { container } = createWorkspaceHarness({
      onCreateIssue: (defaults) => created.push(defaults),
    });
    const addBtn = groupHeader(container, "PRJ-1").querySelector(
      'button[data-action="create-project-group-issue"]',
    )!;
    expect(addBtn.getAttribute("aria-label")).toBe("Add issue to Board");

    addBtn.dispatch("click");
    expect(created).toEqual([{ status: "todo", projectId: "PRJ-1" }]);
    expect(groupHeader(container, "PRJ-1").getAttribute("aria-expanded")).toBe("true");
  });

  it("shows the project status icon instead of an issue count, with no collapse button", () => {
    const { container } = createWorkspaceHarness();
    const header = groupHeader(container, "PRJ-1");
    const statusIcon = header.querySelector(".minutiae-tracker-project-group-status")!;
    expect(statusIcon.classList.contains("is-tone-accent")).toBe(true);
    expect(statusIcon.getAttribute("aria-label")).toBe("Progressing");
    expect(header.querySelector(".minutiae-tracker-project-group-count")).toBeNull();
    expect(header.querySelector(".minutiae-tracker-project-group-toggle")).toBeNull();
    expect(header.children.at(-1)!.dataset.action).toBe("create-project-group-issue");
  });

  it("shows the project's initiative before its title, and only where a project has one", () => {
    const { container } = createWorkspaceHarness();
    expect(headerInitiative(container, "PRJ-1")).toBe("Core");
    expect(headerInitiative(container, "PRJ-2")).toBeNull();
  });

  it("leaves the initiative to the lane header when sub-grouping by initiative", () => {
    const { container } = createWorkspaceHarness();
    container.querySelector('button[data-control="display"]')!.dispatch("click");
    container.querySelector('button[data-sub-group="initiative"]')!.dispatch("click");

    expect(container.querySelectorAll(".minutiae-tracker-lane-header").length).toBeGreaterThan(1);
    expect(headerInitiative(container, "PRJ-1")).toBeNull();
  });

  it("does not group inside a single project's scope", () => {
    const { container, workspace } = createWorkspaceHarness();
    workspace.setScope({ kind: "project", projectId: "PRJ-1" });
    expect(container.querySelectorAll(".minutiae-tracker-project-group")).toHaveLength(0);
    container.querySelector('button[data-control="display"]')!.dispatch("click");
    expect(container.querySelector('button[data-action="toggle-group-by-project"]')).toBeNull();
  });

  it("collapses a project group and drops its cards from keyboard navigation", () => {
    const { container, workspace } = createWorkspaceHarness();
    const prj1Toggle = () => groupHeader(container, "PRJ-1");

    prj1Toggle().dispatch("click");
    const todoBody = container.querySelector('.minutiae-tracker-column-body[data-status="todo"]')!;
    expect(issueIdsIn(todoBody)).toEqual(["ISS-2"]);
    expect(prj1Toggle().getAttribute("aria-expanded")).toBe("false");

    workspace.handleKeydown({ key: "j", code: "KeyJ" });
    workspace.handleKeydown({ key: "l", code: "KeyL" });
    expect(workspace.getSelectedItem()).toEqual({ kind: "issue", id: "ISS-2" });

    prj1Toggle().dispatch("click");
    expect(
      issueIdsIn(container.querySelector('.minutiae-tracker-column-body[data-status="todo"]')!),
    ).toEqual(["ISS-3", "ISS-1", "ISS-2"]);
  });

  it("keeps the drop position inside the dragged issue's project group", async () => {
    const { container, store } = createWorkspaceHarness();
    const todoBody = () =>
      container.querySelector('.minutiae-tracker-column-body[data-status="todo"]')!;
    const dataTransfer = {
      effectAllowed: "",
      dropEffect: "",
      setData() {},
      getData: () => "ISS-3",
    };
    const dragIss3Over = (clientY: number) => {
      todoBody()
        .querySelector('.minutiae-tracker-card[data-issue-id="ISS-3"]')!
        .dispatch("dragstart", { dataTransfer });
      todoBody().dispatch("dragover", { clientY, dataTransfer });
      return todoBody()
        .querySelectorAll(".is-drop-before, .is-drop-after")
        .map((card) => card.dataset.issueId);
    };

    // Urgent ISS-3 and high ISS-1 sit in different priority bands, so no in-group target exists
    expect(dragIss3Over(70)).toEqual([]);
    todoBody().querySelector('.minutiae-tracker-card[data-issue-id="ISS-3"]')!.dispatch("dragend");

    await store.updateIssue("ISS-1", { priority: "urgent" });
    expect(issueIdsIn(todoBody())).toEqual(["ISS-1", "ISS-3", "ISS-2"]);
    expect(dragIss3Over(5)).toEqual(["ISS-1"]);
    todoBody().dispatch("drop", { clientY: 5, dataTransfer });
    await Promise.resolve();

    const prj1 = container
      .querySelector('.minutiae-tracker-column-body[data-status="todo"]')!
      .querySelector('.minutiae-tracker-project-group[data-project-group="PRJ-1"]')!;
    expect(issueIdsIn(prj1)).toEqual(["ISS-3", "ISS-1"]);
    const orderOf = (id: string) => store.getSnapshot().issues.find((i) => i.id === id)!.order!;
    expect(orderOf("ISS-3")).toBeLessThan(orderOf("ISS-1"));
  });

  it("shows the status and priority glyph in the list selects and the filter options", () => {
    const { container, workspace } = createWorkspaceHarness();
    container
      .querySelector('.minutiae-tracker-toggle-btn[data-view-mode="list"]')!
      .dispatch("click");
    const row = container.querySelector('.minutiae-tracker-list-row[data-issue-id="ISS-1"]')!;
    const selectedGlyph = (label: string) => {
      const select = row.querySelector(`select[aria-label="${label}"]`)!;
      return select.querySelectorAll("option").find((option) => option.selected)!.children[0];
    };

    expect(selectedGlyph("Status for ISS-1").className).toContain("minutiae-tracker-status-dot");
    expect(selectedGlyph("Priority for ISS-1").className).toContain("is-high");

    container.querySelector('button[data-control="filter"]')!.dispatch("click");
    container.querySelector('button[data-filter-field="priority"]')!.dispatch("click");
    const urgent = container.querySelector(
      'button[data-filter-field="priority"][data-filter-value="urgent"]',
    )!;
    expect(urgent.querySelector(".minutiae-tracker-priority-icon.is-urgent")).not.toBeNull();

    workspace.handleKeydown({ key: "Escape", code: "Escape" });
    workspace.handleKeydown({ key: "j", code: "KeyJ" });
    const selected = workspace.getSelectedItem();
    const openPickerOption = { tagName: "OPTION" };
    for (const key of ["j", "Escape"])
      expect(workspace.handleKeydown({ key, code: key, target: openPickerOption })).toBe(false);
    expect(workspace.getSelectedItem()).toEqual(selected);
  });

  it("shows a Linear-style priority icon before every card title, including no priority", () => {
    const { container } = createWorkspaceHarness();
    const iconOf = (id: string) =>
      container
        .querySelector(`.minutiae-tracker-card[data-issue-id="${id}"]`)!
        .querySelector(".minutiae-tracker-card-footer")!.children[0];

    expect(iconOf("ISS-4").dataset.priority).toBe("none");
    expect(iconOf("ISS-4").getAttribute("aria-label")).toBe("No priority");
    expect(iconOf("ISS-1").getAttribute("aria-label")).toBe("Priority: High");
    expect(iconOf("ISS-3").className).toContain("is-urgent");
  });

  it("shows the date for each status right of the priority and moves labels to their own row", async () => {
    const { container, store, vault } = createWorkspaceHarness();
    const year = new Date().getFullYear();
    const setFrontmatter = (path: string, patch: Record<string, unknown>) =>
      vault.updateFrontmatter(path, (fm) => Object.assign(fm, trackerFrontmatter(patch)));
    await setFrontmatter("minutiae/object/issue/ISS-1 First task.md", {
      created: `${year}-03-04T10:00:00`,
    });
    await setFrontmatter("minutiae/object/issue/ISS-3 Third task.md", {
      status: "progressing",
      created: `${year}-03-01T10:00:00`,
      started: `${year}-05-06T10:00:00`,
    });
    const workedStart = new Date();
    workedStart.setDate(workedStart.getDate() - 3);
    workedStart.setHours(10, 0, 0, 0);
    const workedEnd = new Date();
    workedEnd.setDate(workedEnd.getDate() - 1);
    workedEnd.setHours(10, 0, 0, 0);
    const pad = (value: number) => String(value).padStart(2, "0");
    const toLocalIso = (date: Date) =>
      `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:00:00`;
    const toMonthDay = (date: Date) => {
      const monthDay = `${date.getMonth() + 1}/${date.getDate()}`;
      return date.getFullYear() === year ? monthDay : `${date.getFullYear()}/${monthDay}`;
    };
    await setFrontmatter("minutiae/object/issue/ISS-2 Other task.md", {
      status: "done",
      started: toLocalIso(workedStart),
      completed: toLocalIso(workedEnd),
    });
    store.refresh();
    const cardOf = (id: string) =>
      container.querySelector(`.minutiae-tracker-card[data-issue-id="${id}"]`)!;
    const dateOf = (id: string) => cardOf(id).querySelector(".minutiae-tracker-card-date")!;

    const todoFooter = cardOf("ISS-1").querySelector(".minutiae-tracker-card-footer")!;
    expect(todoFooter.children[1]).toBe(dateOf("ISS-1"));
    expect(todoFooter.querySelector(".minutiae-tracker-label-pill")).toBeNull();
    expect(dateOf("ISS-1").dataset.dateKind).toBe("created");
    expect(dateOf("ISS-1").textContent).toBe("3/4");
    const todoParts = cardOf("ISS-1").children.map((child) => child.className);
    expect(todoParts.indexOf("minutiae-tracker-card-labels")).toBe(
      todoParts.indexOf("minutiae-tracker-card-footer") + 1,
    );
    expect(
      cardOf("ISS-1")
        .querySelector(".minutiae-tracker-card-labels")!
        .querySelectorAll(".minutiae-tracker-label-pill"),
    ).toHaveLength(1);

    expect(dateOf("ISS-3").dataset.dateKind).toBe("started");
    expect(dateOf("ISS-3").textContent).toBe("5/6");
    expect(dateOf("ISS-2").dataset.dateKind).toBe("worked");
    expect(dateOf("ISS-2").textContent).toBe(
      `${toMonthDay(workedStart)} ~ ${toMonthDay(workedEnd)}`,
    );
    expect(cardOf("ISS-4").querySelector(".minutiae-tracker-card-date")).toBeNull();
    expect(cardOf("ISS-4").querySelector(".minutiae-tracker-card-labels")).toBeNull();
  });

  it("leaves order untouched when a lone group card is dropped back into its column, and appends across columns", async () => {
    const { container, store } = createWorkspaceHarness();
    const orderOf = (id: string) => store.getSnapshot().issues.find((i) => i.id === id)!;
    const before = orderOf("ISS-2").order;
    const dataTransfer = {
      effectAllowed: "",
      dropEffect: "",
      setData() {},
      getData: () => "ISS-2",
    };

    const todoBody = container.querySelector('.minutiae-tracker-column-body[data-status="todo"]')!;
    todoBody
      .querySelector('.minutiae-tracker-card[data-issue-id="ISS-2"]')!
      .dispatch("dragstart", { dataTransfer });
    todoBody.dispatch("drop", { clientY: 5, dataTransfer });
    await Promise.resolve();
    expect(orderOf("ISS-2").order).toBe(before);

    await store.moveIssue("ISS-1", "done");
    const freshTodo = container.querySelector('.minutiae-tracker-column-body[data-status="todo"]')!;
    freshTodo
      .querySelector('.minutiae-tracker-card[data-issue-id="ISS-2"]')!
      .dispatch("dragstart", { dataTransfer });
    const doneBody = container.querySelector('.minutiae-tracker-column-body[data-status="done"]')!;
    doneBody.dispatch("drop", { clientY: 5, dataTransfer });
    await Promise.resolve();
    expect(orderOf("ISS-2").status).toBe("done");
    expect(orderOf("ISS-2").order!).toBeGreaterThan(orderOf("ISS-1").order!);
  });
});

describe("TrackerWorkspace folds paused, done, and canceled issues out of regular columns", () => {
  const columnOf = (container: MockElement, status: string) =>
    container.querySelector(`.minutiae-tracker-column[data-status="${status}"]`)!;
  const titleOf = (column: MockElement) =>
    column.querySelector(".minutiae-tracker-column-title")!.textContent;
  const cardIdsIn = (el: MockElement) =>
    el.querySelectorAll(".minutiae-tracker-card").map((card) => card.dataset.issueId);
  const dragTransfer = (id: string) => ({
    effectAllowed: "",
    dropEffect: "",
    setData() {},
    getData: () => id,
  });

  function localIso(date: Date): string {
    const pad = (value: number) => String(value).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:00`;
  }

  function recentLocalDay(daysAgo: number, hour: number): Date {
    const date = new Date();
    date.setDate(date.getDate() - daysAgo);
    date.setHours(hour, 0, 0, 0);
    return date;
  }

  function formatDayLabel(date: Date): string {
    const monthDay = `${date.getMonth() + 1}/${date.getDate()}`;
    return date.getFullYear() === new Date().getFullYear()
      ? monthDay
      : `${date.getFullYear()}/${monthDay}`;
  }

  function seedDoneIssues(vault: SimpleVaultAdapter, count: number): string[] {
    const ids: string[] = [];
    const baseMs = Date.now() - 3_600_000;
    for (let index = 1; index <= count; index += 1) {
      const id = `ISS-${100 + index}`;
      ids.push(id);
      vault.seed(
        `minutiae/object/issue/${id} Done ${index}.md`,
        trackerFrontmatter({
          type: "issue",
          status: "done",
          project: "PRJ-1",
          completed: localIso(new Date(baseMs - (count - index) * 3_600_000)),
        }),
      );
    }
    // Most recently completed first; the seed clock gives earlier items the newer mtime on purpose.
    return ids.reverse();
  }

  it("shows visible paused issues ungrouped at the top of a Todo/Paused column", async () => {
    const { container, store } = createWorkspaceHarness();
    expect(titleOf(columnOf(container, "todo"))).toBe("Todo");

    await store.updateIssue("ISS-2", { status: "paused" });

    const todoColumn = columnOf(container, "todo");
    expect(titleOf(todoColumn)).toBe("Todo/Paused");
    expect(todoColumn.querySelector(".minutiae-tracker-column-count")!.textContent).toBe("3");
    expect(container.querySelector('.minutiae-tracker-column[data-status="paused"]')).toBeNull();

    const todoBody = todoColumn.querySelector(".minutiae-tracker-column-body")!;
    const pausedCard = todoBody.children[0];
    expect(pausedCard.dataset.issueId).toBe("ISS-2");
    expect(pausedCard.querySelector(".minutiae-tracker-card-status-badge")!.textContent).toBe(
      "Paused",
    );
    expect(pausedCard.querySelector(".minutiae-tracker-card-project")!.textContent).toBe("Other");

    container.querySelector('button[data-control="display"]')!.dispatch("click");
    container.querySelector('button[data-toggle-status="paused"]')!.dispatch("click");
    expect(titleOf(columnOf(container, "todo"))).toBe("Todo");
    expect(container.querySelector('.minutiae-tracker-card[data-issue-id="ISS-2"]')).toBeNull();
  });

  it("keeps a paused card paused when dropped back into Todo/Paused, and moves it elsewhere", async () => {
    const { container, store } = createWorkspaceHarness();
    await store.updateIssue("ISS-2", { status: "paused" });
    await store.updateIssue("ISS-4", { status: "paused" });

    const todoBody = columnOf(container, "todo").querySelector(".minutiae-tracker-column-body")!;
    const dataTransfer = dragTransfer("ISS-2");
    todoBody
      .querySelector('.minutiae-tracker-card[data-issue-id="ISS-2"]')!
      .dispatch("dragstart", { dataTransfer });
    todoBody.dispatch("dragover", { clientY: 5, dataTransfer });
    expect(todoBody.querySelectorAll(".is-drop-before, .is-drop-after")).toHaveLength(0);
    todoBody.dispatch("drop", { clientY: 5, dataTransfer });
    await Promise.resolve();
    const statusOf = (id: string) => store.getSnapshot().issues.find((i) => i.id === id)!.status;
    expect(statusOf("ISS-2")).toBe("paused");

    container
      .querySelector('.minutiae-tracker-card[data-issue-id="ISS-2"]')!
      .dispatch("dragstart", { dataTransfer });
    columnOf(container, "progressing")
      .querySelector(".minutiae-tracker-column-body")!
      .dispatch("drop", { clientY: 5, dataTransfer });
    await Promise.resolve();
    expect(statusOf("ISS-2")).toBe("progressing");
    expect(statusOf("ISS-4")).toBe("paused");
  });

  it("lists the 20 most recently completed issues as compact cards in the Done column", () => {
    const { container, vault, store } = createWorkspaceHarness();
    const recentFirst = seedDoneIssues(vault, 22);
    store.refresh();

    const doneColumn = columnOf(container, "done");
    expect(doneColumn.querySelector(".minutiae-tracker-column-count")!.textContent).toBe("22");
    const doneBody = doneColumn.querySelector(".minutiae-tracker-column-body")!;
    expect(cardIdsIn(doneBody)).toEqual(recentFirst.slice(0, 20));
    expect(doneBody.querySelectorAll(".minutiae-tracker-project-group")).toHaveLength(0);

    const firstCard = doneBody.querySelector(".minutiae-tracker-card")!;
    expect(firstCard.querySelector(".minutiae-tracker-card-project")!.textContent).toBe("Board");
    const doneFooter = firstCard.querySelector(".minutiae-tracker-card-footer")!;
    expect(doneFooter.children.map((child) => child.className)).toEqual([
      "minutiae-tracker-card-date",
    ]);
  });

  it("groups Done under completion-day headers, latest day and latest completion first", () => {
    const { container, vault, store } = createWorkspaceHarness();
    const olderDay = recentLocalDay(2, 9);
    const newerDay = recentLocalDay(1, 8);
    const seedDone = (id: string, completed: Date) =>
      vault.seed(
        `minutiae/object/issue/${id}.md`,
        trackerFrontmatter({
          type: "issue",
          status: "done",
          completed: localIso(completed),
        }),
      );
    seedDone("ISS-A", recentLocalDay(2, 9));
    seedDone("ISS-B", recentLocalDay(2, 15));
    seedDone("ISS-C", newerDay);
    seedDone("ISS-D", recentLocalDay(2, 11));
    store.refresh();

    const doneBody = columnOf(container, "done").querySelector(".minutiae-tracker-column-body")!;
    const days = doneBody.querySelectorAll(".minutiae-tracker-done-day");
    expect(
      days.map((day) => day.querySelector(".minutiae-tracker-done-day-label")!.textContent),
    ).toEqual([formatDayLabel(newerDay), formatDayLabel(olderDay)]);
    expect(
      days.map((day) => day.querySelector(".minutiae-tracker-done-day-count")!.textContent),
    ).toEqual(["1", "3"]);
    expect(
      doneBody.children.map((child) => child.dataset.issueId ?? `day:${child.textContent}`),
    ).toEqual([
      expect.stringMatching(/^day:/),
      "ISS-C",
      expect.stringMatching(/^day:/),
      "ISS-B",
      "ISS-D",
      "ISS-A",
    ]);
  });

  it("hides done issues older than 2 weeks on the Kanban but keeps them in View all", () => {
    const requests: IssueArchiveRequest[] = [];
    const { container, vault, store } = createWorkspaceHarness({
      onShowIssueArchive: (request) => requests.push(request),
    });
    const seedDone = (id: string, completed: Date) =>
      vault.seed(
        `minutiae/object/issue/${id}.md`,
        trackerFrontmatter({
          type: "issue",
          status: "done",
          project: "PRJ-1",
          completed: localIso(completed),
        }),
      );
    seedDone("ISS-OLD", recentLocalDay(15, 9));
    store.refresh();

    const doneColumn = columnOf(container, "done");
    expect(doneColumn.querySelector(".minutiae-tracker-column-count")!.textContent).toBe("1");
    expect(doneColumn.querySelector(".minutiae-tracker-done-empty")!.textContent).toBe(
      "No issues completed in the last 2 weeks",
    );
    const viewAll = doneColumn.querySelector('button[data-archive-status="done"]')!;
    expect(viewAll.textContent).toBe("View all 1");
    viewAll.dispatch("click");
    expect(requests[0].getIssues().map((issue) => issue.id)).toEqual(["ISS-OLD"]);

    seedDone("ISS-RECENT", recentLocalDay(2, 9));
    store.refresh();
    expect(
      cardIdsIn(columnOf(container, "done").querySelector(".minutiae-tracker-column-body")!),
    ).toEqual(["ISS-RECENT"]);
    expect(
      columnOf(container, "done").querySelector('button[data-archive-status="done"]')!.textContent,
    ).toBe("View all 2");
  });

  it("opens the full done list from the Done column and the canceled list from the header", async () => {
    const requests: IssueArchiveRequest[] = [];
    const { container, vault, store } = createWorkspaceHarness({
      onShowIssueArchive: (request) => requests.push(request),
    });
    expect(container.querySelector("button[data-archive-status]")).toBeNull();

    const recentFirst = seedDoneIssues(vault, 21);
    store.refresh();
    await store.updateIssue("ISS-4", { status: "canceled" });
    expect(container.querySelector('.minutiae-tracker-column[data-status="canceled"]')).toBeNull();

    const viewAll = container.querySelector('button[data-archive-status="done"]')!;
    expect(viewAll.textContent).toBe("View all 21");
    viewAll.dispatch("click");
    const canceledBtn = container.querySelector('button[data-archive-status="canceled"]')!;
    expect(canceledBtn.textContent).toBe("Canceled 1");
    expect(
      container
        .querySelector(".minutiae-tracker-header")!
        .querySelector('button[data-archive-status="canceled"]'),
    ).toBe(canceledBtn);
    canceledBtn.dispatch("click");

    expect(requests.map((request) => request.status)).toEqual(["done", "canceled"]);
    expect(requests[0].getIssues().map((issue) => issue.id)).toEqual(recentFirst);
    expect(requests[1].getIssues().map((issue) => issue.id)).toEqual(["ISS-4"]);

    await store.updateIssue("ISS-4", { status: "backlog" });
    expect(requests[1].getIssues()).toEqual([]);
  });

  it("keeps the header canceled link in step with search, layout, and status visibility", async () => {
    const { container, store } = createWorkspaceHarness({ onShowIssueArchive: () => {} });
    const canceledLink = () => container.querySelector('button[data-archive-status="canceled"]');
    await store.updateIssue("ISS-4", { status: "canceled" });
    expect(canceledLink()!.textContent).toBe("Canceled 1");

    const search = container.querySelector(".minutiae-tracker-search")!;
    search.value = "no such issue";
    search.dispatch("input");
    expect(canceledLink()).toBeNull();
    expect(container.querySelector(".minutiae-tracker-search")).toBe(search);
    search.value = "";
    search.dispatch("input");
    expect(canceledLink()).not.toBeNull();

    container.querySelector('button[data-view-mode="list"]')!.dispatch("click");
    expect(canceledLink()).toBeNull();
    container.querySelector('button[data-view-mode="kanban"]')!.dispatch("click");

    container.querySelector('button[data-control="display"]')!.dispatch("click");
    container.querySelector('button[data-toggle-status="done"]')!.dispatch("click");
    expect(canceledLink()).not.toBeNull();
  });

  it("reaches the canceled list from Display even when the Done column is hidden", async () => {
    const requests: IssueArchiveRequest[] = [];
    const { container, store } = createWorkspaceHarness({
      onShowIssueArchive: (request) => requests.push(request),
    });
    await store.updateIssue("ISS-4", { status: "canceled" });
    expect(container.querySelector('button[data-archive-status="canceled"]')).not.toBeNull();

    container.querySelector('button[data-control="display"]')!.dispatch("click");
    container.querySelector('button[data-toggle-status="canceled"]')!.dispatch("click");
    expect(container.querySelector('button[data-archive-status="canceled"]')).toBeNull();
    container.querySelector('button[data-toggle-status="done"]')!.dispatch("click");
    expect(container.querySelector('.minutiae-tracker-column[data-status="done"]')).toBeNull();

    container.querySelector('button[data-archive-link="canceled"]')!.dispatch("click");
    expect(container.querySelector(".minutiae-tracker-display-popover")).toBeNull();
    expect(requests.map((request) => request.status)).toEqual(["canceled"]);
    expect(requests[0].getIssues().map((issue) => issue.id)).toEqual(["ISS-4"]);
  });
});

function linkCoreInitiativeToWorkTeam(harness: ReturnType<typeof createWorkspaceHarness>): void {
  harness.vault.seed("minutiae/object/team/TEAM-1 Work.md", trackerFrontmatter({ type: "team" }));
  harness.vault.seed(
    "minutiae/object/initiative/INI-1 Core.md",
    trackerFrontmatter({
      type: "initiative",
      status: "active",
      team: "TEAM-1",
    }),
  );
  harness.store.refresh();
}

function issueIdsIn(el: {
  querySelectorAll(selector: string): { dataset: Record<string, string> }[];
}) {
  return el.querySelectorAll(".minutiae-tracker-card").map((card) => card.dataset.issueId);
}

describe("TrackerWorkspace sub-group lanes", () => {
  it("splits the Kanban into team lanes under one shared column header row", () => {
    const harness = createWorkspaceHarness();
    linkCoreInitiativeToWorkTeam(harness);
    const { container } = harness;

    const lanes = container.querySelectorAll(".minutiae-tracker-lane");
    expect(lanes.map((lane) => lane.dataset.laneKey)).toEqual(["team:TEAM-1", "team:"]);
    expect(
      container.querySelectorAll(".minutiae-tracker-lane-title").map((el) => el.textContent),
    ).toEqual(["Work", "No team"]);
    expect(
      container
        .querySelector(".minutiae-tracker-lane-columns")!
        .querySelectorAll(".minutiae-tracker-column-header").length,
    ).toBe(4);

    const workTodo = lanes[0].querySelector('.minutiae-tracker-column-body[data-status="todo"]')!;
    expect(issueIdsIn(workTodo)).toEqual(["ISS-3", "ISS-1"]);
    const looseBacklog = lanes[1].querySelector(
      '.minutiae-tracker-column-body[data-status="backlog"]',
    )!;
    expect(issueIdsIn(looseBacklog)).toEqual(["ISS-4"]);
  });

  it("caps each team lane Done cell at 20 recent items and enables scrolling at 6+", () => {
    const requests: IssueArchiveRequest[] = [];
    const harness = createWorkspaceHarness({
      onShowIssueArchive: (request) => requests.push(request),
    });
    linkCoreInitiativeToWorkTeam(harness);
    const { container, vault, store } = harness;
    const baseMs = Date.now() - 3_600_000;
    const pad = (value: number) => String(value).padStart(2, "0");
    const toLocalIso = (ms: number) => {
      const date = new Date(ms);
      return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:00`;
    };
    const seedLaneDone = (id: string, project: string | null, ms: number) =>
      vault.seed(
        `minutiae/object/issue/${id}.md`,
        trackerFrontmatter({
          type: "issue",
          status: "done",
          ...(project ? { project } : {}),
          completed: toLocalIso(ms),
        }),
      );

    for (let index = 1; index <= 22; index += 1) {
      seedLaneDone(`ISS-W${index}`, "PRJ-1", baseMs - (22 - index) * 60_000);
    }
    for (let index = 1; index <= 5; index += 1) {
      seedLaneDone(`ISS-N${index}`, null, baseMs - (5 - index) * 60_000);
    }
    store.refresh();

    const doneCell = (laneKey: string) =>
      container
        .querySelector(`.minutiae-tracker-lane[data-lane-key="${laneKey}"]`)!
        .querySelector(".minutiae-tracker-done-column.minutiae-tracker-lane-cell")!;

    const workDone = doneCell("team:TEAM-1");
    expect(issueIdsIn(workDone.querySelector(".minutiae-tracker-column-body")!)).toHaveLength(20);
    expect(workDone.classList.contains("is-scroll-capped")).toBe(true);

    const noTeamDone = doneCell("team:");
    expect(issueIdsIn(noTeamDone.querySelector(".minutiae-tracker-column-body")!)).toHaveLength(5);
    expect(noTeamDone.classList.contains("is-scroll-capped")).toBe(false);

    expect(container.querySelector('button[data-archive-status="done"]')!.textContent).toBe(
      "View all 27",
    );

    seedLaneDone("ISS-N6", null, baseMs + 60_000);
    store.refresh();
    expect(doneCell("team:").classList.contains("is-scroll-capped")).toBe(true);
  });

  it("keeps a dragged card inside its own lane", async () => {
    const harness = createWorkspaceHarness();
    linkCoreInitiativeToWorkTeam(harness);
    const { container, store } = harness;
    const dataTransfer = {
      effectAllowed: "",
      dropEffect: "",
      setData() {},
      getData: () => "ISS-4",
    };
    const laneBody = (laneKey: string, status: string) =>
      container
        .querySelector(`.minutiae-tracker-lane[data-lane-key="${laneKey}"]`)!
        .querySelector(`.minutiae-tracker-column-body[data-status="${status}"]`)!;

    container
      .querySelector('.minutiae-tracker-card[data-issue-id="ISS-4"]')!
      .dispatch("dragstart", {
        dataTransfer,
      });
    const otherLane = laneBody("team:TEAM-1", "progressing");
    otherLane.dispatch("dragover", { clientY: 10, dataTransfer });
    expect(otherLane.classList.contains("is-drag-over")).toBe(false);
    otherLane.dispatch("drop", { clientY: 10, dataTransfer });
    await Promise.resolve();
    expect(store.getSnapshot().issues.find((issue) => issue.id === "ISS-4")!.status).toBe(
      "backlog",
    );

    container
      .querySelector('.minutiae-tracker-card[data-issue-id="ISS-4"]')!
      .dispatch("dragstart", {
        dataTransfer,
      });
    const ownLane = laneBody("team:", "progressing");
    ownLane.dispatch("dragover", { clientY: 10, dataTransfer });
    ownLane.dispatch("drop", { clientY: 10, dataTransfer });
    await Promise.resolve();
    expect(store.getSnapshot().issues.find((issue) => issue.id === "ISS-4")!.status).toBe(
      "progressing",
    );
  });

  it("switches the sub-group from Display and stores it on the active viewer", () => {
    const viewSource = createMemoryBoardViewSource();
    const harness = createWorkspaceHarness({}, viewSource);
    linkCoreInitiativeToWorkTeam(harness);
    const { container } = harness;
    const laneKeys = () =>
      container.querySelectorAll(".minutiae-tracker-lane").map((lane) => lane.dataset.laneKey);

    container.querySelector('[data-control="display"]')!.dispatch("click");
    container.querySelector('[data-sub-group="initiative"]')!.dispatch("click");
    expect(viewSource.getDefaultViews().issues.subGroup).toBe("initiative");
    expect(laneKeys()).toEqual(["initiative:INI-1", "initiative:"]);

    container.querySelector('[data-sub-group="project"]')!.dispatch("click");
    expect(laneKeys()).toEqual(["project:PRJ-1", "project:PRJ-2", "project:"]);
    expect(container.querySelector('[data-action="toggle-group-by-project"]')).toBeNull();

    container.querySelector('[data-sub-group="none"]')!.dispatch("click");
    expect(laneKeys()).toEqual([]);
    expect(container.querySelectorAll(".minutiae-tracker-column").length).toBe(4);
  });

  it("builds lanes only from issues the board renders", () => {
    const harness = createWorkspaceHarness();
    linkCoreInitiativeToWorkTeam(harness);
    harness.vault.seed(
      "minutiae/object/team/TEAM-2 Health.md",
      trackerFrontmatter({
        type: "team",
      }),
    );
    harness.vault.seed(
      "minutiae/object/initiative/INI-2 Fit.md",
      trackerFrontmatter({
        type: "initiative",
        status: "active",
        team: "TEAM-2",
      }),
    );
    harness.vault.seed(
      "minutiae/object/project/PRJ-3 Run.md",
      trackerFrontmatter({
        type: "project",
        initiative: "INI-2",
        status: "progressing",
        order: 1000,
      }),
    );
    harness.vault.seed(
      "minutiae/object/issue/ISS-5 Dropped.md",
      trackerFrontmatter({
        type: "issue",
        status: "canceled",
        priority: "none",
        labels: [],
        project: "PRJ-3",
        order: 1000,
      }),
    );
    harness.store.refresh();
    harness.workspace.setScope({ kind: "all" });

    expect(
      harness.container
        .querySelectorAll(".minutiae-tracker-lane")
        .map((lane) => lane.dataset.laneKey),
    ).toEqual(["team:TEAM-1", "team:"]);
  });

  it("shows no lane header when every issue falls into one lane", () => {
    const { container } = createWorkspaceHarness();
    expect(container.querySelectorAll(".minutiae-tracker-lane").length).toBe(0);
  });

  it("nests List status groups inside lanes", () => {
    const harness = createWorkspaceHarness();
    linkCoreInitiativeToWorkTeam(harness);
    harness.workspace.setViewMode("list");

    const lanes = harness.container.querySelectorAll(".minutiae-tracker-list-lane");
    expect(lanes.map((lane) => lane.dataset.laneKey)).toEqual(["team:TEAM-1", "team:"]);
    expect(
      harness.container
        .querySelectorAll(".minutiae-tracker-list-row")
        .map((row) => row.dataset.issueId),
    ).toEqual(["ISS-1", "ISS-3", "ISS-4", "ISS-2"]);
  });
});

describe("TrackerWorkspace default viewer", () => {
  const projectClause = (id: string) => ({ operator: "is" as const, values: [id] });

  it("keeps a stored project filter when filters change in a scope that hides it", () => {
    const viewSource = createMemoryBoardViewSource();
    const defaults = viewSource.getDefaultViews().issues;
    viewSource.saveView({
      ...defaults,
      issueFilters: { ...defaults.issueFilters!, project: projectClause("PRJ-2") },
    });
    const { container, workspace } = createWorkspaceHarness({}, viewSource);
    workspace.setScope({ kind: "project", projectId: "PRJ-1" });

    const searchInput = container.querySelector(".minutiae-tracker-search")!;
    searchInput.value = "Backlog";
    searchInput.dispatch("input");

    expect(viewSource.getDefaultViews().issues.issueFilters).toMatchObject({
      search: "Backlog",
      project: projectClause("PRJ-2"),
    });
  });

  it("ignores a stored initiative filter on an initiative board and keeps it for later", () => {
    const viewSource = createMemoryBoardViewSource();
    const defaults = viewSource.getDefaultViews().projects;
    viewSource.saveView({
      ...defaults,
      projectFilters: { ...defaults.projectFilters!, initiative: projectClause("unassigned") },
    });
    const { container, workspace } = createWorkspaceHarness({}, viewSource);
    workspace.setScope({ kind: "initiative", initiativeId: "INI-1" });
    expect(projectIdsIn(container)).toEqual(["PRJ-1"]);

    const searchInput = container.querySelector(".minutiae-tracker-search")!;
    searchInput.value = "nothing matches";
    searchInput.dispatch("input");
    expect(projectIdsIn(container)).toEqual([]);
    expect(viewSource.getDefaultViews().projects.projectFilters).toMatchObject({
      search: "nothing matches",
      initiative: projectClause("unassigned"),
    });
  });

  it("keeps layout and hidden statuses on the shared default view object", () => {
    const viewSource = createMemoryBoardViewSource();
    const first = createWorkspaceHarness({}, viewSource);
    first.workspace.setViewMode("list");
    first.container.querySelector('[data-control="display"]')!.dispatch("click");
    first.container.querySelector('[data-toggle-status="backlog"]')!.dispatch("click");
    first.workspace.destroy();

    expect(viewSource.getDefaultViews().issues).toMatchObject({
      id: "default-issues",
      viewMode: "list",
      hiddenStatuses: ["backlog"],
    });
    const second = createWorkspaceHarness({}, viewSource);
    expect(second.workspace.getViewMode()).toBe("list");
    second.workspace.setScope({ kind: "project", projectId: "PRJ-1" });
    expect(second.workspace.getViewMode()).toBe("list");
  });
});

function projectIdsIn(container: MockElement): (string | undefined)[] {
  return container
    .querySelectorAll(".minutiae-tracker-project-card")
    .map((card) => card.dataset.projectId);
}

describe("TrackerWorkspace initiative board", () => {
  const initiativeScope: TrackerScope = { kind: "initiative", initiativeId: "INI-1" };

  function seedIssue(
    harness: ReturnType<typeof createWorkspaceHarness>,
    id: string,
    status: string,
  ): void {
    harness.vault.seed(
      `minutiae/object/issue/${id} ${id} title.md`,
      trackerFrontmatter({
        type: "issue",
        status,
        project: "PRJ-1",
        order: 1,
      }),
    );
  }

  function nestedIssues(container: MockElement): (string | undefined)[][] {
    return container
      .querySelectorAll(".minutiae-tracker-project-issue")
      .map((card) => [
        card.dataset.issueId,
        card.querySelector(".minutiae-tracker-card-status-badge")?.textContent,
      ]);
  }

  it("shows project-status columns with open issues nested furthest-along first", () => {
    const harness = createWorkspaceHarness();
    seedIssue(harness, "ISS-10", "backlog");
    seedIssue(harness, "ISS-11", "paused");
    seedIssue(harness, "ISS-12", "progressing");
    seedIssue(harness, "ISS-13", "done");
    seedIssue(harness, "ISS-14", "canceled");
    harness.store.refresh();
    harness.workspace.setScope(initiativeScope);

    const columns = harness.container.querySelectorAll(".minutiae-tracker-column");
    expect(columns.map((column) => column.dataset.status)).toEqual([...PROJECT_STATUSES]);
    expect(projectIdsIn(harness.container)).toEqual(["PRJ-1"]);
    const expected = [
      ["ISS-12", "Progressing"],
      ["ISS-11", "Paused"],
      ["ISS-1", "Todo"],
      ["ISS-3", "Todo"],
      ["ISS-10", "Backlog"],
    ];
    expect(nestedIssues(harness.container)).toEqual(expected);

    harness.workspace.setViewMode("list");
    expect(nestedIssues(harness.container)).toEqual(expected);

    harness.workspace.setScope({ kind: "projects" });
    expect(nestedIssues(harness.container)).toEqual([]);
  });

  it("reaches nested issues by keyboard and opens the clicked one", () => {
    const edited: string[] = [];
    const { container, workspace } = createWorkspaceHarness({
      onEditIssue: (issue) => edited.push(issue.id),
    });
    workspace.setScope(initiativeScope);

    workspace.handleKeydown({ key: "j", code: "KeyJ" });
    expect(workspace.getSelectedItem()).toEqual({ kind: "project", id: "PRJ-1" });
    workspace.handleKeydown({ key: "j", code: "KeyJ" });
    expect(workspace.getSelectedItem()).toEqual({ kind: "issue", id: "ISS-1" });
    const first = container.querySelector(
      '.minutiae-tracker-project-issue[data-issue-id="ISS-1"]',
    )!;
    expect(first.classList.contains("is-keyboard-selected")).toBe(true);

    container
      .querySelector('.minutiae-tracker-project-issue[data-issue-id="ISS-3"]')!
      .dispatch("click");
    expect(edited).toEqual(["ISS-3"]);
    expect(workspace.getScope()).toEqual(initiativeScope);
  });

  it("creates projects inside the initiative and issues inside the project", () => {
    const projects: unknown[] = [];
    const issues: unknown[] = [];
    const { container, workspace } = createWorkspaceHarness({
      onCreateProject: (defaults) => projects.push(defaults),
      onCreateIssue: (defaults) => issues.push(defaults),
    });
    workspace.setScope(initiativeScope);

    const clickButton = (title: string) =>
      container
        .querySelectorAll("button")
        .find((button) => button.title === title)!
        .dispatch("click");
    clickButton("Add project to Planned");
    clickButton("New project (Shift+P)");
    container.querySelector('[data-action="create-project-issue"]')!.dispatch("click");
    expect(projects).toEqual([
      { initiativeId: "INI-1", status: "planned" },
      { initiativeId: "INI-1" },
    ]);
    expect(issues).toEqual([{ projectId: "PRJ-1" }]);
  });
});

describe("TrackerWorkspace middle-click status advance", () => {
  const MIDDLE = { button: 1 };
  const issueCard = (id: string) => `.minutiae-tracker-card[data-issue-id="${id}"]`;
  const projectCard = (id: string) => `.minutiae-tracker-project-card[data-project-id="${id}"]`;

  function createAdvanceHarness() {
    const harness = createWorkspaceHarness();
    const middleClick = async (selector: string, event: Record<string, unknown> = MIDDLE) => {
      harness.container.querySelector(selector)!.dispatch("auxclick", event);
      await Bun.sleep(0);
    };
    const statusOf = (id: string) => {
      const { issues, projects, initiatives } = harness.store.getSnapshot();
      return [...issues, ...projects, ...initiatives].find((item) => item.id === id)!.status;
    };
    return { ...harness, middleClick, statusOf };
  }

  it("walks an issue card from Backlog to Done and stops there", async () => {
    const { middleClick, statusOf } = createAdvanceHarness();
    const steps: IssueStatus[] = ["todo", "progressing", "done", "done"];
    for (const expected of steps) {
      await middleClick(issueCard("ISS-4"));
      expect(statusOf("ISS-4")).toBe(expected);
    }
  });

  it("resumes a paused issue from its list row", async () => {
    const { workspace, store, middleClick, statusOf } = createAdvanceHarness();
    await store.updateIssue("ISS-1", { status: "paused" });
    workspace.setViewMode("list");
    await middleClick('.minutiae-tracker-list-row[data-issue-id="ISS-1"]');
    expect(statusOf("ISS-1")).toBe("progressing");
  });

  it("completes progressing and ongoing projects and stops there", async () => {
    const { workspace, middleClick, statusOf } = createAdvanceHarness();
    workspace.setScope({ kind: "projects" });
    await middleClick(projectCard("PRJ-1"));
    await middleClick(projectCard("PRJ-2"));
    expect(statusOf("PRJ-1")).toBe("completed");
    expect(statusOf("PRJ-2")).toBe("completed");
    await middleClick(projectCard("PRJ-2"));
    expect(statusOf("PRJ-2")).toBe("completed");
  });

  it("starts a planned project from its list row", async () => {
    const { workspace, store, middleClick, statusOf } = createAdvanceHarness();
    await store.updateProject("PRJ-1", { status: "planned" });
    workspace.setScope({ kind: "projects" });
    workspace.setViewMode("list");
    await middleClick('.minutiae-tracker-list-row[data-project-id="PRJ-1"]');
    expect(statusOf("PRJ-1")).toBe("progressing");
  });

  it("completes an active initiative", async () => {
    const { workspace, middleClick, statusOf } = createAdvanceHarness();
    workspace.setScope({ kind: "initiatives" });
    await middleClick('.minutiae-tracker-overview-card[data-initiative-id="INI-1"]');
    expect(statusOf("INI-1")).toBe("completed");
  });

  it("keeps a click on a nested issue away from the project card around it", async () => {
    const { workspace, middleClick, statusOf } = createAdvanceHarness();
    workspace.setScope({ kind: "initiative", initiativeId: "INI-1" });
    let propagationStopped = false;
    await middleClick('.minutiae-tracker-project-issue[data-issue-id="ISS-1"]', {
      ...MIDDLE,
      stopPropagation: () => {
        propagationStopped = true;
      },
    });
    expect(statusOf("ISS-1")).toBe("progressing");
    expect(propagationStopped).toBe(true);
  });

  it("ignores the right button", async () => {
    const { middleClick, statusOf } = createAdvanceHarness();
    await middleClick(issueCard("ISS-4"), { button: 2 });
    expect(statusOf("ISS-4")).toBe("backlog");
  });
});

describe("TrackerWorkspace project card", () => {
  it("shows the parent initiative before the project ID in the top row, without a glyph", () => {
    const { container, workspace } = createWorkspaceHarness();
    workspace.setScope({ kind: "projects" });

    const card = container.querySelector('.minutiae-tracker-card[data-project-id="PRJ-1"]')!;
    const topLeft = card.querySelector(".minutiae-tracker-card-top-left")!;
    expect(topLeft.parentNode!.className).toBe("minutiae-tracker-card-top");
    expect(
      topLeft.children.map((child) => [child.className, child.textContent || child.title]),
    ).toEqual([
      ["minutiae-tracker-entity-ref", "Core"],
      ["minutiae-tracker-id", "PRJ-1"],
    ]);
    const initiativeRef = topLeft.children[0]!;
    expect(initiativeRef.children.map((child) => child.className)).toEqual([
      "minutiae-tracker-entity-ref-title",
    ]);
    expect(card.querySelector(".minutiae-tracker-card-footer")).toBeNull();
    expect(card.querySelectorAll(".minutiae-tracker-entity-ref")).toHaveLength(1);

    initiativeRef.dispatch("click");
    expect(workspace.getScope()).toEqual({ kind: "initiative", initiativeId: "INI-1" });
    const scopedCard = container.querySelector('.minutiae-tracker-card[data-project-id="PRJ-1"]')!;
    expect(scopedCard.querySelector(".minutiae-tracker-entity-ref")).toBeNull();
  });
});

describe("TrackerWorkspace summary", () => {
  it("renders the scope's Markdown summary once per change and disposes it", async () => {
    const rendered: string[][] = [];
    let disposed = 0;
    const { container, workspace, store } = createWorkspaceHarness(
      {},
      undefined,
      (_target, markdown, sourcePath) => {
        rendered.push([markdown, sourcePath]);
        return () => {
          disposed += 1;
        };
      },
    );
    const summary = container.querySelector(".minutiae-tracker-summary")!;
    expect(summary.classList.contains("is-hidden")).toBe(true);

    await store.updateProject("PRJ-1", { description: "# Goal\n\n- **one**\n- two" });
    workspace.setScope({ kind: "project", projectId: "PRJ-1" });
    await store.updateIssue("ISS-1", { title: "Renamed" });
    expect(rendered).toEqual([
      ["# Goal\n\n- **one**\n- two", "minutiae/object/project/PRJ-1 Board.md"],
    ]);
    expect(summary.classList.contains("is-hidden")).toBe(false);

    workspace.setScope({ kind: "all" });
    expect(disposed).toBe(1);
    expect(summary.classList.contains("is-hidden")).toBe(true);
    expect(summary.children.length).toBe(0);
  });
});

describe("TrackerWorkspace initiatives overview", () => {
  it("groups initiative cards into team sections and creates initiatives inside a team", () => {
    const created: (string | null | undefined)[] = [];
    const harness = createWorkspaceHarness({
      onCreateInitiative: (defaults) => created.push(defaults?.teamId),
    });
    linkCoreInitiativeToWorkTeam(harness);
    harness.vault.seed(
      "minutiae/object/team/TEAM-2 Health.md",
      trackerFrontmatter({
        type: "team",
      }),
    );
    harness.store.refresh();
    harness.workspace.setScope({ kind: "initiatives" });

    const sections = harness.container.querySelectorAll(".minutiae-tracker-team-section");
    expect(sections.map((section) => section.dataset.teamId)).toEqual(["TEAM-1", "TEAM-2"]);
    expect(sections[0].querySelectorAll(".minutiae-tracker-overview-card").length).toBe(1);
    expect(sections[1].querySelector(".minutiae-tracker-team-empty")).not.toBeNull();

    sections[1].querySelector('[data-action="create-initiative-in-team"]')!.dispatch("click");
    expect(created).toEqual(["TEAM-2"]);
  });
});

describe("TrackerWorkspace project team lanes", () => {
  const WORK_LANE = "project-team:TEAM-1";
  const NO_TEAM_LANE = "project-team:";

  function createLanedProjectsBoard() {
    const harness = createWorkspaceHarness();
    linkCoreInitiativeToWorkTeam(harness);
    harness.workspace.setScope({ kind: "projects" });
    const lane = (key: string) =>
      harness.container.querySelector(`.minutiae-tracker-lane[data-lane-key="${key}"]`)!;
    const cell = (key: string, status: string) =>
      lane(key).querySelector(`.minutiae-tracker-column-body[data-status="${status}"]`)!;
    const findProject = (id: string) =>
      harness.store.getSnapshot().projects.find((project) => project.id === id)!;
    const dragProject = async (id: string, target: MockElement) => {
      const dataTransfer = {
        effectAllowed: "",
        dropEffect: "",
        setData() {},
        getData: () => id,
      };
      harness.container
        .querySelector(`.minutiae-tracker-card[data-project-id="${id}"]`)!
        .dispatch("dragstart", { dataTransfer });
      target.dispatch("dragover", { clientY: 10, dataTransfer });
      target.dispatch("drop", { clientY: 10, dataTransfer });
      await Promise.resolve();
    };
    return { ...harness, lane, cell, findProject, dragProject };
  }

  function projectIdsIn(el: MockElement, selector: string): (string | undefined)[] {
    return el.querySelectorAll(selector).map((item) => item.dataset.projectId);
  }

  function selectNextIds(
    { container, workspace }: ReturnType<typeof createLanedProjectsBoard>,
    count: number,
  ): (string | undefined)[] {
    return Array.from({ length: count }, () => {
      workspace.handleKeydown({ key: "j", code: "KeyJ" });
      return container.querySelector(".is-keyboard-selected")?.dataset.projectId;
    });
  }

  it("splits the Kanban into team lanes under one shared column header row", () => {
    const { container, cell } = createLanedProjectsBoard();
    const lanes = container.querySelectorAll(".minutiae-tracker-lane");
    expect(lanes.map((lane) => lane.dataset.laneKey)).toEqual([WORK_LANE, NO_TEAM_LANE]);
    expect(
      container.querySelectorAll(".minutiae-tracker-lane-title").map((el) => el.textContent),
    ).toEqual(["Work", "No team"]);
    expect(container.querySelectorAll(".minutiae-tracker-column-header").length).toBe(
      PROJECT_STATUSES.length,
    );
    expect(projectIdsIn(cell(WORK_LANE, "progressing"), ".minutiae-tracker-card")).toEqual([
      "PRJ-1",
    ]);
    expect(projectIdsIn(cell(NO_TEAM_LANE, "ongoing"), ".minutiae-tracker-card")).toEqual([
      "PRJ-2",
    ]);
  });

  it("changes status inside a lane and rejects a drop on another lane", async () => {
    const { cell, dragProject, findProject } = createLanedProjectsBoard();
    await dragProject("PRJ-1", cell(NO_TEAM_LANE, "planned"));
    expect(findProject("PRJ-1").status).toBe("progressing");

    await dragProject("PRJ-1", cell(WORK_LANE, "planned"));
    expect(findProject("PRJ-1").status).toBe("planned");
  });

  it("keeps the order across lanes when a lone card is dropped back into its cell", async () => {
    const { cell, dragProject, findProject, store } = createLanedProjectsBoard();
    await store.updateProject("PRJ-1", { status: "ongoing" });
    const orderBefore = findProject("PRJ-2").order;
    await dragProject("PRJ-2", cell(NO_TEAM_LANE, "ongoing"));
    expect(findProject("PRJ-2").order).toBe(orderBefore);
  });

  it("collapses a lane and drops its cards from keyboard navigation", () => {
    const board = createLanedProjectsBoard();
    board.lane(WORK_LANE).querySelector('[data-action="toggle-lane"]')!.dispatch("click");
    expect(projectIdsIn(board.container, ".minutiae-tracker-card")).toEqual(["PRJ-2"]);
    expect(selectNextIds(board, 1)).toEqual(["PRJ-2"]);
  });

  it("nests List status groups inside lanes and selects rows in that order", async () => {
    const board = createLanedProjectsBoard();
    await board.store.updateProject("PRJ-1", { status: "completed" });
    board.workspace.setViewMode("list");
    expect(
      [WORK_LANE, NO_TEAM_LANE].map((key) =>
        projectIdsIn(board.lane(key), ".minutiae-tracker-list-row"),
      ),
    ).toEqual([["PRJ-1"], ["PRJ-2"]]);
    expect(selectNextIds(board, 2)).toEqual(["PRJ-1", "PRJ-2"]);
  });

  it("shows no lanes when every project shares one team", () => {
    const { container, workspace } = createWorkspaceHarness();
    workspace.setScope({ kind: "projects" });
    expect(container.querySelector(".minutiae-tracker-lane")).toBeNull();
    workspace.setViewMode("list");
    expect(container.querySelector(".minutiae-tracker-lane")).toBeNull();
  });
});

describe("TrackerWorkspace and TrackerSidebar entity colors", () => {
  const colorOf = (el: MockElement | null): string | undefined =>
    el?.style.props.get("--mt-entity-color");

  it("applies initiative color, inherits it onto uncolored projects, supports project overrides, and keeps issue cards neutral", async () => {
    const harness = createWorkspaceHarness();
    const { container, store, workspace } = harness;
    const sidebarContainer = container.ownerDocument.createElement("div");
    const sidebar = new TrackerSidebar({
      container: sidebarContainer as unknown as HTMLElement,
      store,
      getScope: () => workspace.getScope(),
      getViews: () => [],
      doc: container.ownerDocument as unknown as Document,
      actions: {
        onSelectScope: (scope) => workspace.setScope(scope),
        onCreateView() {},
        onCreateInitiative() {},
        onCreateProject() {},
        onCreateIssue() {},
      },
    });
    sidebar.mount();

    await store.updateInitiative("INI-1", { color: "teal" });

    // 1. Initiatives overview card
    workspace.setScope({ kind: "initiatives" });
    const iniCard = container.querySelector(
      '.minutiae-tracker-overview-card[data-initiative-id="INI-1"]',
    )!;
    expect(iniCard.classList.contains("has-entity-color")).toBe(true);
    expect(colorOf(iniCard)).toBe("#0d9488");

    // 2. Initiative detail header
    workspace.setScope({ kind: "initiative", initiativeId: "INI-1" });
    expect(colorOf(container.querySelector(".minutiae-tracker-title-row"))).toBe("#0d9488");

    // 3. Projects Kanban card, initiative ref, and List row inherit INI-1 color; PRJ-2 stays neutral
    workspace.setScope({ kind: "projects" });
    const prj1Card = container.querySelector(
      '.minutiae-tracker-project-card[data-project-id="PRJ-1"]',
    )!;
    const prj2Card = container.querySelector(
      '.minutiae-tracker-project-card[data-project-id="PRJ-2"]',
    )!;
    expect(colorOf(prj1Card)).toBe("#0d9488");
    expect(colorOf(prj1Card.querySelector(".minutiae-tracker-entity-ref"))).toBe("#0d9488");
    expect(prj2Card.classList.contains("has-entity-color")).toBe(false);

    workspace.setViewMode("list");
    expect(
      colorOf(container.querySelector('.minutiae-tracker-list-row[data-project-id="PRJ-1"]')),
    ).toBe("#0d9488");
    expect(
      container
        .querySelector('.minutiae-tracker-list-row[data-project-id="PRJ-2"]')!
        .classList.contains("has-entity-color"),
    ).toBe(false);

    // 4. Project detail header + parent initiative breadcrumb
    workspace.setScope({ kind: "project", projectId: "PRJ-1" });
    expect(colorOf(container.querySelector(".minutiae-tracker-title-row"))).toBe("#0d9488");
    const initCrumb = container
      .querySelectorAll(".minutiae-tracker-crumb-btn")
      .find((btn) => btn.textContent === "Core")!;
    expect(colorOf(initCrumb)).toBe("#0d9488");

    // 5. All Issues: project group header, issue card ref, lane headers, and neutral issue card borders
    workspace.setScope({ kind: "all" });
    workspace.setViewMode("kanban");
    expect(
      colorOf(
        container.querySelector('.minutiae-tracker-project-group[data-project-group="PRJ-1"]'),
      ),
    ).toBe("#0d9488");
    const issueCard = container.querySelector('.minutiae-tracker-card[data-issue-id="ISS-1"]')!;
    expect(issueCard.classList.contains("has-entity-color")).toBe(false);

    container.querySelector('[data-control="display"]')!.dispatch("click");
    container.querySelector('button[data-action="toggle-group-by-project"]')!.dispatch("click");
    expect(
      colorOf(
        container
          .querySelector('.minutiae-tracker-card[data-issue-id="ISS-1"]')!
          .querySelector(".minutiae-tracker-entity-ref"),
      ),
    ).toBe("#0d9488");

    container.querySelector('[data-sub-group="initiative"]')!.dispatch("click");
    const iniLaneHeader = container
      .querySelectorAll(".minutiae-tracker-lane")
      .find((lane) => lane.dataset.laneKey === "initiative:INI-1")!
      .querySelector(".minutiae-tracker-lane-header")!;
    expect(colorOf(iniLaneHeader)).toBe("#0d9488");

    container.querySelector('[data-sub-group="project"]')!.dispatch("click");
    const prjLaneHeader = container
      .querySelectorAll(".minutiae-tracker-lane")
      .find((lane) => lane.dataset.laneKey === "project:PRJ-1")!
      .querySelector(".minutiae-tracker-lane-header")!;
    expect(colorOf(prjLaneHeader)).toBe("#0d9488");

    // 6. Sidebar initiative is colored; its project row does not repeat the inherited color
    expect(
      colorOf(
        sidebarContainer.querySelector('.minutiae-tracker-nav-item[data-initiative-id="INI-1"]'),
      ),
    ).toBe("#0d9488");
    const sidebarProject = () =>
      sidebarContainer.querySelector('.minutiae-tracker-nav-item[data-project-id="PRJ-1"]')!;
    expect(sidebarProject().classList.contains("has-entity-color")).toBe(false);

    // 7. Updating INI-1 still leaves the sidebar project neutral; an explicit PRJ-1 color shows
    await store.updateInitiative("INI-1", { color: "indigo" });
    expect(sidebarProject().classList.contains("has-entity-color")).toBe(false);

    await store.updateProject("PRJ-1", { color: "crimson" });
    expect(colorOf(sidebarProject())).toBe("#dc2626");
    expect(
      colorOf(
        sidebarContainer.querySelector('.minutiae-tracker-nav-item[data-initiative-id="INI-1"]'),
      ),
    ).toBe("#4f46e5");

    const prjLaneAfterOverride = container
      .querySelectorAll(".minutiae-tracker-lane")
      .find((lane) => lane.dataset.laneKey === "project:PRJ-1")!
      .querySelector(".minutiae-tracker-lane-header")!;
    expect(colorOf(prjLaneAfterOverride)).toBe("#dc2626");
  });
});

describe("TabBar with TrackerWorkspace", () => {
  function createTabbedHarness({ renderIcons = false } = {}) {
    const { store } = createWorkspaceHarness();
    const tabMenus: { title: string; icon: string; onClick(): void }[][] = [];
    const openedNotes: string[] = [];
    store.openEntityNote = async (filePath) => {
      openedNotes.push(filePath);
    };
    const editedIssues: string[] = [];
    const doc = new MockDocument();
    const tabBarContainer = doc.createElement("div");
    tabBarContainer.isConnectedRoot = true;
    const workspaceContainer = doc.createElement("div");
    workspaceContainer.isConnectedRoot = true;
    const sidebarContainer = doc.createElement("div");
    sidebarContainer.isConnectedRoot = true;
    const tabs = new TabsController(trackerScopes, createTabsState(trackerScopes));

    const tabBar = new TabBar({
      container: tabBarContainer as unknown as HTMLElement,
      tabs,
      describeScope: (scope) => ({
        title: resolveScopeTitle(scope, store.getSnapshot(), []),
        icon: scopeIcon(scope),
      }),
      subscribeTitles: (listener) => store.subscribe(listener),
      doc: doc as unknown as Document,
      renderIcon: renderIcons
        ? (el, icon) => {
            el.dataset.icon = icon;
          }
        : undefined,
      showContextMenu: (_event, items) => tabMenus.push([...items]),
    });
    const workspace = new TrackerWorkspace({
      container: workspaceContainer as unknown as HTMLElement,
      store,
      getLabelColors: () => ({}),
      getScope: () => tabs.getScope(),
      onScopeChange: (scope) => tabs.navigate(scope),
      subscribeScope: (listener) => tabs.subscribe(listener),
      onOpenScopeInNewTab: (scope) => tabs.open(scope),
      onCycleTab: (offset) => tabs.cycle(offset),
      onActivateTabNumber: (number) => tabs.activateNumber(number),
      onCloseActiveTab: () => tabs.closeActive(false),
      onTabHistory: (direction) => tabs.step(direction),
      isMacOS: true,
      doc: doc as unknown as Document,
      actions: {
        onCreateInitiative() {},
        onEditInitiative() {},
        onCreateProject() {},
        onEditProject() {},
        onCreateIssue() {},
        onEditIssue: (issue) => editedIssues.push(issue.id),
      },
    });
    const sidebar = new TrackerSidebar({
      container: sidebarContainer as unknown as HTMLElement,
      store,
      getScope: () => tabs.getScope(),
      getViews: () => [],
      subscribeScope: (listener) => tabs.subscribe(listener),
      doc: doc as unknown as Document,
      actions: {
        onSelectScope: (scope) => tabs.navigate(scope),
        onOpenScopeInNewTab: (scope) => tabs.open(scope),
        onCreateView() {},
        onCreateInitiative() {},
        onCreateProject() {},
        onCreateIssue() {},
      },
    });
    tabBar.mount();
    workspace.mount();
    sidebar.mount();

    const tabTitles = () =>
      tabBarContainer.querySelectorAll(".minutiae-tab-title").map((title) => title.textContent);
    const activeTabTitle = () =>
      tabBarContainer
        .querySelector(".minutiae-tab.is-active")!
        .querySelector(".minutiae-tab-title")!.textContent;
    const tabEl = (title: string) =>
      tabBarContainer
        .querySelectorAll(".minutiae-tab")
        .find((tab) => tab.querySelector(".minutiae-tab-title")!.textContent === title)!;
    const boardTitle = () =>
      workspaceContainer.querySelector(".minutiae-tracker-title")!.textContent;
    const historyButton = (label: "Back" | "Forward") =>
      tabBarContainer.querySelector(`.minutiae-tab-history[aria-label="${label}"]`)!;
    const activeSidebarItem = () =>
      sidebarContainer
        .querySelector(".minutiae-tracker-nav-item.is-active")!
        .querySelector(".minutiae-tracker-nav-item-label")!.textContent;

    return {
      doc,
      tabs,
      tabMenus,
      openedNotes,
      editedIssues,
      workspaceContainer,
      sidebarContainer,
      tabTitles,
      activeTabTitle,
      tabEl,
      boardTitle,
      historyButton,
      activeSidebarItem,
    };
  }

  it("opens Cmd-clicked drilldowns in new tabs and switches the rendered scope from the tab bar", () => {
    const h = createTabbedHarness();
    expect(h.tabTitles()).toEqual(["All Issues"]);
    expect(h.boardTitle()).toBe("All Issues");

    const groupTitle = h.workspaceContainer
      .querySelectorAll(".minutiae-tracker-project-group-title")
      .find((title) => title.textContent === "Board")!;
    groupTitle.dispatch("click", { metaKey: true });
    expect(h.tabTitles()).toEqual(["All Issues", "Board"]);
    expect(h.activeTabTitle()).toBe("Board");
    expect(h.boardTitle()).toBe("Board");
    expect(h.activeSidebarItem()).toBe("Board");

    h.sidebarContainer.querySelector('[data-project-id="PRJ-2"]')!.dispatch("click", {
      ctrlKey: true,
    });
    expect(h.tabTitles()).toEqual(["All Issues", "Board", "Other"]);
    expect(h.boardTitle()).toBe("Other");

    h.tabEl("All Issues").querySelector(".minutiae-tab-label")!.dispatch("click");
    expect(h.activeTabTitle()).toBe("All Issues");
    expect(h.boardTitle()).toBe("All Issues");
    expect(h.activeSidebarItem()).toBe("Issue");

    h.sidebarContainer.querySelector('[data-scope="projects"]')!.dispatch("click");
    expect(h.tabTitles()).toEqual(["Projects", "Board", "Other"]);
    expect(h.boardTitle()).toBe("Projects");

    expect(h.doc.dispatch("keydown", { key: "]", code: "BracketRight" }).defaultPrevented).toBe(
      true,
    );
    expect(h.boardTitle()).toBe("Board");
  });

  it("opens a Cmd-clicked project kanban card in a new tab instead of its note", () => {
    const h = createTabbedHarness();
    h.tabs.navigate({ kind: "projects" });
    const projectCard = (id: string) =>
      h.workspaceContainer.querySelector(`.minutiae-tracker-card[data-project-id="${id}"]`)!;

    projectCard("PRJ-1").dispatch("click", { metaKey: true });
    expect(h.tabTitles()).toEqual(["Projects", "Board"]);
    expect(h.activeTabTitle()).toBe("Board");
    expect(h.boardTitle()).toBe("Board");

    h.tabEl("Projects").querySelector(".minutiae-tab-label")!.dispatch("click");
    projectCard("PRJ-2").dispatch("click");
    expect(h.tabTitles()).toEqual(["Other", "Board"]);
    expect(h.boardTitle()).toBe("Other");
    expect(h.openedNotes).toEqual([]);
  });

  it("edits Cmd-clicked issue cards instead of opening their notes", () => {
    const h = createTabbedHarness();
    h.workspaceContainer
      .querySelector('.minutiae-tracker-card[data-issue-id="ISS-1"]')!
      .dispatch("click", { metaKey: true });

    h.tabs.navigate({ kind: "initiative", initiativeId: "INI-1" });
    h.workspaceContainer
      .querySelector('.minutiae-tracker-project-issue[data-issue-id="ISS-3"]')!
      .dispatch("click", { ctrlKey: true });

    expect(h.editedIssues).toEqual(["ISS-1", "ISS-3"]);
    expect(h.tabTitles()).toEqual(["Core"]);
    expect(h.openedNotes).toEqual([]);
  });

  it("removes a closed tab and shows its neighbor, and middle-click closes a tab", () => {
    const h = createTabbedHarness();
    h.tabs.open({ kind: "project", projectId: "PRJ-1" });
    h.tabs.open({ kind: "initiatives" });
    h.tabs.activate(h.tabs.getState().tabs[1].id);
    expect(h.tabTitles()).toEqual(["All Issues", "Board", "Initiatives"]);
    expect(h.boardTitle()).toBe("Board");

    h.tabEl("Board").querySelector(".minutiae-tab-close")!.dispatch("click");
    expect(h.tabTitles()).toEqual(["All Issues", "Initiatives"]);
    expect(h.activeTabTitle()).toBe("Initiatives");
    expect(h.boardTitle()).toBe("Initiatives");

    h.tabEl("All Issues").dispatch("auxclick", { button: 0 });
    expect(h.tabTitles()).toEqual(["All Issues", "Initiatives"]);
    h.tabEl("Initiatives").dispatch("auxclick", { button: 1 });
    expect(h.tabTitles()).toEqual(["All Issues"]);
    expect(h.boardTitle()).toBe("All Issues");

    h.tabEl("All Issues").querySelector(".minutiae-tab-close")!.dispatch("click");
    expect(h.tabTitles()).toEqual(["All Issues"]);
  });

  it("closes the active tab on Mod+W, even from the search field, and leaves an unpinned last tab to Obsidian", () => {
    const h = createTabbedHarness();
    h.tabs.open({ kind: "project", projectId: "PRJ-1" });
    h.tabs.open({ kind: "initiatives" });
    const cmdW = { key: "w", code: "KeyW", metaKey: true };

    expect(h.doc.dispatch("keydown", { ...cmdW, ctrlKey: true }).defaultPrevented).toBe(false);
    expect(
      h.doc.dispatch("keydown", { key: "w", code: "KeyW", ctrlKey: true }).defaultPrevented,
    ).toBe(false);
    expect(h.tabTitles()).toEqual(["All Issues", "Board", "Initiatives"]);

    expect(h.doc.dispatch("keydown", cmdW).defaultPrevented).toBe(true);
    expect(h.tabTitles()).toEqual(["All Issues", "Board"]);
    expect(h.boardTitle()).toBe("Board");

    const searchInput = h.workspaceContainer.querySelector(".minutiae-tracker-search")!;
    expect(h.doc.dispatch("keydown", { ...cmdW, target: searchInput }).defaultPrevented).toBe(true);
    expect(h.tabTitles()).toEqual(["All Issues"]);

    const lastTab = h.tabs.getState();
    expect(h.doc.dispatch("keydown", cmdW).defaultPrevented).toBe(false);
    expect(h.doc.dispatch("keydown", { ...cmdW, target: searchInput }).defaultPrevented).toBe(
      false,
    );
    expect(h.tabs.getState()).toBe(lastTab);

    h.tabs.setPinned(lastTab.activeTabId, true);
    expect(h.doc.dispatch("keydown", cmdW).defaultPrevented).toBe(true);
    expect(h.tabTitles()).toEqual(["All Issues"]);
  });

  it("walks the active tab's history with Mod+[ and Mod+] while plain brackets cycle tabs", () => {
    const h = createTabbedHarness();
    h.sidebarContainer.querySelector('[data-scope="projects"]')!.dispatch("click");
    h.sidebarContainer.querySelector('[data-project-id="PRJ-2"]')!.dispatch("click");
    expect(h.boardTitle()).toBe("Other");

    const cmd = (key: "[" | "]") => ({
      key,
      code: key === "[" ? "BracketLeft" : "BracketRight",
      metaKey: true,
    });
    expect(h.doc.dispatch("keydown", cmd("[")).defaultPrevented).toBe(true);
    expect(h.boardTitle()).toBe("Projects");
    h.doc.dispatch("keydown", cmd("["));
    expect(h.boardTitle()).toBe("All Issues");
    expect(h.doc.dispatch("keydown", cmd("[")).defaultPrevented).toBe(true);
    expect(h.boardTitle()).toBe("All Issues");

    h.doc.dispatch("keydown", cmd("]"));
    expect(h.boardTitle()).toBe("Projects");
    expect(h.tabTitles()).toEqual(["Projects"]);

    h.tabs.open({ kind: "initiatives" });
    h.doc.dispatch("keydown", { key: "[", code: "BracketLeft" });
    expect(h.activeTabTitle()).toBe("Projects");
    expect(h.boardTitle()).toBe("Projects");
    h.doc.dispatch("keydown", cmd("]"));
    expect(h.tabTitles()).toEqual(["Other", "Initiatives"]);
    expect(h.boardTitle()).toBe("Other");
  });

  it("switches tabs with Mod+Shift+brackets from the search field and consumes it with one tab", () => {
    const h = createTabbedHarness();
    const cmdShift = (key: "{" | "}") => ({
      key,
      code: key === "{" ? "BracketLeft" : "BracketRight",
      metaKey: true,
      shiftKey: true,
    });
    const single = h.tabs.getState();
    expect(h.doc.dispatch("keydown", cmdShift("}")).defaultPrevented).toBe(true);
    expect(h.tabs.getState()).toBe(single);

    h.tabs.open({ kind: "project", projectId: "PRJ-1" });
    h.tabs.open({ kind: "initiatives" });
    expect(h.activeTabTitle()).toBe("Initiatives");

    expect(h.doc.dispatch("keydown", cmdShift("}")).defaultPrevented).toBe(true);
    expect(h.boardTitle()).toBe("All Issues");
    const searchInput = h.workspaceContainer.querySelector(".minutiae-tracker-search")!;
    expect(
      h.doc.dispatch("keydown", { ...cmdShift("{"), target: searchInput }).defaultPrevented,
    ).toBe(true);
    expect(h.activeTabTitle()).toBe("Initiatives");
    h.doc.dispatch("keydown", cmdShift("{"));
    expect(h.activeTabTitle()).toBe("Board");
    expect(h.tabTitles()).toEqual(["All Issues", "Board", "Initiatives"]);
  });

  it("jumps to a tab by number with Mod+digits and never passes a missing number to Obsidian", () => {
    const h = createTabbedHarness();
    h.tabs.open({ kind: "project", projectId: "PRJ-1" });
    h.tabs.open({ kind: "initiatives" });
    const cmdDigit = (digit: number) => ({
      key: String(digit),
      code: `Digit${digit}`,
      metaKey: true,
    });
    const searchInput = h.workspaceContainer.querySelector(".minutiae-tracker-search")!;

    expect(
      h.doc.dispatch("keydown", { ...cmdDigit(2), target: searchInput }).defaultPrevented,
    ).toBe(true);
    expect(h.boardTitle()).toBe("Board");
    expect(h.doc.dispatch("keydown", cmdDigit(4)).defaultPrevented).toBe(true);
    expect(h.boardTitle()).toBe("Board");
    h.doc.dispatch("keydown", cmdDigit(9));
    expect(h.boardTitle()).toBe("Initiatives");
    h.doc.dispatch("keydown", cmdDigit(1));
    expect(h.boardTitle()).toBe("All Issues");
    expect(h.tabTitles()).toEqual(["All Issues", "Board", "Initiatives"]);
  });

  it("reorders tabs by dragging, marks the slot, and ignores drags of anything else", () => {
    const h = createTabbedHarness();
    h.tabs.open({ kind: "project", projectId: "PRJ-1" });
    h.tabs.open({ kind: "initiatives" });
    const list = h.tabEl("Board").parentNode!;
    const types: string[] = [];
    const dataTransfer = { types, setData: (type: string) => types.push(type) };

    h.tabEl("Initiatives").dispatch("dragstart", { dataTransfer });
    expect(types).not.toContain("text/plain");
    list.dispatch("dragover", { clientX: 5, dataTransfer });
    expect(h.tabEl("All Issues").classList.contains("is-drop-before")).toBe(true);
    list.dispatch("drop", { clientX: 5, dataTransfer });
    expect(h.tabTitles()).toEqual(["Initiatives", "All Issues", "Board"]);
    expect(h.activeTabTitle()).toBe("Initiatives");

    h.tabEl("Initiatives").dispatch("dragstart", { dataTransfer });
    list.dispatch("dragover", { clientX: 500, dataTransfer });
    expect(h.tabEl("Board").classList.contains("is-drop-after")).toBe(true);
    list.dispatch("drop", { clientX: 500, dataTransfer: { types: ["Files"] } });
    expect(h.tabTitles()).toEqual(["Initiatives", "All Issues", "Board"]);
    h.tabEl("Initiatives").dispatch("dragend");
    expect(h.tabEl("Board").classList.contains("is-drop-after")).toBe(false);
  });

  it("pins and unpins tabs from the tab menu and shows a pin icon instead of the close button", () => {
    const h = createTabbedHarness({ renderIcons: true });
    h.tabs.open({ kind: "project", projectId: "PRJ-1" });
    h.tabs.open({ kind: "initiatives" });
    const menuOf = (title: string) => {
      h.tabEl(title).dispatch("contextmenu");
      return h.tabMenus.at(-1)!;
    };
    const menuTitles = (title: string) => menuOf(title).map((item) => item.title);

    expect(menuTitles("Board")).toEqual(["Pin", "Close", "Close others"]);
    menuOf("Initiatives")
      .find((item) => item.title === "Pin")!
      .onClick();
    expect(h.tabTitles()).toEqual(["Initiatives", "All Issues", "Board"]);
    const pinnedTab = h.tabEl("Initiatives");
    expect(pinnedTab.classList.contains("is-pinned")).toBe(true);
    expect(pinnedTab.querySelector(".minutiae-tab-close")).toBeNull();
    expect(pinnedTab.querySelector(".minutiae-tab-pin")!.dataset.icon).toBe("pin");
    expect(menuOf("Initiatives").map(({ title, icon }) => [title, icon])).toEqual([
      ["Unpin", "pin-off"],
      ["Close others", "x"],
    ]);

    pinnedTab.dispatch("auxclick", { button: 1 });
    expect(
      h.doc.dispatch("keydown", { key: "w", code: "KeyW", metaKey: true }).defaultPrevented,
    ).toBe(true);
    menuOf("Board")
      .find((item) => item.title === "Close others")!
      .onClick();
    expect(h.tabTitles()).toEqual(["Initiatives", "Board"]);
    expect(h.activeTabTitle()).toBe("Board");

    h.tabEl("Initiatives").querySelector(".minutiae-tab-pin")!.dispatch("click");
    expect(h.tabEl("Initiatives").classList.contains("is-pinned")).toBe(false);
    expect(h.tabEl("Initiatives").querySelector(".minutiae-tab-close")).not.toBeNull();
  });

  it("opens another tab when the sidebar navigates from a pinned tab", () => {
    const h = createTabbedHarness();
    h.sidebarContainer.querySelector('[data-scope="projects"]')!.dispatch("click");
    h.tabs.setPinned(h.tabs.getState().activeTabId, true);
    expect(h.historyButton("Back").disabled).toBe(true);

    h.sidebarContainer.querySelector('[data-scope="initiatives"]')!.dispatch("click");
    expect(h.tabTitles()).toEqual(["Projects", "Initiatives"]);
    expect(h.boardTitle()).toBe("Initiatives");

    h.tabEl("Projects").querySelector(".minutiae-tab-label")!.dispatch("click");
    h.doc.dispatch("keydown", { key: "[", code: "BracketLeft", metaKey: true });
    expect(h.boardTitle()).toBe("Projects");
    h.doc.dispatch("keydown", { key: "Escape", code: "Escape" });
    expect(h.tabTitles()).toEqual(["Projects", "Initiatives"]);
    expect(h.boardTitle()).toBe("Projects");
  });

  it("disables the history buttons on an empty stack and steps the active tab on click", () => {
    const h = createTabbedHarness();
    expect(h.historyButton("Back").disabled).toBe(true);
    expect(h.historyButton("Forward").disabled).toBe(true);

    h.sidebarContainer.querySelector('[data-scope="projects"]')!.dispatch("click");
    expect(h.historyButton("Back").disabled).toBe(false);
    expect(h.historyButton("Forward").disabled).toBe(true);

    h.historyButton("Back").dispatch("click");
    expect(h.boardTitle()).toBe("All Issues");
    expect(h.historyButton("Back").disabled).toBe(true);
    expect(h.historyButton("Forward").disabled).toBe(false);

    h.tabs.open({ kind: "initiatives" });
    expect(h.historyButton("Back").disabled).toBe(true);
    expect(h.historyButton("Forward").disabled).toBe(true);

    h.tabEl("All Issues").querySelector(".minutiae-tab-label")!.dispatch("click");
    h.historyButton("Forward").dispatch("click");
    expect(h.boardTitle()).toBe("Projects");
    expect(h.historyButton("Forward").disabled).toBe(true);
  });
});

describe("TrackerSidebar initiative reordering", () => {
  it("drags an initiative with its projects to a new position", () => {
    const doc = new MockDocument();
    const container = doc.createElement("div");
    container.isConnectedRoot = true;
    const vault = new SimpleVaultAdapter();
    vault.seed(
      "minutiae/object/initiative/INI-1 Core.md",
      trackerFrontmatter({
        type: "initiative",
        status: "active",
      }),
    );
    vault.seed(
      "minutiae/object/initiative/INI-2 Growth.md",
      trackerFrontmatter({
        type: "initiative",
        status: "active",
      }),
    );
    const store = new TrackerStore(vault);
    store.refresh();
    const moves: [string, number][] = [];
    const sidebar = new TrackerSidebar({
      container: container as unknown as HTMLElement,
      store,
      getScope: () => ({ kind: "all" }),
      getViews: () => [],
      doc: doc as unknown as Document,
      actions: {
        onSelectScope() {},
        onCreateView() {},
        onCreateInitiative() {},
        onCreateProject() {},
        onCreateIssue() {},
        onMoveInitiative: (id, index) => moves.push([id, index]),
      },
    });
    sidebar.mount();

    const list = container
      .querySelector('.minutiae-tracker-nav-section[data-section="projects"]')!
      .querySelector(".minutiae-tracker-nav-section-items")!;
    const growthRow = container.querySelector(
      '.minutiae-tracker-nav-item[data-initiative-id="INI-2"]',
    )!;
    expect(growthRow.draggable).toBe(true);

    list.dispatch("dragover", { clientY: 5 });
    list.dispatch("drop", { clientY: 5 });
    expect(moves).toEqual([]);

    growthRow.dispatch("dragstart", {});
    list.dispatch("dragover", { clientY: 5 });
    expect(list.children[0].classList.contains("is-drop-before")).toBe(true);
    list.dispatch("drop", { clientY: 5 });
    expect(moves).toEqual([["INI-2", 0]]);
    expect(list.children[0].classList.contains("is-drop-before")).toBe(false);
    sidebar.destroy();
  });
});

describe("TrackerWorkspace mobile Kanban renewal", () => {
  it("switches active mobile status tab, creates issues in active status, and marks status strip ignore-swipe", () => {
    const created: { status?: string; projectId?: string | null }[] = [];
    const { container, workspace } = createWorkspaceHarness({
      onCreateIssue: (defaults) => created.push(defaults),
    });

    const board = container.querySelector(".minutiae-tracker-kanban")!;
    const tabList = container.querySelector(".minutiae-tracker-mobile-status-tabs")!;
    expect(tabList.dataset.ignoreSwipe).toBe("true");
    const tabs = container.querySelectorAll(".minutiae-tracker-mobile-status-tab");
    expect(tabs.map((tab) => tab.dataset.mobileStatus)).toEqual([
      "backlog",
      "todo",
      "progressing",
      "done",
    ]);

    expect(board.dataset.mobileActiveStatus).toBe("backlog");
    expect(
      container
        .querySelector('.minutiae-tracker-column[data-status="backlog"]')!
        .classList.contains("is-mobile-active"),
    ).toBe(true);

    const todoTab = container.querySelector(
      '.minutiae-tracker-mobile-status-tab[data-mobile-status="todo"]',
    )!;
    todoTab.dispatch("click");
    expect(board.dataset.mobileActiveStatus).toBe("todo");
    expect(
      container
        .querySelector('.minutiae-tracker-column[data-status="todo"]')!
        .classList.contains("is-mobile-active"),
    ).toBe(true);
    expect(
      container
        .querySelector('.minutiae-tracker-column[data-status="backlog"]')!
        .classList.contains("is-mobile-active"),
    ).toBe(false);

    const addBtn = container.querySelector(".minutiae-tracker-mobile-status-add")!;
    addBtn.dispatch("click");
    expect(created).toEqual([{ status: "todo", projectId: null }]);

    workspace.destroy();
  });

  it("opens quick status menu from Kanban card status button without triggering card edit", () => {
    const edited: string[] = [];
    const quickStatus: string[] = [];
    const { container, workspace } = createWorkspaceHarness({
      onEditIssue: (issue) => edited.push(issue.id),
      onQuickStatusMenu: (entity) => quickStatus.push(entity.id),
    });

    const card = container.querySelector('.minutiae-tracker-card[data-issue-id="ISS-4"]')!;
    const statusBtn = card.querySelector(".minutiae-tracker-card-status-btn")!;
    expect(statusBtn).toBeDefined();

    let stopped = false;
    statusBtn.dispatch("click", {
      stopPropagation() {
        stopped = true;
      },
    });
    expect(stopped).toBe(true);
    expect(quickStatus).toEqual(["ISS-4"]);
    expect(edited).toEqual([]);

    workspace.destroy();
  });
});
