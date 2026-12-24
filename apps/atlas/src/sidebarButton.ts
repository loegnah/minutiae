import type { ItemView } from "obsidian";

import { ATLAS_LEAF_ICON } from "./leafHeader";

type ActionView = Pick<ItemView, "addAction">;

export function addSidebarButton(view: ActionView, openSidebar: () => void): HTMLElement {
  return view.addAction(ATLAS_LEAF_ICON, "Open Atlas sidebar", openSidebar);
}

/** Keeps the sidebar button on one note view at a time; Obsidian reuses that view for other notes. */
export class NoteSidebarButton {
  private view: ActionView | null = null;
  private button: HTMLElement | null = null;

  constructor(private readonly openSidebar: () => void) {}

  update(view: ActionView | null): void {
    if (view === this.view) return;
    this.release();
    if (!view) return;
    this.view = view;
    this.button = addSidebarButton(view, this.openSidebar);
  }

  release(): void {
    this.button?.remove();
    this.button = null;
    this.view = null;
  }
}
