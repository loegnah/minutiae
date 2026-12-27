import {
  type ContextMenuHandler,
  type OpenHandler,
  actionButton,
  bindContextMenu,
  makeOpenable,
} from "../page/blocks";

/** Fills one cell of a table row. */
export type Cell = (cell: HTMLElement) => void;

export function textCell(text: string, cls?: string): Cell {
  return (cell) => {
    cell.createSpan({ cls, text });
  };
}

/** What a row shows for a missing value. */
export const emptyCell: Cell = textCell("—", "atlas-faint");

/** Text that opens something when clicked. */
export function linkCell(
  text: string,
  onOpen: OpenHandler,
  cls?: string,
  onContextMenu?: ContextMenuHandler,
): Cell {
  return (cell) => {
    const element = cell.createSpan({ cls, text });
    makeOpenable(element, onOpen);
    bindContextMenu(element, onContextMenu);
  };
}

export interface TableRow {
  cells: readonly Cell[];
  /** Draws the row dimmed, as a decision that something replaced. */
  dim?: boolean;
  onContextMenu?: ContextMenuHandler;
}

export function dataTable(
  parent: HTMLElement,
  columns: readonly string[],
  rows: readonly TableRow[],
): HTMLElement {
  const table = parent.createEl("table", { cls: "atlas-table" });
  const head = table.createEl("thead").createEl("tr");
  for (const column of columns) head.createEl("th", { text: column });
  const body = table.createEl("tbody");
  for (const row of rows) {
    const element = body.createEl("tr", { cls: row.dim ? "is-dim" : undefined });
    bindContextMenu(element, row.onContextMenu);
    for (const cell of row.cells) cell(element.createEl("td"));
  }
  return table;
}

/** A label with a count above a group of rows. */
export function groupHead(parent: HTMLElement, label: string, count?: number): HTMLElement {
  const head = parent.createDiv({ cls: "atlas-grouphead" });
  head.createSpan({ text: label });
  if (count !== undefined) head.createSpan({ cls: "atlas-grouphead-count", text: String(count) });
  return head;
}

export interface TileOptions {
  glyph: string;
  label: string;
  count: number;
  caption: string;
  /** Hex color of the type, for the glyph. */
  color: string | null;
  onOpen: OpenHandler;
}

/** A type on the home screen: its glyph, how many objects it has, and where to go. */
export function tile(parent: HTMLElement, options: TileOptions): HTMLElement {
  const element = parent.createDiv({ cls: "atlas-tile" });
  if (options.color) element.style.setProperty("--atlas-type-color", options.color);
  const top = element.createDiv({ cls: "atlas-tile-top" });
  top.createSpan({ cls: "atlas-tile-glyph", text: options.glyph });
  top.createSpan({ cls: "atlas-tile-count", text: String(options.count) });
  element.createSpan({ cls: "atlas-tile-name", text: options.label });
  element.createSpan({ cls: "atlas-tile-caption", text: options.caption });
  makeOpenable(element, options.onOpen);
  return element;
}

/** A bar with a sentence and one button, for the way into another plugin. */
export function noticeBar(
  parent: HTMLElement,
  options: { glyph: string; text: string; button: { label: string; onClick: () => void } },
): HTMLElement {
  const bar = parent.createDiv({ cls: "atlas-notice" });
  bar.createSpan({ cls: "atlas-notice-glyph", text: options.glyph });
  bar.createSpan({ cls: "atlas-notice-text", text: options.text });
  actionButton(bar, { ...options.button, primary: true });
  return bar;
}

/** A filter chip that toggles; a static one only states a fact, as the sort does. */
export function toolbarChip(
  parent: HTMLElement,
  options: { label: string; on?: boolean; onToggle?: () => void },
): HTMLElement {
  if (!options.onToggle) {
    return parent.createSpan({ cls: "atlas-fchip is-static", text: options.label });
  }
  const chip = parent.createEl("button", {
    cls: options.on ? "atlas-fchip is-on" : "atlas-fchip",
    text: options.label,
  });
  chip.setAttr("aria-pressed", options.on ? "true" : "false");
  chip.addEventListener("click", options.onToggle);
  return chip;
}
