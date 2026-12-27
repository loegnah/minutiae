export interface KeyAccount {
  label: string;
  username: string;
  password: string;
}

export interface KeyApiKey {
  label: string;
  value: string;
}

export interface KeyEnv {
  label: string;
  value: string;
}

export interface KeyDocument {
  accounts: KeyAccount[];
  apiKeys: KeyApiKey[];
  envs: KeyEnv[];
  /** Freeform markdown outside the structured key fences. */
  memo: string;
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

const FENCE_OPEN_PATTERN = /^(`{3,}|~{3,})(.*)$/;
const KEY_FENCE_TAGS = new Set(["key-account", "key-api", "env"]);
const ACCOUNT_FIELD_PATTERN = /^(label|username|password):(.*)$/;

export function emptyKeyDocument(): KeyDocument {
  return { accounts: [], apiKeys: [], envs: [], memo: "" };
}

function parseFenceTag(info: string): { tag: string; rest: string } | null {
  const trimmed = info.trim();
  if (!trimmed) return null;
  const split = trimmed.search(/\s/);
  const tag = split === -1 ? trimmed : trimmed.slice(0, split);
  if (!KEY_FENCE_TAGS.has(tag)) return null;
  const rest = split === -1 ? "" : trimmed.slice(split).trim();
  return { tag, rest };
}

function isClosingFence(line: string, markerChar: string, minLength: number): boolean {
  let count = 0;
  while (count < line.length && line[count] === markerChar) count += 1;
  if (count < minLength) return false;
  return line.slice(count).trim() === "";
}

function parseAccountLines(lines: readonly string[]): KeyAccount {
  const account: KeyAccount = { label: "", username: "", password: "" };
  for (const line of lines) {
    const match = ACCOUNT_FIELD_PATTERN.exec(line);
    if (!match) continue;
    const key = match[1] as keyof KeyAccount;
    const raw = match[2];
    account[key] = raw.startsWith(" ") ? raw.slice(1) : raw;
  }
  return account;
}

function sanitizeSingleLine(value: string): string {
  return value.replace(/\r?\n/g, " ");
}

function backtickFenceFor(content: string): string {
  let longest = 0;
  for (const match of content.matchAll(/`+/g)) {
    if (match[0].length > longest) longest = match[0].length;
  }
  return "`".repeat(Math.max(3, longest + 1));
}

function formatFence(tag: string, label: string, content: string): string {
  const cleanLabel = sanitizeSingleLine(label).trim();
  const fence = backtickFenceFor(content);
  const header = cleanLabel ? `${fence}${tag} ${cleanLabel}` : `${fence}${tag}`;
  return content.length > 0 ? `${header}\n${content}\n${fence}` : `${header}\n${fence}`;
}

/**
 * Extracts `key-account`, `key-api`, and `env` backtick fences from a note body (after frontmatter)
 * and keeps all remaining markdown—including other fenced code blocks—as `memo`.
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

    if (!keyFence) {
      memoLines.push(line, ...inner);
      if (closed) memoLines.push(lines[end]);
      index = closed ? end + 1 : end;
      continue;
    }

    if (keyFence.tag === "key-account") {
      doc.accounts.push(parseAccountLines(inner));
    } else if (keyFence.tag === "key-api") {
      doc.apiKeys.push({ label: keyFence.rest, value: inner.join("\n") });
    } else if (keyFence.tag === "env") {
      doc.envs.push({ label: keyFence.rest, value: inner.join("\n") });
    }

    index = closed ? end + 1 : end;
    // Consume one separator blank line between extracted blocks so memo does not collect extra gaps.
    if (index < lines.length && lines[index] === "") {
      if (memoLines.length === 0 || memoLines[memoLines.length - 1] === "") index += 1;
    }
  }

  doc.memo = memoLines.join("\n").replace(/^\n+|\n+$/g, "");
  return doc;
}

/** Deterministic markdown body: accounts, api keys, envs, then freeform memo. */
export function serializeKeyBody(doc: KeyDocument): string {
  const sections: string[] = [];

  for (const account of doc.accounts) {
    const lines: string[] = [];
    const label = sanitizeSingleLine(account.label).trim();
    if (label) lines.push(`label: ${label}`);
    lines.push(`username: ${sanitizeSingleLine(account.username)}`);
    lines.push(`password: ${sanitizeSingleLine(account.password)}`);
    sections.push(formatFence("key-account", "", lines.join("\n")));
  }

  for (const apiKey of doc.apiKeys) {
    sections.push(formatFence("key-api", apiKey.label, apiKey.value));
  }

  for (const env of doc.envs) {
    sections.push(formatFence("env", env.label, env.value));
  }

  const memo = doc.memo.replace(/\r\n/g, "\n").replace(/^\n+|\n+$/g, "");
  if (memo) sections.push(memo);

  return sections.join("\n\n");
}

export function maskApiKey(value: string): string {
  if (!value) return "";
  if (value.length <= 10) return "•".repeat(Math.max(8, value.length));
  return `${value.slice(0, 6)}${"•".repeat(12)}`;
}

/** Splits `.env` text so UI can mask only the value side of `KEY=value` lines without innerHTML. */
export function parseEnvMaskLines(value: string): EnvMaskLine[] {
  if (!value) return [];
  return value.replace(/\r\n/g, "\n").split("\n").map((line): EnvMaskLine => {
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
