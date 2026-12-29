import type { ObjectType } from "../../schema";
import type { AtlasLayout } from "../context";
import { decisionLayout } from "./decision";
import { initiativeLayout } from "./initiative";
import { issueLayout } from "./issue";
import { keyLayout } from "./key";
import { meetingLayout } from "./meeting";
import { noteLayout } from "./note";
import { personLayout } from "./person";
import { plainLayout } from "./plain";
import { projectLayout } from "./project";
import { teamLayout } from "./team";

const LAYOUTS: Record<ObjectType, AtlasLayout> = {
  decision: decisionLayout,
  meeting: meetingLayout,
  note: noteLayout,
  memo: plainLayout,
  log: plainLayout,
  tool: noteLayout,
  key: keyLayout,
  issue: issueLayout,
  initiative: initiativeLayout,
  project: projectLayout,
  person: personLayout,
  team: teamLayout,
};

export function layoutFor(type: ObjectType): AtlasLayout {
  return LAYOUTS[type];
}
