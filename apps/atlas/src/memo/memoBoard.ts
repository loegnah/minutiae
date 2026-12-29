import { objectTypeFolder } from "@minutiae/shared/objectFolders";

import type { AtlasObject } from "../objectIndex";
import { objectKeyOf } from "../objectKeys";
import type { ManifestStore } from "../objectManifest";

export interface Point {
  x: number;
  y: number;
}

export const MEMO_BOARD_PATH = `${objectTypeFolder("memo")}/board.json`;

/** A card and the space around it; CSS keeps every card within this height. */
const CELL_WIDTH = 244;
const CELL_HEIGHT = 248;
const SEARCH_STEP = 40;
const SEARCH_LIMIT = 6000;
const SEARCH_DIRECTIONS = 16;

/**
 * The key of each memo's place, by path: its id, or its name when another memo has that id too,
 * which happens when two devices each make a memo before they sync.
 */
export function boardKeys(memos: readonly Pick<AtlasObject, "path" | "basename">[]) {
  const keys = new Map<string, string>();
  const taken = new Set<string>();
  for (const { path, basename } of memos) {
    const id = objectKeyOf(path);
    keys.set(path, taken.has(id) ? basename : id);
    taken.add(id);
  }
  return keys;
}

/** Reads `{"MEMO-1": [x, y]}` without the entries that hold no place; null when it is no such file. */
export function parseBoard(text: string): Map<string, Point> | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  return new Map(
    Object.entries(raw).flatMap(([id, value]): [string, Point][] => {
      const [x, y] = Array.isArray(value) ? value : [];
      return Number.isFinite(x) && Number.isFinite(y) ? [[id, { x, y }]] : [];
    }),
  );
}

export function serializeBoard(positions: ReadonlyMap<string, Point>): string {
  const lines = [...positions].map(([id, { x, y }]) => `  ${JSON.stringify(id)}: [${x}, ${y}]`);
  return lines.length > 0 ? `{\n${lines.join(",\n")}\n}\n` : "{}\n";
}

/** The place nearest to `from` where a card covers none of `taken`. */
export function freeSpot(from: Point, taken: Iterable<Point>): Point {
  const others = [...taken];
  const isFree = ({ x, y }: Point) =>
    others.every(
      (other) => Math.abs(other.x - x) >= CELL_WIDTH || Math.abs(other.y - y) >= CELL_HEIGHT,
    );
  for (let radius = 0; radius < SEARCH_LIMIT; radius += SEARCH_STEP) {
    for (let turn = 0; turn < SEARCH_DIRECTIONS; turn += 1) {
      const angle = (turn * 2 * Math.PI) / SEARCH_DIRECTIONS;
      const spot = {
        x: Math.round(from.x + radius * Math.cos(angle)),
        y: Math.round(from.y + radius * Math.sin(angle)),
      };
      if (isFree(spot)) return spot;
    }
  }
  return from;
}

/** Where each memo lies on the board, kept in one file beside the notes so that it syncs with them. */
export class MemoBoard {
  private positions: Map<string, Point> | null = null;
  private isUnreadable = false;
  private pendingWrites = 0;
  private queue: Promise<void> = Promise.resolve();
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly store: ManifestStore,
    private readonly onError: (error: unknown) => void,
  ) {}

  isLoaded(): boolean {
    return this.positions !== null;
  }

  get(id: string): Point | null {
    return this.positions?.get(id) ?? null;
  }

  /** Also after another device changed the file; what is still being saved here wins. */
  load(): Promise<void> {
    return this.enqueue(async () => {
      const saved = await this.read();
      if (!saved) this.adoptNothing();
      else if (this.pendingWrites === 0) this.adopt(saved);
    });
  }

  place(id: string, { x, y }: Point): Promise<void> {
    const point = { x: Math.round(x), y: Math.round(y) };
    return this.change((positions) => positions.set(id, point));
  }

  forget(id: string): Promise<void> {
    return this.change((positions) => positions.delete(id));
  }

  /** Gives every memo that has no place yet a free one, and keeps it there. */
  settle(ids: readonly string[]): void {
    const { positions } = this;
    if (!positions) return;
    const missing = ids.filter((id) => !positions.has(id));
    if (missing.length === 0) return;
    const present = ids.flatMap((id) => positions.get(id) ?? []);
    const added = missing.map((id): [string, Point] => {
      const spot = freeSpot(present[0] ?? { x: 0, y: 0 }, present);
      present.push(spot);
      return [id, spot];
    });
    void this.change((target) => {
      for (const [id, spot] of added) if (!target.has(id)) target.set(id, spot);
    });
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Applied to the saved file, not over it, so that places set by another device stay. */
  private change(apply: (positions: Map<string, Point>) => void): Promise<void> {
    if (this.positions) apply(this.positions);
    this.pendingWrites += 1;
    this.changed();
    return this.enqueue(async () => {
      try {
        const saved = await this.read();
        if (!saved) {
          this.adoptNothing();
          return;
        }
        apply(saved);
        await this.store.write(MEMO_BOARD_PATH, serializeBoard(saved));
        if (this.pendingWrites === 1) this.adopt(saved);
      } finally {
        this.pendingWrites -= 1;
      }
    });
  }

  private adopt(saved: Map<string, Point>): void {
    const { positions } = this;
    this.positions = saved;
    if (!positions || serializeBoard(positions) !== serializeBoard(saved)) this.changed();
  }

  /** The board still works on a file that cannot be read, but keeps its places to itself. */
  private adoptNothing(): void {
    if (this.positions) return;
    this.positions = new Map();
    this.changed();
  }

  /** Null for a file that cannot be read, such as one with merge conflicts: it must not be overwritten. */
  private async read(): Promise<Map<string, Point> | null> {
    const saved = (await this.store.exists(MEMO_BOARD_PATH))
      ? parseBoard(await this.store.read(MEMO_BOARD_PATH))
      : new Map<string, Point>();
    if (!saved && !this.isUnreadable) {
      this.onError(new Error(`${MEMO_BOARD_PATH} 파일이 깨져 있어 위치를 저장하지 않습니다.`));
    }
    this.isUnreadable = saved === null;
    return saved;
  }

  private enqueue(task: () => Promise<void>): Promise<void> {
    this.queue = this.queue.then(task).catch(this.onError);
    return this.queue;
  }

  private changed(): void {
    for (const listener of this.listeners) listener();
  }
}
