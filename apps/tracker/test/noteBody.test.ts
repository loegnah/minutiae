import { describe, expect, it } from "bun:test";

import {
  extractNoteBody,
  findNoteBodyStart,
  normalizeNoteBody,
  replaceNoteBody,
} from "../src/noteBody";

const NOTE = "---\ntype: issue\ntitle: Work\n---\n\nBody line\n\n- [ ] task\n";

describe("note body helpers", () => {
  it("finds the body after the frontmatter block", () => {
    expect(findNoteBodyStart(NOTE)).toBe(NOTE.indexOf("\nBody"));
    expect(findNoteBodyStart("---\n---\nbody")).toBe(8);
    expect(findNoteBodyStart("no frontmatter")).toBe(0);
    expect(findNoteBodyStart("---\nunclosed: true\n")).toBe(0);
  });

  it("extracts and normalizes the body", () => {
    expect(extractNoteBody(NOTE)).toBe("Body line\n\n- [ ] task");
    expect(normalizeNoteBody("\n  \n\tindented\n\n")).toBe("\tindented");
  });

  it("replaces the body and keeps the frontmatter as written", () => {
    expect(replaceNoteBody(NOTE, "New\n")).toBe("---\ntype: issue\ntitle: Work\n---\n\nNew\n");
    expect(replaceNoteBody(NOTE, "  \n")).toBe("---\ntype: issue\ntitle: Work\n---\n");
    expect(replaceNoteBody("---\na: 1\n---", "x")).toBe("---\na: 1\n---\n\nx\n");
    expect(replaceNoteBody("old body", "new body")).toBe("new body\n");
  });
});
