import { extractNoteBody } from "@minutiae/shared/noteBody";
import { TYPE_LOOKS } from "@minutiae/shared/typeLooks";

import { connectedObjects } from "../../objectGraph";
import { type ObjectRef, refOf } from "../../objectIndex";
import { actionButton, chip, objectChip, panel } from "../blocks";
import {
  type CleanupRegistry,
  type LayoutContext,
  type ModelEnv,
  createCleanupRegistry,
  defineLayout,
} from "../context";
import { addLinkChange, removeLinkChange } from "../fieldEditors";
import { objectHeader } from "../header";
import {
  type KeyAccount,
  type KeyAccountSuggestion,
  type KeyApiKey,
  type KeyDocument,
  type KeyEnv,
  emptyKeyDocument,
  filterAccountSuggestions,
  maskApiKey,
  parseEnvMaskLines,
  parseKeyBody,
  serializeKeyBody,
} from "../keyDocument";
import { parseWikilink, toValueList } from "../wikilink";
import { CREATED_KEY } from "./common";

const OAUTH_KEY = "mnt_oauth";
const COPY_FEEDBACK_MS = 1200;

export interface KeyModel {
  loaded: boolean;
  document: KeyDocument;
  connected: ObjectRef[];
}

export function keyModel({ object, graph, lines }: ModelEnv): KeyModel {
  const loaded = lines !== null;
  const document = loaded ? parseKeyBody(extractNoteBody(lines.join("\n"))) : emptyKeyDocument();
  return {
    loaded,
    document,
    connected: connectedObjects(graph, object.path).map(refOf),
  };
}

function cloneDocument(doc: KeyDocument): KeyDocument {
  return {
    accounts: doc.accounts.map((item) => ({ ...item })),
    apiKeys: doc.apiKeys.map((item) => ({ ...item })),
    envs: doc.envs.map((item) => ({ ...item })),
    memo: doc.memo,
  };
}

type FocusTarget =
  | { kind: "account"; index: number }
  | { kind: "oauth" }
  | { kind: "apiKey"; index: number }
  | { kind: "env"; index: number }
  | { kind: "memo" }
  | null;

function createCopyButton(
  parent: HTMLElement,
  ctx: LayoutContext,
  cleanup: CleanupRegistry,
  getText: () => string,
): HTMLButtonElement {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const clearTimer = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };
  cleanup.add(clearTimer);

  const button = actionButton(parent, {
    label: "복사",
    small: true,
    onClick: () => {
      void ctx.actions.copyText(getText()).then((ok) => {
        if (!ok) return;
        clearTimer();
        button.setText("복사됨");
        button.addClass("is-copied");
        timer = setTimeout(() => {
          timer = null;
          button.setText("복사");
          button.toggleClass("is-copied", false);
        }, COPY_FEEDBACK_MS);
      });
    },
  });
  button.addClass("atlas-key-copy-btn");
  return button;
}

function envTextareaRows(value: string): number {
  const lines = value ? value.split("\n").length : 3;
  return Math.max(3, Math.min(18, lines + 1));
}

