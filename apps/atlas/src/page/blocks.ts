import { TYPE_LOOKS } from "@minutiae/shared/typeLooks";

import type { ObjectRef } from "../objectIndex";

export type BadgeTone = "ok" | "prog" | "warn" | "dead" | "blue" | "red";

const BADGE_TONES: Readonly<Record<string, BadgeTone>> = {
  accepted: "ok",
  active: "ok",
  completed: "ok",
  done: "ok",
  progressing: "prog",
  ongoing: "prog",
  paused: "warn",
  proposed: "blue",
  backlog: "blue",
  todo: "blue",
  superseded: "dead",
  canceled: "dead",
  urgent: "red",
  high: "red",
  medium: "warn",
  low: "blue",
  none: "dead",
};

/** Decision statuses and the tracker's statuses; anything else is neutral. */
export function badgeTone(status: string): BadgeTone {
  return BADGE_TONES[status.trim().toLowerCase()] ?? "dead";
}

/** "progressing" reads "In Progress", as in the tracker; any other status gets a capital. */
export function statusLabel(status: string): string {
  const text = status.trim();
  if (text.toLowerCase() === "progressing") return "In Progress";
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Whole percent from 0 to 100; an empty total is 0. */
export function progressPercent(done: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round(Math.min(Math.max(done / total, 0), 1) * 100);
}

export function avatarInitial(name: string): string {
  return Array.from(name.trim())[0]?.toUpperCase() ?? "?";
}

export function memoToggleLabel(expanded: boolean): string {
  return expanded ? "▾ 메모 접기" : "▸ 메모 펼치기";
}

/** Cmd on macOS and Ctrl elsewhere open in a new tab, as in Obsidian. */
export function opensInNewLeaf(event: Pick<MouseEvent, "metaKey" | "ctrlKey">): boolean {
  return event.metaKey || event.ctrlKey;
}

export type OpenHandler = (newLeaf: boolean) => void;
export type ContextMenuHandler = (event: MouseEvent) => void;
export type OpenObject = (path: string, newLeaf: boolean) => void;
export type ShowObjectMenu = (path: string, event: MouseEvent) => void;

export interface ObjectActions {
  openObject: OpenObject;
  showObjectMenu?: ShowObjectMenu;
}

export function bindContextMenu(element: HTMLElement, onContextMenu?: ContextMenuHandler): void {
  if (!onContextMenu) return;
  element.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    event.stopPropagation();
    onContextMenu(event);
  });
}

function menuFor(path: string, showObjectMenu?: ShowObjectMenu): ContextMenuHandler | undefined {
  return showObjectMenu ? (event) => showObjectMenu(path, event) : undefined;
}

/** Makes the element act as a link: click, Enter and Space open it. */
export function makeOpenable(element: HTMLElement, onOpen: OpenHandler): void {
  element.addClass("is-link");
  element.setAttr("role", "link");
  element.setAttr("tabindex", "0");
  element.addEventListener("click", (event) => onOpen(opensInNewLeaf(event)));
  element.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    onOpen(opensInNewLeaf(event));
  });
}

export interface ChipOptions {
  label: string;
  id?: string | null;
  glyph?: string;
  onOpen?: OpenHandler;
  onContextMenu?: ContextMenuHandler;
}

export function chip(parent: HTMLElement, options: ChipOptions): HTMLElement {
  const element = parent.createSpan({ cls: "atlas-chip" });
  if (options.glyph) element.createSpan({ cls: "atlas-chip-glyph", text: options.glyph });
  element.createSpan({ cls: "atlas-chip-label", text: options.label });
  if (options.id) element.createSpan({ cls: "atlas-chip-id", text: options.id });
  if (options.onOpen) makeOpenable(element, options.onOpen);
  bindContextMenu(element, options.onContextMenu);
  return element;
}

/** A chip for an object: type glyph, title and id; it opens the object. */
export function objectChip(
  parent: HTMLElement,
  object: ObjectRef,
  actions: ObjectActions,
): HTMLElement {
  return chip(parent, {
    label: object.title,
    id: object.id,
    glyph: TYPE_LOOKS[object.type].glyph,
    onOpen: (newLeaf) => actions.openObject(object.path, newLeaf),
    onContextMenu: menuFor(object.path, actions.showObjectMenu),
  });
}

export function statusBadge(parent: HTMLElement, status: string): HTMLElement {
  return parent.createSpan({
    cls: `atlas-badge is-${badgeTone(status)}`,
    text: statusLabel(status),
  });
}

