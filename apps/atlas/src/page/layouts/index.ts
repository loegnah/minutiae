import type { ObjectType } from "../../schema";
import type { AtlasLayout } from "../context";
import { componentLayout } from "./component";
import { decisionLayout } from "./decision";
import { initiativeLayout } from "./initiative";
import { issueLayout } from "./issue";
import { meetingLayout } from "./meeting";
import { noteLayout } from "./note";
import { organizationLayout } from "./organization";
import { personLayout } from "./person";
import { projectLayout } from "./project";

const LAYOUTS: Record<ObjectType, AtlasLayout> = {
  decision: decisionLayout,
  meeting: meetingLayout,
  note: noteLayout,
  issue: issueLayout,
  initiative: initiativeLayout,
  project: projectLayout,
  person: personLayout,
  organization: organizationLayout,
  component: componentLayout,
};

export function layoutFor(type: ObjectType): AtlasLayout {
  return LAYOUTS[type];
}
