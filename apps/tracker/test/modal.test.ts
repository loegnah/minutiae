import { describe, expect, it, mock } from "bun:test";

import type { IssueStatus } from "../src/model";
import type { CreateIssueInput, TrackerStore } from "../src/store";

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
  readonly style = { setProperty() {} };
  readonly listeners = new Map<string, Listener[]>();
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

  addClass(): void {}

  focus(): void {}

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

void mock.module("obsidian", () => ({
  Modal: class {
    readonly contentEl = new FakeElement("div");
    constructor(readonly app: unknown) {}
    close(): void {}
  },
  Notice: class {},
  setIcon: () => {},
}));

const { IssueModal } = await import("../src/modal");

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