export function progressTrack(parent: HTMLElement, percent: number, large = false): HTMLElement {
  const track = parent.createDiv({ cls: large ? "atlas-track is-large" : "atlas-track" });
  track.setAttr("role", "progressbar");
  track.setAttr("aria-valuemin", "0");
  track.setAttr("aria-valuemax", "100");
  track.setAttr("aria-valuenow", String(percent));
  track.createEl("i").style.setProperty("--atlas-progress", `${percent}%`);
  return track;
}

/** A short bar with its count beside it, for a row. */
export function miniTrack(
  parent: HTMLElement,
  options: { done: number; total: number },
): HTMLElement {
  const element = parent.createSpan({ cls: "atlas-minitrack-wrap" });
  const track = element.createSpan({ cls: "atlas-minitrack" });
  track
    .createEl("i")
    .style.setProperty("--atlas-progress", `${progressPercent(options.done, options.total)}%`);
  element.createSpan({ cls: "atlas-minitrack-count", text: `${options.done}/${options.total}` });
  return element;
}

/** Small facts on one line, for example "3 projects" and "9 open". */
export function metaLine(parent: HTMLElement, parts: readonly string[]): HTMLElement {
  const line = parent.createDiv({ cls: "atlas-meta-line" });
  for (const part of parts) line.createSpan({ text: part });
  return line;
}

export function statCell(
  parent: HTMLElement,
  options: { value: string | number; label: string },
): HTMLElement {
  const cell = parent.createDiv({ cls: "atlas-stat" });
  cell.createEl("b", { text: String(options.value) });
  cell.createSpan({ text: options.label });
  return cell;
}

export function avatar(parent: HTMLElement, name: string, large = false): HTMLElement {
  return parent.createSpan({
    cls: large ? "atlas-avatar is-large" : "atlas-avatar",
    text: avatarInitial(name),
    title: name,
  });
}

export function actionButton(
  parent: HTMLElement,
  options: {
    label: string;
    primary?: boolean;
    /** A compact button for panel headers and list rows. */
    small?: boolean;
    disabled?: boolean;
    onClick: () => void;
  },
): HTMLButtonElement {
  const button = parent.createEl("button", {
    cls: ["atlas-btn", options.primary ? "is-primary" : "", options.small ? "is-small" : ""]
      .filter(Boolean)
      .join(" "),
    text: options.label,
  });
  button.disabled = options.disabled === true;
  button.addEventListener("click", options.onClick);
  return button;
}

export function banner(
  parent: HTMLElement,
  options: {
    text: string;
    icon?: string;
    onOpen?: OpenHandler;
    onContextMenu?: ContextMenuHandler;
  },
): HTMLElement {
  const element = parent.createDiv({ cls: "atlas-banner" });
  element.createSpan({ cls: "atlas-banner-icon", text: options.icon ?? "!" });
  element.createSpan({ cls: "atlas-banner-text", text: options.text });
  if (options.onOpen) makeOpenable(element, options.onOpen);
  bindContextMenu(element, options.onContextMenu);
  return element;
}

export interface PanelParts {
  panel: HTMLElement;
  header: HTMLElement;
  body: HTMLElement;
}

/** A section with a ruled heading; `count` and `actions` sit on the header. */
export function panel(
  parent: HTMLElement,
  options: { title: string; count?: number | string; actions?: (header: HTMLElement) => void },
): PanelParts {
  const element = parent.createDiv({ cls: "atlas-panel" });
  const header = element.createDiv({ cls: "atlas-panel-head" });
  header.createSpan({ text: options.title });
  if (options.count !== undefined) {
    header.createSpan({ cls: "atlas-panel-count", text: String(options.count) });
  }
  options.actions?.(header);
  return { panel: element, header, body: element.createDiv({ cls: "atlas-panel-body" }) };
}

export interface ListItem {
  glyph?: string;
  id?: string | null;
  title: string;
  /** Small text at the end of the row, for example how the item is linked. */
  via?: string;
  /** A status shown as a badge at the end of the row. */
  badge?: string;
  done?: boolean;
  onOpen?: OpenHandler;
  onContextMenu?: ContextMenuHandler;
  /** A button at the end of the row. */
  action?: { label: string; onClick: () => void };
}

export function objectListItem(
  object: ObjectRef,
  actions: ObjectActions,
  extra: Pick<ListItem, "via" | "badge"> = {},
): ListItem {
  return {
    glyph: TYPE_LOOKS[object.type].glyph,
    id: object.id,
    title: object.title,
    ...extra,
    onOpen: (newLeaf) => actions.openObject(object.path, newLeaf),
    onContextMenu: menuFor(object.path, actions.showObjectMenu),
  };
}

