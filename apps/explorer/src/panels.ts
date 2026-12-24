import type { ExplorerApi, ExplorerPanel, ExplorerPanelHandle } from "@minutiae/shared/explorerApi";

import {
  EXPLORER_VIEW_TYPE,
  type PanelLeaf,
  type PanelWorkspace,
  findShownLeftLeaf,
  isInSidebar,
  isLeafShownInLeftSidebar,
  resolvePanelSync,
  revealSidebarLeaf,
} from "./panelSync";

/** What draws the panels inside one Explorer tab. */
export interface PanelSurface<TLeaf> {
  update(panels: readonly ExplorerPanel<TLeaf>[], activePanelId: string | null): void;
}

type PanelRequest<TLeaf> = { kind: "sync"; leaf: TLeaf } | { kind: "open"; panelId: string };

/** Alone decides what the Explorer shows, so the plugins that add panels cannot overrule each other. */
export class PanelController<TLeaf extends PanelLeaf> implements ExplorerApi<TLeaf> {
  private panels: ExplorerPanel<TLeaf>[] = [];
  private activePanelId: string | null = null;
  private rememberedLeaf: TLeaf | null = null;
  private readonly surfaces = new Set<PanelSurface<TLeaf>>();
  private current: PanelRequest<TLeaf> | null = null;
  private pending: PanelRequest<TLeaf> | null = null;
  private drained: Promise<void> = Promise.resolve();

  constructor(
    private readonly workspace: PanelWorkspace<TLeaf>,
    /** The sidebar of a phone covers the view, so only the user opens it. */
    private readonly syncsWithFocus: boolean,
  ) {}

  addPanel(panel: ExplorerPanel<TLeaf>): ExplorerPanelHandle {
    this.panels = [...this.panels, panel].sort((a, b) => a.label.localeCompare(b.label));
    this.updateSurfaces();
    if (this.workspace.layoutReady) void this.syncPanel(panel.id);
    return {
      open: () => this.run({ kind: "open", panelId: panel.id }),
      sync: () => this.syncPanel(panel.id),
      remove: () => {
        this.panels = this.panels.filter((other) => other !== panel);
        if (this.activePanelId === panel.id) this.activePanelId = null;
        this.updateSurfaces();
      },
    };
  }

  addSurface(surface: PanelSurface<TLeaf>): () => void {
    this.surfaces.add(surface);
    surface.update(this.panels, this.activePanelId);
    return () => this.surfaces.delete(surface);
  }

  /** The user picks what the visible Explorer shows; null is the files. */
  select(panelId: string | null): void {
    const explorerLeaf = this.findExplorerLeaf();
    if (panelId !== null && this.activePanelId === null) this.rememberedLeaf = explorerLeaf;
    this.activate(panelId);
  }

  async followLeaf(leaf: TLeaf | null): Promise<void> {
    if (!this.syncsWithFocus || !this.workspace.layoutReady) return;
    if (!leaf || isInSidebar(this.workspace, leaf)) return;
    await this.run({ kind: "sync", leaf });
  }

  /** A panel never takes the Explorer from a panel that another plugin or the user put there. */
  private async syncPanel(panelId: string): Promise<void> {
    const leaf = this.workspace.getMostRecentLeaf();
    if (!this.syncsWithFocus || !this.workspace.layoutReady || !leaf) return;
    const ownerId = this.claimantOf(leaf)?.id ?? this.activePanelId;
    if (ownerId === panelId) await this.run({ kind: "sync", leaf });
  }

  private claimantOf(leaf: TLeaf): ExplorerPanel<TLeaf> | null {
    return this.panels.find((panel) => panel.claims(leaf)) ?? null;
  }

  private run(request: PanelRequest<TLeaf>): Promise<void> {
    if (this.current) this.pending = request;
    else this.drained = this.drain(request);
    return this.drained;
  }

  private async drain(request: PanelRequest<TLeaf>): Promise<void> {
    this.current = request;
    try {
      // The other listeners of the same workspace event settle first; `claims` reads their state.
      await Promise.resolve();
      while (this.current) {
        await this.perform(this.current);
        this.current = this.pending;
        this.pending = null;
      }
    } finally {
      this.current = null;
      this.pending = null;
    }
  }

  private async perform(request: PanelRequest<TLeaf>): Promise<void> {
    const { workspace } = this;
    if (request.kind === "open") {
      const leaf = await this.showPanel(request.panelId);
      if (leaf) await workspace.revealLeaf(leaf);
      return;
    }

    const explorerLeaf = this.findExplorerLeaf();
    const action = resolvePanelSync({
      workspace,
      explorerLeaf,
      activePanelId: this.activePanelId,
      mainLeaf: request.leaf,
      claimant: this.claimantOf(request.leaf),
      rememberedLeaf: this.rememberedLeaf,
    });
    if (action.kind === "noop") return;
    if (action.kind === "show-panel") {
      const leaf = await this.showPanel(action.panelId);
      if (leaf) await this.bringToFront(leaf, request.leaf);
      return;
    }
    this.activate(null);
    if (action.kind === "show-files") await this.bringToFront(action.leaf, request.leaf);
  }

  /** Remembers the tab that the panel covers, so leaving the panel can bring it back. */
  private async showPanel(panelId: string): Promise<TLeaf | null> {
    const existing = this.findExplorerLeaf();
    const covered = findShownLeftLeaf(this.workspace, existing?.parent ?? null);
    const isCoveringPanel = covered === existing && this.activePanelId !== null;
    const leaf = existing ?? (await this.createExplorerLeaf());
    if (covered && !isCoveringPanel && covered.parent === leaf?.parent) {
      this.rememberedLeaf = covered;
    }
    this.activate(panelId);
    return leaf;
  }

  private async bringToFront(leaf: TLeaf, mainLeaf: TLeaf): Promise<void> {
    if (isLeafShownInLeftSidebar(leaf, this.workspace.leftSplit)) return;
    await revealSidebarLeaf(this.workspace, leaf, mainLeaf, () => {
      const { pending } = this;
      return !pending || (pending.kind === "sync" && pending.leaf === mainLeaf);
    });
  }

  private findExplorerLeaf(): TLeaf | null {
    return (
      this.workspace
        .getLeftLeaves()
        .find((leaf) => leaf.view.getViewType() === EXPLORER_VIEW_TYPE) ?? null
    );
  }

  private async createExplorerLeaf(): Promise<TLeaf | null> {
    const leaf = this.workspace.getLeftLeaf(false);
    await leaf?.setViewState({ type: EXPLORER_VIEW_TYPE, active: false });
    return leaf;
  }

  private activate(panelId: string | null): void {
    if (this.activePanelId === panelId) return;
    this.activePanelId = panelId;
    this.updateSurfaces();
  }

  private updateSurfaces(): void {
    for (const surface of this.surfaces) surface.update(this.panels, this.activePanelId);
  }
}
