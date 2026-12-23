import { ATLAS_VIEW_TYPE } from "@minutiae/shared/atlasApi";

export const ATLAS_LEAF_TITLE = "Atlas";
/** With the full name Obsidian keeps the drawn icon; the short "map" makes it draw a new one each time. */
export const ATLAS_LEAF_ICON = "lucide-map";
export const ATLAS_LEAF_CLASS = "minutiae-atlas-tab";

/** Obsidian draws a workspace tab from these members of its leaf but leaves them out of its types. */
export interface LeafHeader {
  getDisplayText?: () => string;
  getIcon?: () => string;
  updateHeader?: () => void;
  tabHeaderEl?: Pick<HTMLElement, "classList" | "setAttribute">;
}

function redraw(leaf: LeafHeader): void {
  leaf.updateHeader?.();
}

/**
 * Makes the workspace tab with the Atlas tabs look the same whether it shows a list or a note.
 * It changes the leaf, not the view: Obsidian puts the view's text in the note's editable title.
 */
export class AtlasLeafHeader {
  private leaf: LeafHeader | null = null;

  update(leaf: LeafHeader | null): void {
    if (leaf === this.leaf) return;
    this.release();
    if (!leaf) return;
    this.leaf = leaf;
    leaf.getDisplayText = () => ATLAS_LEAF_TITLE;
    leaf.getIcon = () => ATLAS_LEAF_ICON;
    leaf.tabHeaderEl?.classList.add(ATLAS_LEAF_CLASS);
    const drawHeader = leaf.updateHeader;
    leaf.updateHeader = () => {
      drawHeader?.call(leaf);
      // Obsidian hides the icon of a tab that has the type of a note.
      leaf.tabHeaderEl?.setAttribute("data-type", ATLAS_VIEW_TYPE);
    };
    redraw(leaf);
  }

  release(): void {
    const { leaf } = this;
    if (!leaf) return;
    this.leaf = null;
    // Only the overrides go; the leaf's own methods are on its prototype.
    delete leaf.getDisplayText;
    delete leaf.getIcon;
    delete leaf.updateHeader;
    leaf.tabHeaderEl?.classList.remove(ATLAS_LEAF_CLASS);
    redraw(leaf);
  }
}
