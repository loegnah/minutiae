import { describe, expect, it, mock } from "bun:test";

import type { Initiative, Issue, IssueStatus, Project, ProjectStatus } from "../src/model";
import type {
  CreateIssueInput,
  TrackerStore,
  UpdateIssuePatch,
  UpdateProjectPatch,
} from "../src/store";

interface ElementOptions {
  cls?: string;
  text?: string;
  value?: string;
  type?: string;
  placeholder?: string;
  attr?: Record<string, string>;
}

type Listener = (event: Record<string, unknown>) => void;

class FakeElement {
  readonly children: FakeElement[] = [];
  readonly styleProps = new Map<string, string>();
  readonly style = {
    setProperty: (name: string, value: string) => this.styleProps.set(name, value),
    removeProperty: (name: string) => this.styleProps.delete(name),
  };
  readonly listeners = new Map<string, Listener[]>();
  readonly dataset: Record<string, string> = {};
  readonly classes: string[] = [];
  text = "";
  selected = false;
  disabled = false;
  rows = 0;
  private ownValue = "";

  constructor(readonly tag: string) {}

  get value(): string {
    if (this.tag !== "select") return this.ownValue;
    const options = this.children.filter((child) => child.tag === "option");
    return (options.find((option) => option.selected) ?? options[0])?.ownValue ?? "";
  }

  set value(next: string) {
    if (this.tag !== "select") {
      this.ownValue = next;
      return;
    }
    for (const child of this.children) child.selected = child.ownValue === next;
  }

  createEl(tag: string, options: ElementOptions = {}): FakeElement {
    const el = new FakeElement(tag);
    el.text = options.text ?? "";
    el.value = options.value ?? "";
    if (options.cls) el.classes.push(...options.cls.split(" "));
    this.children.push(el);
    return el;
  }

  createDiv(options: ElementOptions = {}): FakeElement {
    return this.createEl("div", options);
  }

  createSpan(options: ElementOptions = {}): FakeElement {
    return this.createEl("span", options);
  }

  empty(): void {
    this.children.length = 0;
  }

  addClass(cls: string): void {
    this.classes.push(cls);
  }

  removeClass(cls: string): void {
    this.toggleClass(cls, false);
  }

  toggleClass(cls: string, on: boolean): void {
    const index = this.classes.indexOf(cls);
    if (on && index === -1) this.classes.push(cls);
    if (!on && index !== -1) this.classes.splice(index, 1);
  }

  focus(): void {}

  setAttribute(): void {}

  setText(text: string): void {
    this.text = text;
  }

  addEventListener(type: string, listener: Listener): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  dispatch(type: string): void {
    for (const listener of this.listeners.get(type) ?? []) listener({});
  }

  get shownText(): string {
    return this.text + this.children.map((child) => child.shownText).join("");
  }

  findAll(predicate: (el: FakeElement) => boolean): FakeElement[] {
    const found: FakeElement[] = [];
    for (const child of this.children) {
      if (predicate(child)) found.push(child);
      found.push(...child.findAll(predicate));
    }
    return found;
  }
}

interface ProjectOptionLike {
  id: string | null;
}

interface ProjectSuggestLike {
  getSuggestions(query: string): ProjectOptionLike[];
  renderSuggestion(option: ProjectOptionLike, el: FakeElement): void;
  selectSuggestion(option: ProjectOptionLike): void;
}

let createdSuggests: ProjectSuggestLike[] = [];

type KeyHandler = (event: {
  key: string;
  target: { tagName: string };
  stopPropagation(): void;
}) => boolean | undefined;

class FakeScope {
  readonly handlers: KeyHandler[] = [];
  constructor(readonly parent?: FakeScope) {}
  register(_modifiers: unknown, _key: unknown, handler: KeyHandler): void {
    this.handlers.push(handler);
  }
}

class FakeMenu {
  isOpen = true;
  setUseNativeMenu(): this {
    return this;
  }
  hide(): this {
    this.isOpen = false;
    return this;
  }
}

