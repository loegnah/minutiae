import {
  extractNoteBody,
  findNoteBodyStart,
  normalizeNoteBody,
  replaceNoteBody,
} from "@minutiae/shared/noteBody";

export interface KeyAccount {
  label: string;
  username: string;
  password: string;
  /** Unrecognized lines from hand-edited blocks, preserved verbatim on re-serialization. */
  extraLines?: string[];
}

export interface KeyApiKey {
  label: string;
  value: string;
}

export interface KeyEnv {
  label: string;
  value: string;
}

export interface KeyCredentials {
  accounts: KeyAccount[];
  apiKeys: KeyApiKey[];
  envs: KeyEnv[];
}

export interface KeyDocument extends KeyCredentials {
  /** Freeform markdown outside the structured key fences. */
  memo: string;
}

export interface KeyFenceRange {
  /** Start offset of the hidden fence block(s) in the full note text. */
  from: number;
  /** End offset of the block replace decoration (before the trailing newline that separates visible content). */
  to: number;
  /** End offset including the trailing separator newline, protected from accidental user deletion. */
  guardTo: number;
}

export interface KeyAccountSuggestion {
  username: string;
  password: string;
  label: string;
  sourceId: string | null;
  sourceTitle: string;
  sourcePath: string;
}

export type EnvMaskLine =
  | { kind: "blank" }
  | { kind: "comment"; text: string }
  | { kind: "pair"; key: string; hasValue: boolean }
  | { kind: "raw"; text: string };

const FENCE_OPEN_PATTERN = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const KEY_FENCE_TAGS = new Set(["key-account", "key-api", "env"]);
const ACCOUNT_FIELD_PATTERN = /^(label|username|password):(.*)$/;
const SINGLE_LINE_BREAKS = /[\r\n\u2028\u2029]/g;

export function emptyKeyDocument(): KeyDocument {
  return { accounts: [], apiKeys: [], envs: [], memo: "" };
}

function parseFenceTag(info: string): { tag: string; rest: string } | null {
  // CommonMark forbids backticks in backtick fence info strings (those are inline code spans).
  if (info.includes("`")) return null;
  const trimmed = info.trim();
  if (!trimmed) return null;
  const split = trimmed.search(/\s/);
  const tag = split === -1 ? trimmed : trimmed.slice(0, split);
  if (!KEY_FENCE_TAGS.has(tag)) return null;
  const rest = split === -1 ? "" : trimmed.slice(split).trim();
  return { tag, rest };
}

function isClosingFence(line: string, markerChar: string, minLength: number): boolean {
  let start = 0;
  while (start < 3 && line[start] === " ") start += 1;
  let count = 0;
  while (start + count < line.length && line[start + count] === markerChar) count += 1;
  if (count < minLength) return false;
  return line.slice(start + count).trim() === "";
}

function parseAccountLines(lines: readonly string[], fenceLabel: string): KeyAccount {
  const account: KeyAccount = { label: fenceLabel, username: "", password: "" };
  const seen = new Set<string>();
  const extraLines: string[] = [];

  for (const line of lines) {
    const match = ACCOUNT_FIELD_PATTERN.exec(line);
    if (!match || seen.has(match[1])) {
      extraLines.push(line);
      continue;
    }
    const key = match[1] as "label" | "username" | "password";
    const raw = match[2];
    seen.add(key);
    account[key] = raw.startsWith(" ") ? raw.slice(1) : raw;
  }

  if (extraLines.length > 0) account.extraLines = extraLines;
  return account;
}

function sanitizeSingleLine(value: string): string {
  return value.replace(SINGLE_LINE_BREAKS, " ");
}

function sanitizeFenceLabel(value: string): string {
  return sanitizeSingleLine(value).replace(/`+/g, "").trim();
}

function backtickFenceFor(content: string): string {
  let longest = 0;
  for (const match of content.matchAll(/`+/g)) {
    if (match[0].length > longest) longest = match[0].length;
  }
  return "`".repeat(Math.max(3, longest + 1));
}

function formatFence(tag: string, label: string, content: string): string {
  const cleanLabel = sanitizeFenceLabel(label);
  const fence = backtickFenceFor(content);
  const header = cleanLabel ? `${fence}${tag} ${cleanLabel}` : `${fence}${tag}`;
  return content.length > 0 ? `${header}\n${content}\n${fence}` : `${header}\n${fence}`;
}

/**
 * Extracts closed `key-account`, `key-api`, and `env` backtick fences from a note body (after
 * frontmatter) and keeps all remaining markdown—including other fences and unclosed blocks—as `memo`.
 */
