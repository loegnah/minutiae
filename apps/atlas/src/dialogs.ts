import { Modal, Notice, SuggestModal } from "obsidian";
import type { App } from "obsidian";

import { MAX_PICKER_RESULTS } from "./page/objectQuery";

export interface TitleDialogOptions {
  heading: string;
  /** What the input holds when the dialog opens. */
  initial?: string;
  secret?: boolean;
  /** Defaults to true for object creation; set false for rename. */
  showSecret?: boolean;
  placeholder?: string;
  submitLabel?: string;
}

export interface TitleDialogResult {
  title: string;
  secret: boolean;
}

class TitleModal extends Modal {
  constructor(
    app: App,
    private readonly options: TitleDialogOptions,
    private readonly settle: (result: TitleDialogResult | null) => void,
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("minutiae-atlas-modal");
    contentEl.createEl("h2", { text: this.options.heading });

    const field = contentEl.createDiv({ cls: "minutiae-atlas-field" });
    field.createEl("label", { cls: "minutiae-atlas-field-label", text: "Title" });
    const input = field.createEl("input", {
      type: "text",
      cls: "minutiae-atlas-input",
      placeholder: this.options.placeholder ?? "Title of the new note",
      value: this.options.initial ?? "",
    });

    let secretCheckbox: HTMLInputElement | null = null;
    if (this.options.showSecret !== false) {
      const secretRow = contentEl.createEl("label", { cls: "minutiae-atlas-secret-row" });
      secretCheckbox = secretRow.createEl("input", { type: "checkbox" });
      secretCheckbox.checked = this.options.secret === true;
      secretRow.createSpan({ cls: "minutiae-atlas-secret-label", text: "Secret" });
      secretRow.createSpan({
        cls: "minutiae-atlas-secret-hint",
        text: "Excluded from AI / MCP",
      });
    }

    const submit = () => {
      const title = input.value.trim();
      if (!title) {
        new Notice("Title is required.");
        input.focus();
        return;
      }
      this.settle({ title, secret: secretCheckbox?.checked === true });
      this.close();
    };
    input.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" || event.isComposing) return;
      event.preventDefault();
      submit();
    });

    const actions = contentEl.createDiv({ cls: "minutiae-atlas-modal-actions" });
    actions.createEl("button", { text: "Cancel" }).addEventListener("click", () => this.close());
    actions
      .createEl("button", { text: this.options.submitLabel ?? "Create", cls: "mod-cta" })
      .addEventListener("click", submit);
    input.focus();
    input.select();
  }

  onClose(): void {
    this.settle(null);
    this.contentEl.empty();
  }
}

/** The trimmed title and secret choice, or null when the dialog was closed without one. */
export function promptTitle(
  app: App,
  options: TitleDialogOptions,
): Promise<TitleDialogResult | null> {
  return new Promise((resolve) => new TitleModal(app, options, resolve).open());
}

/** The trimmed new title, or null when the dialog was cancelled. */
export async function promptRename(
  app: App,
  heading: string,
  initial: string,
): Promise<string | null> {
  const result = await promptTitle(app, {
    heading,
    initial,
    showSecret: false,
    placeholder: "Title",
    submitLabel: "Rename",
  });
  return result?.title ?? null;
}

export interface ChoiceOptions<T> {
  placeholder: string;
  /** What the query is matched against. */
  text(item: T): string;
  render(item: T, element: HTMLElement): void;
  /** Replaces the text match, for a list with rows of its own. */
  search?(query: string): T[];
  /** The new input text when the row narrows the list instead of being the answer. */
  refine?(item: T, input: string): string | null;
}

class ChoiceModal<T> extends SuggestModal<T> {
  constructor(
    app: App,
    private readonly items: readonly T[],
    private readonly options: ChoiceOptions<T>,
    private readonly settle: (item: T | null) => void,
  ) {
    super(app);
    this.limit = MAX_PICKER_RESULTS;
    this.setPlaceholder(options.placeholder);
  }

  getSuggestions(query: string): T[] {
    if (this.options.search) return this.options.search(query);
    const needle = query.trim().toLowerCase();
    return this.items.filter((item) => this.options.text(item).toLowerCase().includes(needle));
  }

  renderSuggestion(item: T, element: HTMLElement): void {
    this.options.render(item, element);
  }

  selectSuggestion(item: T, event: MouseEvent | KeyboardEvent): void {
    const refined = this.options.refine?.(item, this.inputEl.value) ?? null;
    if (refined === null) {
      super.selectSuggestion(item, event);
      return;
    }
    this.inputEl.value = refined;
    // SuggestModal asks for suggestions again on input events only.
    this.inputEl.dispatchEvent(new Event("input"));
    this.inputEl.focus();
  }

  onChooseSuggestion(item: T): void {
    this.settle(item);
  }

  onClose(): void {
    // Obsidian closes the modal before it reports the choice, so the choice must win.
    setTimeout(() => this.settle(null), 0);
  }
}

/** The item the user picked, or null when the list was closed without a pick. */
export function chooseOne<T>(
  app: App,
  items: readonly T[],
  options: ChoiceOptions<T>,
): Promise<T | null> {
  return new Promise((resolve) => new ChoiceModal(app, items, options, resolve).open());
}