void mock.module("obsidian", () => ({
  AbstractInputSuggest: class {
    constructor(
      readonly app: unknown,
      readonly textInputEl: FakeElement,
    ) {
      createdSuggests.push(this as unknown as ProjectSuggestLike);
    }
    setValue(value: string): void {
      this.textInputEl.value = value;
    }
    getValue(): string {
      return this.textInputEl.value;
    }
    close(): void {}
  },
  Modal: class {
    readonly containerEl = new FakeElement("div");
    readonly contentEl = new FakeElement("div");
    scope = new FakeScope();
    constructor(readonly app: unknown) {}
    close(): void {}
  },
  Menu: FakeMenu,
  Notice: class {},
  Scope: FakeScope,
  setIcon: () => {},
}));

const { IssueModal, ProjectModal } = await import("../src/modal");
const { TrackerMenu } = await import("../src/choiceDom");

interface NoteFileLike {
  path: string;
  basename: string;
  parent: { path: string };
}

interface NoteSuggestLike {
  getSuggestions(query: string): NoteFileLike[];
  renderSuggestion(file: NoteFileLike, el: FakeElement): void;
  selectSuggestion(file: NoteFileLike): void;
}

async function submitNewIssue(defaultStatus?: IssueStatus): Promise<{
  selectedStatus: string;
  created: CreateIssueInput[];
}> {
  const created: CreateIssueInput[] = [];
  const store = {
    getSnapshot: () => ({ teams: [], initiatives: [], projects: [], issues: [] }),
    createIssue: async (input: CreateIssueInput) => {
      created.push(input);
    },
  } as unknown as TrackerStore;
  const modal = new IssueModal({} as never, store, defaultStatus ? { defaultStatus } : {});
  modal.onOpen();

  const root = modal.contentEl as unknown as FakeElement;
  const [titleInput] = root.findAll((el) => el.tag === "input");
  const [statusSelect] = root.findAll((el) => el.tag === "select");
  const [createButton] = root.findAll((el) => el.tag === "button" && el.text === "Create");
  titleInput.value = "Write docs";
  createButton.dispatch("click");
  await Promise.resolve();
  return { selectedStatus: statusSelect.value, created };
}

describe("IssueModal new issue status", () => {
  it("defaults to backlog when no status is given", async () => {
    const { selectedStatus, created } = await submitNewIssue();

    expect(selectedStatus).toBe("backlog");
    expect(created).toHaveLength(1);
    expect(created[0].status).toBe("backlog");
  });

  it("keeps an explicit default status", async () => {
    const { selectedStatus, created } = await submitNewIssue("todo");

    expect(selectedStatus).toBe("todo");
    expect(created[0].status).toBe("todo");
  });
});

function makeProject(
  id: string,
  title: string,
  status: ProjectStatus,
  initiativeRef: string | null,
) {
  return {
    type: "project",
    id,
    title,
    status,
    initiativeRef,
    description: "",
    color: null,
    order: null,
    filePath: `${id}.md`,
    basename: id,
    mtime: 0,
    related: [],
  } satisfies Project;
}

const growthInitiative = {
  type: "initiative",
  id: "INI-1",
  title: "Growth",
  status: "active",
  teamRef: null,
  description: "",
  color: "#112233",
  order: null,
  filePath: "INI-1.md",
  basename: "INI-1",
  mtime: 0,
  related: [],
} satisfies Initiative;

const pickerSnapshot = {
  teams: [],
  initiatives: [growthInitiative],
  projects: [
    makeProject("PRJ-3", "Alphabet soup", "completed", null),
    makeProject("PRJ-2", "Beta launch", "planned", null),
    makeProject("PRJ-1", "Alpha site", "progressing", "INI-1"),
  ],
  issues: [],
};

