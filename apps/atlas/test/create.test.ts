import { describe, expect, it } from "bun:test";

import {
  type ObjectVault,
  buildObjectNote,
  createObject,
  formatCreatedAt,
  planRetype,
  prepareTypeFolder,
  serializeObjectNote,
} from "../src/create";
import { TYPE_SCHEMAS } from "../src/schema";

const NOW = new Date(2026, 11, 21, 9, 5, 3).getTime();

interface FakeState {
  notes: Set<string>;
  files: Map<string, string>;
  folders: string[];
  written: Map<string, string>;
}

/** `stale` paths exist for the path check but are missing from the folder listing. */
function fakeVault(
  init: { notes?: string[]; files?: Record<string, string>; stale?: string[] } = {},
) {
  const state: FakeState = {
    notes: new Set(init.notes ?? []),
    files: new Map(Object.entries(init.files ?? {})),
    folders: [],
    written: new Map(),
  };
  const stale = new Set(init.stale ?? []);
  const vault: ObjectVault = {
    exists: async (path) => state.files.has(path) || state.folders.includes(path),
    read: async (path) => state.files.get(path) ?? "",
    write: async (path, content) => {
      state.files.set(path, content);
      state.written.set(path, content);
    },
    ensureFolder: async (path) => {
      state.folders.push(path);
    },
    basenamesUnder: (folder) =>
      [...state.notes]
        .filter((path) => path.startsWith(folder + "/"))
        .map((path) => (path.split("/").pop() ?? path).replace(/\.md$/, "")),
    hasPath: (path) => state.notes.has(path) || stale.has(path),
    createNote: async (path) => {
      state.notes.add(path);
    },
  };
  return { vault, state };
}

const decisionFolder = "minutiae/object/decision";

describe("formatCreatedAt", () => {
  it("writes local time as the tracker does", () => {
    expect(formatCreatedAt(NOW)).toBe("2026-12-21T09:05:03");
  });
});

describe("serializeObjectNote", () => {
  it("quotes links and numbers, keeps timestamps bare, and writes lists as blocks", () => {
    expect(
      serializeObjectNote(
        { a: "[[X]]", b: "plain", c: "123", d: "2026-12-21T09:05:03", e: ["[[Y]]"], f: [] },
        "Body  \n\n",
      ),
    ).toBe(
      [
        "---",
        'a: "[[X]]"',
        "b: plain",
        'c: "123"',
        "d: 2026-12-21T09:05:03",
        "e:",
        '  - "[[Y]]"',
        "f: []",
        "---",
        "",
        "Body",
        "",
      ].join("\n"),
    );
  });

  it("leaves no blank body line when the body is empty", () => {
    expect(serializeObjectNote({ a: "b" }, "")).toBe("---\na: b\n---\n");
  });
});

describe("buildObjectNote", () => {
  it("starts a decision with its keys, the prefilled relation and the default body", () => {
    expect(buildObjectNote("decision", NOW, { mnt_supersedes: "[[DEC-1 A]]" })).toBe(
      [
        "---",
        "mnt_object: decision",
        "mnt_created: 2026-12-21T09:05:03",
        'mnt_supersedes: "[[DEC-1 A]]"',
        "---",
        "",
        "## Context",
        "",
        "## Decision",
        "",
        "## Consequences",
        "",
      ].join("\n"),
    );
  });

  it("starts a meeting with the agenda headings and list relations", () => {
    const note = buildObjectNote("meeting", NOW, {
      mnt_initiative: "[[INI-1 Core]]",
      mnt_attendees: ["[[PER-1 Kim]]", "[[PER-2 Lee]]"],
    });
    expect(note).toContain('mnt_initiative: "[[INI-1 Core]]"');
    expect(note).toContain('mnt_attendees:\n  - "[[PER-1 Kim]]"\n  - "[[PER-2 Lee]]"');
    expect(note).toContain("## 안건\n\n## 메모\n\n## 액션 아이템\n");
    expect(note).not.toContain("mnt_date");
  });

  it("writes only the caller's keys for the types the tracker fills in on read", () => {
    for (const type of ["issue", "project", "initiative"] as const) {
      expect(buildObjectNote(type, NOW, {})).toBe(
        "---\nmnt_object: " + type + "\nmnt_created: 2026-12-21T09:05:03\n---\n",
      );
    }
    expect(buildObjectNote("issue", NOW, { mnt_project: "[[PRJ-2 P]]" })).toContain(
      'mnt_project: "[[PRJ-2 P]]"',
    );
  });

  it("has no body for the other types without a default", () => {
    for (const type of ["note", "person", "team"] as const) {
      expect(TYPE_SCHEMAS[type].defaultBody).toBe("");
      expect(buildObjectNote(type, NOW, {}).endsWith("---\n")).toBe(true);
    }
  });

  it("does not let a prefill override the type, or add keys outside mnt_, or empty lists", () => {
    const note = buildObjectNote("note", NOW, {
      mnt_object: "issue",
      title: "x",
      mnt_related: [],
    });
    expect(note).toBe("---\nmnt_object: note\nmnt_created: 2026-12-21T09:05:03\n---\n");
  });
});

