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
  memo: { glyph: "◪", icon: "sticky-note", label: "Memo", color: "lime" },
  log: { glyph: "≡", icon: "scroll-text", label: "Log", color: "slate" },
  tool: { glyph: "⬡", icon: "wrench", label: "Tool", color: "indigo" },
  key: { glyph: "⚿", icon: "key-round", label: "Key", color: "rose" },
  issue: { glyph: "●", icon: "circle-dot", label: "Issue", color: "coral" },
  initiative: { glyph: "◆", icon: "target", label: "Initiative", color: "gold" },
  project: { glyph: "▣", icon: "folder", label: "Project", color: "orange" },
  person: { glyph: "◉", icon: "user", label: "Person", color: "emerald" },
  team: { glyph: "▦", icon: "users", label: "Team", color: "teal" },
};
