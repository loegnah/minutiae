import { SHARED_FRONTMATTER_KEYS } from "@minutiae/shared/frontmatterKeys";
import { buildObjectFileName, sanitizeFileName } from "@minutiae/shared/objectIds";
import { TYPE_LOOKS } from "@minutiae/shared/typeLooks";

import type { AtlasObject } from "../objectIndex";
import { type FieldSpec, fieldLabel, fieldsOfType } from "../schema";
import { chip } from "./blocks";
import type { CleanupRegistry, PageActions } from "./context";
import { parseWikilink, toValueList, toWikilink } from "./wikilink";

/** What an edit does to one frontmatter key. */
export type FieldChange =
  | { kind: "set"; value: unknown }
  | { kind: "clear" }
  /** The input cannot be turned into a value of the field's kind; nothing is written. */
  | { kind: "invalid" };

const CLEAR: FieldChange = { kind: "clear" };
const INVALID: FieldChange = { kind: "invalid" };
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME_INPUT_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const STORED_DATETIME_PATTERN = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/;

export function textChange(raw: string, multiple: boolean): FieldChange {
  if (!multiple) {
    const text = raw.trim();
    return text ? { kind: "set", value: text } : CLEAR;
  }
  const items = raw
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  return items.length > 0 ? { kind: "set", value: items } : CLEAR;
}

export function numberChange(raw: string): FieldChange {
  const text = raw.trim();
  if (!text) return CLEAR;
  const value = Number(text);
  return Number.isFinite(value) ? { kind: "set", value } : INVALID;
}

/** `raw` is the value of an `<input type="date">`. */
export function dateChange(raw: string): FieldChange {
  if (!raw) return CLEAR;
  return DATE_PATTERN.test(raw) ? { kind: "set", value: raw } : INVALID;
}

/** `raw` is the value of an `<input type="datetime-local">`, which Obsidian also writes. */
export function datetimeChange(raw: string): FieldChange {
  if (!raw) return CLEAR;
  return DATETIME_INPUT_PATTERN.test(raw) ? { kind: "set", value: raw } : INVALID;
}

export function checkboxChange(checked: boolean): FieldChange {
  return { kind: "set", value: checked };
}

export function choiceChange(selected: string): FieldChange {
  return selected ? { kind: "set", value: selected } : CLEAR;
}

function linkStrings(current: unknown): string[] {
  return toValueList(current).filter((item): item is string => typeof item === "string");
}

/** A single link replaces the old one; a multiple link appends unless it is there already. */
export function addLinkChange(current: unknown, linktext: string, multiple: boolean): FieldChange {
  const added = toWikilink(linktext);
  if (!multiple) return { kind: "set", value: added };
  const items = linkStrings(current);
  if (items.some((item) => parseWikilink(item)?.linktext === linktext)) return INVALID;
  return { kind: "set", value: [...items, added] };
}

export function removeLinkChange(current: unknown, index: number, multiple: boolean): FieldChange {
  if (!multiple) return CLEAR;
  const items = linkStrings(current).filter((_, position) => position !== index);
  return items.length > 0 ? { kind: "set", value: items } : CLEAR;
}

/** True when writing the change would leave the frontmatter as it is. */
export function isNoopChange(change: FieldChange, current: unknown): boolean {
  if (change.kind === "invalid") return true;
  if (change.kind === "clear") return toValueList(current).length === 0;
  return JSON.stringify(change.value) === JSON.stringify(current);
}

export function textInputValue(value: unknown, multiple: boolean): string {
  const items = toValueList(value).map(String);
  return multiple ? items.join(", ") : (items[0] ?? "");
}

export function numberInputValue(value: unknown): string {
  return typeof value === "number" && Number.isFinite(value) ? String(value) : "";
}

export function dateInputValue(value: unknown): string {
  return typeof value === "string" && DATE_PATTERN.test(value.slice(0, 10))
    ? value.slice(0, 10)
    : "";
}

export function datetimeInputValue(value: unknown): string {
  const match = typeof value === "string" ? STORED_DATETIME_PATTERN.exec(value) : null;
  return match ? `${match[1]}T${match[2]}` : "";
}

