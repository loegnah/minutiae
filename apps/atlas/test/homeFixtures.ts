import type { AtlasScreen, HomeEnv } from "../src/home/types";
import type { PageActions } from "../src/page/context";
import { note, pathOf, setup } from "./graphFixtures";
import { makeContext } from "./pageFixtures";

/** Monday 2026-12-21, 14:00 local time. */
export const NOW = new Date(2026, 11, 21, 14, 0).getTime();
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

type Note = ReturnType<typeof note>;

function listItem(line: number, done: boolean) {
  return { line, task: done ? "x" : " " };
}

/** A small vault that touches every index: two initiatives, linked decisions, meetings, people. */
export function vaultNotes(overrides: { issueLinks?: boolean } = {}): Note[] {
  const withLinks = overrides.issueLinks !== false;
  const issue = (id: number, status: string, project?: string): Note =>
    note("issue", `ISS-${id} I${id}`, {
      fields: { mnt_status: status },
      links: project ? { mnt_project: project } : {},
    });
  return [
    note("initiative", "INI-1 Core", {
      fields: { mnt_color: "violet", mnt_description: "Plugins" },
    }),
    note("initiative", "INI-2 Side", { fields: { mnt_status: "planned" } }),
    note("project", "PRJ-1 P1", {
      fields: { mnt_status: "progressing" },
      links: { mnt_initiative: "INI-1 Core" },
    }),
    note("project", "PRJ-2 P2", {
      fields: { mnt_status: "paused" },
      links: { mnt_initiative: "INI-1 Core" },
    }),
    note("project", "PRJ-3 Lone", {}),
    issue(1, "done", "PRJ-1 P1"),
    issue(2, "todo", "PRJ-1 P1"),
    issue(3, "progressing", "PRJ-2 P2"),
    issue(4, "todo"),
    note("decision", "DEC-1 Old way", {
      fields: { mnt_status: "accepted", mnt_date: "2026-12-01" },
      links: { mnt_initiative: "INI-1 Core" },
    }),
    note("decision", "DEC-2 Plan", {
      fields: { mnt_status: "proposed", mnt_date: "2026-12-20" },
      links: { mnt_initiative: "INI-1 Core", mnt_component: ["CMP-1 Tracker"] },
      body: withLinks ? ["ISS-1 I1"] : [],
    }),
    note("decision", "DEC-3 New way", {
      fields: { mnt_status: "accepted", mnt_date: "2026-12-10" },
      links: { mnt_supersedes: "DEC-1 Old way" },
    }),
    note("meeting", "MTG-1 First", {
      fields: { mnt_date: "2026-12-14T10:00" },
      links: { mnt_initiative: "INI-1 Core", mnt_attendees: ["PER-1 Kim", "PER-2 Lee"] },
      listItems: [listItem(3, false), listItem(4, true)],
    }),
    note("meeting", "MTG-2 Second", {
      fields: { mnt_date: "2026-12-23T14:00" },
      links: { mnt_initiative: "INI-1 Core", mnt_attendees: ["PER-1 Kim"] },
    }),
    note("note", "NOTE-1 Alpha", {}),
    note("note", "NOTE-2 Beta", { links: { mnt_initiative: "INI-1 Core" } }),
    note("person", "PER-1 Kim", {
      fields: { mnt_role: "Lead" },
      links: { mnt_organization: "ORG-1 Acme" },
    }),
    note("person", "PER-2 Lee", {}),
    note("person", "PER-3 Pat", {}),
    note("organization", "ORG-1 Acme", { fields: { mnt_description: "Partner" } }),
    note("component", "CMP-1 Tracker", {
      fields: { mnt_stack: ["TypeScript", "Obsidian"] },
      links: {
        mnt_initiative: "INI-1 Core",
        mnt_owner: "PER-1 Kim",
        mnt_depends_on: ["CMP-2 Shared"],
      },
    }),
    note("component", "CMP-2 Shared", {}),
  ];
}

/** Modification times: DEC-2 an hour ago, MTG-1 and NOTE-1 earlier today, NOTE-2 yesterday. */
export const MODIFIED: Readonly<Record<string, number>> = {
  [pathOf("decision", "DEC-2 Plan")]: NOW - HOUR,
  [pathOf("meeting", "MTG-1 First")]: NOW - 3 * HOUR,
  [pathOf("note", "NOTE-1 Alpha")]: NOW - 2 * HOUR,
  [pathOf("note", "NOTE-2 Beta")]: NOW - DAY,
  [pathOf("decision", "DEC-1 Old way")]: NOW - 12 * DAY,
};

export const LINES: Readonly<Record<string, readonly string[]>> = {
  [pathOf("meeting", "MTG-1 First")]: [
    "---",
    "mnt_object: meeting",
    "---",
    "- [ ] Draft [[DEC-2 Plan|the plan]]",
    "- [x] Book a room",
  ],
  [pathOf("note", "NOTE-1 Alpha")]: [
    "---",
    "mnt_object: note",
    "---",
    "",
    "# Alpha heading",
    "text",
  ],
};

export function homeEnv(notes: Note[] = vaultNotes(), lines = LINES): HomeEnv {
  const { graph } = setup(notes);
  return {
    graph,
    modifiedAt: (path) => MODIFIED[path] ?? 0,
    lines: (path) => lines[path] ?? null,
    now: NOW,
  };
}

/** A page-actions fake from the page fixtures, plus the screens the home screen went to. */
export function homeContext(env: HomeEnv) {
  const first = env.graph.index.list()[0];
  const fake = makeContext(first);
  const screens: AtlasScreen[] = [];
  const actions: PageActions = fake.ctx.actions;
  return {
    ...fake,
    actions,
    screens,
    ctx: { actions, go: (screen: AtlasScreen) => screens.push(screen) },
  };
}
