import { describe, expect, it } from "bun:test";

import { applyGuardedBodyUpdate } from "../src/page/keyDocument";

describe("applyGuardedBodyUpdate", () => {
  const initial = "---\nmnt_object: key\n---\n\n```key-api A\nsk-1\n```\n";

  it("replaces body while preserving frontmatter when expectedBase matches", () => {
    const result = applyGuardedBodyUpdate(
      initial,
      "```key-api A\nsk-2\n```",
      "```key-api A\nsk-1\n```",
    );
    expect(result).toEqual({
      ok: true,
      content: "---\nmnt_object: key\n---\n\n```key-api A\nsk-2\n```\n",
    });
  });

  it("accepts CRLF disk notes when expectedBase was normalized to LF by NoteLines", () => {
    const crlfDisk = "---\r\nmnt_object: key\r\n---\r\n\r\n```key-api A\r\nsk-1\r\n```\r\n";
    const result = applyGuardedBodyUpdate(
      crlfDisk,
      "```key-api A\nsk-2\n```",
      "```key-api A\nsk-1\n```",
    );
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.content).toContain("sk-2");
  });

  it("rejects stale writes when disk content changed externally", () => {
    const changedOnDisk =
      "---\nmnt_object: key\n---\n\n```key-api A\nsk-1\n```\n\n```key-api B\nsk-b\n```\n";
    const result = applyGuardedBodyUpdate(
      changedOnDisk,
      "```key-api A\nsk-2\n```",
      "```key-api A\nsk-1\n```",
    );
    expect(result).toEqual({ ok: false });
  });
});