export interface ChoiceOption {
  value: string;
  label: string;
}

/** The empty option, the choices, and the current value as it is when it is none of them. */
export function choiceOptions(choices: readonly string[], current: unknown): ChoiceOption[] {
  const options: ChoiceOption[] = [{ value: "", label: "—" }];
  for (const choice of choices) options.push({ value: choice, label: choice });
  const currentText = typeof current === "string" ? current : "";
  if (currentText && !choices.includes(currentText)) {
    options.push({ value: currentText, label: currentText });
  }
  return options;
}

/** Plain text for a value the page shows but does not edit. */
export function formatReadOnlyValue(value: unknown): string {
  return toValueList(value)
    .map((item) => {
      if (item !== null && typeof item === "object") return JSON.stringify(item);
      const link = parseWikilink(item);
      return link ? (link.alias ?? link.linktext) : String(item);
    })
    .join(", ");
}

/** The new vault path for a title edit, or null when the file would keep its name. */
export function titleRenamePath(
  object: Pick<AtlasObject, "id" | "path">,
  newTitle: string,
): string | null {
  if (!sanitizeFileName(newTitle)) return null;
  const folderEnd = object.path.lastIndexOf("/") + 1;
  const next = `${object.path.slice(0, folderEnd)}${buildObjectFileName(object.id, newTitle)}`;
  return next === object.path ? null : next;
}

/** The header shows the type in its title bar and the description under the title; mnt_order is the tracker's board position. */
export const HIDDEN_HEADER_KEYS: ReadonlySet<string> = new Set([
  SHARED_FRONTMATTER_KEYS.object,
  SHARED_FRONTMATTER_KEYS.description,
  "mnt_order",
]);

export interface FieldRow {
  key: string;
  label: string;
  /** Null for a key the type does not define; such rows are always read-only. */
  spec: FieldSpec | null;
  value: unknown;
  readOnly: boolean;
}

/** The type's fields in schema order, then frontmatter keys the schema does not know. */
export function buildFieldRows(
  object: AtlasObject,
  hiddenKeys: ReadonlySet<string> = HIDDEN_HEADER_KEYS,
): FieldRow[] {
  const rows: FieldRow[] = [];
  const known = new Set<string>();
  for (const spec of fieldsOfType(object.type)) {
    known.add(spec.key);
    if (hiddenKeys.has(spec.key)) continue;
    rows.push({
      key: spec.key,
      label: fieldLabel(spec.key),
      spec,
      value: object.frontmatter[spec.key],
      readOnly: spec.readOnly === true,
    });
  }
  for (const [key, value] of Object.entries(object.frontmatter)) {
    if (known.has(key) || hiddenKeys.has(key) || key === "position") continue;
    rows.push({ key, label: fieldLabel(key), spec: null, value, readOnly: true });
  }
  return rows;
}

export interface FieldEditorEnv {
  object: AtlasObject;
  actions: PageActions;
  cleanup: CleanupRegistry;
}

export const LOCK_LABEL = "🔒 read-only";

function commit(env: FieldEditorEnv, row: FieldRow, change: FieldChange): void {
  if (isNoopChange(change, row.value)) return;
  void env.actions.writeField(env.object, row.key, change);
}

function renderLinkChips(parent: HTMLElement, row: FieldRow, env: FieldEditorEnv): void {
  const multiple = row.spec?.kind === "link" && row.spec.multiple === true;
  toValueList(row.value).forEach((item, index) => {
    const link = parseWikilink(item);
    if (!link) {
      chip(parent, { label: String(item) });
      return;
    }
    const target = env.actions.resolveObject(link.linktext, env.object.path);
    const element = chip(parent, {
      label: target?.title ?? link.alias ?? link.linktext,
      id: target?.id ?? null,
      glyph: target ? TYPE_LOOKS[target.type].glyph : undefined,
      onOpen: (newLeaf) =>
        target
          ? env.actions.openObject(target.path, newLeaf)
          : env.actions.openLink(link.linktext, env.object.path, newLeaf),
      onContextMenu: target ? (event) => env.actions.showObjectMenu(target.path, event) : undefined,
    });
    if (row.readOnly) return;
    const remove = element.createSpan({ cls: "atlas-chip-remove", text: "×" });
    remove.setAttr("role", "button");
    remove.setAttr("aria-label", "Remove link");
    remove.addEventListener("click", (event) => {
      event.stopPropagation();
      commit(env, row, removeLinkChange(row.value, index, multiple));
    });
  });
}