function openProjectPicker(
  store: Partial<TrackerStore>,
  options: ConstructorParameters<typeof IssueModal>[2] = {},
  recent: string[] = [],
) {
  createdSuggests = [];
  const modal = new IssueModal(
    { workspace: { getActiveFile: () => null, getLastOpenFiles: () => recent } } as never,
    { getSnapshot: () => pickerSnapshot, ...store } as unknown as TrackerStore,
    options,
  );
  modal.onOpen();
  const root = modal.contentEl as unknown as FakeElement;
  const [titleInput] = root.findAll((el) => el.tag === "input");
  const [picker] = createdSuggests;
  return { modal, root, titleInput, picker };
}

function renderCandidate(picker: ProjectSuggestLike, option: ProjectOptionLike) {
  const el = new FakeElement("div");
  picker.renderSuggestion(option, el);
  const parts = el.findAll(() => true);
  return {
    root: el,
    texts: parts.map((part) => part.text).filter(Boolean),
    classes: parts.flatMap((part) => part.classes),
  };
}

describe("IssueModal project picker", () => {
  it("lists no project first, then active projects before planned and finished ones", () => {
    const { picker } = openProjectPicker({});

    expect(picker.getSuggestions("").map((option) => option.id)).toEqual([
      null,
      "PRJ-1",
      "PRJ-2",
      "PRJ-3",
    ]);
  });

  it("filters candidates by title, initiative or id, ignoring case", () => {
    const { picker } = openProjectPicker({});

    expect(picker.getSuggestions("ALPHA").map((option) => option.id)).toEqual(["PRJ-1", "PRJ-3"]);
    expect(picker.getSuggestions("prj-2").map((option) => option.id)).toEqual(["PRJ-2"]);
    expect(picker.getSuggestions("growth").map((option) => option.id)).toEqual(["PRJ-1"]);
    expect(picker.getSuggestions("no proj").map((option) => option.id)).toEqual([null]);
    expect(picker.getSuggestions("zzz")).toEqual([]);
  });

  it("shows initiative and title on one row in the project color, with the status as a glyph", () => {
    const { picker } = openProjectPicker({});
    const [, alpha, beta] = picker.getSuggestions("");

    const alphaView = renderCandidate(picker, alpha);
    expect(alphaView.texts).toEqual(["Growth · Alpha site"]);
    expect(alphaView.classes).toContain("is-tone-accent");
    expect(alphaView.root.classes).toContain("has-entity-color");
    expect(alphaView.root.styleProps.get("--mt-entity-color")).toBe("#112233");

    const betaView = renderCandidate(picker, beta);
    expect(betaView.texts).toEqual(["Beta launch"]);
    expect(betaView.classes).toContain("is-tone-muted");
    expect(betaView.root.classes).not.toContain("has-entity-color");
  });

  it("paints the input with the picked project's color", () => {
    const { root, picker } = openProjectPicker({}, { defaultProjectId: "PRJ-1" });
    const projectInput = root.findAll((el) => el.tag === "input")[1];

    expect(projectInput.value).toBe("Growth · Alpha site");
    expect(projectInput.classes).toContain("has-entity-color");
    expect(projectInput.styleProps.get("--mt-entity-color")).toBe("#112233");

    const [beta] = picker.getSuggestions("beta");
    picker.selectSuggestion(beta);
    expect(projectInput.value).toBe("Beta launch");
    expect(projectInput.classes).not.toContain("has-entity-color");
  });

  it("lists everything with the current project first while the input still shows it", () => {
    const { root, picker } = openProjectPicker({}, { defaultProjectId: "PRJ-2" });
    const projectInput = root.findAll((el) => el.tag === "input")[1];

    expect(projectInput.value).toBe("Beta launch");
    expect(picker.getSuggestions(projectInput.value).map((option) => option.id)).toEqual([
      "PRJ-2",
      null,
      "PRJ-1",
      "PRJ-3",
    ]);
  });

  it("creates the issue with the picked project", async () => {
    const created: CreateIssueInput[] = [];
    const { root, titleInput, picker } = openProjectPicker({
      createIssue: async (input: CreateIssueInput) => {
        created.push(input);
        return {} as Issue;
      },
    });
    titleInput.value = "Ship picker";
    const [beta] = picker.getSuggestions("beta");
    picker.selectSuggestion(beta);

    const [createButton] = root.findAll((el) => el.tag === "button" && el.text === "Create");
    createButton.dispatch("click");
    await Promise.resolve();

    expect(created.map((input) => input.projectId)).toEqual(["PRJ-2"]);
  });

  it("creates an unassigned issue when no project is picked over a default", async () => {
    const created: CreateIssueInput[] = [];
    const { root, titleInput, picker } = openProjectPicker(
      {
        createIssue: async (input: CreateIssueInput) => {
          created.push(input);
          return {} as Issue;
        },
      },
      { defaultProjectId: "PRJ-1" },
    );
    titleInput.value = "Loose task";
    const [noProject] = picker.getSuggestions("");
    picker.selectSuggestion(noProject);

    const [createButton] = root.findAll((el) => el.tag === "button" && el.text === "Create");
    createButton.dispatch("click");
    await Promise.resolve();

    expect(created.map((input) => input.projectId)).toEqual([null]);
  });

  it("saves the picked project on an existing issue and keeps an unlinked project selectable", async () => {
    const existing = {
      type: "issue",
      id: "ISS-9",
      title: "Old task",
      status: "todo",
      priority: "none",
      labels: [],
      projectRef: "PRJ-404",
      order: null,
      createdAt: null,
      startedAt: null,
      completedAt: null,
      filePath: "ISS-9.md",
      basename: "ISS-9",
      mtime: 0,
      related: [],
    } satisfies Issue;
    const patches: UpdateIssuePatch[] = [];
    const { modal, picker } = openProjectPicker(
      {
        readEntityBody: async () => "",
        updateIssue: async (_id: string, patch: UpdateIssuePatch) => {
          patches.push(patch);
          return { ...existing, projectRef: patch.projectId ?? null };
        },
      },
      { existing },
    );

    const options = picker.getSuggestions("");
    expect(options.map((option) => option.id)).toEqual([
      null,
      "PRJ-404",
      "PRJ-1",
      "PRJ-2",
      "PRJ-3",
    ]);
    expect(renderCandidate(picker, options[1]).classes).toContain("is-kind-none");

    picker.selectSuggestion(options[2]);
    modal.onClose();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(patches.map((patch) => patch.projectId)).toEqual(["PRJ-1"]);
  });
});

