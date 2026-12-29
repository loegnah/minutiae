import { Modal, setIcon } from "obsidian";
import type { App } from "obsidian";

import { type RenderMarkdown, followLink } from "../home/ownScreen";
import type { ObjectRef } from "../objectIndex";
import { objectChip, opensInNewLeaf } from "../page/blocks";
import type { PageActions } from "../page/context";
import { MEMO_COLORS } from "../schema";
import { dressAsPaper } from "./memoPaper";
import type { MemoStage } from "./memoScreen";
import type { MemoContent } from "./memoStore";
import type { MemoDecoration } from "./memoText";

const COLOR_LABELS: Record<(typeof MEMO_COLORS)[number], string> = {
  gold: "노랑",
  orange: "주황",
  emerald: "초록",
  sky: "하늘",
  violet: "보라",
};

export interface MemoSheet {
  /** Null for a memo that has no note yet. */
  path: string | null;
  content: MemoContent;
  decoration: MemoDecoration;
  when: string;
}

export interface MemoModalPort {
  /** The memo screen when the modal opens over it. */
  stage: MemoStage | null;
  actions: Pick<PageActions, "openObject" | "openLink">;
  renderMarkdown: RenderMarkdown;
  /** The objects the text links to. */
  linkedObjects(text: string, sourcePath: string): readonly ObjectRef[];
  /** The link text of an object the user picks, or null. */
  pickLink(): Promise<string | null>;
  onDelete(): void;
  /** Runs once, when the modal closes: with what it holds then, or null when nothing is to be saved. */
  onDone(content: MemoContent | null): void;
}

/** One memo as a sheet of paper: a click on the text edits it, and closing keeps the changes. */
export class MemoModal extends Modal {
  private readonly content: MemoContent;
  private isEditing: boolean;
  private isDone = false;
  private isDiscarded = false;
  private releaseText = () => {};

  constructor(
    app: App,
    private readonly sheet: MemoSheet,
    private readonly port: MemoModalPort,
    startsEditing: boolean,
  ) {
    super(app);
    this.content = { ...sheet.content };
    this.isEditing = startsEditing;
  }

  onOpen(): void {
    const { stage } = this.port;
    this.containerEl.addClass("atlas-memo-modal");
    this.containerEl.toggleClass("is-on-stage", stage !== null);
    this.modalEl.addClasses(["atlas-memo-sheet", "minutiae-atlas-page"]);
    this.modalEl.setAttr("aria-label", "메모");
    dressAsPaper(this.modalEl, this.content.color, this.sheet.decoration);
    this.scope.register(["Mod"], "Enter", () => {
      this.close();
      return false;
    });
    this.draw();
    if (stage && this.sheet.path) stage.focus(this.sheet.path, this.modalEl);
  }

  onClose(): void {
    if (this.isDone) return;
    this.isDone = true;
    this.releaseText();
    this.contentEl.empty();
    this.port.stage?.blur();
    this.port.onDone(this.isDiscarded ? null : this.content);
  }

  /** Closes without saving, for a memo that is about to go. */
  private discard(): void {
    this.isDiscarded = true;
    this.close();
  }

  private draw(): void {
    this.releaseText();
    this.releaseText = () => {};
    this.contentEl.empty();
    if (this.isEditing) this.drawEditor();
    else this.drawText();
    this.drawFoot();
  }

  private drawEditor(): void {
    const { content } = this;
    const area = this.contentEl.createEl("textarea", {
      cls: "atlas-memo-input",
      placeholder: "뭐든 짧게…",
    });
    area.setAttr("aria-label", "메모 내용");
    area.value = content.text;
    area.addEventListener("input", (event) => {
      content.text = area.value;
      const { inputType, isComposing } = event as InputEvent;
      const typed = area.value.slice(0, area.selectionStart);
      if (!isComposing && inputType === "insertText" && typed.endsWith("[[")) {
        void this.insertLink(area, area.selectionStart - 2);
      }
    });
    area.focus();
    area.setSelectionRange(area.value.length, area.value.length);
  }

  /** Replaces the text from `start` to the cursor with the picked link. */
  private async insertLink(area: HTMLTextAreaElement, start: number): Promise<void> {
    const end = area.selectionEnd;
    const link = await this.port.pickLink();
    if (this.isDone) return;
    if (link) {
      area.setRangeText(link, start, end, "end");
      this.content.text = area.value;
    }
    area.focus();
  }

  private drawText(): void {
    const { content, contentEl, port, sheet } = this;
    const sourcePath = sheet.path ?? "";
    const text = contentEl.createDiv({ cls: "atlas-memo-text markdown-rendered" });
    this.releaseText = port.renderMarkdown(content.text, text, sourcePath);
    text.addEventListener("click", (event) => {
      event.preventDefault();
      const openLink: PageActions["openLink"] = (linktext, source, newTab) => {
        this.close();
        port.actions.openLink(linktext, source, newTab);
      };
      if (followLink(event.target, sourcePath, openLink, opensInNewLeaf(event))) return;
      if (!this.modalEl.win.getSelection()?.isCollapsed) return;
      this.edit();
    });
    const links = port.linkedObjects(content.text, sourcePath);
    if (links.length === 0) return;
    const chips = contentEl.createDiv({ cls: "atlas-memo-links" });
    for (const object of links) {
      objectChip(chips, object, {
        openObject: (path, newTab) => {
          this.close();
          port.actions.openObject(path, newTab);
        },
      });
    }
  }

  private edit(): void {
    this.isEditing = true;
    this.draw();
  }

  private drawFoot(): void {
    const { content, contentEl, port, sheet } = this;
    const foot = contentEl.createDiv({ cls: "atlas-memo-foot" });
    foot.createSpan({ cls: "atlas-memo-when", text: sheet.when });
    const link = foot.createEl("button", { cls: "atlas-memo-tool" });
    setIcon(link, "link");
    link.setAttr("aria-label", "링크 넣기");
    link.addEventListener("click", () => {
      if (!this.isEditing) this.edit();
      const area = contentEl.querySelector("textarea");
      if (area) void this.insertLink(area, area.selectionStart);
    });
    if (sheet.path) {
      const remove = foot.createEl("button", { cls: "atlas-memo-tool", text: "삭제" });
      remove.addEventListener("click", () => {
        this.discard();
        port.onDelete();
      });
    }
    const colors = foot.createDiv({ cls: "atlas-memo-colors" });
    const dots = MEMO_COLORS.map((color) => {
      const dot = colors.createEl("button", { cls: "atlas-memo-dot" });
      dot.dataset.hue = color;
      dot.setAttr("aria-label", COLOR_LABELS[color]);
      dot.setAttr("aria-pressed", String(color === content.color));
      // Keeps the cursor in the text.
      dot.addEventListener("mousedown", (event) => event.preventDefault());
      dot.addEventListener("click", () => {
        content.color = color;
        this.modalEl.dataset.hue = color;
        port.stage?.tint(color);
        for (const other of dots) other.setAttr("aria-pressed", String(other === dot));
      });
      return dot;
    });
  }
}
