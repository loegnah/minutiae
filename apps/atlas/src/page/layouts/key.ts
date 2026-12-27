import { extractNoteBody } from "@minutiae/shared/noteBody";
import { canonicalObjectPath } from "@minutiae/shared/objectFolders";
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

interface KeyViewState {
  maskedEnvs: Set<number>;
  revealedAccounts: Set<number>;
  revealedApiKeys: Set<number>;
}

const keyViewStates = new Map<string, KeyViewState>();

function viewStateFor(path: string): KeyViewState {
  const key = canonicalObjectPath(path, "key");
  let state = keyViewStates.get(key);
  if (!state) {
    state = {
      maskedEnvs: new Set(),
      revealedAccounts: new Set(),
      revealedApiKeys: new Set(),
    };
    keyViewStates.set(key, state);
  }
  return state;
}

function shiftRemovedIndex(indices: Set<number>, removed: number): void {
  const next = new Set<number>();
  for (const index of indices) {
    if (index < removed) next.add(index);
    else if (index > removed) next.add(index - 1);
  }
  indices.clear();
  for (const index of next) indices.add(index);
}

/** Resets in-memory mask/reveal view state; intended for test isolation. */
export function clearKeyViewStates(): void {
  keyViewStates.clear();
}

export interface KeyModel {
  loaded: boolean;
  rawBody: string;
  document: KeyDocument;
  connected: ObjectRef[];
}

export function keyModel({ object, graph, lines }: ModelEnv): KeyModel {
  const loaded = lines !== null;
  const rawBody = loaded ? extractNoteBody(lines.join("\n")) : "";
  const document = loaded ? parseKeyBody(rawBody) : emptyKeyDocument();
  return {
    loaded,
    rawBody,
    document,
    connected: connectedObjects(graph, object.path).map(refOf),
  };
}