describe("IssueModal picker limits", () => {
  const projects = Array.from({ length: 30 }, (_, at) =>
    makeProject(`PRJ-${at + 1}`, `Project ${at + 1}`, "planned", null),
  );
  const labels = Array.from({ length: 30 }, (_, at) => `label-${at + 1}`);
  const store = {
    getSnapshot: () => ({ ...pickerSnapshot, projects, issues: [{ labels } as unknown as Issue] }),
  };

  it("shows 20 projects, recent first under No project, and searches all of them", () => {
    const { picker } = openProjectPicker(store, {}, [projects[29].filePath]);
    const shown = picker.getSuggestions("").map((option) => option.id);
    expect(shown).toHaveLength(20);
    expect(shown.slice(0, 2)).toEqual([null, "PRJ-30"]);
    expect(picker.getSuggestions("project 29").map((option) => option.id)).toEqual(["PRJ-29"]);
  });

  it("keeps the current project and No project within the 20", () => {
    const { picker, root } = openProjectPicker(store, { defaultProjectId: "PRJ-25" });
    const input = root.findAll((el) => el.tag === "input")[1];
    const shown = picker.getSuggestions(input.value).map((option) => option.id);
    expect(shown).toHaveLength(20);
    expect(shown.slice(0, 2)).toEqual(["PRJ-25", null]);
  });

  it("shows 20 labels without losing the new or the exact one", () => {
    openProjectPicker(store);
    const suggest = createdSuggests[1] as unknown as {
      getSuggestions(query: string): { label: string; isNew: boolean }[];
    };
    expect(suggest.getSuggestions("")).toHaveLength(20);
    expect(suggest.getSuggestions("label")).toHaveLength(20);
    expect(suggest.getSuggestions("label")[0]).toEqual({ label: "label", isNew: true });
    expect(suggest.getSuggestions("label-30")).toEqual([{ label: "label-30", isNew: false }]);
  });
});

