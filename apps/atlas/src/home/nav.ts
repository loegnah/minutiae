import type { AtlasNavGroup } from "@minutiae/shared/atlasApi";
import { resolveEntityColorHex } from "@minutiae/shared/entityColors";

import type { ObjectIndexReader } from "../objectGraph";
import { TYPE_LOOKS } from "../page/typeLook";
import { OBJECT_TYPES, TYPE_SCHEMAS } from "../schema";
import { HOME_GLYPH, HOME_SCREEN, TYPE_PLURALS } from "./types";

const NAV_GROUPS = [
  { group: "doc", label: "문서형" },
  { group: "hub", label: "허브형" },
] as const;

/** The Atlas nav as other plugins draw it: home, then each type with its color and count. */
export function atlasNav(index: ObjectIndexReader): AtlasNavGroup[] {
  const home = { screen: HOME_SCREEN, glyph: HOME_GLYPH, label: "Home", color: null, count: null };
  return [
    { label: null, items: [home] },
    ...NAV_GROUPS.map(({ group, label }) => ({
      label,
      items: OBJECT_TYPES.filter((type) => TYPE_SCHEMAS[type].group === group).map((type) => ({
        screen: type,
        glyph: TYPE_LOOKS[type].glyph,
        label: TYPE_PLURALS[type],
        color: resolveEntityColorHex(TYPE_LOOKS[type].color),
        count: index.list(type).length,
      })),
    })),
  ];
}
