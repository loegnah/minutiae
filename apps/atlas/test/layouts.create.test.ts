import { describe, expect, it } from "bun:test";

import { meetingProjects } from "../src/objectGraph";
import type { ModelEnv } from "../src/page/context";
import { layoutFor } from "../src/page/layouts";
import type { ObjectType } from "../src/schema";
import { type FakeElement, fakeRoot } from "./fakeDom";
import { note, setup } from "./graphFixtures";
import { makeContext } from "./pageFixtures";

type Files = ReturnType<typeof note>[];

function envOf(files: Files, name: string, lines: string[] | null = null) {
  const { index, graph } = setup(files);
  const object = index.list().find((candidate) => candidate.basename === name);
  if (!object) throw new Error("No object " + name);
  const env: ModelEnv = { object, graph, lines };
  return { env, object, graph };
}

function render(files: Files, name: string, lines: string[] | null = null, options = {}) {
  const { env, object } = envOf(files, name, lines);
  const context = makeContext(object, options);
  const page = layoutFor(object.type).prepare(env);
  const above = fakeRoot();
  const below = fakeRoot();
  page.above(context.ctx, above);
  page.below(context.ctx, below);
  return { ...context, above, below, root: [above, below] };
}

function buttonsOf(root: FakeElement[]): FakeElement[] {
  return root.flatMap((element) => element.all().filter((child) => child.tag === "button"));
}

function buttonLabeled(root: FakeElement[], label: string): FakeElement {
  const found = buttonsOf(root).find((button) => button.text === label);
  if (!found) throw new Error("No button " + label);
  return found;
}

