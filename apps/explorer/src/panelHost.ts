import type { ExplorerPanel } from "@minutiae/shared/explorerApi";

import type { PanelSurface } from "./panels";

const FILES_ENTRY = { id: null, label: "Files", icon: "folder-tree" } as const;

export interface PanelHostOptions {
  setIcon(el: HTMLElement, icon: string): void;
  onSelect(panelId: string | null): void;
  onFilesShownChange(areFilesShown: boolean): void;
}

/** Draws the switcher and the panels over the file tree of one Explorer tab. */
export class PanelHost<TLeaf> implements PanelSurface<TLeaf> {
  private readonly switcherEl: HTMLElement;
  private readonly mounted = new Map<
    ExplorerPanel<TLeaf>,
    { el: HTMLElement; unmount: () => void }
  >();
  private areFilesShown = true;

  constructor(
    private readonly containerEl: HTMLElement,
    private readonly options: PanelHostOptions,
  ) {
    this.switcherEl = containerEl.ownerDocument.createElement("div");
    this.switcherEl.className = "minutiae-explorer-switcher";
    // Above the action buttons of the file tree, which only the files show, so the switcher never moves.
    containerEl.prepend(this.switcherEl);
  }

  update(panels: readonly ExplorerPanel<TLeaf>[], activePanelId: string | null): void {
    for (const [panel, { el, unmount }] of this.mounted) {
      if (panels.includes(panel)) continue;
      unmount();
      el.remove();
      this.mounted.delete(panel);
    }

    this.renderSwitcher(panels, activePanelId);
    const activePanel = panels.find((panel) => panel.id === activePanelId);
    // A hidden panel stays mounted and keeps its scroll position, as a background tab does.
    if (activePanel && !this.mounted.has(activePanel)) this.mount(activePanel);
    for (const [panel, { el }] of this.mounted) {
      el.classList.toggle("is-active", panel === activePanel);
    }

    const areFilesShown = !activePanel;
    this.containerEl.classList.toggle("is-showing-panel", !areFilesShown);
    if (areFilesShown === this.areFilesShown) return;
    this.areFilesShown = areFilesShown;
    this.options.onFilesShownChange(areFilesShown);
  }

  destroy(): void {
    for (const { el, unmount } of this.mounted.values()) {
      unmount();
      el.remove();
    }
    this.mounted.clear();
    this.switcherEl.remove();
  }

  private mount(panel: ExplorerPanel<TLeaf>): void {
    const el = this.containerEl.ownerDocument.createElement("div");
    el.className = "minutiae-explorer-panel";
    this.containerEl.appendChild(el);
    this.mounted.set(panel, { el, unmount: panel.mount(el) });
  }

  private renderSwitcher(
    panels: readonly ExplorerPanel<TLeaf>[],
    activePanelId: string | null,
  ): void {
    const entries = panels.length === 0 ? [] : [FILES_ENTRY, ...panels];
    this.switcherEl.replaceChildren(
      ...entries.map(({ id, label, icon }) => {
        const button = this.containerEl.ownerDocument.createElement("button");
        const isActive = id === activePanelId;
        button.type = "button";
        button.className = "minutiae-explorer-switcher-item";
        button.classList.toggle("is-active", isActive);
        button.setAttribute("aria-pressed", String(isActive));
        const iconEl = this.containerEl.ownerDocument.createElement("span");
        iconEl.className = "minutiae-explorer-switcher-icon";
        this.options.setIcon(iconEl, icon);
        const labelEl = this.containerEl.ownerDocument.createElement("span");
        labelEl.textContent = label;
        button.append(iconEl, labelEl);
        button.addEventListener("click", () => this.options.onSelect(id));
        return button;
      }),
    );
  }
}
