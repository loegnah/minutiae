import type { MinutiaeObjectType } from "@minutiae/shared/objectTypes";

import { foldText, toKeystrokes } from "./keystrokes";

const KOREAN_NAMES: Record<MinutiaeObjectType, string> = {
  decision: "결정",
  meeting: "회의",
  note: "노트",
  tool: "도구",
  key: "키",
  issue: "이슈",
  initiative: "이니셔티브",
  project: "프로젝트",
  person: "사람",
  team: "팀",
};

const TYPE_TRIGGER = /(?:^|\s)#(\S*)$/;

/** The word after a `#` that is being typed at the end of the input, or null. */
export function typeQueryOf(input: string): string | null {
  return TYPE_TRIGGER.exec(input)?.[1] ?? null;
}

export function withoutTypeQuery(input: string): string {
  return input.replace(TYPE_TRIGGER, (match) => (match.startsWith("#") ? "" : " "));
}

export function withTypeTrigger(input: string): string {
  return input === "" || /\s$/.test(input) ? `${input}#` : `${input} #`;
}

export function matchesTypeName(type: MinutiaeObjectType, typeQuery: string): boolean {
  const keys = toKeystrokes(foldText(typeQuery));
  return type.startsWith(keys) || toKeystrokes(KOREAN_NAMES[type]).startsWith(keys);
}
