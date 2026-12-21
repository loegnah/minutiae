import { type CreatePlan, type Prefill, toLinkValue } from "./create";
import type { AtlasObject } from "./objectIndex";
import { toValueList } from "./page/wikilink";

/** The link values of `key` as they are written, one string for a single link and a list for many. */
function copiedLinks(object: AtlasObject, key: string): Prefill {
  const raw = object.frontmatter[key];
  const links = toValueList(raw).filter((value): value is string => typeof value === "string");
  if (links.length === 0) return {};
  return { [key]: Array.isArray(raw) ? links : links[0] };
}

/** A new decision that replaces `decision`; the caller also marks `decision` as superseded. */
export function supersedingDecisionPlan(decision: AtlasObject, linktext: string): CreatePlan {
  return {
    type: "decision",
    titleHint: decision.title,
    prefill: { mnt_supersedes: toLinkValue(linktext) },
  };
}

/** The same initiative and attendees; the date stays empty for the user to set. */
export function nextMeetingPlan(meeting: AtlasObject): CreatePlan {
  return {
    type: "meeting",
    titleHint: meeting.title,
    prefill: {
      ...copiedLinks(meeting, "mnt_initiative"),
      ...copiedLinks(meeting, "mnt_attendees"),
    },
  };
}

export function meetingWithPersonPlan(personLinktext: string): CreatePlan {
  return { type: "meeting", prefill: { mnt_attendees: [toLinkValue(personLinktext)] } };
}

/** A new object of `type` whose `key` points at the object the page shows. */
export function linkedObjectPlan(
  type: CreatePlan["type"],
  key: string,
  parentLinktext: string,
  multiple: boolean,
): CreatePlan {
  const link = toLinkValue(parentLinktext);
  return { type, prefill: { [key]: multiple ? [link] : link } };
}

/** The issue title is the action item's text; the meeting is linked so it lists the issue. */
export function issueFromActionPlan(
  text: string,
  meetingLinktext: string,
  projectLinktext: string | null,
): CreatePlan {
  return {
    type: "issue",
    title: text,
    prefill: {
      ...(projectLinktext ? { mnt_project: toLinkValue(projectLinktext) } : {}),
      mnt_related: [toLinkValue(meetingLinktext)],
    },
  };
}
