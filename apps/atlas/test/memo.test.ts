import { describe, expect, it } from "bun:test";

import type { AtlasApiVault } from "../src/api";
import { MEMO_BOARD_PATH, MemoBoard, boardKeys, freeSpot, parseBoard } from "../src/memo/memoBoard";
import {
  DEFAULT_CAMERA,
  fitCamera,
  focusCamera,
  toBoardPoint,
  zoomAt,
} from "../src/memo/memoCamera";
import { updateMemo } from "../src/memo/memoStore";
import { memoColorOf, memoTitle } from "../src/memo/memoText";
import { interceptOpenFile } from "../src/memo/openFile";
import type { AtlasObject } from "../src/objectIndex";

function memo(id: string, title: string, frontmatter = {}): AtlasObject {
  const basename = `${id} ${title}`;
  return {
    type: "memo",
    id,
    title,
    basename,
    path: `minutiae/object/memo/${basename}.md`,
    frontmatter,
  };
}

describe("memoTitle", () => {
  it.each([
    ["\n- [ ] Buy **milk**\nand eggs", "Buy milk"],
    ["Return to [[PER-1 Kim|Kim]] and [[Lee]]", "Return to Kim and Lee"],
    ["> ## [site](https://a.b) #tag", "site tag"],
    ["***", "메모"],
    ["x".repeat(60), "x".repeat(40)],
  ])("names %j", (text, title) => {
    expect(memoTitle(text)).toBe(title);
  });
});

describe("memoColorOf", () => {
  it("uses the stored color, or one the id picks", () => {
    expect(memoColorOf(memo("MEMO-1", "A", { mnt_color: "violet" }))).toBe("violet");
    expect(memoColorOf(memo("MEMO-1", "A", { mnt_color: "teal" }))).toBe("orange");
    expect(memoColorOf(memo("MEMO-5", "A"))).toBe("gold");
  });
});

function boardStore(initial?: string) {
  const store = { text: initial, writes: 0 };
  return {
    store,
    port: {
      exists: async () => store.text !== undefined,
      read: async () => store.text!,
      write: async (path: string, text: string) => {
        expect(path).toBe(MEMO_BOARD_PATH);
        store.text = text;
        store.writes += 1;
      },
    },
  };
}

describe("MemoBoard", () => {
  const fail = (error: unknown) => {
    throw error;
  };

  it("keeps a place under the id and what another device saved meanwhile", async () => {
    const { store, port } = boardStore('{"MEMO-1": [1, 2]}');
    const board = new MemoBoard(port, fail);
    await board.load();
    store.text = '{"MEMO-1": [1, 2], "MEMO-9": [7, 8]}';
    await board.place("MEMO-1", { x: 10.4, y: -3.6 });

    expect(JSON.parse(store.text)).toEqual({ "MEMO-1": [10, -4], "MEMO-9": [7, 8] });
    expect(board.get("MEMO-9")).toEqual({ x: 7, y: 8 });
  });

  it("gives memos without a place one that covers no other, once", async () => {
    const { store, port } = boardStore('{"MEMO-1": [0, 0]}');
    const board = new MemoBoard(port, fail);
    board.settle(["MEMO-1", "MEMO-2"]);
    await board.load();
    expect(store.writes).toBe(0);

    board.settle(["MEMO-1", "MEMO-2", "MEMO-3"]);
    board.settle(["MEMO-1", "MEMO-2", "MEMO-3"]);
    await board.load();
    expect(store.writes).toBe(1);
    const places = [...parseBoard(store.text!)!.values()];
    expect(places).toHaveLength(3);
    for (const [at, place] of places.entries()) {
      const others = places.filter((_, index) => index !== at);
      expect(freeSpot(place, others)).toEqual(place);
    }
  });

  it("is loaded after a place that was set first", async () => {
    const { port } = boardStore('{"MEMO-1": [1, 2]}');
    const board = new MemoBoard(port, fail);
    const placed = board.place("MEMO-2", { x: 5, y: 5 });
    await Promise.all([board.load(), placed]);
    expect([board.get("MEMO-1"), board.get("MEMO-2")]).toEqual([
      { x: 1, y: 2 },
      { x: 5, y: 5 },
    ]);
  });

  it("leaves out the entries that hold no place", () => {
    expect([...parseBoard('{"A": [1, 2], "B": "x", "C": [1]}')!.keys()]).toEqual(["A"]);
  });

  it.each(['<<<<<<< HEAD\n{"MEMO-1": [900, 900]}\n', "", "[]"])(
    "never writes over a file it cannot read: %j",
    async (broken) => {
      const { store, port } = boardStore(broken);
      const errors: unknown[] = [];
      const board = new MemoBoard(port, (error) => errors.push(error));
      await board.load();
      board.settle(["MEMO-1"]);
      await board.place("MEMO-1", { x: 5, y: 6 });
      expect(board.get("MEMO-1")).toEqual({ x: 5, y: 6 });
      expect([store.text, store.writes, errors.length]).toEqual([broken, 0, 1]);

      store.text = '{"MEMO-1": [900, 900]}';
      await board.load();
      expect(board.get("MEMO-1")).toEqual({ x: 900, y: 900 });
    },
  );

  it("gives two memos with one id a key each", () => {
    const memos = [memo("MEMO-1", "A"), memo("MEMO-1", "B"), memo("MEMO-2", "C")];
    expect([...boardKeys(memos).values()]).toEqual(["MEMO-1", "MEMO-1 B", "MEMO-2"]);
  });
});

