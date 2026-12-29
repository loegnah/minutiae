import { resolveEntityColorHex } from "@minutiae/shared/entityColors";
import { TYPE_LOOKS } from "@minutiae/shared/typeLooks";

import type { ObjectType } from "../schema";
import { TYPE_PLURALS } from "./types";

export interface AtlasNavItem {
  screen: ObjectType;
  /** A Lucide icon name. */
  icon: string;
  label: string;
  color: string | null;
}

export interface AtlasNavGroup {
  label: string;
  items: AtlasNavItem[];
}

/** What the user writes down, as opposed to the work that the tracker manages. */
export const RECORD_TYPES: readonly ObjectType[] = ["note", "meeting", "decision"];

/** The sections of the sidebar and the home tiles, in display order. */
export const TYPE_GROUPS: readonly { label: string; types: readonly ObjectType[] }[] = [
  { label: "Records", types: [...RECORD_TYPES, "memo", "log"] },
  { label: "Work", types: ["initiative", "project", "issue"] },
  { label: "Directory", types: ["person", "team", "tool", "key"] },
];

export const ATLAS_NAV: readonly AtlasNavGroup[] = TYPE_GROUPS.map(({ label, types }) => ({
  label,
  items: types.map((type) => ({
    screen: type,
    icon: TYPE_LOOKS[type].icon,
    label: TYPE_PLURALS[type],
    color: resolveEntityColorHex(TYPE_LOOKS[type].color),
  })),
}));
