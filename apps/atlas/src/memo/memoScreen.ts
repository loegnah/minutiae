import { extractNoteBody } from "@minutiae/shared/noteBody";

import {
  type KeyedItem,
  KeyedElements,
  type OwnScreen,
  type RenderMarkdown,
  followLink,
  homeCrumb,
} from "../home/ownScreen";
import { dayCaption } from "../home/time";
import type { HomeEnv } from "../home/types";
import { stringField } from "../objectGraph";
import type { AtlasObject } from "../objectIndex";
import { actionButton, bindContextMenu, opensInNewLeaf } from "../page/blocks";
import type { PageActions } from "../page/context";
import { type MemoBoard, type Point, boardKeys, freeSpot } from "./memoBoard";
import {
  type Box,
  type Camera,
  DEFAULT_CAMERA,
  fitCamera,
  focusCamera,
  toBoardPoint,
  zoomAt,
} from "./memoCamera";
import { dressAsPaper } from "./memoPaper";
import {
  type MemoColor,
  type MemoDecoration,
  memoColorOf,
  memoDecorationAt,
  memoNumber,
} from "./memoText";

/** The memo screen as the modal sees it: it marks the memo that is open. */
export interface MemoStage {
  isVisible(): boolean;
  focus(path: string, sheet: HTMLElement): void;
  tint(color: MemoColor): void;
  blur(): void;
}

/** What the user set on the memo screen; it outlives the screen. */
export interface MemoViewState {
  /** A touch screen is too small for a board. */
  readonly canShowBoard: boolean;
  showsBoard: boolean;
  camera: Camera | null;
}

export interface MemoScreenDeps {
  board: MemoBoard;
  view: MemoViewState;
  saveView(showsBoard: boolean): void;
  actions: Pick<PageActions, "openObject" | "openLink" | "showObjectMenu">;
  renderMarkdown: RenderMarkdown;
  /** `at` is the place on the board; without one the memo gets a free place. */
  compose(at?: Point): void;
  onHome(newTab: boolean): void;
  enterStage(stage: MemoStage): void;
  leaveStage(stage: MemoStage): void;
}

interface MemoCard {
  key: string;
  path: string;
  text: string;
  color: MemoColor;
  decoration: MemoDecoration;
  tilt: number;
  when: string;
}

interface Drag {
  target: EventTarget | null;
  card: MemoCard | null;
  start: Point;
  last: Point;
  hasMoved: boolean;
}

const TILTS = [-1.4, 0.8, -0.5, 1.3, 0.3, -0.9, 1];
const COLUMN_WIDTH = 210;
const COLUMN_GAP = 26;
const DRAG_THRESHOLD = 5;
const ZOOM_STEP = 1.25;
const DOT_SPACING = 24;
const SHEET_GAP = 20;
const CARD_HALF: Point = { x: 110, y: 60 };

function createdCaption(memo: AtlasObject, now: number): string {
  const created = Date.parse(stringField(memo, "mnt_created") ?? "");
  return Number.isNaN(created) ? "" : dayCaption(created, now);
}

function memoCards({ graph, lines, now }: HomeEnv): MemoCard[] {
  const memos = graph.index.list("memo");
  const keys = boardKeys(memos);
  return [...memos].reverse().map((memo) => {
    const number = memoNumber(memo.id);
    const decoration = memoDecorationAt(number);
    return {
      key: keys.get(memo.path)!,
      path: memo.path,
      text: extractNoteBody((lines(memo.path) ?? []).join("\n")),
      color: memoColorOf(memo),
      decoration,
      tilt: decoration === "fold" ? 0 : TILTS[number % TILTS.length],
      when: createdCaption(memo, now),
    };
  });
}

function overlaps(a: DOMRect, b: DOMRect, gap: number): boolean {
  return (
    a.right + gap > b.left &&
    a.left - gap < b.right &&
    a.bottom + gap > b.top &&
    a.top - gap < b.bottom
  );
}

/** Every memo as a sticky note, on a board that pans and zooms or in a grid. */
export class MemoScreen implements OwnScreen, MemoStage {
  private readonly root: HTMLElement;
  private readonly elements = new KeyedElements();
  private readonly sizes: ResizeObserver;
  private readonly unsubscribe: () => void;
  private surface: HTMLElement | null = null;
  private world: HTMLElement | null = null;
  private columns: HTMLElement | null = null;
  private percent: HTMLElement | null = null;
  private cards: MemoCard[] = [];
  private areTextsRead = false;
  private hasMemo: (path: string) => boolean = () => false;
  private focused: { path: string; sheet: HTMLElement; isRevealed: boolean } | null = null;
  private beforeFocus: { camera: Camera | null; scrollTop: number } | null = null;
  private readonly pointers = new Map<number, Point>();
  private drag: Drag | null = null;

