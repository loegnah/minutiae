import { describe, expect, it } from "bun:test";

import { serializeFrontmatterNote } from "../src/store";
import { toPlainSummary } from "../src/summary";
import { trackerFrontmatter } from "./memoryVault";

describe("toPlainSummary", () => {
  it("drops Markdown syntax and keeps list items on their own lines", () => {
    expect(
      toPlainSummary(
        "# Goal\n\nShip **fast** and *safe*, see [[Note|the note]] or [docs](https://a.b).\n\n- [ ] one\n- `two`\n1. ~~three~~",
      ),
    ).toBe("Goal\nShip fast and safe, see the note or docs.\none\ntwo\nthree");
  });

  it("leaves plain text with stray symbols alone", () => {
    expect(toPlainSummary("2 * 3 * 4 and snake_case_name")).toBe("2 * 3 * 4 and snake_case_name");
  });
});

describe("summary frontmatter", () => {
  it("keeps a multi-line Markdown summary intact through YAML", () => {
    const description = '# Goal: "ship"\n\n- one\n\t- nested #tag';
    const note = serializeFrontmatterNote(trackerFrontmatter({ type: "project", description }));
    const yaml = note.split("---\n")[1];
    expect(Bun.YAML.parse(yaml)).toEqual(trackerFrontmatter({ type: "project", description }));
  });
});
