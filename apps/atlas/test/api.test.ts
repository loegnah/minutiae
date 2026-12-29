import { describe, expect, it } from "bun:test";

import type { AtlasEntityRef } from "@minutiae/shared/atlasApi";

import { type AtlasApiVault, createAtlasApi } from "../src/api";
import { type GraphFile, ObjectGraph } from "../src/objectGraph";
import { ObjectIndex } from "../src/objectIndex";

const ROOT = "minutiae/object";
const FRONTMATTER = /^---\n([\s\S]*?)---\n/;

type Frontmatter = Record<string, unknown>;

function basenameOf(path: string): string {
  return path.split("/").pop()!.replace(/\.md$/, "");
}

function linksOf(frontmatter: Frontmatter): { key: string; link: string }[] {
  return Object.entries(frontmatter).flatMap(([key, value]) =>
    [value].flat().flatMap((item, at) => {
      const link = /^\[\[(.+)\]\]$/.exec(String(item))?.[1];
      return link ? [{ key: Array.isArray(value) ? `${key}.${at}` : key, link }] : [];
    }),
  );
}

/** Notes live in a map; like Obsidian, the index learns about a write only some time later. */
function setup(
  notes: Record<string, string>,
  options: { indexDelayMs?: number | null; now?: () => number } = {},
) {
  const { indexDelayMs = 5, now } = options;
  const files = new Map<string, string>(
    Object.entries(notes).map(([name, text]) => [`${ROOT}/${name}.md`, text] as const),
  );
  const others = new Map<string, string>();
  const trashed: string[] = [];
  const pathOfLink = (link: string) =>
    [...files.keys()].find((path) => basenameOf(path) === link) ?? null;
  const parse = (path: string): GraphFile => {
    const text = files.get(path)!;
    const frontmatter = Bun.YAML.parse(FRONTMATTER.exec(text)?.[1] ?? "{}") as Frontmatter;
    const body = text.replace(FRONTMATTER, "");
    return {
      path,
      basename: basenameOf(path),
      frontmatter,
      frontmatterLinks: linksOf(frontmatter),
      links: [...body.matchAll(/\[\[(.+?)\]\]/g)].map((match) => ({ link: match[1] })),
      listItems: [],
    };
  };

  const objects = new ObjectIndex();
  const graph = new ObjectGraph(objects, pathOfLink);
  objects.rebuild([...files.keys()].map(parse));
  graph.rebuild([...files.keys()].map(parse));

  const written = (path: string, text: string) => {
    files.set(path, text);
    if (indexDelayMs === null) return;
    setTimeout(() => {
      if (!files.has(path)) return;
      objects.upsert(parse(path));
      graph.upsert(parse(path));
    }, indexDelayMs);
  };

  const vault: AtlasApiVault = {
    exists: async (path) => others.has(path),
    read: async (path) => others.get(path)!,
    write: async (path, content) => void others.set(path, content),
    ensureFolder: async () => {},
    basenamesUnder: (folder) =>
      [...files.keys()].filter((path) => path.startsWith(`${folder}/`)).map(basenameOf),
    hasPath: (path) => files.has(path),
    createNote: async (path, content) => {
      await Bun.sleep(1);
      written(path, content);
    },
    readNote: async (path) => files.get(path)!,
    processNote: async (path, update) => written(path, update(files.get(path)!)),
    updateFrontmatter: async (path, update) => {
      const frontmatter = parse(path).frontmatter!;
      update(frontmatter);
      const yaml = Bun.YAML.stringify(frontmatter, null, 2);
      written(path, `---\n${yaml}\n---\n${files.get(path)!.replace(FRONTMATTER, "")}`);
    },
    renameNote: async (path, newPath) => {
      const text = files.get(path)!;
      files.delete(path);
      files.set(newPath, text);
      objects.rename(path, parse(newPath));
      graph.rename(path, parse(newPath));
    },
    trashNote: async (path) => {
      files.delete(path);
      trashed.push(path);
      objects.remove(path);
      graph.remove(path);
    },
    linktext: (path) => basenameOf(path),
  };
  const api = createAtlasApi({
    objects,
    graph,
    vault,
    resolveLink: pathOfLink,
    indexTimeoutMs: 40,
    now,
  });
  return { api, files, trashed };
}

