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

export interface AtlasTargetLeafOptions<TLeaf> {
  newTab: boolean;
  recent: TLeaf | null;
  existingAtlasLeaf: TLeaf | null;
  isAtlasLeaf: (leaf: TLeaf) => boolean;
  isReusableObjectLeaf?: (leaf: TLeaf) => boolean;
  isPinned?: (leaf: TLeaf) => boolean;
}

export function resolveAtlasTargetLeaf<TLeaf>({
  newTab,
  recent,
  existingAtlasLeaf,
  isAtlasLeaf,
  isReusableObjectLeaf,
  isPinned,
}: AtlasTargetLeafOptions<TLeaf>): TLeaf | null {
  if (newTab) return null;
  if (recent && isAtlasLeaf(recent)) return recent;
  if (existingAtlasLeaf) return existingAtlasLeaf;
  if (recent && isReusableObjectLeaf?.(recent) && !isPinned?.(recent)) return recent;
  return null;
}
