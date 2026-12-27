import { beforeEach, describe, expect, it } from "bun:test";

import type { AtlasObject } from "../src/objectIndex";
import { parseKeyBody } from "../src/page/keyDocument";
import { clearKeyViewStates, keyLayout } from "../src/page/layouts/key";
import { type FakeElement, fakeRoot } from "./fakeDom";
import { note, setup } from "./graphFixtures";
import { type ContextOptions, makeContext } from "./pageFixtures";

function click(element: FakeElement, event: Record<string, unknown> = {}): void {
  element.dispatch("click", {
    metaKey: false,
    ctrlKey: false,
    stopPropagation: () => {},
    ...event,
  });
}

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function renderKeyPage(
  lines: readonly string[] | null,
  frontmatter: Record<string, unknown> = {},
  options: ContextOptions = {},
) {
  const google = note("key", "KEY-1 Google");
  const github = note("key", "KEY-3 GitHub");
  const oauthLinks = Array.isArray(frontmatter.mnt_oauth)
    ? frontmatter.mnt_oauth.map((raw) => String(raw).replace(/^\[\[|\]\]$/g, ""))
    : [];
  const claude = note("key", "KEY-2 Claude", {
    fields: frontmatter,
    links: oauthLinks.length > 0 ? { mnt_oauth: oauthLinks } : undefined,
  });
  const { graph } = setup([google, github, claude]);
  const object = graph.index.get(claude.path)!;
  const googleObject = graph.index.get(google.path)!;
  const githubObject = graph.index.get(github.path)!;
  const prepared = keyLayout.prepare({ object, graph, lines });
  const fake = makeContext(object, {
    resolveObject: (linktext) => {
      if (linktext.includes("KEY-1")) return googleObject;
      if (linktext.includes("KEY-3")) return githubObject;
      return null;
    },
    ...options,
  });
  const above = fakeRoot();
  const below = fakeRoot();
  prepared.above(fake.ctx, above);
  prepared.below(fake.ctx, below);
  return { above, below, object, googleObject, githubObject, ...fake };
}

beforeEach(() => {
  clearKeyViewStates();
});

