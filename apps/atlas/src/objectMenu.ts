import { isInSecretsFolder } from "@minutiae/shared/objectFolders";
import { isTrackerObjectType } from "@minutiae/shared/objectTypes";

import type { AtlasObject } from "./objectIndex";

export interface ObjectMenuItem {
  title: string;
  icon: string;
  warning?: boolean;
  separatorBefore?: boolean;
  onClick(): void;
}

export interface ObjectMenuDeps {
  isPhone: boolean;
  isFavorite(path: string): boolean;
  openObject(path: string, newLeaf: boolean): void;
  openInTracker(): void;
  renameObject(object: AtlasObject): void;
  toggleFavorite(path: string): void;
  toggleSecret(object: AtlasObject, secret: boolean): void;
  deleteObject(object: AtlasObject): void;
}

export function buildObjectMenuItems(object: AtlasObject, deps: ObjectMenuDeps): ObjectMenuItem[] {
  const secret = isInSecretsFolder(object.path);
  const favorite = deps.isFavorite(object.path);
  const items: ObjectMenuItem[] = [
    {
      title: "Open",
      icon: "file-text",
      onClick: () => deps.openObject(object.path, false),
    },
  ];
  // A memo opens in a modal, and its first line is its name.
  const isMemo = object.type === "memo";
  if (!deps.isPhone && !isMemo) {
    items.push({
      title: "Open in new tab",
      icon: "app-window",
      onClick: () => deps.openObject(object.path, true),
    });
  }
  if (isTrackerObjectType(object.type)) {
    items.push({
      title: "Open in Tracker",
      icon: "layout-grid",
      onClick: () => deps.openInTracker(),
    });
  }
  if (!isMemo) {
    items.push({
      title: "Rename",
      icon: "pencil",
      separatorBefore: true,
      onClick: () => deps.renameObject(object),
    });
  }
  items.push(
    {
      title: favorite ? "Remove from favorites" : "Add to favorites",
      icon: favorite ? "star-off" : "star",
      separatorBefore: isMemo,
      onClick: () => deps.toggleFavorite(object.path),
    },
    {
      title: secret ? "Remove from Secret" : "Move to Secret",
      icon: secret ? "lock-open" : "lock",
      onClick: () => deps.toggleSecret(object, !secret),
    },
    {
      title: "Delete",
      icon: "trash",
      warning: true,
      separatorBefore: true,
      onClick: () => deps.deleteObject(object),
    },
  );
  return items;
}