function renderLinkEditor(
  parent: HTMLElement,
  row: FieldRow,
  spec: Extract<FieldSpec, { kind: "link" }>,
  env: FieldEditorEnv,
): void {
  renderLinkChips(parent, row, env);
  if (row.readOnly) return;
  const hasValue = toValueList(row.value).length > 0;
  if (hasValue && !spec.multiple) return;
  const input = parent.createEl("input", {
    cls: "atlas-input atlas-link-input",
    type: "text",
    placeholder: spec.target ? `Link ${spec.target}` : "Link object",
  });
  const dispose = env.actions.attachObjectPicker(
    input,
    spec.target,
    (picked) => {
      const linktext = env.actions.linktextFor(picked.path, env.object.path);
      commit(env, row, addLinkChange(row.value, linktext, spec.multiple === true));
    },
    env.object.path,
  );
  env.cleanup.add(dispose);
}

function renderPlainInput(
  parent: HTMLElement,
  row: FieldRow,
  type: "text" | "number" | "date" | "datetime-local",
  value: string,
  toChange: (raw: string) => FieldChange,
  env: FieldEditorEnv,
): void {
  const input = parent.createEl("input", { cls: "atlas-input", type, value, placeholder: "—" });
  input.addEventListener("change", () => {
    const change = toChange(input.value);
    if (change.kind === "invalid") input.value = value;
    else commit(env, row, change);
  });
}

function renderReadOnlyValue(parent: HTMLElement, row: FieldRow, env: FieldEditorEnv): void {
  if (row.spec?.kind === "link") {
    renderLinkChips(parent, row, env);
  } else {
    const text = formatReadOnlyValue(row.value);
    parent.createSpan({ cls: text ? "atlas-value" : "atlas-value is-empty", text: text || "—" });
  }
  parent.createSpan({ cls: "atlas-lock", text: LOCK_LABEL });
}

/** The value cell of one field row: an editor for the field's kind, or text with a lock. */
export function renderFieldValue(parent: HTMLElement, row: FieldRow, env: FieldEditorEnv): void {
  const { spec } = row;
  if (row.readOnly || !spec) {
    renderReadOnlyValue(parent, row, env);
    return;
  }
  switch (spec.kind) {
    case "text": {
      const multiple = spec.multiple === true;
      renderPlainInput(
        parent,
        row,
        "text",
        textInputValue(row.value, multiple),
        (raw) => textChange(raw, multiple),
        env,
      );
      return;
    }
    case "number":
      renderPlainInput(parent, row, "number", numberInputValue(row.value), numberChange, env);
      return;
    case "date":
      renderPlainInput(parent, row, "date", dateInputValue(row.value), dateChange, env);
      return;
    case "datetime":
      renderPlainInput(
        parent,
        row,
        "datetime-local",
        datetimeInputValue(row.value),
        datetimeChange,
        env,
      );
      return;
    case "checkbox": {
      const input = parent.createEl("input", { cls: "atlas-checkbox", type: "checkbox" });
      input.checked = row.value === true;
      input.addEventListener("change", () => commit(env, row, checkboxChange(input.checked)));
      return;
    }
    case "choice": {
      const select = parent.createEl("select", { cls: "atlas-select" });
      const current = typeof row.value === "string" ? row.value : "";
      for (const option of choiceOptions(spec.choices, row.value)) {
        const element = select.createEl("option", { value: option.value, text: option.label });
        element.selected = option.value === current;
      }
      select.addEventListener("change", () => commit(env, row, choiceChange(select.value)));
      return;
    }
    case "link":
      renderLinkEditor(parent, row, spec, env);
      return;
  }
}
