import type { EntityColorPresetId } from "@minutiae/shared/entityColors";

import type { ObjectType } from "../schema";

export interface TypeLook {
  glyph: string;
  label: string;
  color: EntityColorPresetId;
}

export const TYPE_LOOKS: Record<ObjectType, TypeLook> = {
  decision: { glyph: "◈", label: "Decision", color: "violet" },
  meeting: { glyph: "◷", label: "Meeting", color: "sky" },
  note: { glyph: "▤", label: "Note", color: "amber" },
  issue: { glyph: "●", label: "Issue", color: "coral" },
  initiative: { glyph: "◆", label: "Initiative", color: "gold" },
  project: { glyph: "▣", label: "Project", color: "orange" },
  person: { glyph: "◉", label: "Person", color: "emerald" },
  organization: { glyph: "▦", label: "Organization", color: "teal" },
  component: { glyph: "⬡", label: "Component", color: "indigo" },
};
