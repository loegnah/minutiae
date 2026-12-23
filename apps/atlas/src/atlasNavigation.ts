import { isAtlasObjectType } from "@minutiae/shared/objectTypes";

import type { AtlasScreen } from "./home/types";
import type { ObjectIndex } from "./objectIndex";

export type AtlasLeafSnapshot =
  | { kind: "atlas"; screen: AtlasScreen }
  | { kind: "markdown"; filePath: string | null }
  | { kind: "other" };

export function resolveAtlasScreen(
  leaf: AtlasLeafSnapshot | null,
  objects: Pick<ObjectIndex, "get">,
): AtlasScreen | null {
  if (!leaf) return null;
  if (leaf.kind === "atlas") return leaf.screen;
  if (leaf.kind === "markdown" && leaf.filePath) {
    const object = objects.get(leaf.filePath);
    return object && isAtlasObjectType(object.type) ? object.type : null;
  }
  return null;
}
