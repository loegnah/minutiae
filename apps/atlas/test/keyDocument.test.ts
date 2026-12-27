import { describe, expect, test } from "bun:test";

import {
  type KeyDocument,
  collectAccountSuggestions,
  emptyKeyDocument,
  filterAccountSuggestions,
  findKeyFenceRanges,
  maskApiKey,
  parseEnvMaskLines,
  parseKeyBody,
  serializeKeyBody,
} from "../src/page/keyDocument";

describe("parseKeyBody and serializeKeyBody", () => {
  test("returns an empty document for empty text", () => {
    expect(parseKeyBody("")).toEqual(emptyKeyDocument());
    expect(serializeKeyBody(emptyKeyDocument())).toBe("");
  });

  test("round-trips multiple accounts, api keys, envs, and freeform memo", () => {
    const doc: KeyDocument = {
      accounts: [
        { label: "개인", username: "me@gmail.com", password: "pw:with:colons and spaces" },
        { label: "", username: "work@company.com", password: "secret!" },
      ],
      apiKeys: [
        { label: "Production", value: "sk-ant-api03-prod" },
        { label: "", value: "sk-ant-api03-default" },
      ],
      envs: [
        {
          label: "Local",
          value: "# comment\nANTHROPIC_API_KEY=sk-ant-123\nCLAUDE_MODEL=claude-sonnet-4-6",
        },
        { label: "Staging", value: "API_URL=https://staging.example.com" },
      ],
      memo: "## 메모\n\n- 결제일: 매월 1일\n- 관련: [[TOOL-1 Claude]]",
    };

    const markdown = serializeKeyBody(doc);
    expect(parseKeyBody(markdown)).toEqual(doc);
  });

  test("handles empty blocks without losing labels or order", () => {
    const doc: KeyDocument = {
      accounts: [{ label: "신규", username: "", password: "" }],
      apiKeys: [{ label: "임시", value: "" }],
      envs: [{ label: "Dev", value: "" }],
      memo: "",
    };

    expect(parseKeyBody(serializeKeyBody(doc))).toEqual(doc);
  });

  test("escapes values containing triple backticks with longer fences", () => {
    const doc: KeyDocument = {
      accounts: [{ label: "Weird", username: "u", password: "a```b" }],
      apiKeys: [{ label: "Backticks", value: "token```with````ticks" }],
      envs: [{ label: "Multiline", value: "SCRIPT=```\necho hi\n```" }],
      memo: "Memo text",
    };

    const markdown = serializeKeyBody(doc);
    expect(markdown).toContain("````key-account");
    expect(markdown).toContain("`````key-api Backticks");
    expect(markdown).toContain("````env Multiline");
    expect(parseKeyBody(markdown)).toEqual(doc);
  });

  test("preserves non-key fenced code blocks inside memo verbatim", () => {
    const body = [
      "```key-api Main",
      "sk-test-123",
      "```",
      "",
      "사용 예시:",
      "",
      "```bash",
      "curl -H 'x-api-key: ...' https://api.example.com",
      "```",
      "",
      "~~~yaml",
      "key-account: not a real key block",
      "~~~",
    ].join("\n");

    const parsed = parseKeyBody(body);
    expect(parsed.apiKeys).toEqual([{ label: "Main", value: "sk-test-123" }]);
    expect(parsed.memo).toBe(
      [
        "사용 예시:",
        "",
        "```bash",
        "curl -H 'x-api-key: ...' https://api.example.com",
        "```",
        "",
        "~~~yaml",
        "key-account: not a real key block",
        "~~~",
      ].join("\n"),
    );
    expect(parseKeyBody(serializeKeyBody(parsed))).toEqual(parsed);
  });

  test("preserves CRLF input and leading spaces in passwords", () => {
    const body = "```key-account\r\nusername: user\r\npassword:  leading-space\r\n```\r\n\r\nNote";
    expect(parseKeyBody(body)).toEqual({
      accounts: [{ label: "", username: "user", password: " leading-space" }],
      apiKeys: [],
      envs: [],
      memo: "Note",
    });
  });

  test("preserves unrecognized hand-edited lines and fence labels in key-account blocks", () => {
    const body = [
      "```key-account Corp",
      "username: me@corp.com",
      "password: pw",
      "otp: 123456",
      "url: https://corp.example",
      "```",
    ].join("\n");

    const parsed = parseKeyBody(body);
    expect(parsed.accounts).toEqual([
      {
        label: "Corp",
        username: "me@corp.com",
        password: "pw",
        extraLines: ["otp: 123456", "url: https://corp.example"],
      },
    ]);
    expect(parseKeyBody(serializeKeyBody(parsed))).toEqual(parsed);
  });

  test("follows CommonMark rules for inline spans, indented closing fences, unclosed fences, and backtick labels", () => {
    const body = [
      "```env FOO=1```",
      "",
      "```env Indented",
      "A=1",
      "   ```",
      "",
      "```env Unclosed",
      "still memo text",
    ].join("\n");

    const parsed = parseKeyBody(body);
    expect(parsed.envs).toEqual([{ label: "Indented", value: "A=1" }]);
    expect(parsed.memo).toContain("```env FOO=1```");
    expect(parsed.memo).toContain("```env Unclosed\nstill memo text");

    const withBadLabel: KeyDocument = {
      accounts: [{ label: "a", username: "u", password: "p\u2028q" }],
      apiKeys: [{ label: "prod`key", value: "val" }],
      envs: [],
      memo: "",
    };
    const serialized = serializeKeyBody(withBadLabel);
    expect(serialized).toContain("```key-api prodkey");
    expect(parseKeyBody(serialized)).toEqual({
      accounts: [{ label: "a", username: "u", password: "p q" }],
      apiKeys: [{ label: "prodkey", value: "val" }],
      envs: [],
      memo: "",
    });
  });
});

