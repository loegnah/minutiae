import type { TypeIndex } from "../common";
import type { ListedType } from "../types";
import { decisionIndex } from "./decision";
import { initiativeIndex } from "./initiative";
import { issueIndex } from "./issue";
import { keyIndex } from "./key";
import { meetingIndex } from "./meeting";
import { noteIndex } from "./note";
import { personIndex } from "./person";
import { projectIndex } from "./project";
import { teamIndex } from "./team";
import { toolIndex } from "./tool";

const INDEXES: Record<ListedType, TypeIndex> = {
  decision: decisionIndex,
  meeting: meetingIndex,
  note: noteIndex,
  tool: toolIndex,
  key: keyIndex,
  issue: issueIndex,
  initiative: initiativeIndex,
  project: projectIndex,
  person: personIndex,
  team: teamIndex,
};

export function indexFor(type: ListedType): TypeIndex {
  return INDEXES[type];
}