describe("board camera", () => {
  it("keeps the point under the pointer in place while it zooms", () => {
    const pointer = { x: 300, y: 200 };
    const before = toBoardPoint(DEFAULT_CAMERA, pointer);
    const after = toBoardPoint(zoomAt(DEFAULT_CAMERA, 1.7, pointer), pointer);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
    expect(zoomAt(DEFAULT_CAMERA, 100, pointer).zoom).toBe(2);
  });

  it("fits every card and centers one in the free area", () => {
    const cards = [
      { left: -500, top: 0, width: 220, height: 150 },
      { left: 1500, top: 900, width: 220, height: 150 },
    ];
    const { x, y, zoom } = fitCamera(cards, { width: 1000, height: 700 });
    expect(-500 * zoom + x).toBeGreaterThanOrEqual(0);
    expect(1720 * zoom + x).toBeLessThanOrEqual(1000);
    expect(1050 * zoom + y).toBeLessThanOrEqual(700);

    const focused = focusCamera(cards[1], { width: 400, height: 600 });
    expect((1500 + 110) * focused.zoom + focused.x).toBeCloseTo(200);
  });
});

function noteVault(content: string) {
  const state = { content, frontmatter: {} as Record<string, unknown>, renamedTo: "" };
  const vault = {
    processNote: async (_path: string, update: (text: string) => string) => {
      state.content = update(state.content);
    },
    updateFrontmatter: async (_path: string, update: (f: Record<string, unknown>) => void) =>
      update(state.frontmatter),
    renameNote: async (_path: string, next: string) => {
      state.renamedTo = next;
    },
    hasPath: () => false,
  } as unknown as AtlasApiVault;
  return { state, vault };
}

describe("updateMemo", () => {
  const head = "---\nmnt_object: memo\n---\n";
  const before = { text: "Old", color: "gold" } as const;

  it("writes the text and color and names the note after its first line", async () => {
    const { state, vault } = noteVault(`${head}\nOld\n`);
    const saved = await updateMemo(vault, memo("MEMO-1", "Old"), before, {
      text: "New line\nmore\n",
      color: "sky",
    });

    expect(saved).toBe(true);
    expect(state).toEqual({
      content: `${head}\nNew line\nmore\n`,
      frontmatter: { mnt_color: "sky" },
      renamedTo: "minutiae/object/memo/MEMO-1 New line.md",
    });
  });

  it("leaves a note that changed elsewhere as it is", async () => {
    const { state, vault } = noteVault(`${head}\nFrom another device\n`);
    const saved = await updateMemo(vault, memo("MEMO-1", "Old"), before, {
      ...before,
      text: "Mine",
    });

    expect(saved).toBe(false);
    expect(state.content).toContain("From another device");
    expect(state.renamedTo).toBe("");
  });

  it("keeps the old text when the sheet was emptied", async () => {
    const { state, vault } = noteVault(`${head}\nOld\n`);
    expect(await updateMemo(vault, memo("MEMO-1", "Old"), before, { ...before, text: " " })).toBe(
      true,
    );
    expect(state.content).toContain("Old");
  });
});

describe("interceptOpenFile", () => {
  it("hands over claimed files only, until it is stopped", async () => {
    const shown: string[] = [];
    const handed: string[] = [];
    const prototype = { openFile: async (file: { path: string }) => void shown.push(file.path) };
    const original = prototype.openFile;
    const stop = interceptOpenFile(
      prototype as never,
      (file) => file.path === "memo.md",
      (file) => handed.push(file.path),
    );
    await prototype.openFile({ path: "memo.md" });
    await prototype.openFile({ path: "note.md" });
    expect([handed, shown]).toEqual([["memo.md"], ["note.md"]]);

    stop();
    expect(prototype.openFile).toBe(original);
  });
});