describe("maskApiKey and parseEnvMaskLines", () => {
  test("masks short and long API keys", () => {
    expect(maskApiKey("")).toBe("");
    expect(maskApiKey("short")).toBe("••••••••");
    expect(maskApiKey("sk-ant-api03-1234567890")).toBe("sk-ant••••••••••••");
  });

  test("classifies blank, comment, key=value, and raw env lines", () => {
    expect(parseEnvMaskLines("# dev\nAPI_KEY=secret=with=eq\nEMPTY=\n\nplain")).toEqual([
      { kind: "comment", text: "# dev" },
      { kind: "pair", key: "API_KEY", hasValue: true },
      { kind: "pair", key: "EMPTY", hasValue: false },
      { kind: "blank" },
      { kind: "raw", text: "plain" },
    ]);
  });
});

describe("collectAccountSuggestions and filterAccountSuggestions", () => {
  test("collects unique non-empty accounts from other Key notes and excludes current note", () => {
    const suggestions = collectAccountSuggestions(
      [
        {
          path: "minutiae/object/key/secrets/KEY-1 Google.md",
          id: "KEY-1",
          title: "Google",
          accounts: [
            { label: "개인", username: "me@gmail.com", password: "pw1" },
            { label: "빈 계정", username: "   ", password: "ignored" },
          ],
        },
        {
          path: "minutiae/object/key/secrets/KEY-2 GitHub.md",
          id: "KEY-2",
          title: "GitHub",
          accounts: [
            { label: "중복", username: "me@gmail.com", password: "pw1" },
            { label: "다른 비번", username: "me@gmail.com", password: "pw2" },
            { label: "회사", username: "ad.user", password: "pw3" },
          ],
        },
        {
          path: "minutiae/object/key/secrets/KEY-3 Claude.md",
          id: "KEY-3",
          title: "Claude",
          accounts: [{ label: "현재", username: "self@claude.ai", password: "pw4" }],
        },
      ],
      "minutiae/object/key/secrets/KEY-3 Claude.md",
    );

    expect(suggestions).toEqual([
      {
        username: "ad.user",
        password: "pw3",
        label: "회사",
        sourceId: "KEY-2",
        sourceTitle: "GitHub",
        sourcePath: "minutiae/object/key/secrets/KEY-2 GitHub.md",
      },
      {
        username: "me@gmail.com",
        password: "pw2",
        label: "다른 비번",
        sourceId: "KEY-2",
        sourceTitle: "GitHub",
        sourcePath: "minutiae/object/key/secrets/KEY-2 GitHub.md",
      },
      {
        username: "me@gmail.com",
        password: "pw1",
        label: "개인",
        sourceId: "KEY-1",
        sourceTitle: "Google",
        sourcePath: "minutiae/object/key/secrets/KEY-1 Google.md",
      },
    ]);

    expect(filterAccountSuggestions(suggestions, "github").map((s) => s.username)).toEqual([
      "ad.user",
      "me@gmail.com",
    ]);
    expect(filterAccountSuggestions(suggestions, "ad.user").map((s) => s.sourceId)).toEqual([
      "KEY-2",
    ]);
  });
});

describe("findKeyFenceRanges", () => {
  test("merges consecutive key blocks and leaves memo visible", () => {
    const note = [
      "---",
      "mnt_object: key",
      "---",
      "",
      "```key-account",
      "username: a",
      "password: b",
      "```",
      "",
      "```key-api Main",
      "sk-123",
      "```",
      "",
      "가나다라",
      "",
      "## 하이",
      "",
    ].join("\n");

    const ranges = findKeyFenceRanges(note);
    expect(ranges).toHaveLength(1);
    expect(note.slice(ranges[0].from, ranges[0].guardTo)).toBe(
      "```key-account\nusername: a\npassword: b\n```\n\n```key-api Main\nsk-123\n```\n\n",
    );
    expect(note.slice(ranges[0].guardTo)).toBe("가나다라\n\n## 하이\n");
  });

  test("keeps trailing empty EOF line editable when memo is empty", () => {
    const note = "---\nmnt_object: key\n---\n\n```key-api Main\nsk-123\n```\n";
    const ranges = findKeyFenceRanges(note);
    expect(ranges).toHaveLength(1);
    expect(note.slice(ranges[0].from, ranges[0].to)).toBe("```key-api Main\nsk-123\n```");
    expect(ranges[0].guardTo).toBe(note.length);
  });

  test("ignores non-key codeblocks, inline code spans, and unclosed fences", () => {
    const note = [
      "---",
      "mnt_object: key",
      "---",
      "",
      "```bash",
      "echo hi",
      "```",
      "",
      "```env FOO=1```",
      "",
      "```env Unclosed",
      "A=1",
    ].join("\n");

    expect(findKeyFenceRanges(note)).toEqual([]);
  });
});