  constructor(
    private readonly scroller: HTMLElement,
    private readonly deps: MemoScreenDeps,
  ) {
    this.root = scroller.createDiv({ cls: "atlas-memos" });
    this.sizes = new ResizeObserver(() => this.layOut());
    this.sizes.observe(scroller);
    this.unsubscribe = deps.board.subscribe(() => this.layOut());
    this.buildSurface();
    void deps.board.load();
    deps.enterStage(this);
  }

  refresh(env: HomeEnv): void {
    this.cards = memoCards(env);
    this.hasMemo = (path) => env.graph.index.get(path) !== null;
    this.areTextsRead = this.cards.every(({ path }) => env.lines(path) !== null);
    this.layOut();
  }

  position() {
    return { scrollTop: this.scroller.scrollTop, folds: [] };
  }

  restorePosition({ scrollTop }: { scrollTop: number | null }): void {
    this.scroller.scrollTop = scrollTop ?? 0;
  }

  destroy(): void {
    this.deps.leaveStage(this);
    this.sizes.disconnect();
    this.unsubscribe();
    this.elements.clear();
    this.root.remove();
    this.scroller.removeClass("is-memo-board");
  }

  isVisible(): boolean {
    return this.root.isShown();
  }

  focus(path: string, sheet: HTMLElement): void {
    this.beforeFocus = { camera: this.deps.view.camera, scrollTop: this.scroller.scrollTop };
    this.focused = { path, sheet, isRevealed: false };
    this.layOut();
  }

  tint(color: MemoColor): void {
    const card = this.focusedElement();
    if (card) card.dataset.hue = color;
  }

  blur(): void {
    const { beforeFocus } = this;
    this.focused = null;
    this.beforeFocus = null;
    this.markFocused();
    if (!beforeFocus) return;
    if (this.showsBoard()) {
      this.deps.view.camera = beforeFocus.camera ?? this.deps.view.camera;
      this.paint();
    } else this.scroller.scrollTop = beforeFocus.scrollTop;
  }

  private showsBoard(): boolean {
    return this.deps.view.canShowBoard && this.deps.view.showsBoard;
  }

  private buildSurface(): void {
    this.elements.clear();
    this.root.empty();
    this.pointers.clear();
    this.drag = null;
    const isBoard = this.showsBoard();
    this.scroller.toggleClass("is-memo-board", isBoard);
    this.scroller.scrollTop = 0;
    this.surface = this.root.createDiv({
      cls: isBoard ? "atlas-memo-board" : "atlas-memo-grid",
    });
    this.world = isBoard ? this.surface.createDiv({ cls: "atlas-memo-world" }) : null;
    this.buildHead(this.surface);
    this.columns = isBoard ? null : this.surface.createDiv({ cls: "atlas-memo-columns" });
    this.percent = isBoard ? this.buildZoom(this.surface) : null;
    if (isBoard) this.listenOnBoard(this.surface);
    else this.listenOnGrid(this.surface);
  }

  private buildHead(parent: HTMLElement): void {
    const { view, onHome, compose } = this.deps;
    const header = parent.createDiv({ cls: "atlas-memo-head" });
    homeCrumb(header, "◪ Memos", onHome);
    const row = header.createDiv({ cls: "atlas-home-headrow" });
    row.createDiv({ cls: "atlas-home-title", text: "Memos" });
    if (view.canShowBoard) {
      const modes = row.createDiv({ cls: "atlas-memo-modes" });
      modes.setAttr("role", "group");
      modes.setAttr("aria-label", "보기 방식");
      for (const [label, showsBoard] of [
        ["보드", true],
        ["그리드", false],
      ] as const) {
        const button = modes.createEl("button", { text: label });
        button.setAttr("aria-pressed", String(view.showsBoard === showsBoard));
        button.addEventListener("click", () => this.switchView(showsBoard));
      }
    }
    actionButton(row, {
      label: "+ 새 메모",
      primary: true,
      onClick: () => compose(this.showsBoard() ? this.spotInView() : undefined),
    });
  }

