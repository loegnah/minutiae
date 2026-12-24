import { resolveEntityColorHex } from "@minutiae/shared/entityColors";
import { TYPE_LOOKS } from "@minutiae/shared/typeLooks";

import type { ObjectType } from "../schema";
import { type AtlasScreen, HOME_SCREEN, TYPE_PLURALS } from "./types";

export interface AtlasNavItem {
  screen: AtlasScreen;
  /** A Lucide icon name. */
  icon: string;
  label: string;
  color: string | null;
}

export interface AtlasNavGroup {
  label: string | null;
  items: AtlasNavItem[];
}

/** The sections of the sidebar and the home tiles, in display order. */
export const TYPE_GROUPS: readonly { label: string; types: readonly ObjectType[] }[] = [
  { label: "Records", types: ["note", "meeting", "decision"] },
  { label: "Work", types: ["initiative", "project", "issue"] },
  { label: "Directory", types: ["person", "team", "component"] },
];

export const ATLAS_NAV: readonly AtlasNavGroup[] = [
  { label: null, items: [{ screen: HOME_SCREEN, icon: "house", label: "Home", color: null }] },
  ...TYPE_GROUPS.map(({ label, types }) => ({
    label,
    items: types.map((type) => ({
      screen: type,
      icon: TYPE_LOOKS[type].icon,
      label: TYPE_PLURALS[type],
      color: resolveEntityColorHex(TYPE_LOOKS[type].color),
    })),
  })),
];
