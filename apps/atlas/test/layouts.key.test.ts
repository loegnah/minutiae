import { describe, expect, it } from "bun:test";

import type { AtlasObject } from "../src/objectIndex";
import { parseKeyBody } from "../src/page/keyDocument";
import { keyLayout } from "../src/page/layouts/key";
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
  const oauthLinks = Array.isArray(frontmatter.mnt_oauth)
    ? frontmatter.mnt_oauth.map((raw) => String(raw).replace(/^\[\[|\]\]$/g, ""))
    : [];
  const claude = note("key", "KEY-2 Claude", {
    fields: frontmatter,
    links: oauthLinks.length > 0 ? { mnt_oauth: oauthLinks } : undefined,
  });
  const { graph } = setup([google, claude]);
  const object = graph.index.get(claude.path)!;
  const googleObject = graph.index.get(google.path)!;
  const prepared = keyLayout.prepare({ object, graph, lines });
  const fake = makeContext(object, {
    resolveObject: (linktext) => (linktext.includes("KEY-1") ? googleObject : null),
    ...options,
  });
  const above = fakeRoot();
  const below = fakeRoot();
  prepared.above(fake.ctx, above);
  prepared.below(fake.ctx, below);
  return { above, below, object, googleObject, ...fake };
}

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

  it("adds multiple accounts, suggests existing Key accounts, auto-unmasks password on focus, and copies", async () => {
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
    expect(above.findAll("atlas-key-card")).toHaveLength(2);
    expect(bodyWrites).toHaveLength(2);

    // Focus username on first card -> suggestion dropdown appears
    const firstUser = above.findAll("atlas-key-username-input")[0];
    const firstPass = above.findAll("atlas-key-password-input")[0];
    firstUser.focus();
    await flush();

    const suggestion = above.find("atlas-key-suggest-item");
    expect(suggestion.text).toContain("me@gmail.com");
    expect(suggestion.text).toContain("KEY-1 · Google");

    suggestion.dispatch("mousedown", { preventDefault: () => {} });
    expect(firstUser.value).toBe("me@gmail.com");
    expect(firstPass.value).toBe("shared-password");

    const latestDoc = parseKeyBody(bodyWrites[bodyWrites.length - 1]);
    expect(latestDoc.accounts).toHaveLength(2);
    expect(latestDoc.accounts[0]).toEqual({
      label: "",
      username: "me@gmail.com",
      password: "shared-password",
    });

    // Password is masked by default, auto-unmasks on focus, and re-masks on blur
    expect(firstPass.type).toBe("password");
    firstPass.focus();
    expect(firstPass.type).toBe("text");
    firstPass.blur();
    expect(firstPass.type).toBe("password");

    // Manual reveal toggle keeps it unmasked after blur
    const revealBtn = above.findAll("atlas-key-reveal-btn")[0];
    click(revealBtn);
    expect(firstPass.type).toBe("text");
    firstPass.blur();
    expect(firstPass.type).toBe("text");

    // Copy password copies the real secret
    const copyBtns = above.findAll("atlas-key-copy-btn");
    click(copyBtns[1]);
    await flush();
    expect(copied).toEqual(["shared-password"]);
  });

  it("adds OAuth section on click, attaches key-only picker, and links/unlinks Key objects", () => {
    let capturedTarget: string | undefined;
    let pickHandler: ((picked: AtlasObject) => void) | null = null;

    const { above, writes, googleObject } = renderKeyPage(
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

    expect(above.findAll("atlas-key-oauth-input")).toHaveLength(1);
    expect(capturedTarget).toBe("key");

    pickHandler!(googleObject);
    expect(writes).toEqual([["mnt_oauth", { kind: "set", value: ["[[KEY-1 Google]]"] }]]);
    expect(above.findAll("atlas-chip").map((el) => el.text)).toContain("⚿GoogleKEY-1×");

    const removeBtn = above.find("atlas-chip-remove");
    click(removeBtn);
    expect(writes[1]).toEqual(["mnt_oauth", { kind: "clear" }]);
  });

  it("masks API keys until focused, supports multiple API keys, and copies unmasked value", async () => {
    const { above, bodyWrites, copied } = renderKeyPage([
      "---",
      "mnt_object: key",
      "---",
      "",
      "```key-api Production",
      "sk-ant-api03-secretvalue12345",
      "```",
    ]);

    const input = above.find("atlas-key-code-input");
    expect(input.value).toBe("sk-ant••••••••••••");

    // Focus unmasks automatically
    input.focus();
    expect(input.value).toBe("sk-ant-api03-secretvalue12345");

    // Edit & blur re-masks and saves
    input.value = "sk-ant-api03-updated99999";
    input.dispatch("input");
    input.blur();
    expect(input.value).toBe("sk-ant••••••••••••");
    expect(parseKeyBody(bodyWrites[bodyWrites.length - 1]).apiKeys).toEqual([
      { label: "Production", value: "sk-ant-api03-updated99999" },
    ]);

    // Copy copies full unmasked value
    click(above.find("atlas-key-copy-btn"));
    await flush();
    expect(copied).toEqual(["sk-ant-api03-updated99999"]);

    // Add a second API key
    const addApiBtn = above
      .find("atlas-key-addbar")
      .all()
      .find((el) => el.text === "+ API Key")!;
    click(addApiBtn);
    expect(above.findAll("atlas-key-code-input")).toHaveLength(2);
  });

  it("renders .env codeblock with value-mask toggle, focus-to-unmask, and full copy", async () => {
    const envText = "ANTHROPIC_API_KEY=sk-secret\nCLAUDE_MODEL=sonnet";
    const { above, copied } = renderKeyPage([
      "---",
      "mnt_object: key",
      "---",
      "",
      "```env Local",
      envText,
      "```",
    ]);

    expect(above.find("atlas-key-env-input").value).toBe(envText);

    // Mask values while keeping keys readable
    click(above.find("atlas-key-env-mask-btn"));
    const maskedView = above.find("atlas-key-env-masked");
    expect(maskedView.text).toContain("ANTHROPIC_API_KEY=••••••••••••");
    expect(maskedView.text).not.toContain("sk-secret");

    // Focusing masked view switches back to editable unmasked textarea
    maskedView.focus();
    const editor = above.find("atlas-key-env-input");
    expect(editor.value).toBe(envText);

    // Blur re-masks
    editor.blur();
    expect(above.findAll("atlas-key-env-masked")).toHaveLength(1);

    // Copy copies full raw .env even while masked
    click(above.find("atlas-key-copy-btn"));
    await flush();
    expect(copied).toEqual([envText]);
  });

  it("renders memo via Obsidian MarkdownRenderer in view mode and toggles to textarea on click", () => {
    const { above, renderedMarkdown, bodyWrites } = renderKeyPage([
      "---",
      "mnt_object: key",
      "---",
      "",
      "## 결제",
      "- 매월 1일 갱신",
    ]);

    expect(renderedMarkdown).toEqual(["## 결제\n- 매월 1일 갱신"]);
    const memoView = above.find("atlas-key-memo-view");
    click(memoView);

    const textarea = above.find("atlas-key-memo-input");
    expect(textarea.value).toBe("## 결제\n- 매월 1일 갱신");
    textarea.value = "## 결제\n- 매월 15일 갱신";
    textarea.dispatch("input");
    textarea.blur();

    expect(bodyWrites[bodyWrites.length - 1]).toBe("## 결제\n- 매월 15일 갱신");
    expect(renderedMarkdown[renderedMarkdown.length - 1]).toBe("## 결제\n- 매월 15일 갱신");
  });

  it("lists linked OAuth objects in the connected backlinks panel below", () => {
    const { below } = renderKeyPage(["---", "mnt_object: key", "---"], {
      mnt_oauth: ["[[KEY-1 Google]]"],
    });
    expect(below.find("atlas-panel-head").text).toContain("연결1");
    expect(below.find("atlas-chip").text).toBe("⚿GoogleKEY-1");
  });
});