describe("keyLayout", () => {
  it("hides the raw obsidian body and waits until note lines finish loading", () => {
    expect(keyLayout.collapseBody).toBe(true);
    expect(keyLayout.readsNote).toBe(true);

    const { above } = renderKeyPage(null);
    const buttons = above
      .find("atlas-key-addbar")
      .all()
      .filter((el) => el.tag === "button");
    expect(buttons.map((b) => b.text)).toEqual([
      "+ 아이디 / 비번",
      "+ OAuth",
      "+ API Key",
      "+ .env",
    ]);
    expect(buttons.every((b) => b.disabled)).toBe(true);
    expect(above.find("atlas-empty").text).toBe("불러오는 중...");
  });

  it("starts with no credential panels and hides mnt_oauth from header fields", () => {
    const { above } = renderKeyPage(["---", "mnt_object: key", "---"]);
    expect(above.find("atlas-key-empty").text).toContain("등록된 항목이 없다");
    expect(above.findAll("atlas-panel-head").map((el) => el.text)).toEqual(["메모편집"]);
    const headerKeys = above
      .find("atlas-fields")
      .all()
      .filter((el) => el.tag === "dt");
    expect(headerKeys.map((dt) => dt.text)).toEqual(["related"]);
  });

  it("does not overwrite username/password on bare Enter or IME composition, and applies only after Arrow navigation or click", async () => {
    const { above, bodyWrites } = renderKeyPage(
      [
        "---",
        "mnt_object: key",
        "---",
        "",
        "```key-account",
        "username: old@claude.ai",
        "password: claude-only-pw",
        "```",
      ],
      {},
      {
        keyAccounts: [
          {
            username: "me@gmail.com",
            password: "google-pw",
            label: "개인",
            sourceId: "KEY-1",
            sourceTitle: "Google",
            sourcePath: "minutiae/object/key/secrets/KEY-1 Google.md",
          },
          {
            username: "nopw@example.com",
            password: "",
            label: "비번없음",
            sourceId: "KEY-3",
            sourceTitle: "GitHub",
            sourcePath: "minutiae/object/key/secrets/KEY-3 GitHub.md",
          },
        ],
      },
    );

    const userInput = above.find("atlas-key-username-input");
    const passInput = above.find("atlas-key-password-input");
    userInput.value = "";
    userInput.dispatch("input");
    userInput.focus();
    await flush();

    // Bare Enter with no arrow selection does nothing
    userInput.dispatch("keydown", { key: "Enter", isComposing: false, preventDefault: () => {} });
    expect(passInput.value).toBe("claude-only-pw");

    // IME composition Enter/ArrowDown is ignored
    userInput.dispatch("keydown", {
      key: "ArrowDown",
      isComposing: true,
      preventDefault: () => {},
    });
    userInput.dispatch("keydown", { key: "Enter", isComposing: true, preventDefault: () => {} });
    expect(passInput.value).toBe("claude-only-pw");

    // Explicit ArrowDown -> ArrowDown selects second item (empty password clears stale password)
    userInput.dispatch("keydown", {
      key: "ArrowDown",
      isComposing: false,
      preventDefault: () => {},
    });
    userInput.dispatch("keydown", {
      key: "ArrowDown",
      isComposing: false,
      preventDefault: () => {},
    });
    userInput.dispatch("keydown", { key: "Enter", isComposing: false, preventDefault: () => {} });
    await flush();

    expect(userInput.value).toBe("nopw@example.com");
    expect(passInput.value).toBe("");
    expect(parseKeyBody(bodyWrites[bodyWrites.length - 1]).accounts[0]).toEqual({
      label: "",
      username: "nopw@example.com",
      password: "",
    });
  });

  it("adds multiple accounts, fills from click suggestion, auto-unmasks password on focus, and copies", async () => {
    const { above, bodyWrites, copied } = renderKeyPage(
      ["---", "mnt_object: key", "---"],
      {},
      {
        keyAccounts: [
          {
            username: "me@gmail.com",
            password: "shared-password",
            label: "개인",
            sourceId: "KEY-1",
            sourceTitle: "Google",
            sourcePath: "minutiae/object/key/secrets/KEY-1 Google.md",
          },
        ],
      },
    );

    const addAccountBtn = above
      .find("atlas-key-addbar")
      .all()
      .find((el) => el.text === "+ 아이디 / 비번")!;

    click(addAccountBtn);
    click(addAccountBtn);
    await flush();
    expect(above.findAll("atlas-key-card")).toHaveLength(2);
    expect(bodyWrites).toHaveLength(2);

    const firstUser = above.findAll("atlas-key-username-input")[0];
    const firstPass = above.findAll("atlas-key-password-input")[0];
    firstUser.focus();
    await flush();

    const suggestion = above.find("atlas-key-suggest-item");
    expect(suggestion.text).toContain("me@gmail.com");
    expect(suggestion.text).toContain("KEY-1 · Google");

    suggestion.dispatch("mousedown", { preventDefault: () => {} });
    await flush();
    expect(firstUser.value).toBe("me@gmail.com");
    expect(firstPass.value).toBe("shared-password");

    expect(firstPass.type).toBe("password");
    firstPass.focus();
    expect(firstPass.type).toBe("text");
    firstPass.blur();
    expect(firstPass.type).toBe("password");

    const revealBtn = above.findAll("atlas-key-reveal-btn")[0];
    click(revealBtn);
    expect(firstPass.type).toBe("text");
    firstPass.blur();
    expect(firstPass.type).toBe("text");

    const copyBtns = above.findAll("atlas-key-copy-btn");
    click(copyBtns[1]);
    await flush();
    expect(copied).toEqual(["shared-password"]);
  });

  it("supports multiple OAuth Key links and unlinking", () => {
    let capturedTarget: string | undefined;
    let pickHandler: ((picked: AtlasObject) => void) | null = null;

    const { above, writes, googleObject, githubObject } = renderKeyPage(
      ["---", "mnt_object: key", "---"],
      {},
      {
        onAttachPicker: (_input, target, onPick) => {
          capturedTarget = target;
          pickHandler = onPick;
        },
      },
    );

    expect(above.findAll("atlas-key-oauth-input")).toHaveLength(0);
    const addOAuthBtn = above
      .find("atlas-key-addbar")
      .all()
      .find((el) => el.text === "+ OAuth")!;
    click(addOAuthBtn);

    expect(capturedTarget).toBe("key");
    pickHandler!(googleObject);
    pickHandler!(githubObject);
    expect(writes).toEqual([
      ["mnt_oauth", { kind: "set", value: ["[[KEY-1 Google]]"] }],
      ["mnt_oauth", { kind: "set", value: ["[[KEY-1 Google]]", "[[KEY-3 GitHub]]"] }],
    ]);
    expect(above.findAll("atlas-chip").map((el) => el.text)).toEqual([
      "⚿GoogleKEY-1×",
      "⚿GitHubKEY-3×",
    ]);

    click(above.findAll("atlas-chip-remove")[0]);
    expect(writes[2]).toEqual(["mnt_oauth", { kind: "set", value: ["[[KEY-3 GitHub]]"] }]);
  });

  it("renders API keys in textarea to preserve multi-line values, masks until focused, and copies raw value", async () => {
    const multilineKey = "-----BEGIN KEY-----\nLINE2\n-----END KEY-----";
    const { above, bodyWrites, copied } = renderKeyPage([
      "---",
      "mnt_object: key",
      "---",
      "",
      "```key-api PEM",
      multilineKey,
      "```",
    ]);

    const input = above.find("atlas-key-code-input");
    expect(input.tag).toBe("textarea");
    expect(input.value).toBe("-----B••••••••••••");

    input.focus();
    expect(input.value).toBe(multilineKey);

    const updated = "-----BEGIN KEY-----\nLINE2-EDIT\n-----END KEY-----";
    input.value = updated;
    input.dispatch("input");
    input.blur();
    await flush();
    expect(input.value).toBe("-----B••••••••••••");
    expect(parseKeyBody(bodyWrites[bodyWrites.length - 1]).apiKeys).toEqual([
      { label: "PEM", value: updated },
    ]);

    click(above.find("atlas-key-copy-btn"));
    await flush();
    expect(copied).toEqual([updated]);
  });

  it("preserves .env mask state across adding cards and full page rerenders after edits", async () => {
    const envText = "ANTHROPIC_API_KEY=sk-secret\nCLAUDE_MODEL=sonnet";
    const first = renderKeyPage([
      "---",
      "mnt_object: key",
      "---",
      "",
      "```env Local",
      envText,
      "```",
    ]);

    click(first.above.find("atlas-key-env-mask-btn"));
    expect(first.above.find("atlas-key-env-masked").text).toContain(
      "ANTHROPIC_API_KEY=••••••••••••",
    );

    // Adding another block does NOT unmask the existing .env
    const addApiBtn = first.above
      .find("atlas-key-addbar")
      .all()
      .find((el) => el.text === "+ API Key")!;
    click(addApiBtn);
    await flush();
    expect(first.above.findAll("atlas-key-env-masked")).toHaveLength(1);

    // Focus unmasks for editing, edit + blur saves and re-masks
    first.above.find("atlas-key-env-masked").focus();
    const editor = first.above.find("atlas-key-env-input");
    editor.value = "ANTHROPIC_API_KEY=sk-secret2";
    editor.dispatch("input");
    editor.blur();
    await flush();
    expect(first.above.findAll("atlas-key-env-masked")).toHaveLength(1);

    // Full page rerender (simulating NoteLines -> PageMounter refresh) keeps .env masked
    const second = renderKeyPage([
      "---",
      "mnt_object: key",
      "---",
      "",
      "```env Local",
      "ANTHROPIC_API_KEY=sk-secret2",
      "```",
    ]);
    expect(second.above.findAll("atlas-key-env-masked")).toHaveLength(1);
    expect(second.above.find("atlas-key-env-masked").text).not.toContain("sk-secret2");

    // Copy copies full raw value even while masked
    click(second.above.find("atlas-key-copy-btn"));
    await flush();
    expect(second.copied).toEqual(["ANTHROPIC_API_KEY=sk-secret2"]);

    // Adding a second .env works while keeping first masked
    const addEnvBtn = second.above
      .find("atlas-key-addbar")
      .all()
      .find((el) => el.text === "+ .env")!;
    click(addEnvBtn);
    expect(second.above.findAll("atlas-key-env-masked")).toHaveLength(1);
    expect(second.above.findAll("atlas-key-env-input")).toHaveLength(1);
  });

  it("isolates memo re-renders so blurring memo does not detach credential buttons, and saves on Escape", async () => {
    const { above, renderedMarkdown, bodyWrites } = renderKeyPage([
      "---",
      "mnt_object: key",
      "---",
      "",
      "```key-api Prod",
      "sk-test-123",
      "```",
      "",
      "## 결제",
      "- 매월 1일 갱신",
    ]);

    const copyBtnBefore = above.find("atlas-key-copy-btn");
    expect(renderedMarkdown).toEqual(["## 결제\n- 매월 1일 갱신"]);

    click(above.find("atlas-key-memo-view"));
    const textarea = above.find("atlas-key-memo-input");
    textarea.value = "## 결제\n- 매월 15일 갱신";
    textarea.dispatch("input");

    // Escape during IME composition is ignored
    textarea.dispatch("keydown", { key: "Escape", isComposing: true, preventDefault: () => {} });
    expect(above.findAll("atlas-key-memo-input")).toHaveLength(1);

    // Escape saves and exits edit mode without detaching credential buttons
    textarea.dispatch("keydown", { key: "Escape", isComposing: false, preventDefault: () => {} });
    await flush();

    expect(above.find("atlas-key-copy-btn")).toBe(copyBtnBefore);
    expect(copyBtnBefore.parent).not.toBeNull();
    expect(parseKeyBody(bodyWrites[bodyWrites.length - 1]).memo).toBe("## 결제\n- 매월 15일 갱신");
    expect(renderedMarkdown[renderedMarkdown.length - 1]).toBe("## 결제\n- 매월 15일 갱신");
  });

  it("retries saving on a later blur when writeBody fails", async () => {
    const { above, bodyWrites } = renderKeyPage(
      ["---", "mnt_object: key", "---", "", "```key-api Prod", "sk-1", "```"],
      {},
      { writeBodyResult: false },
    );

    const input = above.find("atlas-key-code-input");
    input.focus();
    input.value = "sk-2";
    input.dispatch("input");
    input.blur();
    await flush();
    expect(bodyWrites).toHaveLength(1);

    // Because the first write returned false, blurring again retries the write
    input.blur();
    await flush();
    expect(bodyWrites).toHaveLength(2);
  });

  it("lists linked OAuth objects in the connected backlinks panel below", () => {
    const { below } = renderKeyPage(["---", "mnt_object: key", "---"], {
      mnt_oauth: ["[[KEY-1 Google]]"],
    });
    expect(below.find("atlas-panel-head").text).toContain("연결1");
    expect(below.find("atlas-chip").text).toBe("⚿GoogleKEY-1");
  });
});