describe("ProjectModal initiative field", () => {
  function openProjectModal(options: ConstructorParameters<typeof ProjectModal>[2] = {}) {
    const modal = new ProjectModal(
      {} as never,
      { getSnapshot: () => pickerSnapshot } as unknown as TrackerStore,
      options,
    );
    modal.onOpen();
    const root = modal.contentEl as unknown as FakeElement;
    const initiativeSelect = root
      .findAll((el) => el.tag === "select")
      .find((select) => select.children.some((option) => option.shownText === "No initiative"))!;
    return { initiativeSelect };
  }

  it("lists initiatives by name in their own color", () => {
    const { initiativeSelect } = openProjectModal();
    const growth = initiativeSelect.children.find((option) => option.value === "INI-1")!;

    expect(
      initiativeSelect.children
        .filter((child) => child.tag === "option")
        .map((option) => option.shownText),
    ).toEqual(["No initiative", "Growth"]);
    expect(growth.classes).toContain("has-entity-color");
    expect(growth.styleProps.get("--mt-entity-color")).toBe("#112233");
  });

  it("paints the field with the selected initiative's color", () => {
    const { initiativeSelect } = openProjectModal({ defaultInitiativeId: "INI-1" });
    expect(initiativeSelect.classes).toContain("has-entity-color");

    initiativeSelect.value = "";
    initiativeSelect.dispatch("change");
    expect(initiativeSelect.classes).not.toContain("has-entity-color");
  });
});

describe("IssueModal choice fields", () => {
  it("puts the status and priority glyph inside every option", () => {
    const { root } = openProjectPicker({});
    const [statusSelect, prioritySelect] = root.findAll((el) => el.tag === "select");
    const glyphsOf = (select: FakeElement) =>
      select.children
        .filter((child) => child.tag === "option")
        .map((option) => option.children[0].classes.at(-1));

    expect(glyphsOf(statusSelect)).toEqual([
      "is-tone-muted",
      "is-tone-default",
      "is-tone-warning",
      "is-tone-accent",
      "is-tone-success",
      "is-tone-danger",
    ]);
    expect(glyphsOf(prioritySelect)).toEqual([
      "is-none",
      "is-urgent",
      "is-high",
      "is-medium",
      "is-low",
    ]);
  });

  it("offers the typed label first, then known labels, and adds the picked one", () => {
    const labeled = {
      type: "issue",
      id: "ISS-1",
      title: "Labeled",
      status: "todo",
      priority: "none",
      labels: ["bug", "backend"],
      projectRef: null,
      order: null,
      createdAt: null,
      startedAt: null,
      completedAt: null,
      filePath: "ISS-1.md",
      basename: "ISS-1",
      mtime: 0,
      related: [],
    } satisfies Issue;
    const { root } = openProjectPicker({
      getSnapshot: () => ({ ...pickerSnapshot, issues: [labeled] }),
    });
    const labelSuggest = createdSuggests[1] as unknown as {
      getSuggestions(query: string): { label: string }[];
      selectSuggestion(option: { label: string }): void;
    };
    const suggested = (query: string) =>
      labelSuggest.getSuggestions(query).map((option) => option.label);

    expect(suggested("b").at(0)).toBe("b");
    expect(suggested("b").slice(1).sort()).toEqual(["backend", "bug"]);
    expect(suggested("BUG")).toEqual(["bug"]);

    labelSuggest.selectSuggestion({ label: "bug" });
    expect(root.findAll((el) => el.text === "bug")).toHaveLength(1);
  });

  it("leaves keys pressed in an open select picker to the browser", () => {
    const { modal } = openProjectPicker({});
    const [guard] = (modal.scope as unknown as FakeScope).handlers;

    let stopped = 0;
    const press = (key: string, tagName: string) =>
      guard({ key, target: { tagName }, stopPropagation: () => (stopped += 1) });

    expect(press("ArrowDown", "OPTION")).toBe(true);
    expect(press("Escape", "INPUT")).toBeUndefined();
    expect(stopped).toBe(0);
    expect(press("Escape", "OPTION")).toBe(true);
    expect(stopped).toBe(1);
  });
});