  private buildZoom(parent: HTMLElement): HTMLElement {
    const bar = parent.createDiv({ cls: "atlas-memo-zoom" });
    const add = (text: string, label: string, run: () => void) => {
      const button = bar.createEl("button", { text });
      button.setAttr("aria-label", label);
      button.addEventListener("click", run);
    };
    add("−", "축소", () => this.zoom(1 / ZOOM_STEP, this.middle()));
    const percent = bar.createSpan({ cls: "atlas-memo-percent" });
    add("+", "확대", () => this.zoom(ZOOM_STEP, this.middle()));
    add("전체 보기", "모든 메모 보기", () => this.setCamera(this.cameraForAll()));
    return percent;
  }

  private switchView(showsBoard: boolean): void {
    if (this.deps.view.showsBoard === showsBoard) return;
    this.deps.view.showsBoard = showsBoard;
    this.deps.saveView(showsBoard);
    this.buildSurface();
    this.layOut();
  }

  /** Brings the elements in line with the cards; a card in the user's hand is left alone. */
  private layOut(): void {
    if (!this.surface || this.drag?.hasMoved) return;
    const parent = this.world ?? this.columns!;
    const elements = this.elements.sync(
      parent,
      this.cards.map((card) => this.cardItem(card)),
    );
    this.surface.toggleClass("is-empty", this.cards.length === 0);
    if (this.columns) this.fillColumns(this.columns, elements);
    else this.placeOnBoard(elements);
    this.markFocused();
    this.revealFocused();
  }

  private cardItem(card: MemoCard): KeyedItem {
    return {
      key: card.key,
      signature: JSON.stringify(card),
      build: (parent) => {
        const element = parent.createDiv({ cls: "atlas-memo-card" });
        dressAsPaper(element, card.color, card.decoration);
        element.style.setProperty("--atlas-memo-tilt", `${card.tilt}deg`);
        element.dataset.key = card.key;
        element.setAttr("role", "button");
        element.setAttr("tabindex", "0");
        const text = element.createDiv({ cls: "atlas-memo-text markdown-rendered" });
        const dispose = this.deps.renderMarkdown(card.text, text, card.path);
        element.createSpan({ cls: "atlas-memo-when", text: card.when });
        element.addEventListener("keydown", (event) => {
          if (event.target !== element || (event.key !== "Enter" && event.key !== " ")) return;
          event.preventDefault();
          this.deps.actions.openObject(card.path, false);
        });
        bindContextMenu(element, (event) => this.deps.actions.showObjectMenu(card.path, event));
        return { element, dispose };
      },
    };
  }

  private cardAt(target: EventTarget | null): MemoCard | null {
    const element =
      target instanceof Element ? target.closest<HTMLElement>(".atlas-memo-card") : null;
    return this.cards.find(({ key }) => key === element?.dataset.key) ?? null;
  }

  private activate(card: MemoCard, target: EventTarget | null, newTab: boolean): void {
    if (followLink(target, card.path, this.deps.actions.openLink, newTab)) return;
    this.deps.actions.openObject(card.path, newTab);
  }

  // Grid

  private fillColumns(columns: HTMLElement, cards: readonly HTMLElement[]): void {
    const count = Math.max(
      1,
      Math.floor((columns.clientWidth + COLUMN_GAP) / (COLUMN_WIDTH + COLUMN_GAP)),
    );
    const { scrollTop } = this.scroller;
    const stacks: HTMLElement[] = Array.from({ length: count }, () =>
      columns.createDiv({ cls: "atlas-memo-column" }),
    );
    for (const card of cards) {
      const heights = stacks.map((stack) => stack.offsetHeight);
      stacks[heights.indexOf(Math.min(...heights))].appendChild(card);
    }
    for (const child of Array.from(columns.children)) {
      if (!stacks.includes(child as HTMLElement)) child.remove();
    }
    this.scroller.scrollTop = scrollTop;
  }

  private listenOnGrid(surface: HTMLElement): void {
    surface.addEventListener("click", (event) => {
      const card = this.cardAt(event.target);
      if (!card) return;
      event.preventDefault();
      this.activate(card, event.target, opensInNewLeaf(event));
    });
  }

  // Board

  private placeOnBoard(elements: readonly HTMLElement[]): void {
    const { board, view } = this.deps;
    // A deleted memo keeps its card until the next redraw, but must not get a new place.
    board.settle(this.cards.filter(({ path }) => this.hasMemo(path)).map(({ key }) => key));
    this.cards.forEach(({ key }, at) => {
      const place = board.get(key) ?? { x: 0, y: 0 };
      elements[at].style.left = `${place.x}px`;
      elements[at].style.top = `${place.y}px`;
    });
    const isReady = board.isLoaded() && this.areTextsRead && this.surface!.clientWidth > 0;
    if (!view.camera && isReady && this.cards.length > 0) view.camera = this.cameraForAll();
    this.surface!.toggleClass("is-loading", this.cards.length > 0 && !view.camera);
    this.paint();
  }

