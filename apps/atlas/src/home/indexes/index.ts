import type { ObjectType } from "../../schema";
import type { TypeIndex } from "../common";
import { componentIndex } from "./component";
import { decisionIndex } from "./decision";
import { initiativeIndex } from "./initiative";
import { issueIndex } from "./issue";
import { meetingIndex } from "./meeting";
import { noteIndex } from "./note";
import { organizationIndex } from "./organization";
import { personIndex } from "./person";
import { projectIndex } from "./project";

const INDEXES: Record<ObjectType, TypeIndex> = {
  decision: decisionIndex,
  meeting: meetingIndex,
  note: noteIndex,
  issue: issueIndex,
  initiative: initiativeIndex,
  project: projectIndex,
  person: personIndex,
  organization: organizationIndex,
  component: componentIndex,
};

export function indexFor(type: ObjectType): TypeIndex {
  return INDEXES[type];
}