function note(type: string, fields = "", body = ""): string {
  return `---\nmnt_object: ${type}\nmnt_created: 2026-12-21T09:05:03\n${fields}---\n${body && `\n${body}\n`}`;
}

const NOTES = {
  "person/PER-1 Kim": note("person", 'mnt_team: "[[TEAM-1 Lab]]"\n'),
  "person/PER-2 Lee": note("person"),
  "team/TEAM-1 Lab": note("team"),
  "initiative/INI-1 Core": note("initiative"),
  "decision/DEC-1 Use HTTP": note(
    "decision",
    'mnt_status: accepted\nmnt_date: 2026-12-20\nmnt_initiative: "[[INI-1 Core]]"\nmnt_related:\n  - "[[PER-1 Kim]]"\n  - "[[Daily note]]"\n',
    "Because [[PER-2 Lee]] asked.",
  ),
  "decision/DEC-2 Use REST": note("decision", "mnt_status: proposed\n"),
};

describe("reading Atlas objects", () => {
  it("lists every status by default, with links resolved to ids", () => {
    const { api } = setup(NOTES);

    const decisions = api.listEntities("decision");

    expect(decisions.map((item) => item.id)).toEqual(["DEC-1", "DEC-2"]);
    expect(decisions[0]).toEqual({
      type: "decision",
      id: "DEC-1",
      title: "Use HTTP",
      filePath: "minutiae/object/decision/DEC-1 Use HTTP.md",
      createdAt: new Date("2026-12-21T09:05:03").toISOString(),
      description: null,
      related: [
        { type: "person", id: "PER-1", title: "Kim" },
        { type: null, id: null, title: "Daily note", link: "[[Daily note]]" },
      ],
      status: "accepted",
      date: "2026-12-20",
      initiative: { type: "initiative", id: "INI-1", title: "Core" },
      supersedes: null,
    });
  });

  it("filters by status and explains a wrong one", () => {
    const { api } = setup(NOTES);

    expect(api.listEntities("decision", { status: "proposed" }).map((item) => item.id)).toEqual([
      "DEC-2",
    ]);
    expect(() => api.listEntities("decision", { status: "done" })).toThrow(
      'Use one of: proposed, accepted, superseded, or "all".',
    );
    expect(() => api.listEntities("person", { status: "done" })).toThrow("has no status");
  });

  it("returns the body and the objects that link here, with the field that holds the link", async () => {
    const { api } = setup(NOTES);

    expect((await api.getEntity("decision", "DEC-1"))?.body).toBe("Because [[PER-2 Lee]] asked.");
    expect((await api.getEntity("person", "PER-1"))?.linkedFrom).toEqual([
      { type: "decision", id: "DEC-1", title: "Use HTTP", field: "related" },
    ]);
    expect((await api.getEntity("person", "PER-2"))?.linkedFrom).toEqual([
      { type: "decision", id: "DEC-1", title: "Use HTTP", field: null },
    ]);
    expect(await api.getEntity("person", "DEC-1")).toBeNull();
  });

  it("treats notes in a secrets folder as missing", async () => {
    const { api, files } = setup({
      ...NOTES,
      "note/NOTE-1 A": note("note", 'mnt_related: ["[[DEC-3 Hidden]]"]\n'),
      "decision/secrets/DEC-3 Hidden": note("decision", 'mnt_related: ["[[PER-1 Kim]]"]\n'),
    });
    const before = new Map(files);

    expect((await api.getEntity("note", "NOTE-1"))?.related).toMatchObject([{ type: null }]);
    expect(api.listEntities("decision").map((item) => item.id)).toEqual(["DEC-1", "DEC-2"]);
    expect(await api.getEntity("decision", "DEC-3")).toBeNull();
    expect(await api.updateEntity("decision", "DEC-3", { body: "x" })).toBeNull();
    expect(await api.deleteEntity("decision", "DEC-3")).toBe(false);
    expect((await api.getEntity("person", "PER-1"))?.linkedFrom).toHaveLength(1);
    const error = await api
      .updateEntity("decision", "DEC-2", { supersedes: "DEC-3" })
      .catch((caught: Error) => caught.message);
    expect(error).not.toContain("Hidden");
    expect(files).toEqual(before);
  });
});

