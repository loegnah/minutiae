import type { ObjectType } from "../../schema";
import type { AtlasLayout } from "../context";
import { componentLayout } from "./component";
import { decisionLayout } from "./decision";
import { initiativeLayout } from "./initiative";
import { issueLayout } from "./issue";
import { meetingLayout } from "./meeting";
import { noteLayout } from "./note";
import { personLayout } from "./person";
import { projectLayout } from "./project";
import { teamLayout } from "./team";

const LAYOUTS: Record<ObjectType, AtlasLayout> = {
  decision: decisionLayout,
  meeting: meetingLayout,
  note: noteLayout,
  issue: issueLayout,
  initiative: initiativeLayout,
  project: projectLayout,
  person: personLayout,
  team: teamLayout,
  component: componentLayout,
};

export function layoutFor(type: ObjectType): AtlasLayout {
  return LAYOUTS[type];
}
