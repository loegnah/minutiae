import { describe, expect, it } from "bun:test";

import { SHARED_OBJECT_ID_PREFIXES } from "@minutiae/shared/objectIds";

import {
  COMMON_FIELDS,
  OBJECT_TYPES,
  TRACKER_SHARED_TYPES,
  TYPE_SCHEMAS,
  type FieldSpec,
  fieldLabel,
  fieldsOfType,
  isObjectType,
} from "../src/schema";

function summarize(field: FieldSpec): string {
  const parts: string[] = [field.kind];
  if (field.kind === "link" && field.target) parts.push(field.target);
  if (field.kind === "choice") parts.push(field.choices.join("|"));
  if ("multiple" in field && field.multiple) parts.push("multiple");
  if (field.readOnly) parts.push("readOnly");
  return `${field.key}:${parts.join(":")}`;
}

describe("type schemas", () => {
  it("lists the types with their default id prefix", () => {
    expect(OBJECT_TYPES.map((type) => [type, TYPE_SCHEMAS[type].idPrefix])).toEqual([
      ["decision", "DEC"],
      ["meeting", "MTG"],
      ["note", "NOTE"],
      ["memo", "MEMO"],
      ["log", "LOG"],
      ["tool", "TOOL"],
      ["key", "KEY"],
      ["issue", "ISS"],
      ["initiative", "INI"],
      ["project", "PRJ"],
      ["person", "PER"],
      ["team", "TEAM"],
    ]);
  });

  it("marks key as secret by default", () => {
    expect(TYPE_SCHEMAS.key.defaultSecret).toBe(true);
    for (const type of OBJECT_TYPES) {
      if (type !== "key") expect(TYPE_SCHEMAS[type].defaultSecret).toBeUndefined();
    }
  });

  it("keys each schema by its own type name", () => {
    for (const type of OBJECT_TYPES) expect(TYPE_SCHEMAS[type].type).toBe(type);
  });

  it("defines the fields of every type", () => {
    const summary = Object.fromEntries(
      OBJECT_TYPES.map((type) => [type, TYPE_SCHEMAS[type].fields.map(summarize)]),
    );
    expect(summary).toEqual({
      decision: [
        "mnt_status:choice:proposed|accepted|superseded",
        "mnt_date:date",
        "mnt_initiative:link:initiative",
        "mnt_supersedes:link:decision",
      ],
      meeting: [
        "mnt_date:datetime",
        "mnt_duration:number",
        "mnt_attendees:link:person:multiple",
        "mnt_initiative:link:initiative",
      ],
      note: ["mnt_initiative:link:initiative"],
      memo: ["mnt_color:choice:gold|orange|emerald|sky|violet"],
      log: [],
      tool: ["mnt_kind:choice:service|library|framework"],
      key: ["mnt_oauth:link:key:multiple"],
      issue: [
        "mnt_status:text:readOnly",
        "mnt_priority:text:readOnly",
        "mnt_project:link:project:readOnly",
        "mnt_labels:text:multiple:readOnly",
      ],
      initiative: [
        "mnt_color:text:readOnly",
        "mnt_status:text:readOnly",
        "mnt_team:link:team:readOnly",
      ],
      project: [
        "mnt_status:text:readOnly",
        "mnt_initiative:link:initiative:readOnly",
        "mnt_color:text:readOnly",
      ],
      person: ["mnt_team:link:team", "mnt_role:text", "mnt_email:text"],
      team: [],
    });
  });

  it("gives every object but memo and log the common keys and keeps description editable", () => {
    expect(COMMON_FIELDS.map(summarize)).toEqual([
      "mnt_object:text:readOnly",
      "mnt_created:datetime:readOnly",
      "mnt_description:text",
      "mnt_related:link:multiple",
    ]);
    for (const type of OBJECT_TYPES) {
      const count = type === "memo" || type === "log" ? 2 : COMMON_FIELDS.length;
      const common = COMMON_FIELDS.slice(0, count);
      expect(fieldsOfType(type).slice(0, count)).toEqual(common);
      const own = TYPE_SCHEMAS[type].fields;
      expect(fieldsOfType(type)).toHaveLength(count + own.length);
    }
  });

  it("uses each key once per type, all with the mnt_ prefix", () => {
    for (const type of OBJECT_TYPES) {
      const keys = fieldsOfType(type).map((field) => field.key);
      expect(new Set(keys).size).toBe(keys.length);
      for (const key of keys) expect(key.startsWith("mnt_")).toBe(true);
    }
  });

  it("links only to known types", () => {
    for (const type of OBJECT_TYPES) {
      for (const field of TYPE_SCHEMAS[type].fields) {
        if (field.kind === "link" && field.target) {
          expect(isObjectType(field.target)).toBe(true);
        }
      }
    }
  });

  it("shares the default prefixes of team, initiative, project and issue with the tracker", () => {
    for (const type of ["team", "initiative", "project", "issue"] as const) {
      expect(TYPE_SCHEMAS[type].idPrefix).toBe(SHARED_OBJECT_ID_PREFIXES[type]);
    }
    expect(TRACKER_SHARED_TYPES).toEqual(["issue", "initiative", "project", "team"]);
  });

  it("starts decisions, meetings and tools with their section headings and leaves other bodies empty", () => {
    expect(TYPE_SCHEMAS.decision.defaultBody).toBe(
      "## Context\n\n## Decision\n\n## Consequences\n",
    );
    expect(TYPE_SCHEMAS.meeting.defaultBody).toBe("## 안건\n\n## 메모\n\n## 액션 아이템\n");
    expect(TYPE_SCHEMAS.tool.defaultBody).toBe("## 언제 썼나\n");
    for (const type of OBJECT_TYPES) {
      if (type !== "decision" && type !== "meeting" && type !== "tool")
        expect(TYPE_SCHEMAS[type].defaultBody).toBe("");
    }
  });
});

describe("helpers", () => {
  it("recognizes object types", () => {
    expect(isObjectType("decision")).toBe(true);
    expect(isObjectType("book")).toBe(false);
    expect(isObjectType(undefined)).toBe(false);
  });

  it("drops the mnt_ prefix from a label", () => {
    expect(fieldLabel("mnt_depends_on")).toBe("depends on");
    expect(fieldLabel("tags")).toBe("tags");
  });
});
