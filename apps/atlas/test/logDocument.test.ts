import { describe, expect, it } from "bun:test";

import {
  appendLogEntry,
  currentLogDocument,
  formatLogEntry,
  parseLogDocument,
} from "../src/log/logDocument";
import { logModel } from "../src/log/logModel";
import { note, pathOf } from "./graphFixtures";
import { homeEnv } from "./homeFixtures";

const at = (day: number, hour = 14, minute = 5) => new Date(2026, 11, day, hour, minute).getTime();

function logNote(id: number, day: string) {
  return note("log", `LOG-${id} ${day}`, { fields: { mnt_created: `${day}T09:00:00` } });
}

describe("log entries", () => {
  it("reads back what it wrote, as units of day, time, title and body", () => {
    const first = formatLogEntry("Deploy\n fixed ", "\n- cause\n- fix\n", at(9, 9, 5));
    const content = appendLogEntry(
      `---\nmnt_object: log\n---\n\n${first}\n`,
      "## 2026-12-10 10:00 Next",
    );

    expect(parseLogDocument(content)).toEqual({
      preamble: "",
      entries: [
        { day: "2026-12-09", time: "09:05", title: "Deploy fixed", body: "- cause\n- fix" },
        { day: "2026-12-10", time: "10:00", title: "Next", body: "" },
      ],
    });
  });

  it("keeps headings that carry no real date and headings in code inside the entry", () => {
    const body = [
      "## Notes",
      "## 2026-13-40 10:00 no such day",
      "```md",
      "## 2026-12-10 10:00 sample",
      "~~~",
      "```",
    ].join("\n");
    const { entries } = parseLogDocument(
      `## 2026-12-09 09:00 One\n\n${body}\n\n## 2026-12-10 11:00 Two\n`,
    );

    expect(entries.map(({ title }) => title)).toEqual(["One", "Two"]);
    expect(entries[0].body).toBe(body);
  });

  it("closes a code block that was left open before it adds an entry", () => {
    const content = appendLogEntry(
      "## 2026-12-09 09:00 One\n\n````sh\nls\n```\n",
      "## 2026-12-09 10:00 Two",
    );

    expect(parseLogDocument(content).entries.map(({ title }) => title)).toEqual(["One", "Two"]);
  });

  it("keeps a body that quotes another entry in one entry", () => {
    const quote = "## 2020-01-01 00:00 Old";
    const entry = formatLogEntry("One", `${quote}\n\n~~~\n${quote}\n~~~`, at(9));
    const { entries } = parseLogDocument(entry);

    expect(entries.map(({ title }) => title)).toEqual(["One"]);
    expect(entries[0].body).toBe(`#${quote}\n\n~~~\n${quote}\n~~~`);
  });

  it("reports text above the first entry", () => {
    expect(parseLogDocument("Stray\n\n## 2026-12-09 09:00 One").preamble).toBe("Stray");
  });
});

describe("currentLogDocument", () => {
  const documents = homeEnv([logNote(1, "2026-12-01"), logNote(2, "2026-12-14")]).graph.index.list(
    "log",
  );

  it("is the newest document for ten days from the day it was made", () => {
    expect(currentLogDocument(documents, at(14))?.id).toBe("LOG-2");
    expect(currentLogDocument(documents, at(23, 23, 59))?.id).toBe("LOG-2");
    expect(currentLogDocument(documents, at(24, 0, 0))).toBeNull();
  });

  it("is none without a document", () => {
    expect(currentLogDocument([], at(14))).toBeNull();
  });
});

describe("logModel", () => {
  const notes = [logNote(1, "2026-12-02"), logNote(2, "2026-12-12")];
  const lines = {
    [pathOf("log", "LOG-1 2026-12-02")]: [
      "## 2026-12-02 09:00 A",
      "## 2026-12-11 09:00 B",
      "## 2026-12-12 09:00 C",
    ],
    [pathOf("log", "LOG-2 2026-12-12")]: ["## 2026-12-21 10:00 E", "## 2026-12-20 10:00 D"],
  };

  it("opens today and the nine days before it, oldest first, and folds the rest", () => {
    const model = logModel(homeEnv(notes, lines));

    expect(
      model.days.map(({ name, entries }) => [name, entries.map(({ title }) => title)]),
    ).toEqual([
      ["토요일", ["C"]],
      ["어제", ["D"]],
      ["오늘", ["E"]],
    ]);
    expect(model.folds.map(({ label, count }) => [label, count])).toEqual([["12월 2일 – 11일", 2]]);
    expect(model.latestPath).toBe(pathOf("log", "LOG-2 2026-12-12"));
    expect(model.isComplete).toBe(true);
  });

  it("says when a document is still being read", () => {
    expect(logModel(homeEnv(notes, {})).isComplete).toBe(false);
  });
});