export function objectList(
  parent: HTMLElement,
  items: readonly ListItem[],
  emptyText = "없음",
): HTMLElement {
  if (items.length === 0) return parent.createDiv({ cls: "atlas-empty", text: emptyText });
  const list = parent.createEl("ul", { cls: "atlas-list" });
  for (const item of items) {
    const row = list.createEl("li", { cls: item.done ? "is-done" : undefined });
    if (item.glyph) row.createSpan({ cls: "atlas-list-glyph", text: item.glyph });
    if (item.id !== undefined) row.createSpan({ cls: "atlas-list-id", text: item.id ?? "" });
    row.createSpan({ cls: "atlas-list-title", text: item.title });
    if (item.via) row.createSpan({ cls: "atlas-list-via", text: item.via });
    if (item.badge) statusBadge(row, item.badge);
    if (item.onOpen) makeOpenable(row, item.onOpen);
    bindContextMenu(row, item.onContextMenu);
    if (item.action) {
      const { label, onClick } = item.action;
      actionButton(row, { label, small: true, onClick });
    }
  }
  return list;
}

export interface Card {
  card: HTMLElement;
  /** Where the caller adds a status badge, a progress track and the like. */
  body: HTMLElement;
}

export function card(
  parent: HTMLElement,
  options: {
    title: string;
    id?: string | null;
    glyph?: string;
    /** Shown as a badge at the end of the top row. */
    status?: string;
    /** Small text at the end of the top row. */
    aside?: string;
    /** A color shown before the title. */
    swatch?: string | null;
    onOpen?: OpenHandler;
    onContextMenu?: ContextMenuHandler;
  },
): Card {
  const element = parent.createDiv({ cls: "atlas-card" });
  const top = element.createDiv({ cls: "atlas-card-top" });
  const label = [options.glyph, options.id].filter(Boolean).join(" ");
  if (label) top.createSpan({ cls: "atlas-card-id", text: label });
  if (options.status) statusBadge(top, options.status);
  if (options.aside) top.createSpan({ cls: "atlas-card-aside", text: options.aside });
  const title = element.createDiv({ cls: "atlas-card-title" });
  if (options.swatch)
    title.createSpan({ cls: "atlas-swatch" }).style.setProperty("--atlas-swatch", options.swatch);
  title.createSpan({ text: options.title });
  if (options.onOpen) makeOpenable(element, options.onOpen);
  bindContextMenu(element, options.onContextMenu);
  return { card: element, body: element.createDiv({ cls: "atlas-card-body" }) };
}

/** A project as a card: its status and how many of its issues are done. */
export function projectCard(
  parent: HTMLElement,
  project: { ref: ObjectRef; status: string; done: number; total: number },
  actions: ObjectActions,
): HTMLElement {
  const { ref, status, done, total } = project;
  const { card: element, body } = card(parent, {
    title: ref.title,
    id: ref.id,
    glyph: TYPE_LOOKS.project.glyph,
    status,
    onOpen: (newLeaf) => actions.openObject(ref.path, newLeaf),
    onContextMenu: menuFor(ref.path, actions.showObjectMenu),
  });
  progressTrack(body, progressPercent(done, total));
  body.createDiv({ cls: "atlas-card-caption", text: `${done}/${total} issues` });
  return element;
}

export interface TimelineItem {
  date?: string;
  title: string;
  id?: string | null;
  /** Marks the latest point. */
  now?: boolean;
  onOpen?: OpenHandler;
  onContextMenu?: ContextMenuHandler;
}

export function timeline(parent: HTMLElement, items: readonly TimelineItem[]): HTMLElement {
  if (items.length === 0) return parent.createDiv({ cls: "atlas-empty", text: "없음" });
  const list = parent.createEl("ul", { cls: "atlas-timeline" });
  for (const item of items) {
    const row = list.createEl("li", { cls: item.now ? "is-now" : undefined });
    if (item.date) row.createDiv({ cls: "atlas-timeline-date", text: item.date });
    const line = row.createDiv({ cls: "atlas-timeline-line" });
    line.createSpan({ text: item.title });
    if (item.id) line.createSpan({ cls: "atlas-timeline-id", text: item.id });
    if (item.onOpen) makeOpenable(line, item.onOpen);
    bindContextMenu(row, item.onContextMenu);
  }
  return list;
}

/** A text toggle that shows or hides the note body of a hub; the caller keeps the state. */
export function collapsedMemo(
  parent: HTMLElement,
  options: { expanded: boolean; onToggle: (expanded: boolean) => void },
): HTMLElement {
  let expanded = options.expanded;
  const bar = parent.createDiv({ cls: "atlas-memo" });
  bar.setAttr("role", "button");
  bar.setAttr("tabindex", "0");
  const label = bar.createSpan({ text: memoToggleLabel(expanded) });
  const toggle = () => {
    expanded = !expanded;
    label.setText(memoToggleLabel(expanded));
    options.onToggle(expanded);
  };
  bar.addEventListener("click", toggle);
  bar.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    toggle();
  });
  return bar;
}

