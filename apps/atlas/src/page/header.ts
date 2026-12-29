import { resolveEntityColorHex } from "@minutiae/shared/entityColors";
import { SHARED_FRONTMATTER_KEYS } from "@minutiae/shared/frontmatterKeys";
import { TYPE_LOOKS } from "@minutiae/shared/typeLooks";

import { makeOpenable } from "./blocks";
import type { LayoutContext } from "./context";
import {
  type FieldEditorEnv,
  type FieldRow,
  HIDDEN_HEADER_KEYS,
  buildFieldRows,
  isNoopChange,
  renderFieldValue,
  textChange,
} from "./fieldEditors";

export interface HeaderOptions {
  /** Rows to leave out on top of the object key and the description. */
  hiddenKeys?: readonly string[];
  /** Fills the space above the title, for example a status badge. */
  before?: (element: HTMLElement) => void;
  /** Fills the space below the field grid, for example buttons or stat cells. */
  after?: (element: HTMLElement) => void;
  /** Draws the value cell of a key itself instead of using the editor of its kind. */
  cells?: Readonly<Record<string, (cell: HTMLElement, row: FieldRow) => void>>;
}

/** The swatch color of the object's `mnt_color`, or null when it has none the tracker accepts. */
export function objectSwatch(frontmatter: Record<string, unknown>): string | null {
  const color = frontmatter[SHARED_FRONTMATTER_KEYS.color];
  return typeof color === "string" ? resolveEntityColorHex(color) : null;
}

export function objectTitleBar(parent: HTMLElement, ctx: LayoutContext): void {
  const look = TYPE_LOOKS[ctx.object.type];
  const bar = parent.createDiv({ cls: "atlas-titlebar" });
  bar.createSpan({ cls: "atlas-type-glyph", text: look.glyph });
  const name = bar.createSpan({ cls: "atlas-type-name", text: look.label });
  name.setAttr("aria-label", `Atlas에서 ${look.label} 인덱스 열기`);
  makeOpenable(name, (newTab) => ctx.actions.openTypeIndex(ctx.object.type, newTab));
  if (ctx.object.id) bar.createSpan({ cls: "atlas-idtag", text: ctx.object.id });
  ctx.renderSecretToggle(bar);
  ctx.renderWidthToggle(bar);
}

function renderTitle(parent: HTMLElement, ctx: LayoutContext): void {
  const { object, actions } = ctx;
  const row = parent.createDiv({ cls: "atlas-objtitle" });
  const color = objectSwatch(object.frontmatter);
  if (color) row.createSpan({ cls: "atlas-swatch" }).style.setProperty("--atlas-swatch", color);
  const input = row.createEl("input", {
    cls: "atlas-title-input",
    type: "text",
    value: object.title,
    placeholder: "Title",
  });
  input.addEventListener("change", () => {
    void actions.renameTitle(object, input.value).then((renamed) => {
      if (!renamed) input.value = object.title;
    });
  });
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") input.blur();
    else if (event.key === "Escape") {
      input.value = object.title;
      input.blur();
    }
  });
}

function renderDescription(parent: HTMLElement, ctx: LayoutContext): void {
  const { object, actions } = ctx;
  const key = SHARED_FRONTMATTER_KEYS.description;
  const current = typeof object.frontmatter[key] === "string" ? object.frontmatter[key] : "";
  const input = parent.createEl("input", {
    cls: "atlas-desc-input",
    type: "text",
    value: current,
    placeholder: "Description",
  });
  input.addEventListener("change", () => {
    const change = textChange(input.value, false);
    if (!isNoopChange(change, current)) void actions.writeField(object, key, change);
  });
}

function renderFields(
  parent: HTMLElement,
  rows: readonly FieldRow[],
  env: FieldEditorEnv,
  cells: HeaderOptions["cells"] = {},
): void {
  if (rows.length === 0) return;
  const grid = parent.createEl("dl", { cls: "atlas-fields" });
  for (const row of rows) {
    grid.createEl("dt", { text: row.label });
    const cell = grid.createEl("dd");
    const custom = cells[row.key];
    if (custom) custom(cell, row);
    else renderFieldValue(cell, row, env);
  }
}

/** The header every object page starts with: breadcrumb, title, description, fields. */
export function objectHeader(
  parent: HTMLElement,
  ctx: LayoutContext,
  options: HeaderOptions = {},
): HTMLElement {
  const header = parent.createDiv({ cls: "atlas-page-header" });
  objectTitleBar(header, ctx);
  const head = header.createDiv({ cls: "atlas-objhead" });
  if (options.before) options.before(head.createDiv({ cls: "atlas-head-before" }));
  renderTitle(head, ctx);
  renderDescription(head, ctx);
  const hidden = new Set([...HIDDEN_HEADER_KEYS, ...(options.hiddenKeys ?? [])]);
  renderFields(head, buildFieldRows(ctx.object, hidden), ctx, options.cells);
  if (options.after) options.after(head.createDiv({ cls: "atlas-head-after" }));
  return header;
}