function cloneDocument(doc: KeyDocument): KeyDocument {
  return {
    accounts: doc.accounts.map((item) => ({
      ...item,
      ...(item.extraLines ? { extraLines: [...item.extraLines] } : {}),
    })),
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
  | null;

function createCopyButton(
  parent: HTMLElement,
  ctx: LayoutContext,
  cleanup: CleanupRegistry,
  getText: () => string,
): HTMLButtonElement {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;
  const clearTimer = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };
  cleanup.add(() => {
    disposed = true;
    clearTimer();
  });

  const button = actionButton(parent, {
    label: "복사",
    small: true,
    onClick: () => {
      void ctx.actions.copyText(getText()).then((ok) => {
        if (!ok || disposed) return;
        clearTimer();
        button.setText("복사됨");
        button.addClass("is-copied");
        timer = setTimeout(() => {
          timer = null;
          if (disposed) return;
          button.setText("복사");
          button.toggleClass("is-copied", false);
        }, COPY_FEEDBACK_MS);
      });
    },
  });
  button.addClass("atlas-key-copy-btn");
  return button;
}

function textareaRows(value: string, minRows: number, maxRows: number): number {
  const lines = value ? value.split("\n").length : minRows;
  return Math.max(minRows, Math.min(maxRows, lines));
}

function above(ctx: LayoutContext, model: KeyModel, container: HTMLElement): void {
  objectHeader(container, ctx, { hiddenKeys: [CREATED_KEY, OAUTH_KEY] });

  const viewState = viewStateFor(ctx.object.path);
  const doc = cloneDocument(model.document);
  let lastWritten = model.rawBody;
  let queuedTarget = serializeKeyBody(doc);
  let writeInFlight: Promise<void> = Promise.resolve();
  let oauthRaw: unknown = ctx.object.frontmatter[OAUTH_KEY];
  let oauthOpen = toValueList(oauthRaw).length > 0;
  let memoEditing = false;

  const credentialsCleanup = createCleanupRegistry();
  const memoCleanup = createCleanupRegistry();
  ctx.cleanup.add(() => {
    credentialsCleanup.run();
    memoCleanup.run();
  });

  let suggestionsPromise: Promise<KeyAccountSuggestion[]> | null = null;
  const loadSuggestions = (): Promise<KeyAccountSuggestion[]> => {
    suggestionsPromise ??= ctx.actions.listKeyAccounts(ctx.object.path).catch(() => []);
    return suggestionsPromise;
  };

  const commitDoc = (): void => {
    if (!model.loaded) return;
    const next = serializeKeyBody(doc);
    if (next === queuedTarget) return;
    queuedTarget = next;
    writeInFlight = writeInFlight.then(async () => {
      const ok = await ctx.actions.writeBody(ctx.object, next, lastWritten);
      if (ok) {
        lastWritten = next;
      } else if (queuedTarget === next) {
        queuedTarget = lastWritten;
      }
    });
  };

  const addBar = container.createDiv({ cls: "atlas-key-addbar" });
  actionButton(addBar, {
    label: "+ 아이디 / 비번",
    disabled: !model.loaded,
    onClick: () => {
      doc.accounts.push({ label: "", username: "", password: "" });
      commitDoc();
      renderCredentials({ kind: "account", index: doc.accounts.length - 1 });
    },
  });
  actionButton(addBar, {
    label: "+ OAuth",
    disabled: !model.loaded,
    onClick: () => {
      oauthOpen = true;
      renderCredentials({ kind: "oauth" });
    },
  });
  actionButton(addBar, {
    label: "+ API Key",
    disabled: !model.loaded,
    onClick: () => {
      doc.apiKeys.push({ label: "", value: "" });
      commitDoc();
      renderCredentials({ kind: "apiKey", index: doc.apiKeys.length - 1 });
    },
  });
  actionButton(addBar, {
    label: "+ .env",
    disabled: !model.loaded,
    onClick: () => {
      doc.envs.push({ label: "", value: "" });
      commitDoc();
      renderCredentials({ kind: "env", index: doc.envs.length - 1 });
    },
  });

  const credentialsHost = container.createDiv({ cls: "atlas-key-sections" });
  const memoHost = container.createDiv({ cls: "atlas-key-memo-host" });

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
        shiftRemovedIndex(viewState.revealedAccounts, index);
        commitDoc();
        renderCredentials(null);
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
    let pinnedReveal = viewState.revealedAccounts.has(index);
    const passInput = passWrap.createEl("input", {
      cls: "atlas-key-input atlas-key-password-input",
      type: pinnedReveal ? "text" : "password",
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
    credentialsCleanup.add(closeSuggest);

    const applySuggestion = (picked: KeyAccountSuggestion): void => {
      account.username = picked.username;
      userInput.value = picked.username;
      account.password = picked.password;
      passInput.value = picked.password;
      closeSuggest();
      commitDoc();
    };

    const drawSuggest = (matches: KeyAccountSuggestion[]): void => {
      if (suggestPop) {
        suggestPop.remove();
        suggestPop = null;
      }
      currentMatches = matches;
      activeSuggestion = -1;
      if (matches.length === 0) return;

      const pop = userWrap.createDiv({ cls: "atlas-key-suggest" });
      pop.createDiv({
        cls: "atlas-key-suggest-head",
        text: "다른 Key 계정 (선택 시 아이디·비번 채움)",
      });
      matches.forEach((item) => {
        const option = pop.createEl("button", {
          cls: "atlas-key-suggest-item",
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
      if (event.isComposing || !suggestPop || currentMatches.length === 0) return;
      if (event.key === "ArrowDown") {
        event.preventDefault();
        activeSuggestion = (activeSuggestion + 1) % currentMatches.length;
        syncSelectedClass();
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        activeSuggestion = activeSuggestion <= 0 ? currentMatches.length - 1 : activeSuggestion - 1;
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
    createCopyButton(userActions, ctx, credentialsCleanup, () => account.username);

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
      label: pinnedReveal ? "가리기" : "보기",
      small: true,
      onClick: () => {
        pinnedReveal = !pinnedReveal;
        if (pinnedReveal) viewState.revealedAccounts.add(index);
        else viewState.revealedAccounts.delete(index);
        passInput.type = pinnedReveal ? "text" : "password";
        revealBtn.setText(pinnedReveal ? "가리기" : "보기");
      },
    });
    revealBtn.addClass("atlas-key-ghost-btn", "atlas-key-reveal-btn");
    createCopyButton(passActions, ctx, credentialsCleanup, () => account.password);

    if (autoFocus) userInput.focus();
  }

  function renderOAuthSection(autoFocus: boolean): void {
    const oauthList = toValueList(oauthRaw);
    if (!oauthOpen && oauthList.length === 0) return;

    const { body } = panel(credentialsHost, { title: "OAuth 연결", count: oauthList.length });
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
        renderCredentials(null);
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
      renderCredentials({ kind: "oauth" });
    });
    credentialsCleanup.add(disposePicker);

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

    let pinnedReveal = viewState.revealedApiKeys.has(index);
    let focused = false;
    const well = card.createDiv({ cls: "atlas-key-code-well" });
    // Textarea preserves multi-line secrets such as PEM keys or JSON credentials.
    const valueInput = well.createEl("textarea", {
      cls: "atlas-key-code-input",
      placeholder: "API Key 입력",
    });

    const syncDisplay = (): void => {
      const shown = focused || pinnedReveal ? item.value : maskApiKey(item.value);
      valueInput.value = shown;
      valueInput.rows = textareaRows(shown, 1, 12);
    };
    syncDisplay();

    valueInput.addEventListener("focus", () => {
      focused = true;
      syncDisplay();
    });
    valueInput.addEventListener("input", () => {
      item.value = valueInput.value;
      valueInput.rows = textareaRows(item.value, 1, 12);
    });
    valueInput.addEventListener("blur", () => {
      focused = false;
      commitDoc();
      syncDisplay();
    });
    valueInput.addEventListener("change", commitDoc);

    const revealBtn = actionButton(head, {
      label: pinnedReveal ? "가리기" : "보기",
      small: true,
      onClick: () => {
        pinnedReveal = !pinnedReveal;
        if (pinnedReveal) viewState.revealedApiKeys.add(index);
        else viewState.revealedApiKeys.delete(index);
        revealBtn.setText(pinnedReveal ? "가리기" : "보기");
        syncDisplay();
      },
    });
    revealBtn.addClass("atlas-key-ghost-btn", "atlas-key-reveal-btn");
    createCopyButton(head, ctx, credentialsCleanup, () => item.value);

    const deleteBtn = actionButton(head, {
      label: "삭제",
      small: true,
      onClick: () => {
        doc.apiKeys.splice(index, 1);
        shiftRemovedIndex(viewState.revealedApiKeys, index);
        commitDoc();
        renderCredentials(null);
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

    let masked = viewState.maskedEnvs.has(index);
    const well = card.createDiv({ cls: "atlas-key-code-well" });

    const mountEditor = (reMaskOnBlur: boolean): HTMLTextAreaElement => {
      well.empty();
      const textarea = well.createEl("textarea", {
        cls: "atlas-key-env-input",
        value: item.value,
        placeholder: "KEY=value\nANOTHER_KEY=value",
      });
      textarea.rows = textareaRows(item.value, 3, 18);
      textarea.addEventListener("input", () => {
        item.value = textarea.value;
        textarea.rows = textareaRows(item.value, 3, 18);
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
      label: masked ? "값 보기" : "값 가리기",
      small: true,
      onClick: () => {
        masked = !masked;
        if (masked) viewState.maskedEnvs.add(index);
        else viewState.maskedEnvs.delete(index);
        maskBtn.setText(masked ? "값 보기" : "값 가리기");
        if (masked) mountMaskedView();
        else mountEditor(false);
      },
    });
    maskBtn.addClass("atlas-key-ghost-btn", "atlas-key-env-mask-btn");
    createCopyButton(head, ctx, credentialsCleanup, () => item.value);

    const deleteBtn = actionButton(head, {
      label: "삭제",
      small: true,
      onClick: () => {
        doc.envs.splice(index, 1);
        shiftRemovedIndex(viewState.maskedEnvs, index);
        commitDoc();
        renderCredentials(null);
      },
    });
    deleteBtn.addClass("atlas-key-ghost-btn", "is-danger");

    if (masked && !autoFocus) {
      mountMaskedView();
    } else {
      const editor = mountEditor(masked);
      if (autoFocus) editor.focus();
    }
  }

  function renderMemo(autoFocus: boolean): void {
    memoCleanup.run();
    memoHost.empty();
    if (!model.loaded) return;

    const { body } = panel(memoHost, {
      title: "메모",
      actions: (header) => {
        const toggle = actionButton(header, {
          label: memoEditing ? "완료" : "편집",
          small: true,
          onClick: () => {
            if (memoEditing) commitDoc();
            memoEditing = !memoEditing;
            renderMemo(memoEditing);
          },
        });
        toggle.addEventListener("mousedown", (event) => {
          if (memoEditing) event.preventDefault();
        });
        toggle.addClass("atlas-key-memo-toggle");
      },
    });

    if (memoEditing) {
      const textarea = body.createEl("textarea", {
        cls: "atlas-key-memo-input",
        value: doc.memo,
        placeholder: "자유 메모 작성 (Obsidian 마크다운 서식 지원)...",
      });
      textarea.rows = textareaRows(doc.memo, 3, 18);
      const finishEditing = () => {
        if (!memoEditing) return;
        memoEditing = false;
        doc.memo = textarea.value;
        commitDoc();
        renderMemo(false);
      };
      textarea.addEventListener("input", () => {
        doc.memo = textarea.value;
        textarea.rows = textareaRows(doc.memo, 3, 18);
      });
      textarea.addEventListener("keydown", (event) => {
        if (event.isComposing) return;
        if (event.key === "Escape" || (event.key === "Enter" && (event.metaKey || event.ctrlKey))) {
          event.preventDefault();
          finishEditing();
        }
      });
      textarea.addEventListener("blur", finishEditing);
      if (autoFocus) textarea.focus();
      return;
    }

    if (doc.memo.trim()) {
      const view = body.createDiv({ cls: "atlas-key-memo-view" });
      memoCleanup.add(ctx.actions.renderMarkdown(view, doc.memo, ctx.object.path));
      view.addEventListener("click", (event) => {
        const target = event.target as HTMLElement | null;
        if (typeof target?.closest === "function" && target.closest("a")) return;
        memoEditing = true;
        renderMemo(true);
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
        renderMemo(true);
      };
      placeholder.addEventListener("click", enterEdit);
      placeholder.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        enterEdit();
      });
    }
  }

  function renderCredentials(focusTarget: FocusTarget): void {
    credentialsCleanup.run();
    credentialsHost.empty();

    if (!model.loaded) {
      credentialsHost.createDiv({ cls: "atlas-empty", text: "불러오는 중..." });
      return;
    }

    const hasCredentials =
      doc.accounts.length > 0 ||
      oauthOpen ||
      toValueList(oauthRaw).length > 0 ||
      doc.apiKeys.length > 0 ||
      doc.envs.length > 0;

    if (!hasCredentials) {
      credentialsHost.createDiv({
        cls: "atlas-key-empty",
        text: "등록된 항목이 없다. 위 버튼으로 아이디·비번, OAuth, API Key, .env를 추가할 수 있다.",
      });
    }

    if (doc.accounts.length > 0) {
      const { body } = panel(credentialsHost, {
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
      const { body } = panel(credentialsHost, { title: "API Keys", count: doc.apiKeys.length });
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
      const { body } = panel(credentialsHost, { title: ".env", count: doc.envs.length });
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
  }

  renderCredentials(null);
  renderMemo(false);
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
