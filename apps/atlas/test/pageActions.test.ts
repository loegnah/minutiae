import { describe, expect, it } from "bun:test";

import { applyGuardedBodyUpdate, applyGuardedKeyCredentialsUpdate } from "../src/page/keyDocument";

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

describe("applyGuardedKeyCredentialsUpdate", () => {
  it("preserves live memo edits in the native editor while updating credentials", () => {
    const diskWithLiveMemo =
      "---\nmnt_object: key\n---\n\n```key-api A\nsk-1\n```\n\n가나다라\n\n## 하이\n";
    const result = applyGuardedKeyCredentialsUpdate(
      diskWithLiveMemo,
      { accounts: [], apiKeys: [{ label: "A", value: "sk-2" }], envs: [] },
      "```key-api A\nsk-1\n```",
    );
    expect(result).toEqual({
      ok: true,
      content: "---\nmnt_object: key\n---\n\n```key-api A\nsk-2\n```\n\n가나다라\n\n## 하이\n",
    });
  });

  it("rejects stale writes when credential blocks changed externally", () => {
    const changedCredentials =
      "---\nmnt_object: key\n---\n\n```key-api A\nsk-external\n```\n\n가나다라\n";
    const result = applyGuardedKeyCredentialsUpdate(
      changedCredentials,
      { accounts: [], apiKeys: [{ label: "A", value: "sk-2" }], envs: [] },
      "```key-api A\nsk-1\n```",
    );
    expect(result).toEqual({ ok: false });
  });
});
