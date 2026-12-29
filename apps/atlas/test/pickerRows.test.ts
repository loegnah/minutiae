import { describe, expect, it } from "bun:test";

import { applyTypeFilter, splitTypeFilter } from "@minutiae/shared/typeQuery";

import { mentionRows } from "../src/mention";
import { chooserRows, isTypeRow, pickerRows, recentFirst } from "../src/page/objectQuery";
import { note, setup } from "./graphFixtures";

const { index } = setup([
  note("initiative", "INI-6 minutiae"),
  note("project", "PRJ-2 Minutiae launch"),
  note("project", "PRJ-20 Docs"),
  note("issue", "ISS-1 Fix the minutiae bug"),
]);
const all = index.list();
const labels = (rows: Readonly<ReturnType<typeof pickerRows>>) =>
  rows.map((row) => (isTypeRow(row) ? `#${row.typeRow}:${row.count}` : row.id));

describe("pickerRows", () => {
  it("puts the recent objects first", () => {
    const recent = all.filter((object) => object.id === "PRJ-20");
    expect(labels(pickerRows(all, undefined, "", recent))[0]).toBe("PRJ-20");
    expect(labels(mentionRows(all, "", recent))[0]).toBe("PRJ-20");
  });

  it("offers types for a # word, in English or Korean", () => {
    expect(labels(pickerRows(all, undefined, "#pro", []))).toEqual(["#project:2"]);
    expect(labels(mentionRows(all, "#프로", []))).toEqual(["#project:2"]);
  });

  it("narrows to the picked type and searches inside it", () => {
    expect(labels(pickerRows(all, undefined, "#project ", []))).toEqual(["PRJ-2", "PRJ-20"]);
    expect(labels(pickerRows(all, undefined, "#project docs", []))).toEqual(["PRJ-20"]);
    expect(labels(mentionRows(all, "#issue minu", []))).toEqual(["ISS-1"]);
  });

  it("keeps a field with a target to that type", () => {
    expect(labels(pickerRows(all, "initiative", "#pro", []))).toEqual([]);
  });
});

describe("type filter text", () => {
  it("replaces the # word and an earlier type with the picked one", () => {
    expect(applyTypeFilter("#pro", "project")).toBe("#project ");
    expect(applyTypeFilter("docs #pro", "project")).toBe("#project docs");
    expect(applyTypeFilter("#project docs #iss", "issue")).toBe("#issue docs");
  });

  it("leaves an unknown type as text", () => {
    expect(splitTypeFilter("#12 fix")).toEqual({ type: null, text: "#12 fix" });
  });
});

describe("chooserRows", () => {
  const many = setup(
    Array.from({ length: 30 }, (_, at) => note("project", `PRJ-${at + 1} Project ${at + 1}`)),
  ).index.list();

  it("shows 20 rows, recent first, and searches all of them", () => {
    const recent = many.filter((object) => object.id === "PRJ-30");
    const rows = chooserRows(recentFirst(many, recent), "", false);
    expect(rows).toHaveLength(20);
    expect(labels(rows)[0]).toBe("PRJ-30");
    expect(labels(chooserRows(many, "project 29", false))).toEqual(["PRJ-29"]);
    expect(labels(chooserRows(all, "PRJ-20 docs", false))).toEqual(["PRJ-20"]);
  });

  it("takes # only when asked to filter by type", () => {
    expect(labels(chooserRows(all, "#pro", true))).toEqual(["#project:2"]);
    expect(labels(chooserRows(all, "#project docs", true))).toEqual(["PRJ-20"]);
    expect(chooserRows(all, "#pro", false)).toEqual([]);
  });
});
