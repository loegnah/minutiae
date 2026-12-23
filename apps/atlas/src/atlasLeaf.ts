import { type AtlasScope, type AtlasTabs, currentScreen, objectPathOf } from "./tabs";

export type ShownInLeaf =
  | { kind: "atlas" }
  | { kind: "note"; path: string; isObject: boolean }
  /** A note view that has no file yet: what the leaf ends on is still open. */
  | { kind: "loading" }
  | { kind: "other" };

/** What the sync needs from Obsidian's workspace; tests pass a fake. */
export interface AtlasLeafPort<Leaf> {
  leaves(): readonly Leaf[];
  recent(): Leaf | null;
  shown(leaf: Leaf): ShownInLeaf;
  /** False when the scope's note is gone. */
  show(leaf: Leaf, scope: AtlasScope): Promise<boolean>;
  /** The leaf and the active tab agree again. */
  onSettled(): void;
}

const MAX_SHOW_ATTEMPTS = 10;
/** Obsidian drops a view change that comes while the leaf is busy with another one. */
const BUSY_LEAF_DELAY_MS = 30;

function showsScope(shown: ShownInLeaf, scope: AtlasScope): boolean {
  const path = objectPathOf(scope);
  if (path === null) return shown.kind === "atlas";
  return shown.kind === "note" && shown.path === path;
}

/** Keeps one workspace leaf and the active Atlas tab on the same thing, whichever of them moves first. */
export class AtlasLeafSync<Leaf> {
  private leaf: Leaf | null = null;
  private showing: Promise<void> | null = null;
  private showRequested = false;

  constructor(
    private readonly tabs: AtlasTabs,
    private readonly port: AtlasLeafPort<Leaf>,
  ) {}

  /** The leaf that carries the tabs, or null when none is open. */
  current(): Leaf | null {
    const leaves = this.port.leaves();
    if (this.leaf && leaves.includes(this.leaf)) return this.leaf;
    const scope = this.tabs.getScope();
    this.leaf =
      leaves.find((leaf) => objectPathOf(scope) && showsScope(this.port.shown(leaf), scope)) ??
      leaves.find((leaf) => this.port.shown(leaf).kind === "atlas") ??
      null;
    return this.leaf;
  }

  /** Whether what the user does in this leaf belongs to the tabs. */
  carriesTabs(leaf: Leaf | null): boolean {
    return leaf !== null && (this.port.shown(leaf).kind === "atlas" || leaf === this.current());
  }

  adopt(leaf: Leaf): void {
    this.leaf = leaf;
  }

  /** The tabs moved: brings the leaf along. */
  showActive(): Promise<void> {
    this.showRequested = true;
    this.showing ??= this.runShowRequests();
    return this.showing;
  }

  /** The workspace moved: brings the tabs along, or lets go of a leaf that left Atlas. */
  followLeaf(): void {
    const leaf = this.current();
    if (this.showing && !(leaf && showsScope(this.port.shown(leaf), this.tabs.getScope()))) return;
    if (leaf) {
      const shown = this.port.shown(leaf);
      if (shown.kind === "loading") return;
      if (!showsScope(shown, this.tabs.getScope())) {
        if (shown.kind === "atlas") this.tabs.follow(currentScreen(this.tabs.getState()));
        else if (shown.kind === "note" && shown.isObject) this.tabs.follow({ object: shown.path });
        else this.leaf = null;
      }
    }
    this.port.onSettled();
  }

  private async runShowRequests(): Promise<void> {
    try {
      while (this.showRequested) {
        this.showRequested = false;
        await this.bringLeafAlong();
      }
    } finally {
      this.showing = null;
      this.port.onSettled();
    }
  }

  private async bringLeafAlong(): Promise<void> {
    const recent = this.port.recent();
    if (recent && this.port.shown(recent).kind === "atlas") this.leaf = recent;
    for (let attempt = 0; attempt < MAX_SHOW_ATTEMPTS; attempt += 1) {
      const leaf = this.current();
      const scope = this.tabs.getScope();
      if (!leaf || showsScope(this.port.shown(leaf), scope)) return;
      if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, BUSY_LEAF_DELAY_MS));
      if (!(await this.port.show(leaf, this.tabs.getScope()))) {
        this.tabs.keepScopes((item) => objectPathOf(item) !== objectPathOf(scope));
      }
    }
  }
}