describe("TrackerMenu", () => {
  it("closes on Escape without passing the key on to Obsidian", () => {
    const menu = new TrackerMenu();
    const escape = Object.assign(new Event("keydown", { cancelable: true }), { key: "Escape" });
    menu.hide(escape);

    expect(escape.defaultPrevented).toBe(true);
    expect((menu as unknown as FakeMenu).isOpen).toBe(false);
  });
});

describe("Related links field", () => {
  const noteFiles: NoteFileLike[] = [
    { path: "Notes/Payment revamp.md", basename: "Payment revamp", parent: { path: "Notes" } },
    { path: "PRJ-5.md", basename: "PRJ-5", parent: { path: "/" } },
    { path: "Specs/API.md", basename: "API", parent: { path: "Specs" } },
  ];

  function createFakeApp(types: Record<string, string> = {}) {
    const opened: unknown[][] = [];
    const linktextCalls: unknown[][] = [];
    const app = {
      vault: { getMarkdownFiles: () => noteFiles },
      metadataCache: {
        getFileCache: (file: NoteFileLike) => ({ frontmatter: { mnt_object: types[file.path] } }),
        fileToLinktext: (file: NoteFileLike, sourcePath: string, omitMdExtension: boolean) => {
          linktextCalls.push([file.path, sourcePath, omitMdExtension]);
          return file.basename;
        },
      },
      workspace: {
        getActiveFile: (): { path: string } | null => null,
        getLastOpenFiles: (): string[] => [],
        openLinkText: async (...args: unknown[]) => {
          opened.push(args);
        },
      },
    };
    return { app, opened, linktextCalls };
  }

  const linkButtons = (root: FakeElement) =>
    root.findAll((el) => el.classes.includes("minutiae-tracker-related-link-open"));
  const removeLink = (root: FakeElement, text: string) => {
    const chip = root
      .findAll((el) => el.classes.includes("minutiae-tracker-related-link"))
      .find((el) => el.children[0].text === text)!;
    chip.children[1].dispatch("click");
  };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  it("shows the links, suggests other notes, and saves only the added and removed links", async () => {
    createdSuggests = [];
    const { app, opened, linktextCalls } = createFakeApp();
    const existing = {
      ...makeProject("PRJ-5", "Core", "planned", null),
      related: ["[[Keep]]", "[[Drop|Old link]]"],
    };
    const patches: UpdateProjectPatch[] = [];
    const modal = new ProjectModal(
      app as never,
      {
        getSnapshot: () => pickerSnapshot,
        updateProject: async (_id: string, patch: UpdateProjectPatch) => {
          patches.push(patch);
          return existing;
        },
      } as unknown as TrackerStore,
      { existing },
    );
    modal.onOpen();
    const root = modal.contentEl as unknown as FakeElement;
    expect(linkButtons(root).map((button) => button.text)).toEqual(["Keep", "Old link"]);

    const noteSuggest = createdSuggests[0] as unknown as NoteSuggestLike;
    expect(noteSuggest.getSuggestions("").map((file) => file.path)).toEqual([
      "Specs/API.md",
      "Notes/Payment revamp.md",
    ]);
    expect(noteSuggest.getSuggestions("PAY").map((file) => file.path)).toEqual([
      "Notes/Payment revamp.md",
    ]);
    noteSuggest.selectSuggestion(noteFiles[0]);
    noteSuggest.selectSuggestion(noteFiles[0]);
    removeLink(root, "Old link");

    expect(linktextCalls[0]).toEqual(["Notes/Payment revamp.md", "PRJ-5.md", true]);
    expect(linkButtons(root).map((button) => button.text)).toEqual(["Keep", "Payment revamp"]);

    linkButtons(root)[1].dispatch("click");
    await settle();
    expect(opened).toEqual([["Payment revamp", "PRJ-5.md", "tab"]]);

    root.findAll((el) => el.tag === "button" && el.text === "Save")[0].dispatch("click");
    await settle();
    expect(patches.map((patch) => patch.relatedChanges)).toEqual([
      { added: ["[[Payment revamp]]"], removed: ["[[Drop|Old link]]"] },
    ]);
  });

  it("lists the note on screen and then the recently opened ones first, but no log", () => {
    createdSuggests = [];
    const { app } = createFakeApp({ "Notes/Payment revamp.md": "log" });
    app.workspace.getActiveFile = () => ({ path: "Specs/API.md" });
    app.workspace.getLastOpenFiles = () => ["PRJ-5.md"];
    new IssueModal(
      app as never,
      { getSnapshot: () => pickerSnapshot } as unknown as TrackerStore,
    ).onOpen();

    const noteSuggest = createdSuggests[2] as unknown as NoteSuggestLike;
    expect(noteSuggest.getSuggestions("").map((file) => file.path)).toEqual([
      "Specs/API.md",
      "PRJ-5.md",
    ]);
  });

  it("creates a new issue with the picked links", async () => {
    createdSuggests = [];
    const { app } = createFakeApp();
    const created: CreateIssueInput[] = [];
    const modal = new IssueModal(
      app as never,
      {
        getSnapshot: () => pickerSnapshot,
        createIssue: async (input: CreateIssueInput) => {
          created.push(input);
          return {} as Issue;
        },
      } as unknown as TrackerStore,
    );
    modal.onOpen();
    const root = modal.contentEl as unknown as FakeElement;
    root.findAll((el) => el.tag === "input")[0].value = "Pay invoices";
    const noteSuggest = createdSuggests[2] as unknown as NoteSuggestLike;
    noteSuggest.selectSuggestion(noteFiles[0]);

    root.findAll((el) => el.tag === "button" && el.text === "Create")[0].dispatch("click");
    await settle();

    expect(created.map((input) => input.related)).toEqual([["[[Payment revamp]]"]]);
  });

  it("autosaves link edits on an existing issue and saves before opening a link", async () => {
    createdSuggests = [];
    const { app, opened } = createFakeApp();
    const existing = {
      type: "issue",
      id: "ISS-9",
      title: "Old task",
      status: "todo",
      priority: "none",
      labels: [],
      projectRef: null,
      order: null,
      createdAt: null,
      startedAt: null,
      completedAt: null,
      filePath: "ISS-9.md",
      basename: "ISS-9",
      mtime: 0,
      related: ["[[A]]", "[[B]]"],
    } satisfies Issue;
    const patches: UpdateIssuePatch[] = [];
    const modal = new IssueModal(
      app as never,
      {
        getSnapshot: () => pickerSnapshot,
        readEntityBody: async () => "",
        updateIssue: async (_id: string, patch: UpdateIssuePatch) => {
          patches.push(patch);
          return existing;
        },
        openEntityNote: async () => {},
      } as unknown as TrackerStore,
      { existing },
    );
    modal.onOpen();
    const root = modal.contentEl as unknown as FakeElement;
    const noteSuggest = createdSuggests[2] as unknown as NoteSuggestLike;
    noteSuggest.selectSuggestion(noteFiles[2]);
    removeLink(root, "A");

    linkButtons(root)[0].dispatch("click");
    await settle();

    expect(patches.map((patch) => patch.relatedChanges)).toEqual([
      { added: ["[[API]]"], removed: ["[[A]]"] },
    ]);
    expect(opened).toEqual([["B", "ISS-9.md", "tab"]]);
  });
});