function above(ctx: LayoutContext, model: KeyModel, container: HTMLElement): void {
  objectHeader(container, ctx, { hiddenKeys: [CREATED_KEY, OAUTH_KEY] });

  const doc = cloneDocument(model.document);
  let lastSerialized = serializeKeyBody(doc);
  let oauthRaw: unknown = ctx.object.frontmatter[OAUTH_KEY];
  let oauthOpen = toValueList(oauthRaw).length > 0;
  let memoEditing = false;

  const sectionsCleanup = createCleanupRegistry();
  ctx.cleanup.add(() => sectionsCleanup.run());

  let suggestionsPromise: Promise<KeyAccountSuggestion[]> | null = null;
  const loadSuggestions = (): Promise<KeyAccountSuggestion[]> => {
    suggestionsPromise ??= ctx.actions.listKeyAccounts(ctx.object.path).catch(() => []);
    return suggestionsPromise;
  };

  const commitDoc = (): void => {
    if (!model.loaded) return;
    const next = serializeKeyBody(doc);
    if (next === lastSerialized) return;
    lastSerialized = next;
    void ctx.actions.writeBody(ctx.object, next);
  };

  const addBar = container.createDiv({ cls: "atlas-key-addbar" });
  actionButton(addBar, {
    label: "+ 아이디 / 비번",
    disabled: !model.loaded,
    onClick: () => {
      doc.accounts.push({ label: "", username: "", password: "" });
      commitDoc();
      renderSections({ kind: "account", index: doc.accounts.length - 1 });
    },
  });
  actionButton(addBar, {
    label: "+ OAuth",
    disabled: !model.loaded,
    onClick: () => {
      oauthOpen = true;
      renderSections({ kind: "oauth" });
    },
  });
  actionButton(addBar, {
    label: "+ API Key",
    disabled: !model.loaded,
    onClick: () => {
      doc.apiKeys.push({ label: "", value: "" });
      commitDoc();
      renderSections({ kind: "apiKey", index: doc.apiKeys.length - 1 });
    },
  });
  actionButton(addBar, {
    label: "+ .env",
    disabled: !model.loaded,
    onClick: () => {
      doc.envs.push({ label: "", value: "" });
      commitDoc();
      renderSections({ kind: "env", index: doc.envs.length - 1 });
    },
  });

  const sectionsHost = container.createDiv({ cls: "atlas-key-sections" });

  function renderAccountCard(
    parent: HTMLElement,
    account: KeyAccount,
    index: number,
    autoFocus: boolean,
  ): void {
    const card = parent.createDiv({ cls: "atlas-key-card" });
    const head = card.createDiv({ cls: "atlas-key-card-head" });
    const labelInput = head.createEl("input", {
      cls: "atlas-key-label-input",
      type: "text",
      value: account.label,
      placeholder: "구분 라벨 (예: 개인, 회사)",
    });
    labelInput.addEventListener("input", () => {
      account.label = labelInput.value;
    });
    labelInput.addEventListener("blur", commitDoc);
    labelInput.addEventListener("change", commitDoc);

    const deleteBtn = actionButton(head, {
      label: "삭제",
      small: true,
      onClick: () => {
        doc.accounts.splice(index, 1);
        commitDoc();
        renderSections(null);
      },
    });
    deleteBtn.addClass("atlas-key-ghost-btn", "is-danger");

    const body = card.createDiv({ cls: "atlas-key-account-body" });

    const userRow = body.createDiv({ cls: "atlas-key-field-row" });
    userRow.createSpan({ cls: "atlas-key-field-label", text: "아이디" });
    const userWrap = userRow.createDiv({ cls: "atlas-key-input-wrap" });
    const userInput = userWrap.createEl("input", {
      cls: "atlas-key-input atlas-key-username-input",
      type: "text",
      value: account.username,
      placeholder: "직접 입력 또는 기존 Key 계정 선택",
    });

    const passRow = body.createDiv({ cls: "atlas-key-field-row" });
    passRow.createSpan({ cls: "atlas-key-field-label", text: "비밀번호" });
    const passWrap = passRow.createDiv({ cls: "atlas-key-input-wrap" });
    let pinnedReveal = false;
    const passInput = passWrap.createEl("input", {
      cls: "atlas-key-input atlas-key-password-input",
      type: "password",
      value: account.password,
      placeholder: "비밀번호 입력",
    });

    let suggestPop: HTMLElement | null = null;
    let activeSuggestion = -1;
    let currentMatches: KeyAccountSuggestion[] = [];
    let suggestRequest = 0;

    const closeSuggest = (): void => {
      suggestRequest += 1;
      if (suggestPop) {
        suggestPop.remove();
        suggestPop = null;
      }
      currentMatches = [];
      activeSuggestion = -1;
    };
    sectionsCleanup.add(closeSuggest);

    const applySuggestion = (picked: KeyAccountSuggestion): void => {
      account.username = picked.username;
      userInput.value = picked.username;
      if (picked.password) {
        account.password = picked.password;
        passInput.value = picked.password;
      }
      closeSuggest();
      commitDoc();
    };

    const drawSuggest = (matches: KeyAccountSuggestion[]): void => {
      if (suggestPop) {
        suggestPop.remove();
        suggestPop = null;
      }
      currentMatches = matches;
      activeSuggestion = matches.length > 0 ? 0 : -1;
      if (matches.length === 0) return;

      const pop = userWrap.createDiv({ cls: "atlas-key-suggest" });
      pop.createDiv({
        cls: "atlas-key-suggest-head",
        text: "다른 Key 계정 (선택 시 아이디·비번 채움)",
      });
      matches.forEach((item, matchIndex) => {
        const option = pop.createEl("button", {
          cls:
            matchIndex === activeSuggestion
              ? "atlas-key-suggest-item is-selected"
              : "atlas-key-suggest-item",
          type: "button",
        });
        option.createSpan({ cls: "atlas-key-suggest-main", text: item.username });
        const meta = [item.sourceId, item.sourceTitle, item.label].filter(Boolean).join(" · ");
        option.createSpan({ cls: "atlas-key-suggest-meta", text: meta });
        option.addEventListener("mousedown", (event) => {
          event.preventDefault();
          applySuggestion(item);
        });
      });
      suggestPop = pop;
    };

    const syncSelectedClass = (): void => {
      if (!suggestPop) return;
      const items = Array.from(suggestPop.children).filter((child) =>
        child.hasClass("atlas-key-suggest-item"),
      );
      items.forEach((el, at) => el.toggleClass("is-selected", at === activeSuggestion));
    };

    const openSuggest = (): void => {
      const requestId = ++suggestRequest;
      void loadSuggestions().then((all) => {
        if (requestId !== suggestRequest) return;
        drawSuggest(filterAccountSuggestions(all, userInput.value));
      });
    };

    userInput.addEventListener("focus", openSuggest);
    userInput.addEventListener("input", () => {
      account.username = userInput.value;
      openSuggest();
    });
    userInput.addEventListener("keydown", (event) => {
      if (!suggestPop || currentMatches.length === 0) return;
      if (event.key === "ArrowDown") {
        event.preventDefault();
        activeSuggestion = (activeSuggestion + 1) % currentMatches.length;
        syncSelectedClass();
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        activeSuggestion = (activeSuggestion - 1 + currentMatches.length) % currentMatches.length;
        syncSelectedClass();
      } else if (event.key === "Enter" && activeSuggestion >= 0) {
        event.preventDefault();
        applySuggestion(currentMatches[activeSuggestion]);
      } else if (event.key === "Escape") {
        event.preventDefault();
        closeSuggest();
      }
    });
    userInput.addEventListener("blur", () => {
      closeSuggest();
      commitDoc();
    });
    userInput.addEventListener("change", commitDoc);

    const userActions = userRow.createDiv({ cls: "atlas-key-row-actions" });
    createCopyButton(userActions, ctx, sectionsCleanup, () => account.username);

    passInput.addEventListener("focus", () => {
      passInput.type = "text";
    });
    passInput.addEventListener("input", () => {
      account.password = passInput.value;
    });
    passInput.addEventListener("blur", () => {
      if (!pinnedReveal) passInput.type = "password";
      commitDoc();
    });
    passInput.addEventListener("change", commitDoc);

    const passActions = passRow.createDiv({ cls: "atlas-key-row-actions" });
    const revealBtn = actionButton(passActions, {
      label: "보기",
      small: true,
      onClick: () => {
        pinnedReveal = !pinnedReveal;
        passInput.type = pinnedReveal ? "text" : "password";
        revealBtn.setText(pinnedReveal ? "가리기" : "보기");
      },
    });
    revealBtn.addClass("atlas-key-ghost-btn", "atlas-key-reveal-btn");
    createCopyButton(passActions, ctx, sectionsCleanup, () => account.password);

    if (autoFocus) userInput.focus();
  }

  function renderOAuthSection(autoFocus: boolean): void {
    const oauthList = toValueList(oauthRaw);
    if (!oauthOpen && oauthList.length === 0) return;

    const { body } = panel(sectionsHost, { title: "OAuth 연결", count: oauthList.length });
    const row = body.createDiv({ cls: "atlas-key-oauth-row" });

    oauthList.forEach((item, index) => {
      const link = parseWikilink(item);
      if (!link) {
        chip(row, { label: String(item) });
        return;
      }
      const target = ctx.actions.resolveObject(link.linktext, ctx.object.path);
      const element = chip(row, {
        label: target?.title ?? link.alias ?? link.linktext,
        id: target?.id ?? null,
        glyph: target ? TYPE_LOOKS[target.type].glyph : TYPE_LOOKS.key.glyph,
        onOpen: (newLeaf) =>
          target
            ? ctx.actions.openObject(target.path, newLeaf)
            : ctx.actions.openLink(link.linktext, ctx.object.path, newLeaf),
      });
      const remove = element.createSpan({ cls: "atlas-chip-remove", text: "×" });
      remove.setAttr("role", "button");
      remove.setAttr("aria-label", "Remove OAuth link");
      remove.addEventListener("click", (event) => {
        event.stopPropagation();
        const change = removeLinkChange(oauthRaw, index, true);
        oauthRaw = change.kind === "set" ? change.value : undefined;
        if (toValueList(oauthRaw).length === 0) oauthOpen = false;
        void ctx.actions.writeField(ctx.object, OAUTH_KEY, change);
        renderSections(null);
      });
    });

    const pickerInput = row.createEl("input", {
      cls: "atlas-input atlas-link-input atlas-key-oauth-input",
      type: "text",
      placeholder: "Key 연결 (Google, GitHub...)",
    });
    const disposePicker = ctx.actions.attachObjectPicker(pickerInput, "key", (picked) => {
      const linktext = ctx.actions.linktextFor(picked.path, ctx.object.path);
      const change = addLinkChange(oauthRaw, linktext, true);
      if (change.kind !== "set") return;
      oauthRaw = change.value;
      void ctx.actions.writeField(ctx.object, OAUTH_KEY, change);
      renderSections({ kind: "oauth" });
    });
    sectionsCleanup.add(disposePicker);

    if (autoFocus) pickerInput.focus();
  }

  function renderApiKeyCard(
    parent: HTMLElement,
    item: KeyApiKey,
    index: number,
    autoFocus: boolean,
  ): void {
    const card = parent.createDiv({ cls: "atlas-key-card" });
    const head = card.createDiv({ cls: "atlas-key-card-head" });
    const labelInput = head.createEl("input", {
      cls: "atlas-key-label-input",
      type: "text",
      value: item.label,
      placeholder: "키 이름 (예: Production, CI)",
    });
    labelInput.addEventListener("input", () => {
      item.label = labelInput.value;
    });
    labelInput.addEventListener("blur", commitDoc);
    labelInput.addEventListener("change", commitDoc);

    let pinnedReveal = false;
    let focused = false;
    const well = card.createDiv({ cls: "atlas-key-code-well" });
    const valueInput = well.createEl("input", {
      cls: "atlas-key-code-input",
      type: "text",
      placeholder: "API Key 입력",
    });

    const syncDisplay = (): void => {
      valueInput.value = focused || pinnedReveal ? item.value : maskApiKey(item.value);
    };
    syncDisplay();

    valueInput.addEventListener("focus", () => {
      focused = true;
      valueInput.value = item.value;
    });
    valueInput.addEventListener("input", () => {
      item.value = valueInput.value;
    });
    valueInput.addEventListener("blur", () => {
      focused = false;
      commitDoc();
      syncDisplay();
    });
    valueInput.addEventListener("change", commitDoc);

    const revealBtn = actionButton(head, {
      label: "보기",
      small: true,
      onClick: () => {
        pinnedReveal = !pinnedReveal;
        revealBtn.setText(pinnedReveal ? "가리기" : "보기");
        syncDisplay();
      },
    });
    revealBtn.addClass("atlas-key-ghost-btn", "atlas-key-reveal-btn");
    createCopyButton(head, ctx, sectionsCleanup, () => item.value);

    const deleteBtn = actionButton(head, {
      label: "삭제",
      small: true,
      onClick: () => {
        doc.apiKeys.splice(index, 1);
        commitDoc();
        renderSections(null);
      },
    });
    deleteBtn.addClass("atlas-key-ghost-btn", "is-danger");

    if (autoFocus) valueInput.focus();
  }

  function renderEnvCard(
    parent: HTMLElement,
    item: KeyEnv,
    index: number,
    autoFocus: boolean,
  ): void {
    const card = parent.createDiv({ cls: "atlas-key-card" });
    const head = card.createDiv({ cls: "atlas-key-card-head" });
    const labelInput = head.createEl("input", {
      cls: "atlas-key-label-input",
      type: "text",
      value: item.label,
      placeholder: "환경 이름 (예: Local, Staging, Prod)",
    });
    labelInput.addEventListener("input", () => {
      item.label = labelInput.value;
    });
    labelInput.addEventListener("blur", commitDoc);
    labelInput.addEventListener("change", commitDoc);

    let masked = false;
    const well = card.createDiv({ cls: "atlas-key-code-well" });

    const mountEditor = (reMaskOnBlur: boolean): HTMLTextAreaElement => {
      well.empty();
      const textarea = well.createEl("textarea", {
        cls: "atlas-key-env-input",
        value: item.value,
        placeholder: "KEY=value\nANOTHER_KEY=value",
      });
      textarea.rows = envTextareaRows(item.value);
      textarea.addEventListener("input", () => {
        item.value = textarea.value;
        textarea.rows = envTextareaRows(item.value);
      });
      textarea.addEventListener("blur", () => {
        commitDoc();
        if (reMaskOnBlur && masked) mountMaskedView();
      });
      textarea.addEventListener("change", commitDoc);
      return textarea;
    };

    const mountMaskedView = (): void => {
      well.empty();
      const view = well.createDiv({ cls: "atlas-key-env-masked" });
      view.tabIndex = 0;
      const lines = parseEnvMaskLines(item.value);
      if (lines.length === 0) {
        view.createSpan({ cls: "atlas-key-env-comment", text: "KEY=value" });
      } else {
        for (const parsed of lines) {
          const lineEl = view.createDiv({ cls: "atlas-key-env-line" });
          if (parsed.kind === "blank") {
            lineEl.setText(" ");
          } else if (parsed.kind === "comment") {
            lineEl.createSpan({ cls: "atlas-key-env-comment", text: parsed.text });
          } else if (parsed.kind === "pair") {
            lineEl.createSpan({ cls: "atlas-key-env-key", text: parsed.key });
            lineEl.createSpan({ cls: "atlas-key-env-eq", text: "=" });
            if (parsed.hasValue) {
              lineEl.createSpan({ cls: "atlas-key-env-val", text: "••••••••••••" });
            }
          } else {
            lineEl.setText(parsed.text);
          }
        }
      }
      const openEditor = () => {
        const textarea = mountEditor(true);
        textarea.focus();
      };
      view.addEventListener("focus", openEditor);
      view.addEventListener("click", openEditor);
    };

    const maskBtn = actionButton(head, {
      label: "값 가리기",
      small: true,
      onClick: () => {
        masked = !masked;
        maskBtn.setText(masked ? "값 보기" : "값 가리기");
        if (masked) mountMaskedView();
        else mountEditor(false);
      },
    });
    maskBtn.addClass("atlas-key-ghost-btn", "atlas-key-env-mask-btn");
    createCopyButton(head, ctx, sectionsCleanup, () => item.value);

    const deleteBtn = actionButton(head, {
      label: "삭제",
      small: true,
      onClick: () => {
        doc.envs.splice(index, 1);
        commitDoc();
        renderSections(null);
      },
    });
    deleteBtn.addClass("atlas-key-ghost-btn", "is-danger");

    const editor = mountEditor(false);
    if (autoFocus) editor.focus();
  }

  function renderMemoSection(autoFocus: boolean): void {
    const { body } = panel(sectionsHost, {
      title: "메모",
      actions: (header) => {
        const toggle = actionButton(header, {
          label: memoEditing ? "완료" : "편집",
          small: true,
          onClick: () => {
            if (memoEditing) commitDoc();
            memoEditing = !memoEditing;
            renderSections(memoEditing ? { kind: "memo" } : null);
          },
        });
        toggle.addEventListener("mousedown", (event) => {
          if (memoEditing) event.preventDefault();
        });
        toggle.addClass("atlas-key-memo-toggle");
      },
    });

    if (memoEditing) {
      const previousMemo = doc.memo;
      const textarea = body.createEl("textarea", {
        cls: "atlas-key-memo-input",
        value: doc.memo,
        placeholder: "자유 메모 작성 (Obsidian 마크다운 서식 지원)...",
      });
      textarea.rows = envTextareaRows(doc.memo);
      let cancelled = false;
      textarea.addEventListener("input", () => {
        doc.memo = textarea.value;
        textarea.rows = envTextareaRows(doc.memo);
      });
      textarea.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          cancelled = true;
          doc.memo = previousMemo;
          memoEditing = false;
          renderSections(null);
        } else if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
          event.preventDefault();
          doc.memo = textarea.value;
          commitDoc();
          memoEditing = false;
          renderSections(null);
        }
      });
      textarea.addEventListener("blur", () => {
        if (cancelled) return;
        doc.memo = textarea.value;
        commitDoc();
        memoEditing = false;
        renderSections(null);
      });
      if (autoFocus) textarea.focus();
      return;
    }

    if (doc.memo.trim()) {
      const view = body.createDiv({ cls: "atlas-key-memo-view" });
      sectionsCleanup.add(ctx.actions.renderMarkdown(view, doc.memo, ctx.object.path));
      view.addEventListener("click", (event) => {
        const target = event.target as HTMLElement | null;
        if (typeof target?.closest === "function" && target.closest("a")) return;
        memoEditing = true;
        renderSections({ kind: "memo" });
      });
    } else {
      const placeholder = body.createDiv({
        cls: "atlas-key-memo-placeholder",
        text: "클릭해서 메모 작성 (Obsidian 마크다운 서식 지원)",
      });
      placeholder.setAttr("role", "button");
      placeholder.tabIndex = 0;
      const enterEdit = () => {
        memoEditing = true;
        renderSections({ kind: "memo" });
      };
      placeholder.addEventListener("click", enterEdit);
      placeholder.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        enterEdit();
      });
    }
  }

  function renderSections(focusTarget: FocusTarget): void {
    sectionsCleanup.run();
    sectionsHost.empty();

    if (!model.loaded) {
      sectionsHost.createDiv({ cls: "atlas-empty", text: "불러오는 중..." });
      return;
    }

    const hasCredentials =
      doc.accounts.length > 0 ||
      oauthOpen ||
      toValueList(oauthRaw).length > 0 ||
      doc.apiKeys.length > 0 ||
      doc.envs.length > 0;

    if (!hasCredentials) {
      sectionsHost.createDiv({
        cls: "atlas-key-empty",
        text: "등록된 항목이 없다. 위 버튼으로 아이디·비번, OAuth, API Key, .env를 추가할 수 있다.",
      });
    }

    if (doc.accounts.length > 0) {
      const { body } = panel(sectionsHost, {
        title: "아이디 / 비밀번호",
        count: doc.accounts.length,
      });
      const stack = body.createDiv({ cls: "atlas-key-stack" });
      doc.accounts.forEach((account, index) =>
        renderAccountCard(
          stack,
          account,
          index,
          focusTarget?.kind === "account" && focusTarget.index === index,
        ),
      );
    }

    renderOAuthSection(focusTarget?.kind === "oauth");

    if (doc.apiKeys.length > 0) {
      const { body } = panel(sectionsHost, { title: "API Keys", count: doc.apiKeys.length });
      const stack = body.createDiv({ cls: "atlas-key-stack" });
      doc.apiKeys.forEach((item, index) =>
        renderApiKeyCard(
          stack,
          item,
          index,
          focusTarget?.kind === "apiKey" && focusTarget.index === index,
        ),
      );
    }

    if (doc.envs.length > 0) {
      const { body } = panel(sectionsHost, { title: ".env", count: doc.envs.length });
      const stack = body.createDiv({ cls: "atlas-key-stack" });
      doc.envs.forEach((item, index) =>
        renderEnvCard(
          stack,
          item,
          index,
          focusTarget?.kind === "env" && focusTarget.index === index,
        ),
      );
    }

    renderMemoSection(focusTarget?.kind === "memo");
  }

  renderSections(null);
}

function below(ctx: LayoutContext, model: KeyModel, container: HTMLElement): void {
  const { body } = panel(container, { title: "연결", count: model.connected.length });
  body.addClass("atlas-row");
  if (model.connected.length === 0) chip(body, { label: "연결된 객체 없음" });
  for (const ref of model.connected) objectChip(body, ref, ctx.actions.openObject);
}

export const keyLayout = defineLayout<KeyModel>({
  collapseBody: true,
  readsNote: true,
  model: keyModel,
  above,
  below,
});
