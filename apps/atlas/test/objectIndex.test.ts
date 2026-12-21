import { describe, expect, it } from "bun:test";

import { ObjectIndex, type IndexedFile, toAtlasObject } from "../src/objectIndex";

function note(path: string, frontmatter: Record<string, unknown> | null): IndexedFile {
  const name = path.split("/").pop() ?? path;
  return { path, basename: name.replace(/\.md$/, ""), frontmatter };
}

const decision = note("minutiae/object/decision/DEC-2 Use SQLite.md", { mnt_object: "decision" });
const person = note("minutiae/object/person/PER-1 김철수.md", { mnt_object: "person" });

describe("toAtlasObject", () => {
  it("reads the id and title from the file name", () => {
    expect(toAtlasObject(decision)).toMatchObject({
      type: "decision",
      id: "DEC-2",
      title: "Use SQLite",
      path: decision.path,
    });
  });

  it("keeps the whole name as title when it has no id", () => {
    expect(
      toAtlasObject(note("minutiae/object/note/Scratch.md", { mnt_object: "note" })),
    ).toMatchObject({
      id: null,
      title: "Scratch",
    });
  });

  it("includes notes in subfolders, secrets included", () => {
    const secret = note("minutiae/object/note/secrets/NOTE-1 Key.md", { mnt_object: "note" });
    expect(toAtlasObject(secret)?.id).toBe("NOTE-1");
  });

  it("rejects a note whose mnt_object differs from its folder", () => {
    expect(
      toAtlasObject(note("minutiae/object/person/PER-2 X.md", { mnt_object: "meeting" })),
    ).toBeNull();
  });

  it("rejects a typed note outside its type folder", () => {
    expect(toAtlasObject(note("Inbox/DEC-3 Loose.md", { mnt_object: "decision" }))).toBeNull();
    expect(
      toAtlasObject(note("minutiae/object/decisions/DEC-3 X.md", { mnt_object: "decision" })),
    ).toBeNull();
  });

  it("rejects notes without frontmatter, with an unknown type, or typed area", () => {
    expect(toAtlasObject(note("minutiae/object/note/NOTE-1 A.md", null))).toBeNull();
    expect(toAtlasObject(note("minutiae/object/book/B-1 A.md", { mnt_object: "book" }))).toBeNull();
    expect(
      toAtlasObject(note("minutiae/object/area/AREA-1 Home.md", { mnt_object: "area" })),
    ).toBeNull();
  });
});

describe("ObjectIndex", () => {
  it("collects only objects on rebuild and lists them sorted by id", () => {
    const index = new ObjectIndex();
    index.rebuild([
      note("minutiae/object/decision/DEC-10 Later.md", { mnt_object: "decision" }),
      decision,
      person,
      note("Inbox/Plain.md", {}),
    ]);
    expect(index.list().map((object) => object.id)).toEqual(["DEC-2", "DEC-10", "PER-1"]);
    expect(index.list("person").map((object) => object.title)).toEqual(["김철수"]);
    expect(index.get(decision.path)?.type).toBe("decision");
    expect(index.get("Inbox/Plain.md")).toBeNull();
  });

  it("drops what a rebuild no longer finds", () => {
    const index = new ObjectIndex();
    index.rebuild([decision, person]);
    index.rebuild([person]);
    expect(index.list().map((object) => object.id)).toEqual(["PER-1"]);
  });

  it("adds an object when its metadata changes and removes it when the type stops matching", () => {
    const index = new ObjectIndex();
    const plain = note("minutiae/object/person/PER-3 Lee.md", {});
    index.upsert(plain);
    expect(index.list()).toHaveLength(0);

    index.upsert({ ...plain, frontmatter: { mnt_object: "person", mnt_role: "Dev" } });
    expect(index.get(plain.path)?.frontmatter.mnt_role).toBe("Dev");

    index.upsert({ ...plain, frontmatter: { mnt_object: "meeting" } });
    expect(index.get(plain.path)).toBeNull();
  });

  it("removes a deleted note", () => {
    const index = new ObjectIndex();
    index.rebuild([decision]);
    index.remove(decision.path);
    expect(index.list()).toHaveLength(0);
  });

  it("follows a rename, so the id and title change with the file name", () => {
    const index = new ObjectIndex();
    index.rebuild([decision]);
    const renamed = note("minutiae/object/decision/DEC-2 Use Postgres.md", {
      mnt_object: "decision",
    });
    index.rename(decision.path, renamed);
    expect(index.get(decision.path)).toBeNull();
    expect(index.get(renamed.path)).toMatchObject({ id: "DEC-2", title: "Use Postgres" });
  });

  it("drops an object moved out of its type folder", () => {
    const index = new ObjectIndex();
    index.rebuild([decision]);
    index.rename(decision.path, note("Inbox/DEC-2 Use SQLite.md", { mnt_object: "decision" }));
    expect(index.list()).toHaveLength(0);
  });

  it("picks up a note moved into its type folder", () => {
    const index = new ObjectIndex();
    index.rename(
      "Inbox/Idea.md",
      note("minutiae/object/note/NOTE-1 Idea.md", { mnt_object: "note" }),
    );
    expect(index.list().map((object) => object.id)).toEqual(["NOTE-1"]);
  });

  it("notifies subscribers on every change to objects and stays quiet for other notes", () => {
    const index = new ObjectIndex();
    let calls = 0;
    const unsubscribe = index.subscribe(() => calls++);

    index.upsert(note("Inbox/Plain.md", {}));
    index.remove("Inbox/Plain.md");
    index.rename("Inbox/A.md", note("Inbox/B.md", {}));
    expect(calls).toBe(0);

    index.rebuild([decision]);
    expect(calls).toBe(1);
    index.upsert({ ...decision, frontmatter: { mnt_object: "decision", mnt_status: "accepted" } });
    expect(calls).toBe(2);
    index.rename(
      decision.path,
      note("minutiae/object/decision/DEC-2 New.md", { mnt_object: "decision" }),
    );
    expect(calls).toBe(3);
    index.remove("minutiae/object/decision/DEC-2 New.md");
    expect(calls).toBe(4);

    unsubscribe();
    index.rebuild([person]);
    expect(calls).toBe(4);
  });

  it("returns a fresh list after a change", () => {
    const index = new ObjectIndex();
    index.rebuild([decision]);
    const before = index.list();
    index.upsert(person);
    expect(before).toHaveLength(1);
    expect(index.list()).toHaveLength(2);
  });
});
