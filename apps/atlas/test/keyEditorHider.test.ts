import { describe, expect, it } from "bun:test";

import { EditorSelection, EditorState, Transaction } from "@codemirror/state";
import { extractNoteBody } from "@minutiae/shared/noteBody";

import { parseKeyBody } from "../src/page/keyDocument";
import {
  createKeyFenceHiderExtension,
  hasKeyObjectFrontmatter,
  hideKeyFenceBlocksInPreview,
} from "../src/page/keyEditorHider";

function parseDoc(state: EditorState) {
  return parseKeyBody(extractNoteBody(state.doc.toString()));
}

function createKeyEditorState(doc: string, isKey?: (state: EditorState) => boolean): EditorState {
  return EditorState.create({
    doc,
    extensions: [createKeyFenceHiderExtension(isKey)],
  });
}

describe("createKeyFenceHiderExtension", () => {
  const sampleNote = [
    "---",
    "mnt_object: key",
    "---",
    "",
    "```key-account",
    "username: me@example.com",
    "password: secret",
    "```",
    "",
    "가나다라",
    "",
    "## 하이",
    "",
  ].join("\n");

  it("detects mnt_object: key frontmatter only inside frontmatter", () => {
    expect(hasKeyObjectFrontmatter(sampleNote)).toBe(true);
    expect(hasKeyObjectFrontmatter("---\nmnt_object: note\n---\n\nmnt_object: key\n")).toBe(false);
    expect(hasKeyObjectFrontmatter("mnt_object: key\n")).toBe(false);
  });

  it("blocks Backspace at the start of the visible memo from deleting hidden key fences", () => {
    const state = createKeyEditorState(sampleNote);
    const memoStart = sampleNote.indexOf("가나다라");
    const next = state.update({
      changes: { from: memoStart - 1, to: memoStart },
      annotations: Transaction.userEvent.of("delete.backward"),
    }).state;

    expect(next.doc.toString()).toBe(sampleNote);
    expect(next.selection.main.head).toBe(memoStart);
  });

  it("preserves hidden key fences on Cmd+A delete and Cmd+A replace", () => {
    const state = createKeyEditorState(sampleNote);
    const fenceStart = sampleNote.indexOf("```key-account");

    const cleared = state.update({
      changes: { from: fenceStart, to: sampleNote.length },
      annotations: Transaction.userEvent.of("delete.selection"),
    }).state;
    expect(parseDoc(cleared).accounts).toEqual([
      { label: "", username: "me@example.com", password: "secret" },
    ]);
    expect(parseDoc(cleared).memo).toBe("");

    const replaced = state.update({
      changes: { from: fenceStart, to: sampleNote.length, insert: "새 메모" },
      annotations: Transaction.userEvent.of("input.type"),
    }).state;
    expect(parseDoc(replaced)).toEqual({
      accounts: [{ label: "", username: "me@example.com", password: "secret" }],
      apiKeys: [],
      envs: [],
      memo: "새 메모",
    });
    expect(replaced.selection.main.empty).toBe(true);
  });

  it("redirects typing at the hidden fence start to the visible memo without corrupting the fence", () => {
    const state = createKeyEditorState(sampleNote);
    const fenceStart = sampleNote.indexOf("```key-account");
    const next = state.update({
      changes: { from: fenceStart, to: fenceStart, insert: "앞 " },
      selection: EditorSelection.cursor(fenceStart + 2),
      annotations: Transaction.userEvent.of("input.type"),
    }).state;

    expect(parseDoc(next)).toEqual({
      accounts: [{ label: "", username: "me@example.com", password: "secret" }],
      apiKeys: [],
      envs: [],
      memo: "앞 가나다라\n\n## 하이",
    });
  });

  it("allows normal memo typing and programmatic credential updates freely", () => {
    const state = createKeyEditorState(sampleNote);
    const memoEnd = sampleNote.length;

    const typed = state.update({
      changes: { from: memoEnd, to: memoEnd, insert: "추가 메모" },
      annotations: Transaction.userEvent.of("input.type"),
    }).state;
    expect(parseDoc(typed).memo).toBe("가나다라\n\n## 하이\n추가 메모");

    const fenceStart = sampleNote.indexOf("```key-account");
    const memoStart = sampleNote.indexOf("가나다라");
    const programmatic = typed.update({
      changes: { from: fenceStart, to: memoStart },
    }).state;
    expect(parseDoc(programmatic).accounts).toEqual([]);
  });

  it("leaves non-Key notes completely untouched", () => {
    const normalNote = "---\nmnt_object: note\n---\n\n```env\nFOO=bar\n```\n";
    const state = createKeyEditorState(normalNote);
    const fenceStart = normalNote.indexOf("```env");
    const next = state.update({
      changes: { from: fenceStart, to: normalNote.length },
      annotations: Transaction.userEvent.of("delete.selection"),
    }).state;
    expect(next.doc.toString()).toBe("---\nmnt_object: note\n---\n\n");
  });
});

describe("hideKeyFenceBlocksInPreview", () => {
  function fakePreviewSection(codeClass: string) {
    const classes = new Set<string>();
    const preClasses = new Set<string>();
    const code = {
      parentElement: {
        classList: {
          add: (cls: string) => preClasses.add(cls),
        },
      },
    };
    const isMatch =
      codeClass === "language-key-account" ||
      codeClass === "language-key-api" ||
      codeClass === "language-env";
    const container = {
      children: [code.parentElement],
      firstElementChild: code.parentElement,
      classList: {
        add: (cls: string) => classes.add(cls),
      },
      querySelectorAll: () => (isMatch ? [code] : []),
    } as unknown as HTMLElement;
    return { container, classes, preClasses };
  }

  it("hides key-account, key-api, and env blocks while keeping other code blocks visible", () => {
    for (const cls of ["language-key-account", "language-key-api", "language-env"]) {
      const { container, classes, preClasses } = fakePreviewSection(cls);
      hideKeyFenceBlocksInPreview(container);
      expect(preClasses.has("atlas-key-hidden-block")).toBe(true);
      expect(classes.has("atlas-key-hidden-block")).toBe(true);
    }

    const bash = fakePreviewSection("language-bash");
    hideKeyFenceBlocksInPreview(bash.container);
    expect(bash.preClasses.has("atlas-key-hidden-block")).toBe(false);
    expect(bash.classes.has("atlas-key-hidden-block")).toBe(false);
  });
});
