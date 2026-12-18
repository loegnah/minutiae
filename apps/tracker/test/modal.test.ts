import { describe, expect, it, mock } from "bun:test";

import type { Initiative, Issue, IssueStatus, Project, ProjectStatus } from "../src/model";
import type { CreateIssueInput, TrackerStore, UpdateIssuePatch } from "../src/store";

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
    readonly contentEl = new FakeElement("div");
    readonly scope = { register() {} };
    constructor(readonly app: unknown) {}
    close(): void {}
  },
  Notice: class {},
  setIcon: () => {},
}));

const { IssueModal, ProjectModal } = await import("../src/modal");

async function submitNewIssue(defaultStatus?: IssueStatus): Promise<{
  selectedStatus: string;
  created: CreateIssueInput[];
}> {
  const created: CreateIssueInput[] = [];
  const store = {
    getSnapshot: () => ({ areas: [], initiatives: [], projects: [], issues: [] }),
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
  } satisfies Project;
}

const growthInitiative = {
  type: "initiative",
  id: "INI-1",
  title: "Growth",
  status: "active",
  areaRef: null,
  description: "",
  color: "#112233",
  order: null,
  filePath: "INI-1.md",
  basename: "INI-1",
  mtime: 0,
} satisfies Initiative;

const pickerSnapshot = {
  areas: [],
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
) {
  createdSuggests = [];
  const modal = new IssueModal(
    {} as never,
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

  it("shows initiative and title in the project color, then status, without the id", () => {
    const { picker } = openProjectPicker({});
    const [, alpha, beta] = picker.getSuggestions("");

    const alphaView = renderCandidate(picker, alpha);
    expect(alphaView.texts).toEqual(["Growth · Alpha site", "Progressing"]);
    expect(alphaView.classes).toContain("is-tone-accent");
    expect(alphaView.root.classes).toContain("has-entity-color");
    expect(alphaView.root.styleProps.get("--mt-entity-color")).toBe("#112233");

    const betaView = renderCandidate(picker, beta);
    expect(betaView.texts).toEqual(["Beta launch", "Planned"]);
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
    expect(renderCandidate(picker, options[1]).texts).toContain("Not found in tracker");

    picker.selectSuggestion(options[2]);
    modal.onClose();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(patches.map((patch) => patch.projectId)).toEqual(["PRJ-1"]);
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
      .find((select) => select.children.some((option) => option.text === "No initiative"))!;
    return { initiativeSelect };
  }

  it("lists initiatives by name in their own color", () => {
    const { initiativeSelect } = openProjectModal();
    const growth = initiativeSelect.children.find((option) => option.value === "INI-1")!;

    expect(initiativeSelect.children.map((option) => option.text)).toEqual([
      "No initiative",
      "Growth",
    ]);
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