describe("prepareTypeFolder", () => {
  it("creates the folder and object.json for a type with neither", async () => {
    const { vault, state } = fakeVault();
    expect(await prepareTypeFolder(vault, "decision")).toBe("DEC");
    expect(state.folders).toEqual([decisionFolder]);
    expect(JSON.parse(state.written.get(decisionFolder + "/object.json") ?? "")).toEqual({
      usedBy: ["atlas"],
      idPrefix: "DEC",
    });
  });

  it("adds atlas to an object.json without it and keeps the rest", async () => {
    const { vault, state } = fakeVault({
      files: {
        "minutiae/object/issue/object.json": '{"usedBy":["tracker"],"idPrefix":"TSK","extra":1}',
      },
    });
    expect(await prepareTypeFolder(vault, "issue")).toBe("TSK");
    expect(JSON.parse(state.written.get("minutiae/object/issue/object.json") ?? "")).toEqual({
      usedBy: ["tracker", "atlas"],
      idPrefix: "TSK",
      extra: 1,
    });
  });

  it("does not write an object.json that is complete", async () => {
    const { vault, state } = fakeVault({
      files: { [decisionFolder + "/object.json"]: '{"usedBy":["atlas"],"idPrefix":"ADR"}' },
    });
    expect(await prepareTypeFolder(vault, "decision")).toBe("ADR");
    expect(state.written.size).toBe(0);
  });

  it("fills in a missing idPrefix with the default", async () => {
    const { vault, state } = fakeVault({
      files: { [decisionFolder + "/object.json"]: '{"usedBy":["atlas"]}' },
    });
    expect(await prepareTypeFolder(vault, "decision")).toBe("DEC");
    expect(JSON.parse(state.written.get(decisionFolder + "/object.json") ?? "").idPrefix).toBe(
      "DEC",
    );
  });

  it("leaves an object.json it cannot read alone and uses the default prefix", async () => {
    const { vault, state } = fakeVault({ files: { [decisionFolder + "/object.json"]: "nope" } });
    expect(await prepareTypeFolder(vault, "decision")).toBe("DEC");
    expect(state.written.size).toBe(0);
  });
});