export function parseKeyBody(body: string): KeyDocument {
  const doc = emptyKeyDocument();
  if (!body) return doc;

  const lines = body.replace(/\r\n/g, "\n").split("\n");
  const memoLines: string[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];
    const open = FENCE_OPEN_PATTERN.exec(line);
    if (!open) {
      memoLines.push(line);
      index += 1;
      continue;
    }

    const marker = open[1];
    const markerChar = marker[0];
    const markerLen = marker.length;
    const info = open[2];
    if (markerChar === "`" && info.includes("`")) {
      memoLines.push(line);
      index += 1;
      continue;
    }
    const keyFence = markerChar === "`" ? parseFenceTag(info) : null;

    const inner: string[] = [];
    let end = index + 1;
    let closed = false;
    while (end < lines.length) {
      if (isClosingFence(lines[end], markerChar, markerLen)) {
        closed = true;
        break;
      }
      inner.push(lines[end]);
      end += 1;
    }

    // Leave non-key fences and unclosed fences in memo so malformed text never swallows notes.
    if (!keyFence || !closed) {
      memoLines.push(line, ...inner);
      if (closed) memoLines.push(lines[end]);
      index = closed ? end + 1 : end;
      continue;
    }

    if (keyFence.tag === "key-account") {
      doc.accounts.push(parseAccountLines(inner, keyFence.rest));
    } else if (keyFence.tag === "key-api") {
      doc.apiKeys.push({ label: keyFence.rest, value: inner.join("\n") });
    } else if (keyFence.tag === "env") {
      doc.envs.push({ label: keyFence.rest, value: inner.join("\n") });
    }

    index = end + 1;
    // Consume one separator blank line between extracted blocks so memo does not collect extra gaps.
    if (index < lines.length && lines[index] === "") {
      if (memoLines.length === 0 || memoLines[memoLines.length - 1] === "") index += 1;
    }
  }

  doc.memo = memoLines.join("\n").replace(/^\n+|\n+$/g, "");
  return doc;
}

/** Deterministic markdown for only the structured key fences (accounts, api keys, envs). */
export function serializeKeyCredentials(credentials: KeyCredentials): string {
  const sections: string[] = [];

  for (const account of credentials.accounts) {
    const lines: string[] = [];
    const label = sanitizeSingleLine(account.label).trim();
    if (label) lines.push(`label: ${label}`);
    lines.push(`username: ${sanitizeSingleLine(account.username)}`);
    lines.push(`password: ${sanitizeSingleLine(account.password)}`);
    if (account.extraLines?.length) {
      lines.push(...account.extraLines.map(sanitizeSingleLine));
    }
    sections.push(formatFence("key-account", "", lines.join("\n")));
  }

  for (const apiKey of credentials.apiKeys) {
    sections.push(formatFence("key-api", apiKey.label, apiKey.value));
  }

  for (const env of credentials.envs) {
    sections.push(formatFence("env", env.label, env.value));
  }

  return sections.join("\n\n");
}

/** Deterministic markdown body: accounts, api keys, envs, then freeform memo. */
export function serializeKeyBody(doc: KeyDocument): string {
  const sections: string[] = [];
  const credentials = serializeKeyCredentials(doc);
  if (credentials) sections.push(credentials);

  const memo = doc.memo.replace(/\r\n/g, "\n").replace(/^\n+|\n+$/g, "");
  if (memo) sections.push(memo);

  return sections.join("\n\n");
}

interface TextLineSpan {
  text: string;
  from: number;
  to: number;
  nextFrom: number;
}

function splitLineSpans(text: string, startOffset: number): TextLineSpan[] {
  const spans: TextLineSpan[] = [];
  let pos = startOffset;
  while (pos <= text.length) {
    const lf = text.indexOf("\n", pos);
    if (lf === -1) {
      const to = text.endsWith("\r") && text.length > pos ? text.length - 1 : text.length;
      spans.push({ text: text.slice(pos, to), from: pos, to, nextFrom: text.length });
      break;
    }
    const to = lf > pos && text[lf - 1] === "\r" ? lf - 1 : lf;
    spans.push({ text: text.slice(pos, to), from: pos, to, nextFrom: lf + 1 });
    pos = lf + 1;
  }
  return spans;
}

/**
 * Finds exact character spans of closed `key-account`, `key-api`, and `env` fences in a full note
 * (skipping frontmatter), merging consecutive hidden blocks into minimal ranges for CM6 hiding.
 */
