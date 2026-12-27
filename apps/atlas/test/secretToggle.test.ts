import { describe, expect, it } from "bun:test";

import { secretTogglePath } from "@minutiae/shared/objectFolders";

import type { AtlasObject } from "../src/objectIndex";
import {
  SecretMoveQueue,
  createSecretToggle,
  isSecretOnlyMove,
  syncSecretToggle,
} from "../src/page/secretToggle";
import { fakeRoot } from "./fakeDom";

function makeNote(path = "minutiae/object/note/NOTE-1 Key.md"): AtlasObject {
  return {
    type: "note",
    path,
    basename: "NOTE-1 Key",
    id: "NOTE-1",
    title: "Key",
    frontmatter: { mnt_object: "note" },
  };
}

describe("isSecretOnlyMove", () => {
  it("matches only moves into or out of secrets/ for the same note", () => {
    const plain = "minutiae/object/note/NOTE-1 Key.md";
    const secret = "minutiae/object/note/secrets/NOTE-1 Key.md";
    expect(isSecretOnlyMove(plain, secret, "note")).toBe(true);
    expect(isSecretOnlyMove(secret, plain, "note")).toBe(true);
    expect(isSecretOnlyMove(plain, plain, "note")).toBe(false);
    expect(isSecretOnlyMove(plain, "minutiae/object/note/NOTE-1 Other.md", "note")).toBe(false);
    expect(isSecretOnlyMove(plain, "minutiae/object/decision/secrets/DEC-1 Key.md", "note")).toBe(
      false,
    );
  });
});

describe("createSecretToggle and syncSecretToggle", () => {
  it("updates only the toggle button classes, aria attributes, and icon in place", () => {
    const root = fakeRoot();
    const icons: string[] = [];
    let clicks = 0;
    const renderIcon = (_el: HTMLElement, icon: string) => icons.push(icon);
    const rawButton = createSecretToggle(root, false, () => (clicks += 1), renderIcon);
    const button = root.find("atlas-secret-toggle");

    expect(button.hasClass("is-secret")).toBe(false);
    expect(button.attrs.get("aria-pressed")).toBe("false");
    expect(icons).toEqual(["lock-open"]);

    syncSecretToggle(rawButton, true, renderIcon);
    expect(button.hasClass("is-secret")).toBe(true);
    expect(button.attrs.get("aria-pressed")).toBe("true");
    expect(icons).toEqual(["lock-open", "lock"]);

    button.dispatch("click");
    expect(clicks).toBe(1);

    syncSecretToggle(rawButton, true, renderIcon, false);
    expect(button.attrs.get("aria-label")).toContain("MCP는 항상 차단");
  });
});

describe("SecretMoveQueue", () => {
  it("flips UI immediately, coalesces rapid clicks, and converges cleanly", async () => {
    const object = makeNote();
    const rendered: boolean[] = [];
    const calls: { path: string; secret: boolean; resolve: (next: string | null) => void }[] = [];
    const queue = new SecretMoveQueue({
      getObject: () => object,
      applyMovedPath: (nextPath) => {
        object.path = nextPath;
      },
      renderState: (secret) => rendered.push(secret),
      move: (target, secret) =>
        new Promise((resolve) => {
          calls.push({ path: target.path, secret, resolve });
        }),
    });

    queue.toggle();
    expect(rendered).toEqual([true]);
    expect(queue.displayedSecret()).toBe(true);
    expect(queue.isBusy()).toBe(true);
    expect(calls).toHaveLength(1);

    // Rapid second click before the first rename finishes.
    queue.toggle();
    expect(rendered).toEqual([true, false]);
    expect(queue.displayedSecret()).toBe(false);
    expect(calls).toHaveLength(1);

    calls[0].resolve(secretTogglePath(calls[0].path, "note", true));
    await Promise.resolve();
    await Promise.resolve();

    expect(object.path).toBe("minutiae/object/note/secrets/NOTE-1 Key.md");
    expect(calls).toHaveLength(2);
    expect(calls[1].secret).toBe(false);

    calls[1].resolve(secretTogglePath(calls[1].path, "note", false));
    await Promise.resolve();
    await Promise.resolve();

    expect(object.path).toBe("minutiae/object/note/NOTE-1 Key.md");
    expect(queue.isBusy()).toBe(false);
    expect(rendered.at(-1)).toBe(false);
  });

  it("rolls back the button state when the move fails or throws", async () => {
    const object = makeNote();
    const rendered: boolean[] = [];
    const queue = new SecretMoveQueue({
      getObject: () => object,
      applyMovedPath: (nextPath) => {
        object.path = nextPath;
      },
      renderState: (secret) => rendered.push(secret),
      move: async () => null,
    });

    queue.toggle();
    expect(rendered).toEqual([true]);
    await Promise.resolve();
    await Promise.resolve();
    expect(object.path).toBe("minutiae/object/note/NOTE-1 Key.md");
    expect(queue.isBusy()).toBe(false);
    expect(rendered).toEqual([true, false]);

    const throwingRendered: boolean[] = [];
    const throwingQueue = new SecretMoveQueue({
      getObject: () => object,
      applyMovedPath: (nextPath) => {
        object.path = nextPath;
      },
      renderState: (secret) => throwingRendered.push(secret),
      move: async () => {
        throw new Error("disk full");
      },
    });
    throwingQueue.toggle();
    await Promise.resolve();
    await Promise.resolve();
    expect(throwingQueue.isBusy()).toBe(false);
    expect(throwingRendered).toEqual([true, false]);
  });

  it("ignores an in-flight completion after reset on note switch", async () => {
    const object = makeNote();
    const rendered: boolean[] = [];
    let finish!: (next: string | null) => void;
    const queue = new SecretMoveQueue({
      getObject: () => object,
      applyMovedPath: (nextPath) => {
        object.path = nextPath;
      },
      renderState: (secret) => rendered.push(secret),
      move: () => new Promise((resolve) => (finish = resolve)),
    });

    queue.toggle();
    queue.reset();
    object.path = "minutiae/object/note/NOTE-2 Other.md";
    finish("minutiae/object/note/secrets/NOTE-1 Key.md");
    await Promise.resolve();
    await Promise.resolve();

    expect(object.path).toBe("minutiae/object/note/NOTE-2 Other.md");
    expect(rendered).toEqual([true]);
  });
});