export function lockTag(parent: HTMLElement, owner: string): HTMLElement {
  return parent.createSpan({ cls: "atlas-lock", text: `🔒 ${owner}` });
}

export type GridShape = "two" | "three" | "four" | "side" | "wide-side";

/** Columns for panels and cards; the page stacks them when its pane is narrow. */
export function layoutGrid(parent: HTMLElement, shape: GridShape): HTMLElement {
  return parent.createDiv({ cls: `atlas-grid is-${shape}` });
}

export function statGrid(
  parent: HTMLElement,
  stats: readonly { value: string | number; label: string }[],
): HTMLElement {
  const grid = layoutGrid(parent, "four");
  for (const stat of stats) statCell(grid, stat);
  return grid;
}

export function avatarGroup(parent: HTMLElement, names: readonly string[]): HTMLElement {
  const group = parent.createSpan({ cls: "atlas-avatars" });
  for (const name of names) avatar(group, name);
  return group;
}

/** A person as a card: initial, name and role. */
export function personCard(
  parent: HTMLElement,
  options: {
    name: string;
    role?: string | null;
    onOpen?: OpenHandler;
    onContextMenu?: ContextMenuHandler;
  },
): HTMLElement {
  const element = parent.createDiv({ cls: "atlas-card is-person" });
  avatar(element, options.name);
  const text = element.createDiv({ cls: "atlas-card-text" });
  text.createDiv({ cls: "atlas-card-title", text: options.name });
  if (options.role) text.createDiv({ cls: "atlas-card-sub", text: options.role });
  if (options.onOpen) makeOpenable(element, options.onOpen);
  bindContextMenu(element, options.onContextMenu);
  return element;
}

export interface KanbanColumn {
  title: string;
  /** All issues of the column, shown or not. */
  count: number;
  cards: readonly ObjectRef[];
  /** Issues the column leaves out for lack of room. */
  hidden: number;
}

/** Mini columns of cards; the cards open the object but cannot be moved. */
export function kanban(
  parent: HTMLElement,
  columns: readonly KanbanColumn[],
  actions: ObjectActions,
): HTMLElement {
  const board = parent.createDiv({ cls: "atlas-kanban" });
  for (const column of columns) {
    const element = board.createDiv({ cls: "atlas-kcol" });
    const head = element.createDiv({ cls: "atlas-kcol-head" });
    head.createSpan({ text: column.title });
    head.createSpan({ text: String(column.count) });
    if (column.cards.length === 0) element.createDiv({ cls: "atlas-empty", text: "없음" });
    for (const ref of column.cards) {
      const item = element.createDiv({ cls: "atlas-kcard" });
      item.createSpan({ cls: "atlas-kcard-id", text: ref.id ?? "" });
      item.createSpan({ text: ref.title });
      makeOpenable(item, (newLeaf) => actions.openObject(ref.path, newLeaf));
      bindContextMenu(item, menuFor(ref.path, actions.showObjectMenu));
    }
    if (column.hidden > 0) {
      element.createDiv({ cls: "atlas-kmore", text: `+${column.hidden} more` });
    }
  }
  return board;
}

export interface ChainNode {
  ref: ObjectRef;
  status: string | null;
  current: boolean;
}

/** Nodes in a column joined by arrows; `tail` adds a plain last line. */
export function chain(
  parent: HTMLElement,
  nodes: readonly ChainNode[],
  tail: string | null,
  actions: ObjectActions,
): HTMLElement {
  const element = parent.createDiv({ cls: "atlas-chain" });
  nodes.forEach((node, at) => {
    if (at > 0) element.createDiv({ cls: "atlas-chain-arrow", text: "↓" });
    const box = element.createDiv({ cls: node.current ? "atlas-node is-current" : "atlas-node" });
    if (node.status) statusBadge(box, node.status);
    const line = box.createDiv({ cls: "atlas-node-line" });
    line.createSpan({ text: node.ref.title });
    if (node.ref.id) line.createSpan({ cls: "atlas-node-id", text: node.ref.id });
    if (!node.current) makeOpenable(box, (newLeaf) => actions.openObject(node.ref.path, newLeaf));
    bindContextMenu(box, menuFor(node.ref.path, actions.showObjectMenu));
  });
  if (tail !== null) {
    if (nodes.length > 0) element.createDiv({ cls: "atlas-chain-arrow", text: "↓" });
    element.createDiv({ cls: "atlas-node is-tail", text: tail });
  }
  return element;
}
