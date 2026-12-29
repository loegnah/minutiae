import { Modal, Notice } from "obsidian";
import type { App } from "obsidian";

export interface LogDraft {
  title: string;
  body: string;
}

/** Asks for the subheading and the text of one entry; the date and the document are not the user's to fill in. */
export class LogModal extends Modal {
  private isSaving = false;

  constructor(
    app: App,
    /** Holds what was typed, so that a modal closed by accident loses nothing. */
    private readonly draft: LogDraft,
    private readonly add: (entry: LogDraft) => Promise<void>,
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl, draft } = this;
    this.modalEl.addClass("atlas-log-modal");
    contentEl.addClass("minutiae-atlas-modal");
    contentEl.createEl("h2", { text: "새 로그" });

    const title = this.field("제목").createEl("input", {
      type: "text",
      cls: "minutiae-atlas-input",
      placeholder: "무엇을 했나요?",
      value: draft.title,
    });
    title.setAttr("aria-label", "제목");
    title.addEventListener("input", () => (draft.title = title.value));

    const body = this.field("내용").createEl("textarea", {
      cls: "minutiae-atlas-input atlas-log-input",
      placeholder: "선택 사항. 마크다운을 쓸 수 있습니다.",
    });
    body.setAttr("aria-label", "내용");
    body.value = draft.body;
    body.addEventListener("input", () => (draft.body = body.value));

    title.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" || event.isComposing || event.metaKey || event.ctrlKey) return;
      event.preventDefault();
      body.focus();
    });
    this.scope.register(["Mod"], "Enter", () => {
      void this.submit(title);
      return false;
    });

    const actions = contentEl.createDiv({ cls: "minutiae-atlas-modal-actions" });
    actions.createEl("button", { text: "취소" }).addEventListener("click", () => {
      this.clearDraft();
      this.close();
    });
    actions
      .createEl("button", { text: "추가", cls: "mod-cta" })
      .addEventListener("click", () => void this.submit(title));
    title.focus();
  }

  onClose(): void {
    this.contentEl.empty();
  }

  private field(label: string): HTMLElement {
    const field = this.contentEl.createDiv({ cls: "minutiae-atlas-field" });
    field.createSpan({ cls: "minutiae-atlas-field-label", text: label });
    return field;
  }

  private clearDraft(): void {
    this.draft.title = "";
    this.draft.body = "";
  }

  private async submit(title: HTMLInputElement): Promise<void> {
    if (this.isSaving) return;
    const entry = { title: this.draft.title.trim(), body: this.draft.body };
    if (!entry.title) {
      new Notice("제목을 적어 주세요.");
      title.focus();
      return;
    }
    this.isSaving = true;
    try {
      await this.add(entry);
      this.clearDraft();
      this.close();
      new Notice("로그를 추가했습니다.");
    } catch (error) {
      console.error("Minutiae Atlas: could not add the log entry.", error);
      new Notice(`로그를 추가하지 못했습니다. ${error instanceof Error ? error.message : ""}`);
    } finally {
      this.isSaving = false;
    }
  }
}