  private boxOf(element: HTMLElement): Box {
    return {
      left: element.offsetLeft,
      top: element.offsetTop,
      width: element.offsetWidth,
      height: element.offsetHeight,
    };
  }

  private viewSize() {
    return { width: this.surface!.clientWidth, height: this.surface!.clientHeight };
  }

  private middle(): Point {
    const { width, height } = this.viewSize();
    return { x: width / 2, y: height / 2 };
  }

  private camera(): Camera {
    return this.deps.view.camera ?? DEFAULT_CAMERA;
  }

  private cameraForAll(): Camera {
    const elements = this.cards.flatMap(({ key }) => this.elements.get(key) ?? []);
    return fitCamera(
      elements.map((element) => this.boxOf(element)),
      this.viewSize(),
    );
  }

  private setCamera(camera: Camera): void {
    this.deps.view.camera = camera;
    this.paint();
  }

  private zoom(factor: number, at: Point): void {
    this.setCamera(zoomAt(this.camera(), factor, at));
  }

  private paint(): void {
    if (!this.world || !this.surface) return;
    const { x, y, zoom } = this.camera();
    this.world.style.transform = `translate(${x}px, ${y}px) scale(${zoom})`;
    this.surface.style.backgroundSize = `${DOT_SPACING * zoom}px ${DOT_SPACING * zoom}px`;
    this.surface.style.backgroundPosition = `${x}px ${y}px`;
    this.percent?.setText(`${Math.round(zoom * 100)}%`);
  }

  private spotInView(): Point {
    const { x, y } = toBoardPoint(this.camera(), this.middle());
    const taken = this.cards.flatMap(({ key }) => this.deps.board.get(key) ?? []);
    return freeSpot({ x: x - CARD_HALF.x, y: y - CARD_HALF.y }, taken);
  }

