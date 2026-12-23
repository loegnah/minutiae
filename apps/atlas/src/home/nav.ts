import { resolveEntityColorHex } from "@minutiae/shared/entityColors";
import { TYPE_LOOKS } from "@minutiae/shared/typeLooks";

import type { ObjectIndexReader } from "../objectGraph";
import { OBJECT_TYPES, TYPE_SCHEMAS } from "../schema";
import { type AtlasScreen, HOME_SCREEN, TYPE_PLURALS } from "./types";

export interface AtlasNavItem {
  screen: AtlasScreen;
  /** A Lucide icon name. */
  icon: string;
  label: string;
  color: string | null;
  count: number | null;
}

export interface AtlasNavGroup {
  label: string | null;
  items: AtlasNavItem[];
}

const NAV_GROUPS = [
  { group: "doc", label: "문서형" },
  { group: "hub", label: "허브형" },
] as const;

export function atlasNav(index: ObjectIndexReader): AtlasNavGroup[] {
  const home: AtlasNavItem = {
    screen: HOME_SCREEN,
    icon: "house",
    label: "Home",
    color: null,
    count: null,
  };
  return [
    { label: null, items: [home] },
    ...NAV_GROUPS.map(({ group, label }) => ({
      label,
      items: OBJECT_TYPES.filter((type) => TYPE_SCHEMAS[type].group === group).map((type) => ({
        screen: type,
        icon: TYPE_LOOKS[type].icon,
        label: TYPE_PLURALS[type],
        color: resolveEntityColorHex(TYPE_LOOKS[type].color),
        count: index.list(type).length,
      })),
    })),
  ];
}