describe("creating Atlas objects", () => {
  it("writes fields in their stored form and is readable right away", async () => {
    const { api, files } = setup(NOTES);

    const created = await api.createEntity("meeting", {
      title: "Weekly",
      date: "2026-12-22T10:30",
      duration: "30",
      attendees: ["PER-1", "PER-2", "PER-1"],
      initiative: "INI-1",
      body: "## Notes\n",
    });

    expect(created).toMatchObject({
      id: "MTG-1",
      date: "2026-12-22T10:30",
      duration: 30,
      attendees: [{ id: "PER-1" }, { id: "PER-2" }],
      body: "## Notes",
    });
    expect(files.get("minutiae/object/meeting/MTG-1 Weekly.md")).toContain("mnt_duration: 30\n");
    expect(files.get("minutiae/object/meeting/MTG-1 Weekly.md")).toContain('  - "[[PER-2 Lee]]"');
    expect(api.listEntities("meeting").map((item) => item.id)).toEqual(["MTG-1"]);
  });

  it("starts with the default headings only when body is omitted", async () => {
    const { api } = setup(NOTES);

    expect((await api.createEntity("decision", { title: "A" })).body).toStartWith("## Context");
    expect((await api.createEntity("decision", { title: "B", body: "" })).body).toBe("");
  });

  it("gives parallel creates different ids", async () => {
    const { api } = setup(NOTES);

    const created = await Promise.all(
      ["A", "B", "C"].map((title) => api.createEntity("note", { title })),
    );

    expect(created.map((item) => item.id)).toEqual(["NOTE-1", "NOTE-2", "NOTE-3"]);
  });

  it("reports every problem at once and creates nothing", async () => {
    const { api, files } = setup(NOTES);
    const count = files.size;

    const error = (await api
      .createEntity("meeting", {
        date: "2026-02-30T10:00",
        duration: "soon",
        attendees: ["PER-9"],
        created: "x",
      })
      .catch((caught) => caught)) as Error;

    expect(error.message).toContain("nothing was changed");
    expect(error.message).toContain('"date" must be a local time as YYYY-MM-DDTHH:mm');
    expect(error.message).toContain('"duration" must be a number');
    expect(error.message).toContain("Existing: PER-1 (Kim), PER-2 (Lee).");
    expect(error.message).toContain('Unknown field "created"');
    expect(error.message).toContain('"title" is required.');
    await expect(api.createEntity("note", { title: "???" })).rejects.toThrow("file name");
    expect(files.size).toBe(count);
  });

  it("answers from what it wrote when the index stays behind", async () => {
    const { api } = setup(NOTES, { indexDelayMs: null });

    expect(await api.createEntity("person", { title: "Park", role: "PM" })).toMatchObject({
      id: "PER-3",
      title: "Park",
      role: "PM",
    });
  });
});

