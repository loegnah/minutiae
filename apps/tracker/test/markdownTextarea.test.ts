import { describe, expect, it } from "bun:test";

import {
  type TextareaEdit,
  continueListEdit,
  indentEdit,
  outdentEdit,
} from "../src/markdownTextarea";

function apply(value: string, edit: TextareaEdit | null): string {
  if (!edit) return value;
  return value.slice(0, edit.from) + edit.insert + value.slice(edit.to);
}

describe("indentEdit", () => {
  it("inserts a tab at the cursor in plain text", () => {
    const edit = indentEdit("ab", 1, 1);
    expect(apply("ab", edit)).toBe("a\tb");
    expect(edit.selectionStart).toBe(2);
  });

  it("indents the whole line of a list item", () => {
    const value = "- one\n- two";
    const edit = indentEdit(value, 9, 9);
    expect(apply(value, edit)).toBe("- one\n\t- two");
    expect([edit.selectionStart, edit.selectionEnd]).toEqual([10, 10]);
  });

  it("indents every selected line but not a line the selection only touches", () => {
    const value = "a\nb\nc";
    const edit = indentEdit(value, 0, 4);
    expect(apply(value, edit)).toBe("\ta\n\tb\nc");
    expect([edit.selectionStart, edit.selectionEnd]).toEqual([1, 6]);
  });
});

describe("outdentEdit", () => {
  it("removes one tab or up to four spaces per line", () => {
    const value = "\t- a\n      - b";
    const edit = outdentEdit(value, 0, value.length);
    expect(apply(value, edit)).toBe("- a\n  - b");
    expect(edit?.selectionEnd).toBe(value.length - 5);
  });

  it("returns null when nothing is indented", () => {
    expect(outdentEdit("- a", 1, 1)).toBeNull();
  });
});

describe("continueListEdit", () => {
  it("continues bullets, numbers and checkboxes", () => {
    expect(apply("- a", continueListEdit("- a", 3, 3))).toBe("- a\n- ");
    expect(apply("\t9. a", continueListEdit("\t9. a", 5, 5))).toBe("\t9. a\n\t10. ");
    expect(apply("- [x] done", continueListEdit("- [x] done", 10, 10))).toBe("- [x] done\n- [ ] ");
  });

  it("splits the item at the cursor", () => {
    expect(apply("- ab", continueListEdit("- ab", 3, 3))).toBe("- a\n- b");
  });

  it("outdents an empty nested item and ends an empty top-level list", () => {
    expect(apply("- a\n\t- ", continueListEdit("- a\n\t- ", 7, 7))).toBe("- a\n- ");
    const ended = continueListEdit("- a\n- ", 6, 6);
    expect(apply("- a\n- ", ended)).toBe("- a\n");
    expect(ended?.selectionStart).toBe(4);
  });

  it("leaves plain lines, selections and the marker area to the default Enter", () => {
    expect(continueListEdit("plain", 5, 5)).toBeNull();
    expect(continueListEdit("- a", 0, 3)).toBeNull();
    expect(continueListEdit("- a", 1, 1)).toBeNull();
  });
});
