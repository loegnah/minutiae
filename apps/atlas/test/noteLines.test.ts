import { describe, expect, it } from "bun:test";

import { NoteLines, type NoteSource } from "../src/page/noteLines";

function fakeSource() {
  const versions = new Map<string, string>();
  const texts = new Map<string, string>();
  const pending: { path: string; resolve: (text: string | null) => void }[] = [];
  const source: NoteSource = {
    version: (path) => versions.get(path) ?? null,
    read: (path) =>
      new Promise((resolve) => {
        pending.push({ path, resolve });
      }),
  };
  return {
    source,
    pending,
    set(path: string, version: string, text: string) {
      versions.set(path, version);
      texts.set(path, text);
    },
    text: (path: string) => texts.get(path) ?? null,
  };
}

async function settle(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe("NoteLines", () => {
  it("has no lines for a missing note and does not read it", () => {
    const fake = fakeSource();
    expect(new NoteLines(fake.source).get("a.md")).toBeNull();
    expect(fake.pending).toHaveLength(0);
  });

  it("starts a read on the first ask, answers null, and tells listeners when the lines arrive", async () => {
    const fake = fakeSource();
    fake.set("a.md", "1", "x\ny");
    const lines = new NoteLines(fake.source);
    let notified = 0;
    lines.subscribe(() => (notified += 1));

    expect(lines.get("a.md")).toBeNull();
    expect(lines.get("a.md")).toBeNull();
    expect(fake.pending).toHaveLength(1);

    fake.pending[0].resolve(fake.text("a.md"));
    await settle();
    expect(notified).toBe(1);
    expect(lines.get("a.md")).toEqual(["x", "y"]);
    expect(fake.pending).toHaveLength(1);
  });

  it("splits Windows line endings", async () => {
    const fake = fakeSource();
    fake.set("a.md", "1", "x\r\ny");
    const lines = new NoteLines(fake.source);
    lines.get("a.md");
    fake.pending[0].resolve("x\r\ny");
    await settle();
    expect(lines.get("a.md")).toEqual(["x", "y"]);
  });

  it("serves the old lines while a newer version loads, then the new ones", async () => {
    const fake = fakeSource();
    fake.set("a.md", "1", "old");
    const lines = new NoteLines(fake.source);
    lines.get("a.md");
    fake.pending[0].resolve("old");
    await settle();

    fake.set("a.md", "2", "new");
    expect(lines.get("a.md")).toEqual(["old"]);
    expect(fake.pending).toHaveLength(2);
    fake.pending[1].resolve("new");
    await settle();
    expect(lines.get("a.md")).toEqual(["new"]);
  });

  it("ignores a read that a newer version has replaced", async () => {
    const fake = fakeSource();
    fake.set("a.md", "1", "first");
    const lines = new NoteLines(fake.source);
    lines.get("a.md");
    fake.set("a.md", "2", "second");
    lines.get("a.md");

    fake.pending[1].resolve("second");
    await settle();
    fake.pending[0].resolve("first");
    await settle();
    expect(lines.get("a.md")).toEqual(["second"]);
  });

  it("drops what it holds on forget and ignores a read still in flight", async () => {
    const fake = fakeSource();
    fake.set("a.md", "1", "text");
    const lines = new NoteLines(fake.source);
    lines.get("a.md");
    lines.forget("a.md");
    fake.pending[0].resolve("text");
    await settle();
    expect(lines.get("a.md")).toBeNull();
    expect(fake.pending).toHaveLength(2);
  });

  it("keeps cached lines across a rename without reading again", async () => {
    const fake = fakeSource();
    fake.set("a.md", "1", "line 1\nline 2");
    const lines = new NoteLines(fake.source);
    lines.get("a.md");
    fake.pending[0].resolve("line 1\nline 2");
    await settle();

    fake.set("secrets/a.md", "1", "line 1\nline 2");
    lines.rename("a.md", "secrets/a.md");
    expect(lines.get("secrets/a.md")).toEqual(["line 1", "line 2"]);
    expect(fake.pending).toHaveLength(1);
  });

  it("tries again after a failed read", async () => {
    let fail = true;
    const lines = new NoteLines({
      version: () => "1",
      read: async () => {
        if (fail) throw new Error("disk");
        return "ok";
      },
    });
    expect(lines.get("a.md")).toBeNull();
    await settle();
    await settle();
    fail = false;
    expect(lines.get("a.md")).toBeNull();
    await settle();
    await settle();
    expect(lines.get("a.md")).toEqual(["ok"]);
  });
});