  private listenOnBoard(surface: HTMLElement): void {
    const pointOf = (event: MouseEvent): Point => {
      const { left, top } = surface.getBoundingClientRect();
      return { x: event.clientX - left, y: event.clientY - top };
    };
    const isControl = (target: EventTarget | null) =>
      target instanceof Element && target.closest("button") !== null;

    surface.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || isControl(event.target)) return;
      const point = pointOf(event);
      this.pointers.set(event.pointerId, point);
      surface.setPointerCapture(event.pointerId);
      if (this.pointers.size > 1) {
        this.endDrag();
        return;
      }
      const card = this.cardAt(event.target);
      this.drag = { target: event.target, card, start: point, last: point, hasMoved: false };
    });
    surface.addEventListener("pointermove", (event) => {
      const previous = this.pointers.get(event.pointerId);
      if (!previous) return;
      const point = pointOf(event);
      this.pointers.set(event.pointerId, point);
      if (this.pointers.size === 2) this.pinch(event.pointerId, previous, point);
      else if (this.drag) this.moveDrag(this.drag, point);
    });
    surface.addEventListener("pointerup", (event) => {
      this.pointers.delete(event.pointerId);
      const drag = this.endDrag();
      if (drag?.card && !drag.hasMoved)
        this.activate(drag.card, drag.target, opensInNewLeaf(event));
    });
    surface.addEventListener("pointercancel", (event) => {
      this.pointers.delete(event.pointerId);
      this.endDrag();
    });
    // The pointer events above follow links, so the browser must not.
    surface.addEventListener("click", (event) => {
      if (this.cardAt(event.target)) event.preventDefault();
    });
    surface.addEventListener("dblclick", (event) => {
      if (isControl(event.target) || this.cardAt(event.target)) return;
      const { x, y } = toBoardPoint(this.camera(), pointOf(event));
      this.deps.compose({ x: x - CARD_HALF.x, y: y - 20 });
    });
    surface.addEventListener(
      "wheel",
      (event) => {
        event.preventDefault();
        const speed = event.ctrlKey ? 0.01 : 0.0015;
        this.zoom(Math.exp(-event.deltaY * speed), pointOf(event));
      },
      { passive: false },
    );
    // Focus on a card out of view scrolls the clipped board, which the camera does not know.
    surface.addEventListener("scroll", () => {
      surface.scrollTop = 0;
      surface.scrollLeft = 0;
    });
  }

  private pinch(movedId: number, from: Point, to: Point): void {
    const other = [...this.pointers].find(([id]) => id !== movedId)![1];
    const distance = (point: Point) => Math.hypot(point.x - other.x, point.y - other.y);
    const camera = this.camera();
    const shifted = {
      ...camera,
      x: camera.x + (to.x - from.x) / 2,
      y: camera.y + (to.y - from.y) / 2,
    };
    const middle = { x: (to.x + other.x) / 2, y: (to.y + other.y) / 2 };
    this.setCamera(zoomAt(shifted, distance(to) / Math.max(1, distance(from)), middle));
  }

  private moveDrag(drag: Drag, point: Point): void {
    const { card, start, last } = drag;
    if (!drag.hasMoved && Math.hypot(point.x - start.x, point.y - start.y) < DRAG_THRESHOLD) return;
    const element = card ? this.elements.get(card.key) : null;
    if (!drag.hasMoved) {
      drag.hasMoved = true;
      (element ?? this.surface!).addClass("is-dragging");
    }
    const camera = this.camera();
    if (card && element) {
      element.style.left = `${parseFloat(element.style.left) + (point.x - last.x) / camera.zoom}px`;
      element.style.top = `${parseFloat(element.style.top) + (point.y - last.y) / camera.zoom}px`;
    } else {
      this.setCamera({
        ...camera,
        x: camera.x + point.x - last.x,
        y: camera.y + point.y - last.y,
      });
    }
    drag.last = point;
  }

  private endDrag(): Drag | null {
    const { drag } = this;
    this.drag = null;
    if (!drag?.hasMoved) return drag;
    this.surface!.removeClass("is-dragging");
    const element = drag.card ? this.elements.get(drag.card.key) : null;
    if (drag.card && element) {
      element.removeClass("is-dragging");
      const place = { x: parseFloat(element.style.left), y: parseFloat(element.style.top) };
      void this.deps.board.place(drag.card.key, place);
    }
    this.layOut();
    return drag;
  }

  // The memo that the modal has open

  private focusedElement(): HTMLElement | null {
    const card = this.cards.find(({ path }) => path === this.focused?.path);
    return card ? this.elements.get(card.key) : null;
  }

  private markFocused(): void {
    const focused = this.focusedElement();
    this.surface?.toggleClass("has-focus", focused !== null);
    for (const { key } of this.cards) {
      const element = this.elements.get(key);
      element?.toggleClass("is-focused", element === focused);
    }
  }

  private revealFocused(): void {
    const element = this.focusedElement();
    const { focused } = this;
    if (!element || !focused || focused.isRevealed) return;
    if (this.showsBoard()) {
      if (!this.deps.view.camera) return;
      this.beforeFocus!.camera ??= this.deps.view.camera;
      this.revealOnBoard(element, focused.sheet);
    } else {
      if (!this.areTextsRead) return;
      this.revealInGrid(element, focused.sheet);
    }
    focused.isRevealed = true;
  }

  private revealOnBoard(element: HTMLElement, sheet: HTMLElement): void {
    const view = this.surface!.getBoundingClientRect();
    const card = element.getBoundingClientRect();
    const cover = sheet.getBoundingClientRect();
    const isInView =
      card.left >= view.left &&
      card.right <= view.right &&
      card.top >= view.top &&
      card.bottom <= view.bottom;
    if (isInView && !overlaps(card, cover, SHEET_GAP)) return;
    this.setCamera(
      focusCamera(this.boxOf(element), { width: cover.left - view.left, height: view.height }),
    );
  }

  /** Moves the sheet to the side of the card; on a narrow screen the card goes above it. */
  private revealInGrid(element: HTMLElement, sheet: HTMLElement): void {
    const view = this.scroller.getBoundingClientRect();
    const shiftTo = (left: number) => {
      const current = parseFloat(sheet.style.left) || 0;
      sheet.style.left = `${current + left - sheet.getBoundingClientRect().left}px`;
    };
    element.scrollIntoView({ block: "nearest" });
    const width = sheet.offsetWidth;
    const centered = sheet.getBoundingClientRect().left;
    for (const left of [view.right - width - 32, view.left + 32]) {
      if (left < view.left) break;
      shiftTo(left);
      if (!overlaps(element.getBoundingClientRect(), sheet.getBoundingClientRect(), SHEET_GAP))
        return;
    }
    shiftTo(centered);
    this.scroller.scrollTop += element.getBoundingClientRect().top - view.top - SHEET_GAP;
  }
}