export function findKeyFenceRanges(text: string): KeyFenceRange[] {
  const bodyStart = findNoteBodyStart(text);
  if (bodyStart >= text.length) return [];

  const lines = splitLineSpans(text, bodyStart);
  const ranges: KeyFenceRange[] = [];
  let index = 0;

  while (index < lines.length) {
    const open = FENCE_OPEN_PATTERN.exec(lines[index].text);
    if (!open) {
      index += 1;
      continue;
    }

    const marker = open[1];
    const markerChar = marker[0];
    const markerLen = marker.length;
    const info = open[2];
    if (markerChar === "`" && info.includes("`")) {
      index += 1;
      continue;
    }
    const keyFence = markerChar === "`" ? parseFenceTag(info) : null;

    let end = index + 1;
    let closed = false;
    while (end < lines.length) {
      if (isClosingFence(lines[end].text, markerChar, markerLen)) {
        closed = true;
        break;
      }
      end += 1;
    }

    if (!keyFence || !closed) {
      index = closed ? end + 1 : end;
      continue;
    }

    let lastCovered = end;
    if (end + 1 < lines.length && lines[end + 1].text === "" && end + 2 < lines.length) {
      lastCovered = end + 1;
    }

    const from = lines[index].from;
    const to = lines[lastCovered].to;
    const guardTo = lines[lastCovered].nextFrom;
    const prev = ranges[ranges.length - 1];
    if (prev && prev.guardTo === from) {
      prev.to = to;
      prev.guardTo = guardTo;
    } else {
      ranges.push({ from, to, guardTo });
    }

    index = lastCovered + 1;
  }

  return ranges;
}

export function maskApiKey(value: string): string {
  if (!value) return "";
  if (value.length <= 10) return "•".repeat(Math.max(8, value.length));
  return `${value.slice(0, 6)}${"•".repeat(12)}`;
}

/** Splits `.env` text so UI can mask only the value side of `KEY=value` lines without innerHTML. */
export function parseEnvMaskLines(value: string): EnvMaskLine[] {
  if (!value) return [];
  return value
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line): EnvMaskLine => {
      const trimmed = line.trim();
      if (!trimmed) return { kind: "blank" };
      if (trimmed.startsWith("#")) return { kind: "comment", text: line };
      const eq = line.indexOf("=");
      if (eq === -1) return { kind: "raw", text: line };
      return { kind: "pair", key: line.slice(0, eq), hasValue: line.slice(eq + 1).length > 0 };
    });
}

export interface KeyAccountSource {
  path: string;
  id: string | null;
  title: string;
  accounts: readonly KeyAccount[];
}

/** Unique non-empty accounts from other Key notes, sorted by username then source title. */
export function collectAccountSuggestions(
  sources: readonly KeyAccountSource[],
  excludePath?: string,
): KeyAccountSuggestion[] {
  const seen = new Set<string>();
  const suggestions: KeyAccountSuggestion[] = [];

  for (const source of sources) {
    if (excludePath && source.path === excludePath) continue;
    for (const account of source.accounts) {
      const username = account.username.trim();
      if (!username) continue;
      const dedupeKey = `${username}\0${account.password}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      suggestions.push({
        username,
        password: account.password,
        label: account.label,
        sourceId: source.id,
        sourceTitle: source.title,
        sourcePath: source.path,
      });
    }
  }

  return suggestions.sort(
    (a, b) =>
      a.username.localeCompare(b.username, undefined, { sensitivity: "base" }) ||
      a.sourceTitle.localeCompare(b.sourceTitle, undefined, { sensitivity: "base" }),
  );
}

export function filterAccountSuggestions(
  suggestions: readonly KeyAccountSuggestion[],
  query: string,
): KeyAccountSuggestion[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [...suggestions];
  return suggestions.filter((item) =>
    [item.username, item.sourceTitle, item.sourceId ?? "", item.label]
      .join(" ")
      .toLowerCase()
      .includes(needle),
  );
}

/** Applies a body replacement only when the current body matches `expectedBase` if provided. */
export function applyGuardedBodyUpdate(
  content: string,
  nextBody: string,
  expectedBase?: string,
): { ok: true; content: string } | { ok: false } {
  if (
    expectedBase !== undefined &&
    normalizeNoteBody(extractNoteBody(content).replace(/\r\n/g, "\n")) !==
      normalizeNoteBody(expectedBase.replace(/\r\n/g, "\n"))
  ) {
    return { ok: false };
  }
  return { ok: true, content: replaceNoteBody(content, nextBody) };
}

/**
 * Replaces only the structured credential blocks while keeping the live freeform memo untouched,
 * rejecting the write only if the credential blocks themselves diverged on disk.
 */
export function applyGuardedKeyCredentialsUpdate(
  content: string,
  nextCredentials: KeyCredentials,
  expectedCredentialsBase?: string,
): { ok: true; content: string } | { ok: false } {
  const current = parseKeyBody(extractNoteBody(content));
  if (
    expectedCredentialsBase !== undefined &&
    serializeKeyCredentials(current) !== expectedCredentialsBase
  ) {
    return { ok: false };
  }
  const nextBody = serializeKeyBody({ ...nextCredentials, memo: current.memo });
  return { ok: true, content: replaceNoteBody(content, nextBody) };
}
