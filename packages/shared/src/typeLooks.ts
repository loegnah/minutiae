import type { EntityColorPresetId } from "./entityColors";
import type { MinutiaeObjectType } from "./objectTypes";

export interface TypeLook {
  glyph: string;
  /** The Lucide icon the sidebar shows. */
  icon: string;
  label: string;
  color: EntityColorPresetId;
}

export const TYPE_LOOKS: Record<MinutiaeObjectType, TypeLook> = {
  decision: { glyph: "◈", icon: "scale", label: "Decision", color: "violet" },
  meeting: { glyph: "◷", icon: "calendar", label: "Meeting", color: "sky" },
  note: { glyph: "▤", icon: "file-text", label: "Note", color: "amber" },
  issue: { glyph: "●", icon: "circle-dot", label: "Issue", color: "coral" },
  initiative: { glyph: "◆", icon: "target", label: "Initiative", color: "gold" },
  project: { glyph: "▣", icon: "folder", label: "Project", color: "orange" },
  person: { glyph: "◉", icon: "user", label: "Person", color: "emerald" },
  organization: { glyph: "▦", icon: "building-2", label: "Organization", color: "teal" },
  component: { glyph: "⬡", icon: "puzzle", label: "Component", color: "indigo" },
  area: { glyph: "◌", icon: "layers", label: "Area", color: "slate" },
};
