import { describe, expect, it } from "bun:test";

import { decisionLayout } from "../src/page/layouts/decision";
import { initiativeLayout } from "../src/page/layouts/initiative";
import { meetingLayout } from "../src/page/layouts/meeting";
import { renderKey } from "../src/page/renderKey";
import { note, setup } from "./graphFixtures";

function objectOf(files: ReturnType<typeof note>[], name: string) {
  const { index, graph } = setup(files);
  const object = index.list().find((candidate) => candidate.basename === name);
  if (!object) throw new Error("No object " + name);
  return { object, graph };
}

describe("renderKey", () => {
  const ini = note("initiative", "INI-1 Core", { fields: { mnt_color: "violet" } });

  it("is the same for the same object and model", () => {
    const { object, graph } = objectOf([ini], "INI-1 Core");
    expect(renderKey(object, graph, { rows: [1] })).toBe(renderKey(object, graph, { rows: [1] }));
  });

  it("changes with the model", () => {
    const { object, graph } = objectOf([ini], "INI-1 Core");
    expect(renderKey(object, graph, { rows: [1] })).not.toBe(
      renderKey(object, graph, { rows: [2] }),
    );
  });

  it("changes with a frontmatter value but not with the offsets Obsidian adds", () => {
    const base = objectOf([ini], "INI-1 Core");
    const baseKey = renderKey(base.object, base.graph, null);

    const colored = objectOf(
      [note("initiative", "INI-1 Core", { fields: { mnt_color: "teal" } })],
      "INI-1 Core",
    );
    expect(renderKey(colored.object, colored.graph, null)).not.toBe(baseKey);

    const moved = objectOf(
      [note("initiative", "INI-1 Core", { fields: { mnt_color: "violet", position: { x: 1 } } })],
      "INI-1 Core",
    );
    expect(renderKey(moved.object, moved.graph, null)).toBe(baseKey);
  });

  it("changes with the title of an object the frontmatter links to", () => {
    const decisionOf = (target: string) =>
      note("decision", "DEC-1 A", { links: { mnt_initiative: target } });
    const before = objectOf([ini, decisionOf("INI-1 Core")], "DEC-1 A");
    const sameTitle = objectOf([ini, decisionOf("INI-1 Core")], "DEC-1 A");
    const retitled = objectOf(
      [note("initiative", "INI-1 Other"), decisionOf("INI-1 Other")],
      "DEC-1 A",
    );
    expect(renderKey(sameTitle.object, sameTitle.graph, null)).toBe(
      renderKey(before.object, before.graph, null),
    );
    expect(renderKey(retitled.object, retitled.graph, null)).not.toBe(
      renderKey(before.object, before.graph, null),
    );
  });

  it("stays identical when the object moves into or out of secrets/, including decision chains", () => {
    const plain = note("decision", "DEC-1 Keep", { fields: { mnt_status: "accepted" } });
    const secret = {
      ...plain,
      path: "minutiae/object/decision/secrets/DEC-1 Keep.md",
    };
    const plainSetup = objectOf([plain], "DEC-1 Keep");
    const secretSetup = objectOf([secret], "DEC-1 Keep");
    const plainKey = decisionLayout.prepare({
      object: plainSetup.object,
      graph: plainSetup.graph,
      lines: null,
    }).key;
    const secretKey = decisionLayout.prepare({
      object: secretSetup.object,
      graph: secretSetup.graph,
      lines: null,
    }).key;
    expect(secretKey).toBe(plainKey);
  });
});

describe("page keys", () => {
  const mtg = note("meeting", "MTG-1 M", {
    fields: { mnt_date: "2026-12-21T14:00" },
    listItems: [{ line: 1, task: " " }],
  });

  function meetingKey(lines: string[] | null): string {
    const { object, graph } = objectOf([mtg], "MTG-1 M");
    return meetingLayout.prepare({ object, graph, lines }).key;
  }

  it("does not change when the body changes where the page shows nothing", () => {
    expect(meetingKey(["intro", "- [ ] ship", "text"])).toBe(
      meetingKey(["intro typed a lot", "- [ ] ship", "text and more"]),
    );
  });

  it("changes when a quoted action item changes", () => {
    expect(meetingKey(["intro", "- [ ] ship", ""])).not.toBe(
      meetingKey(["intro", "- [ ] ship it", ""]),
    );
  });

  it("changes when a project of the initiative gets a new issue", () => {
    const prj = note("project", "PRJ-1 P", {
      fields: { mnt_status: "progressing" },
      links: { mnt_initiative: "INI-1 Core" },
    });
    const ini = note("initiative", "INI-1 Core");
    const issue = note("issue", "ISS-1 I", { links: { mnt_project: "PRJ-1 P" } });
    const keyOf = (files: ReturnType<typeof note>[]) => {
      const { object, graph } = objectOf(files, "INI-1 Core");
      return initiativeLayout.prepare({ object, graph, lines: null }).key;
    };
    expect(keyOf([ini, prj])).not.toBe(keyOf([ini, prj, issue]));
    expect(keyOf([ini, prj, issue])).toBe(keyOf([ini, prj, issue]));
  });
});
