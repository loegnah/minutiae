import { describe, expect, it } from "bun:test";

import { ISSUE_STATUSES, PROJECT_STATUSES } from "../src/model";
import {
  TrackerStore,
  type TrackerVaultAdapter,
  type VaultFileEntry,
  normalizeVaultPath,
} from "../src/store";
import { TrackerWorkspace } from "../src/workspace";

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
  draggable = false;
  isConnectedRoot = false;
  private _scrollTop = 0;
  private _scrollLeft = 0;
  mockRect = { top: 0, height: 60 };
  private readonly listeners = new Map<string, Listener[]>();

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

  getBoundingClientRect(): { top: number; height: number } {
    if (this.parentNode) {
      const idx = this.parentNode.children.indexOf(this);
      return { top: idx * 80, height: 60 };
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
      const attrMatch = /^([^[]*)\[([^=\]]+)="([^"]+)"\]$/.exec(part);
      let base = part;
      if (attrMatch) {
        base = attrMatch[1];
        const [, , attrName, attrVal] = attrMatch;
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
  createElement(tag: string): MockElement {
    return new MockElement(tag, this);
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

  async deleteFile(path: string): Promise<void> {
    this.files.delete(normalizeVaultPath(path));
  }

  async openFile(): Promise<void> {}
}

function createWorkspaceHarness() {
  const doc = new MockDocument();
  const container = doc.createElement("div");
  container.isConnectedRoot = true;
  const vault = new SimpleVaultAdapter();

  vault.seed("Tracker/Initiatives/INI-1 Core.md", {
    type: "initiative",
    id: "INI-1",
    title: "Core",
    status: "active",
  });
  vault.seed("Tracker/Projects/PRJ-1 Board.md", {
    type: "project",
    id: "PRJ-1",
    title: "Board",
    initiative: "INI-1",
    status: "progressing",
    order: 1000,
  });
  vault.seed("Tracker/Projects/PRJ-2 Other.md", {
    type: "project",
    id: "PRJ-2",
    title: "Other",
    status: "ongoing",
    order: 1000,
  });
  vault.seed("Tracker/Issues/ISS-1 First.md", {
    type: "issue",
    id: "ISS-1",
    title: "First task",
    status: "todo",
    priority: "high",
    labels: ["kanban"],
    project: "PRJ-1",
    order: 1000,
  });
  vault.seed("Tracker/Issues/ISS-2 Other project.md", {
    type: "issue",
    id: "ISS-2",
    title: "Other task",
    status: "todo",
    priority: "low",
    labels: ["docs"],
    project: "PRJ-2",
    order: 2000,
  });
  vault.seed("Tracker/Issues/ISS-3 Third.md", {
    type: "issue",
    id: "ISS-3",
    title: "Third task",
    status: "todo",
    priority: "urgent",
    labels: ["kanban", "ux"],
    project: "PRJ-1",
    order: 3000,
  });
  vault.seed("Tracker/Issues/ISS-4 Backlog item.md", {
    type: "issue",
    id: "ISS-4",
    title: "Backlog item",
    status: "backlog",
    priority: "none",
    labels: [],
    order: 1000,
  });

  const store = new TrackerStore(vault, { rootFolder: "Tracker", issuePrefix: "ISS" });
  store.refresh();

  const errors: unknown[] = [];
  const contextMenus: { kind: string; id: string }[] = [];
  const workspace = new TrackerWorkspace({
    container: container as unknown as HTMLElement,
    store,
    defaultViewMode: "kanban",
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
    },
  });
  workspace.mount();

  return { container, store, workspace, vault, errors, contextMenus };
}

describe("TrackerWorkspace DOM rendering and interactions", () => {
  it("renders all 6 status columns in Kanban view and moves cards via HTML5 drag-and-drop", async () => {
    const { container, store } = createWorkspaceHarness();

    const columns = container.querySelectorAll(".minutiae-tracker-column");
    expect(columns.map((col) => col.dataset.status)).toEqual([...ISSUE_STATUSES]);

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

    const statusFilter = container.querySelector('select[aria-label="Filter by status"]')!;
    statusFilter.value = "paused";
    statusFilter.dispatch("change");
    expect(
      container.querySelectorAll(".minutiae-tracker-list-row").map((el) => el.dataset.issueId),
    ).toEqual(["ISS-1"]);
    statusFilter.value = "";
    statusFilter.dispatch("change");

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
      container
        .querySelectorAll(".minutiae-tracker-card")
        .map((card) => card.dataset.issueId)
        .sort(),
    ).toEqual(["ISS-1", "ISS-3"]);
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

  it("prunes stale label and deleted project filters when the snapshot changes", async () => {
    const { container, store } = createWorkspaceHarness();

    const labelSelect = container.querySelector('select[aria-label="Filter by label"]')!;
    labelSelect.value = "docs";
    labelSelect.dispatch("change");
    expect(
      container.querySelectorAll(".minutiae-tracker-card").map((c) => c.dataset.issueId),
    ).toEqual(["ISS-2"]);

    await store.updateIssue("ISS-2", { labels: [] });
    expect(container.querySelectorAll(".minutiae-tracker-card").length).toBe(4);

    const projectSelect = container.querySelector('select[aria-label="Filter by project"]')!;
    projectSelect.value = "PRJ-2";
    projectSelect.dispatch("change");
    expect(
      container.querySelectorAll(".minutiae-tracker-card").map((c) => c.dataset.issueId),
    ).toEqual(["ISS-2"]);

    await store.deleteEntity("project", "PRJ-2");
    expect(container.querySelectorAll(".minutiae-tracker-card").length).toBe(4);
  });

  it("routes async move errors to onError instead of leaking unhandled rejections", async () => {
    const { container, vault, errors } = createWorkspaceHarness();

    await vault.deleteFile("Tracker/Issues/ISS-4 Backlog item.md");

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
});