describe("createObject", () => {
  it("numbers after the highest id, gaps and subfolders included", async () => {
    const { vault } = fakeVault({
      notes: [
        decisionFolder + "/DEC-1 A.md",
        decisionFolder + "/DEC-4 B.md",
        decisionFolder + "/old/DEC-7 C.md",
        decisionFolder + "/ISS-99 Other prefix.md",
        decisionFolder + "/No id.md",
      ],
    });
    const created = await createObject(vault, "decision", "New one", {}, NOW);
    expect(created).toMatchObject({
      id: "DEC-8",
      path: decisionFolder + "/DEC-8 New one.md",
      title: "New one",
      basename: "DEC-8 New one",
      type: "decision",
    });
  });

  it("starts at 1 in a missing folder and sets the folder up", async () => {
    const { vault, state } = fakeVault();
    const created = await createObject(vault, "person", "Kim", {}, NOW);
    expect(created.path).toBe("minutiae/object/person/PER-1 Kim.md");
    expect(state.folders).toEqual(["minutiae/object/person"]);
    expect(state.notes.has(created.path)).toBe(true);
  });

  it("uses the prefix of object.json", async () => {
    const { vault } = fakeVault({
      notes: [decisionFolder + "/ADR-2 A.md", decisionFolder + "/DEC-9 B.md"],
      files: { [decisionFolder + "/object.json"]: '{"usedBy":["atlas"],"idPrefix":"adr"}' },
    });
    expect((await createObject(vault, "decision", "C", {}, NOW)).id).toBe("ADR-3");
  });

  it("takes the next number when the path exists already", async () => {
    const { vault } = fakeVault({
      notes: [decisionFolder + "/DEC-1 A.md"],
      stale: [decisionFolder + "/DEC-2 Foo.md", decisionFolder + "/DEC-3 Foo.md"],
    });
    expect((await createObject(vault, "decision", "Foo", {}, NOW)).id).toBe("DEC-4");
  });

  it("writes the note with the keys and body", async () => {
    const written: Record<string, string> = {};
    const { vault } = fakeVault();
    const created = await createObject(
      { ...vault, createNote: async (path, content) => void (written[path] = content) },
      "decision",
      "Pick one",
      { mnt_supersedes: "[[DEC-1 A]]" },
      NOW,
    );
    expect(written[created.path]).toBe(
      buildObjectNote("decision", NOW, { mnt_supersedes: "[[DEC-1 A]]" }),
    );
  });

  it("cleans the title for the file name", async () => {
    const { vault } = fakeVault();
    const created = await createObject(vault, "note", "  a/b: c?  ", {}, NOW);
    expect(created.path).toBe("minutiae/object/note/NOTE-1 a b c.md");
    expect(created.title).toBe("a b c");
  });

  it("creates secret notes inside the type's secrets/ folder without colliding on ids", async () => {
    const { vault, state } = fakeVault({
      notes: [decisionFolder + "/DEC-1 A.md", decisionFolder + "/secrets/DEC-2 Secret.md"],
    });
    const created = await createObject(vault, "decision", "Hidden", {}, NOW, undefined, true);
    expect(created).toMatchObject({
      id: "DEC-3",
      path: decisionFolder + "/secrets/DEC-3 Hidden.md",
      title: "Hidden",
    });
    expect(state.folders).toEqual([decisionFolder, decisionFolder + "/secrets"]);
    expect(state.notes.has(created.path)).toBe(true);
  });

  it("refuses an empty title", async () => {
    const { vault } = fakeVault();
    await expect(createObject(vault, "note", " / ", {}, NOW)).rejects.toThrow("Title is required.");
  });
});

describe("planRetype", () => {
  const issueFolder = "minutiae/object/issue";

  it("gives the note the next id of the new type in its folder", async () => {
    const { vault, state } = fakeVault({
      notes: [issueFolder + "/ISS-22 Old.md"],
      files: { [issueFolder + "/object.json"]: '{"usedBy":["tracker"],"idPrefix":"ISS"}' },
    });
    expect(await planRetype(vault, "issue", "Rough idea")).toEqual({
      ok: true,
      id: "ISS-23",
      path: issueFolder + "/ISS-23 Rough idea.md",
    });
    expect(JSON.parse(state.written.get(issueFolder + "/object.json") ?? "").usedBy).toEqual([
      "tracker",
      "atlas",
    ]);
  });

  it("keeps secret notes inside the new type's secrets/ folder when retyping", async () => {
    const { vault } = fakeVault({ notes: [issueFolder + "/ISS-3 A.md"] });
    expect(await planRetype(vault, "issue", "Private bug", true)).toEqual({
      ok: true,
      id: "ISS-4",
      path: issueFolder + "/secrets/ISS-4 Private bug.md",
    });
  });

  it("reports a target that exists and an empty title", async () => {
    const { vault } = fakeVault({ stale: ["minutiae/object/note/NOTE-1 Same.md"] });
    expect(await planRetype(vault, "note", "Same")).toEqual({
      ok: false,
      reason: "exists",
      path: "minutiae/object/note/NOTE-1 Same.md",
    });
    expect(await planRetype(vault, "note", "?")).toEqual({
      ok: false,
      reason: "empty-title",
      path: "",
    });
  });
});
