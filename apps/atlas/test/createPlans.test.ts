import { describe, expect, it } from "bun:test";

import {
  issueFromActionPlan,
  linkedObjectPlan,
  meetingWithPersonPlan,
  nextMeetingPlan,
  supersedingDecisionPlan,
} from "../src/createPlans";
import { note, setup } from "./graphFixtures";

function objectOf(file: ReturnType<typeof note>) {
  const object = setup([file]).index.list()[0];
  if (!object) throw new Error("No object");
  return object;
}

describe("create plans", () => {
  it("links a superseding decision to the one it replaces and suggests its title", () => {
    const decision = objectOf(note("decision", "DEC-2 Pick a store"));
    expect(supersedingDecisionPlan(decision, "DEC-2 Pick a store")).toEqual({
      type: "decision",
      titleHint: "Pick a store",
      prefill: { mnt_supersedes: "[[DEC-2 Pick a store]]" },
    });
  });

  it("copies the initiative and attendees of a meeting as they are written, without a date", () => {
    const meeting = objectOf(
      note("meeting", "MTG-2 Sync", {
        fields: {
          mnt_date: "2026-12-21T14:00",
          mnt_initiative: "[[INI-1 Core|Core]]",
          mnt_attendees: ["[[PER-1 Kim]]", "[[PER-2 Lee]]"],
        },
      }),
    );
    const plan = nextMeetingPlan(meeting);
    expect(plan).toEqual({
      type: "meeting",
      titleHint: "Sync",
      prefill: {
        mnt_initiative: "[[INI-1 Core|Core]]",
        mnt_attendees: ["[[PER-1 Kim]]", "[[PER-2 Lee]]"],
      },
    });
    expect(plan.prefill).not.toHaveProperty("mnt_date");
  });

  it("copies nothing from a meeting without links", () => {
    expect(nextMeetingPlan(objectOf(note("meeting", "MTG-3 Bare"))).prefill).toEqual({});
  });

  it("makes the person the only attendee of a meeting", () => {
    expect(meetingWithPersonPlan("PER-1 Kim")).toEqual({
      type: "meeting",
      prefill: { mnt_attendees: ["[[PER-1 Kim]]"] },
    });
  });

  it("points a new object at its parent with a single link or a list", () => {
    expect(linkedObjectPlan("project", "mnt_initiative", "INI-1 Core", false).prefill).toEqual({
      mnt_initiative: "[[INI-1 Core]]",
    });
    expect(linkedObjectPlan("decision", "mnt_component", "CMP-1 X", true).prefill).toEqual({
      mnt_component: ["[[CMP-1 X]]"],
    });
  });

  it("titles an issue after its action item and links the meeting and the project", () => {
    expect(issueFromActionPlan("Write the mockup", "MTG-2 Sync", "PRJ-1 P")).toEqual({
      type: "issue",
      title: "Write the mockup",
      prefill: { mnt_project: "[[PRJ-1 P]]", mnt_related: ["[[MTG-2 Sync]]"] },
    });
    expect(issueFromActionPlan("x", "MTG-2 Sync", null).prefill).toEqual({
      mnt_related: ["[[MTG-2 Sync]]"],
    });
  });
});