describe("updating Atlas objects", () => {
  it("changes only the given fields and keeps the body", async () => {
    const { api } = setup(NOTES);

    const updated = await api.updateEntity("decision", "DEC-1", {
      status: "superseded",
      initiative: null,
      related: [],
    });

    expect(updated).toMatchObject({
      status: "superseded",
      date: "2026-12-20",
      initiative: null,
      related: [],
      body: "Because [[PER-2 Lee]] asked.",
    });
    expect(api.listEntities("decision", { status: "superseded" })).toHaveLength(1);
  });

  it("renames the note for a new title and keeps the id", async () => {
    const { api, files } = setup(NOTES);

    const updated = await api.updateEntity("decision", "DEC-2", {
      title: "Use gRPC",
      status: "accepted",
      body: "New body",
    });

    expect(updated).toMatchObject({
      id: "DEC-2",
      title: "Use gRPC",
      status: "accepted",
      body: "New body",
      filePath: "minutiae/object/decision/DEC-2 Use gRPC.md",
    });
    expect(files.has("minutiae/object/decision/DEC-2 Use REST.md")).toBe(false);
  });

  it("leaves the note alone when a field is wrong or the id is unknown", async () => {
    const { api, files } = setup(NOTES);
    const before = new Map(files);

    await expect(
      api.updateEntity("decision", "DEC-1", { title: "X", initiative: "PER-1" }),
    ).rejects.toThrow('"initiative" must be the id of an existing initiative');
    await expect(api.updateEntity("decision", "DEC-1", {})).rejects.toThrow("No fields given");
    expect(await api.updateEntity("decision", "DEC-9", { title: "X" })).toBeNull();
    expect(files).toEqual(before);
  });

  it("adds a link without losing links that have no id, and keeps aliases", async () => {
    const { api, files } = setup({
      ...NOTES,
      "note/NOTE-1 A": note(
        "note",
        'mnt_related:\n  - "[[PER-1 Kim|Boss]]"\n  - "[[BOOK-1 Work]]"\n  - "[[Daily note]]"\n',
      ),
    });
    const related = (await api.getEntity("note", "NOTE-1"))!.related as AtlasEntityRef[];

    const updated = await api.updateEntity("note", "NOTE-1", {
      related: [...related.map((ref) => ref.link ?? ref.id), "PER-2"],
    });

    expect(updated?.related).toMatchObject([
      { id: "PER-1" },
      { type: null, id: "BOOK-1" },
      { type: null, title: "Daily note" },
      { id: "PER-2" },
    ]);
    const text = files.get("minutiae/object/note/NOTE-1 A.md")!;
    for (const link of ["[[PER-1 Kim|Boss]]", "[[BOOK-1 Work]]", "[[Daily note]]"]) {
      expect(text).toContain(link);
    }
    await expect(
      api.updateEntity("note", "NOTE-1", { related: ["[[Other note]]"] }),
    ).rejects.toThrow('"related" must be an array of ids');
  });

  it("clears a status that was set", async () => {
    const { api } = setup(NOTES);

    expect(await api.updateEntity("decision", "DEC-2", { status: null })).toMatchObject({
      status: null,
    });
  });

  it("keeps working after a failed write", async () => {
    const { api } = setup(NOTES);

    const [failed, updated] = await Promise.allSettled([
      api.createEntity("note", {}),
      api.updateEntity("person", "PER-2", { role: "Dev" }),
    ]);

    expect(failed.status).toBe("rejected");
    expect(updated).toMatchObject({ status: "fulfilled", value: { role: "Dev" } });
  });
});

describe("deleting Atlas objects", () => {
  it("moves the note to the trash once", async () => {
    const { api, trashed } = setup(NOTES);

    const results = await Promise.all([
      api.deleteEntity("decision", "DEC-2"),
      api.deleteEntity("decision", "DEC-2"),
    ]);

    expect(results).toEqual([true, false]);
    expect(trashed).toEqual(["minutiae/object/decision/DEC-2 Use REST.md"]);
  });

  it("refuses an id that two notes share, as a link too", async () => {
    const { api, trashed } = setup({ ...NOTES, "decision/old/DEC-2 Copy": note("decision") });

    await expect(api.deleteEntity("decision", "DEC-2")).rejects.toThrow("More than one note");
    await expect(api.updateEntity("decision", "DEC-1", { supersedes: "DEC-2" })).rejects.toThrow(
      "More than one note",
    );
    expect(trashed).toEqual([]);
  });

  it("excludes non-secret Key notes from linkedFrom and related link resolution", async () => {
    const { api } = setup({
      "note/NOTE-1 Public": note("note", 'mnt_related:\n  - "[[KEY-1 AWS Root]]"\n'),
      "key/KEY-1 AWS Root": note("key", 'mnt_related:\n  - "[[NOTE-1 Public]]"\n'),
    });

    const detail = await api.getEntity("note", "NOTE-1");
    expect(detail?.linkedFrom).toEqual([]);
    expect(detail?.related).toEqual([
      { type: null, id: "KEY-1", title: "AWS Root", link: "[[KEY-1 AWS Root]]" },
    ]);
    await expect(api.updateEntity("note", "NOTE-1", { related: ["KEY-1"] })).rejects.toThrow(
      "KEY-1",
    );
  });
});

