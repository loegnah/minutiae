import { Notice } from "obsidian";
import type { App } from "obsidian";

import type { AtlasApiVault } from "../api";
import type { RenderMarkdown } from "../home/ownScreen";
import { dayCaption } from "../home/time";
import { mentionLink } from "../mention";
import { stringField } from "../objectGraph";
import { type AtlasObject, type ObjectIndex, type ObjectRef, refOf } from "../objectIndex";
import { objectKeyOf } from "../objectKeys";
import type { PageActions } from "../page/context";
import type { MemoBoard, Point } from "./memoBoard";
import { MemoModal, type MemoSheet } from "./memoModal";
import type { MemoStage } from "./memoScreen";
import { type MemoContent, createMemo, readMemoText, updateMemo } from "./memoStore";
import { memoColorAt, memoColorOf, memoDecorationAt, memoNumber } from "./memoText";

export interface MemoDeskDeps {
  objects: ObjectIndex;
  board: MemoBoard;
  vault: AtlasApiVault;
  actions: PageActions;
  renderMarkdown: RenderMarkdown;
}

const WIKILINK = /\[\[([^\]|#^]+)[^\]]*\]\]/g;

/** Opens memos in a modal, wherever the user is, and saves what they wrote when it closes. */
export class MemoDesk {
  private stage: MemoStage | null = null;
  private modal: MemoModal | null = null;

  constructor(
    private readonly app: App,
    private readonly deps: MemoDeskDeps,
  ) {}

  enterStage(stage: MemoStage): void {
    this.stage = stage;
  }

  /** A view that closes late must not take the stage from the one that replaced it. */
  leaveStage(stage: MemoStage): void {
    if (this.stage === stage) this.stage = null;
  }

  async open(path: string): Promise<void> {
    const { objects, vault } = this.deps;
    const memo = objects.get(path);
    if (!memo) return;
    try {
      const content = { text: await readMemoText(vault, path), color: memoColorOf(memo) };
      const created = Date.parse(stringField(memo, "mnt_created") ?? "");
      const when = Number.isNaN(created) ? "" : dayCaption(created, Date.now());
      const decoration = memoDecorationAt(memoNumber(memo.id));
      this.show({ path, content, decoration, when }, content, false);
    } catch (error) {
      this.report(error, "메모를 열지 못했습니다.");
    }
  }

  /** Starts a new memo; `at` is its place on the board. */
  compose(at?: Point): void {
    const numbers = this.deps.objects.list("memo").map(({ id }) => memoNumber(id));
    const next = Math.max(0, ...numbers) + 1;
    const content = { text: "", color: memoColorAt(next) };
    const decoration = memoDecorationAt(next);
    this.show({ path: null, content, decoration, when: "오늘" }, content, true, at);
  }

  close(): void {
    this.modal?.close();
  }

  /** `saved` is what the note holds; `sheet` can already be ahead of it after a failed save. */
  private show(sheet: MemoSheet, saved: MemoContent, startsEditing: boolean, at?: Point): void {
    this.modal?.close();
    const { objects, actions, renderMarkdown } = this.deps;
    const modal = new MemoModal(
      this.app,
      sheet,
      {
        stage: this.stage?.isVisible() ? this.stage : null,
        actions,
        renderMarkdown,
        linkedObjects: (text, sourcePath) => this.linkedObjects(text, sourcePath),
        pickLink: async () => {
          const choices = objects.linkable().filter((object) => object.path !== sheet.path);
          const picked = await actions.chooseObject(choices, "연결할 객체", true);
          return picked
            ? mentionLink(actions.linktextFor(picked.path, sheet.path ?? ""), picked.title)
            : null;
        },
        onDelete: () => {
          const memo = this.current(sheet.path!);
          if (memo) void actions.deleteObject(memo.path);
          else new Notice("메모를 찾지 못해 삭제하지 않았습니다.");
        },
        onDone: (content) => {
          if (this.modal === modal) this.modal = null;
          if (content) void this.save(sheet, saved, content, at);
        },
      },
      startsEditing,
    );
    this.modal = modal;
    modal.open();
  }

  private linkedObjects(text: string, sourcePath: string): ObjectRef[] {
    const linked = new Map<string, ObjectRef>();
    for (const [, linktext] of text.matchAll(WIKILINK)) {
      const object = this.deps.actions.resolveObject(linktext, sourcePath);
      if (object && object.path !== sourcePath) linked.set(object.path, refOf(object));
    }
    return [...linked.values()];
  }

  private async save(
    sheet: MemoSheet,
    saved: MemoContent,
    content: MemoContent,
    at: Point | undefined,
  ): Promise<void> {
    const isUnchanged = content.text === saved.text && content.color === saved.color;
    if (isUnchanged || (!sheet.path && content.text.trim() === "")) return;
    if (content.text.trim() === "" && saved.text !== "") {
      new Notice("빈 메모는 저장하지 않아 이전 내용이 남아 있습니다. 지우려면 삭제를 누르세요.");
    }
    try {
      const memo = sheet.path ? this.current(sheet.path) : null;
      if (memo && (await updateMemo(this.deps.vault, memo, saved, content))) return;
      const created = await createMemo(this.deps.vault, content, Date.now());
      if (at) await this.deps.board.place(created.id, at);
      if (sheet.path) {
        new Notice("그 사이 메모가 다른 곳에서 바뀌어, 쓴 내용을 새 메모로 저장했습니다.");
      }
    } catch (error) {
      this.report(error, "메모를 저장하지 못했습니다.");
      this.show({ ...sheet, content }, saved, true, at);
    }
  }

  /** The note can have a new name since the modal opened; the id stays, but two memos can share one. */
  private current(path: string): AtlasObject | null {
    const { objects } = this.deps;
    const key = objectKeyOf(path);
    const sameId = objects.list("memo").filter((memo) => objectKeyOf(memo.path) === key);
    return objects.get(path) ?? (sameId.length === 1 ? sameId[0] : null);
  }

  private report(error: unknown, message: string): void {
    console.error(`Minutiae Atlas: ${message}`, error);
    new Notice(error instanceof Error ? `${message} ${error.message}` : message);
  }
}
