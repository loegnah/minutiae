import type { ObjectType } from "../schema";

export interface TypeLook {
  glyph: string;
  label: string;
}

export const TYPE_LOOKS: Record<ObjectType, TypeLook> = {
  decision: { glyph: "◈", label: "Decision" },
  meeting: { glyph: "◷", label: "Meeting" },
  note: { glyph: "▤", label: "Note" },
  issue: { glyph: "●", label: "Issue" },
  initiative: { glyph: "◆", label: "Initiative" },
  project: { glyph: "▣", label: "Project" },
  person: { glyph: "◉", label: "Person" },
  organization: { glyph: "▦", label: "Organization" },
  component: { glyph: "⬡", label: "Component" },
};