describe("logs", () => {
  const LOG = "minutiae/object/log/LOG-1 2026-12-09.md";

  function logs(notes: Record<string, string> = NOTES) {
    let time = new Date(2026, 11, 9, 9, 5).getTime();
    const vault = setup(notes, { now: () => time });
    return {
      ...vault,
      setTime: (day: number, hour: number) => {
        time = new Date(2026, 11, day, hour).getTime();
      },
    };
  }

  it("adds entries to one document for ten days, then starts the next", async () => {
    const { api, files, setTime } = logs();

    const first = await api.createEntity("log", { title: "What? A/B", body: "Text" });
    setTime(18, 23);
    const second = await api.createEntity("log", { title: "Last day" });
    setTime(19, 0);
    const third = await api.createEntity("log", { title: "New document" });

    expect([first.id, second.id, third.id]).toEqual(["LOG-1", "LOG-1", "LOG-2"]);
    expect(first).toMatchObject({ entry: "## 2026-12-09 09:05 What? A/B\n\nText" });
    expect("body" in second).toBe(false);
    expect(files.get(LOG)).toEndWith(
      "\n## 2026-12-09 09:05 What? A/B\n\nText\n\n## 2026-12-18 23:00 Last day\n",
    );
  });

  it("keeps every entry of parallel calls", async () => {
    const { api, files } = logs();
    await Promise.all(["A", "B", "C"].map((title) => api.createEntity("log", { title })));
    expect(files.get(LOG)?.match(/^## /gm)).toHaveLength(3);
  });

  it("takes a whole new body, but not a title, a stray text or a delete", async () => {
    const { api, files } = logs();
    await api.createEntity("log", { title: "A" });
    const before = files.get(LOG);
    const { revision } = (await api.getEntity("log", "LOG-1"))!;

    const refused = (fields: Record<string, unknown>) =>
      api.updateEntity("log", "LOG-1", fields).catch((error: Error) => error.message);
    expect(await refused({ title: "B" })).toContain('"title" cannot change');
    expect(await refused({ body: "No heading", revision })).toContain("above the first one");
    expect(await refused({ body: "", revision })).toContain("there is no entry");
    expect(await refused({ body: "## 2026-12-09 09:05 Fixed" })).toContain('"revision"');
    expect(await api.deleteEntity("log", "LOG-1").catch((error: Error) => error.message)).toContain(
      "cannot be deleted",
    );
    expect(files.get(LOG)).toBe(before!);

    await api.updateEntity("log", "LOG-1", { body: "## 2026-12-09 09:05 Fixed", revision });
    expect((await api.getEntity("log", "LOG-1"))?.body).toBe("## 2026-12-09 09:05 Fixed");
  });

  it("refuses an update made from a body that is no longer current", async () => {
    const { api, files } = logs();
    await api.createEntity("log", { title: "A" });
    const { body, revision } = (await api.getEntity("log", "LOG-1"))!;
    await api.createEntity("log", { title: "Added meanwhile" });

    const update = api.updateEntity("log", "LOG-1", { body: body.replace("A", "B"), revision });
    await expect(update).rejects.toThrow("has changed since you read it");
    expect(files.get(LOG)).toContain("Added meanwhile");
  });

  it("is no link target and does not count as a note that links", async () => {
    const { api } = logs();
    await api.createEntity("log", { title: "A", body: "With [[PER-2 Lee]]" });
    await Bun.sleep(10);

    expect((await api.getEntity("person", "PER-2"))?.linkedFrom).toHaveLength(1);
    const error = await api
      .createEntity("note", { title: "N", related: ["LOG-1"] })
      .catch((caught: Error) => caught.message);
    expect(error).toContain('"related" must be');
    expect(error).not.toContain("LOG-1 (");
  });
});

describe("memos", () => {
  it("needs a text only, which names the note and renames it later", async () => {
    const { api, files } = setup(NOTES);

    const created = await api.createEntity("memo", { body: "- Call [[PER-1 Kim]]\nsoon" });
    expect(created).toMatchObject({ id: "MEMO-1", title: "Call PER-1 Kim", color: null });
    expect("related" in created).toBe(false);
    expect((await api.getEntity("person", "PER-1"))?.linkedFrom).toContainEqual({
      type: "memo",
      id: "MEMO-1",
      title: "Call PER-1 Kim",
      field: null,
    });

    const updated = await api.updateEntity("memo", "MEMO-1", { body: "Done", color: "sky" });
    expect(updated).toMatchObject({ title: "Done", color: "sky", body: "Done" });
    expect([...files.keys()]).toContain("minutiae/object/memo/MEMO-1 Done.md");
  });

  it("explains a missing or empty text", async () => {
    const { api } = setup(NOTES);
    const refused = (fields: Record<string, unknown>) =>
      api.createEntity("memo", fields).catch((error: Error) => error.message);

    expect(await refused({})).toContain('"body" is required');
    expect(await refused({ body: " \n" })).toContain('"body" cannot be empty');
    expect(await refused({ title: "A", body: "B" })).toContain('Unknown field "title"');
  });
});