function click(button: FakeElement): Promise<void> {
  button.dispatch("click", { metaKey: false, ctrlKey: false });
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe("creation buttons per layout", () => {
  const ini = note("initiative", "INI-1 Core");
  const cases: [ObjectType, Files, string, string[]][] = [
    ["decision", [note("decision", "DEC-1 A")], "DEC-1 A", ["+ 대체 결정 만들기"]],
    [
      "meeting",
      [note("meeting", "MTG-1 M")],
      "MTG-1 M",
      ["← 이전 미팅 없음", "다음 미팅 없음 →", "+ 다음 미팅 만들기"],
    ],
    ["note", [note("note", "NOTE-1 N")], "NOTE-1 N", []],
    ["issue", [note("issue", "ISS-1 I")], "ISS-1 I", ["▣ 트래커에서 열기"]],
    ["initiative", [ini], "INI-1 Core", ["+ project"]],
    ["project", [note("project", "PRJ-1 P")], "PRJ-1 P", ["▣ 트래커에서 열기"]],
    ["person", [note("person", "PER-1 Kim")], "PER-1 Kim", ["+ 이 사람과 미팅"]],
    ["organization", [note("organization", "ORG-1 Acme")], "ORG-1 Acme", ["+ 사람"]],
    ["component", [note("component", "CMP-1 X")], "CMP-1 X", ["+ decision"]],
  ];

  for (const [type, files, name, labels] of cases) {
    it("shows " + (labels.length ? labels.join(", ") : "no button") + " on a " + type, () => {
      const { root } = render(files, name);
      expect(buttonsOf(root).map((button) => button.text)).toEqual(labels);
    });
  }
});

describe("decision button", () => {
  const dec1 = note("decision", "DEC-1 First", { fields: { mnt_status: "accepted" } });
  const dec2 = note("decision", "DEC-2 Second", { links: { mnt_supersedes: "DEC-1 First" } });

  it("makes the superseding decision, then marks this one superseded", async () => {
    const { root, plans, writes, opened } = render([dec1], "DEC-1 First");
    await click(buttonLabeled(root, "+ 대체 결정 만들기"));
    expect(plans).toEqual([
      {
        type: "decision",
        titleHint: "First",
        prefill: { mnt_supersedes: "[[DEC-1 First]]" },
      },
    ]);
    expect(writes).toEqual([["mnt_status", { kind: "set", value: "superseded" }]]);
    expect(opened).toEqual([]);
  });

  it("leaves the status alone when the user cancels", async () => {
    const { root, plans, writes } = render([dec1], "DEC-1 First", null, { cancelCreate: true });
    await click(buttonLabeled(root, "+ 대체 결정 만들기"));
    expect(plans).toHaveLength(1);
    expect(writes).toEqual([]);
  });

  it("hides the button on a decision that was replaced already", () => {
    const { root } = render([dec1, dec2], "DEC-1 First");
    expect(buttonsOf(root)).toHaveLength(0);
  });
});

describe("meeting buttons", () => {
  const ini = note("initiative", "INI-1 Core");
  const active = note("project", "PRJ-1 Active", {
    fields: { mnt_status: "progressing" },
    links: { mnt_initiative: "INI-1 Core" },
  });
  const finished = note("project", "PRJ-2 Finished", {
    fields: { mnt_status: "completed" },
    links: { mnt_initiative: "INI-1 Core" },
  });
  const paused = note("project", "PRJ-3 Paused", {
    fields: { mnt_status: "paused" },
    links: { mnt_initiative: "INI-1 Core" },
  });
  const kim = note("person", "PER-1 Kim");
  const meeting = note("meeting", "MTG-1 Sync", {
    fields: {
      mnt_date: "2026-12-21T14:00",
      mnt_initiative: "[[INI-1 Core]]",
      mnt_attendees: ["[[PER-1 Kim]]"],
    },
    links: { mnt_initiative: "INI-1 Core", mnt_attendees: ["PER-1 Kim"] },
    listItems: [
      { line: 1, task: "x" },
      { line: 2, task: " " },
      { line: 3, task: " " },
    ],
  });
  const lines = ["# Notes", "- [x] Done already", "- [ ] Write the [[Doc|mockup]]", "- [ ] Plan"];
  const files = [ini, active, finished, paused, kim, meeting];

  it("lists the active projects of the meeting's initiative", () => {
    const { graph, object } = envOf(files, "MTG-1 Sync");
    expect(meetingProjects(graph, object.path).map((project) => project.basename)).toEqual([
      "PRJ-1 Active",
      "PRJ-3 Paused",
    ]);
  });

  it("offers the issue button on open action items only", () => {
    const { below } = render(files, "MTG-1 Sync", lines);
    expect(
      below
        .findAll("atlas-list-title")
        .map((title) => title.text)
        .slice(0, 3),
    ).toEqual(["Done already", "Write the mockup", "Plan"]);
    expect(buttonsOf([below]).map((button) => button.text)).toEqual([
      "→ 이슈로 만들기",
      "→ 이슈로 만들기",
    ]);
  });

  it("makes the next meeting with the same initiative and attendees", async () => {
    const { root, plans } = render(files, "MTG-1 Sync", lines);
    await click(buttonLabeled(root, "+ 다음 미팅 만들기"));
    expect(plans).toEqual([
      {
        type: "meeting",
        titleHint: "Sync",
        prefill: { mnt_initiative: "[[INI-1 Core]]", mnt_attendees: ["[[PER-1 Kim]]"] },
      },
    ]);
  });

  it("asks for a project, then makes the issue titled after the item", async () => {
    const { root, plans, pickerChoices } = render(files, "MTG-1 Sync", lines, {
      chosen: (choices: readonly { title: string; path: string }[]) =>
        choices.find((choice) => choice.title === "Paused") ?? null,
    });
    const [, write] = buttonsOf(root).filter((button) => button.text === "→ 이슈로 만들기");
    await click(write);
    expect(pickerChoices[0]?.map((choice) => choice.id)).toEqual(["PRJ-1", "PRJ-3"]);
    expect(plans).toEqual([
      {
        type: "issue",
        title: "Plan",
        prefill: { mnt_project: "[[PRJ-3 Paused]]", mnt_related: ["[[MTG-1 Sync]]"] },
      },
    ]);
  });

  it("makes nothing when the project pick is cancelled", async () => {
    const { root, plans } = render(files, "MTG-1 Sync", lines, { chosen: () => null });
    await click(buttonsOf(root).filter((button) => button.text === "→ 이슈로 만들기")[0]);
    expect(plans).toEqual([]);
  });

  it("makes the issue without a project when the initiative has no active project", async () => {
    const bare = note("meeting", "MTG-2 Bare", { listItems: [{ line: 0, task: " " }] });
    const { root, plans, pickerChoices } = render([bare], "MTG-2 Bare", ["- [ ] Lone item"]);
    await click(buttonLabeled(root, "→ 이슈로 만들기"));
    expect(pickerChoices).toEqual([]);
    expect(plans[0]?.prefill).toEqual({ mnt_related: ["[[MTG-2 Bare]]"] });
    expect(plans[0]?.title).toBe("Lone item");
  });
});

describe("hub buttons", () => {
  it("makes a meeting with the person", async () => {
    const { root, plans } = render([note("person", "PER-1 Kim")], "PER-1 Kim");
    await click(buttonLabeled(root, "+ 이 사람과 미팅"));
    expect(plans).toEqual([{ type: "meeting", prefill: { mnt_attendees: ["[[PER-1 Kim]]"] } }]);
  });

  it("makes a project in the initiative", async () => {
    const { root, plans } = render([note("initiative", "INI-1 Core")], "INI-1 Core");
    await click(buttonLabeled(root, "+ project"));
    expect(plans).toEqual([{ type: "project", prefill: { mnt_initiative: "[[INI-1 Core]]" } }]);
  });

  it("makes a person in the organization", async () => {
    const { root, plans } = render([note("organization", "ORG-1 Acme")], "ORG-1 Acme");
    await click(buttonLabeled(root, "+ 사람"));
    expect(plans).toEqual([{ type: "person", prefill: { mnt_organization: "[[ORG-1 Acme]]" } }]);
  });

  it("makes a decision about the component", async () => {
    const { root, plans } = render([note("component", "CMP-1 X")], "CMP-1 X");
    await click(buttonLabeled(root, "+ decision"));
    expect(plans).toEqual([{ type: "decision", prefill: { mnt_component: ["[[CMP-1 X]]"] } }]);
  });

  it("keeps the button disabled while the note is being made", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const { object, graph } = envOf([note("person", "PER-1 Kim")], "PER-1 Kim");
    const context = makeContext(object);
    context.ctx.actions.createObject = async () => {
      await gate;
      return null;
    };
    const above = fakeRoot();
    layoutFor("person").prepare({ object, graph, lines: null }).above(context.ctx, above);
    const button = buttonLabeled([above], "+ 이 사람과 미팅");
    const done = click(button);
    expect(button.disabled).toBe(true);
    release();
    await done;
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(button.disabled).toBe(false);
  });
});
