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
  it("lists the nine types with their group and default id prefix", () => {
    expect(
      OBJECT_TYPES.map((type) => [type, TYPE_SCHEMAS[type].group, TYPE_SCHEMAS[type].idPrefix]),
    ).toEqual([
      ["decision", "doc", "DEC"],
      ["meeting", "doc", "MTG"],
      ["note", "doc", "NOTE"],
      ["issue", "doc", "ISS"],
      ["initiative", "hub", "INI"],
      ["project", "hub", "PRJ"],
      ["person", "hub", "PER"],
      ["organization", "hub", "ORG"],
      ["component", "hub", "CMP"],
    ]);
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
        "mnt_component:link:component:multiple",
        "mnt_supersedes:link:decision",
      ],
      meeting: [
        "mnt_date:datetime",
        "mnt_duration:number",
        "mnt_attendees:link:person:multiple",
        "mnt_initiative:link:initiative",
      ],
      note: ["mnt_initiative:link:initiative"],
      issue: [
        "mnt_status:text:readOnly",
        "mnt_priority:text:readOnly",
        "mnt_project:link:project:readOnly",
        "mnt_labels:text:multiple:readOnly",
      ],
      initiative: [
        "mnt_color:text:readOnly",
        "mnt_status:text:readOnly",
        "mnt_area:link:area:readOnly",
      ],
      project: [
        "mnt_status:text:readOnly",
        "mnt_initiative:link:initiative:readOnly",
        "mnt_color:text:readOnly",
      ],
      person: ["mnt_organization:link:organization", "mnt_role:text", "mnt_email:text"],
      organization: [],
      component: [
        "mnt_initiative:link:initiative",
        "mnt_repo:text",
        "mnt_stack:text:multiple",
        "mnt_owner:link:person",
        "mnt_depends_on:link:component:multiple",
      ],
    });
  });

  it("gives every object the common keys and keeps description editable", () => {
    expect(COMMON_FIELDS.map(summarize)).toEqual([
      "mnt_object:text:readOnly",
      "mnt_created:datetime:readOnly",
      "mnt_description:text",
      "mnt_related:link:multiple",
    ]);
    for (const type of OBJECT_TYPES) {
      expect(fieldsOfType(type).slice(0, COMMON_FIELDS.length)).toEqual([...COMMON_FIELDS]);
    }
  });

  it("uses each key once per type, all with the mnt_ prefix", () => {
    for (const type of OBJECT_TYPES) {
      const keys = fieldsOfType(type).map((field) => field.key);
      expect(new Set(keys).size).toBe(keys.length);
      for (const key of keys) expect(key.startsWith("mnt_")).toBe(true);
    }
  });

  it("links only to known types, or to the tracker's area", () => {
    for (const type of OBJECT_TYPES) {
      for (const field of TYPE_SCHEMAS[type].fields) {
        if (field.kind === "link" && field.target) {
          expect(field.target === "area" || isObjectType(field.target)).toBe(true);
        }
      }
    }
  });

  it("shares the default prefixes of initiative, project and issue with the tracker", () => {
    for (const type of ["initiative", "project", "issue"] as const) {
      expect(TYPE_SCHEMAS[type].idPrefix).toBe(SHARED_OBJECT_ID_PREFIXES[type]);
    }
    expect(TRACKER_SHARED_TYPES).toEqual(["issue", "initiative", "project"]);
  });

  it("starts decisions and meetings with their section headings and leaves other bodies empty", () => {
    expect(TYPE_SCHEMAS.decision.defaultBody).toBe(
      "## Context\n\n## Decision\n\n## Consequences\n",
    );
    expect(TYPE_SCHEMAS.meeting.defaultBody).toBe("## 안건\n\n## 메모\n\n## 액션 아이템\n");
    for (const type of OBJECT_TYPES) {
      if (type !== "decision" && type !== "meeting")
        expect(TYPE_SCHEMAS[type].defaultBody).toBe("");
    }
  });
});

describe("helpers", () => {
  it("recognizes object types, area excluded", () => {
    expect(isObjectType("decision")).toBe(true);
    expect(isObjectType("area")).toBe(false);
    expect(isObjectType(undefined)).toBe(false);
  });

  it("drops the mnt_ prefix from a label", () => {
    expect(fieldLabel("mnt_depends_on")).toBe("depends on");
    expect(fieldLabel("tags")).toBe("tags");
  });
});
