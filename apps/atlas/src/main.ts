import type { AtlasApi } from "@minutiae/shared/atlasApi";
import { isAtlasObjectType } from "@minutiae/shared/objectTypes";
import { MarkdownView, Plugin, TFile, type WorkspaceLeaf } from "obsidian";

import { createAtlasApi } from "./api";
import { type AtlasLeafSnapshot, resolveAtlasScreen } from "./atlasNavigation";
import { registerObjectCommands } from "./commands";
import { type AtlasScreen, HOME_SCREEN, isAtlasScreen } from "./home/types";
import {
  ATLAS_VIEW_TYPE,
  AtlasHomeView,
  OPEN_ATLAS_COMMAND,
  type OpenAtlasOptions,
  openAtlas,
} from "./home/view";
import { ObjectLinkSuggest } from "./linkSuggest";
import { ObjectGraph } from "./objectGraph";
import { ObjectIndex } from "./objectIndex";
import { registerAtlasInSharedTypes } from "./objectManifest";
import {
  createAtlasApiVault,
  createLinkResolver,
  createManifestStore,
  createNoteSource,
  listIndexedFiles,
  toGraphFile,
  toIndexedFile,
} from "./obsidianVault";
import { ExpandedBodies, expandedBodiesData, parseExpandedBodies } from "./page/expandedBodies";
import { PageMounter } from "./page/mount";
import { NoteLines } from "./page/noteLines";
import { createPageActions } from "./page/pageActions";
import { PageWidth, parseWidePages, widePagesData } from "./page/pageWidth";
import { AtlasSidebarView } from "./sidebar";
import {
  ATLAS_SIDEBAR_VIEW_TYPE,
  type AtlasSidebarWorkspace,
  findShownLeftSidebarLeaf,
  resolveAtlasSidebarAction,
  revealSidebarLeaf,
} from "./sidebarSync";

const OPEN_ATLAS_SIDEBAR_COMMAND = "open-atlas-sidebar";

function snapshotLeaf(leaf: WorkspaceLeaf | null): AtlasLeafSnapshot | null {
  if (!leaf) return null;
  if (leaf.view instanceof AtlasHomeView) return { kind: "atlas", screen: leaf.view.current() };
  if (leaf.view.getViewType() === ATLAS_VIEW_TYPE) {
    const state = leaf.getViewState().state as { screen?: unknown } | undefined;
    return { kind: "atlas", screen: isAtlasScreen(state?.screen) ? state.screen : HOME_SCREEN };
  }
  if (leaf.view instanceof MarkdownView) {
    return { kind: "markdown", filePath: leaf.view.file?.path ?? null };
  }
  return { kind: "other" };
}

function isAtlasObjectLeaf(leaf: WorkspaceLeaf, objects: Pick<ObjectIndex, "get">): boolean {
  if (!(leaf.view instanceof MarkdownView) || !leaf.view.file) return false;
  const object = objects.get(leaf.view.file.path);
  return !!object && isAtlasObjectType(object.type);
}

type SidebarRequest = { kind: "sync"; leaf: WorkspaceLeaf | null } | { kind: "open" };

export default class MinutiaeAtlasPlugin extends Plugin {
  readonly objects = new ObjectIndex();
  readonly graph = new ObjectGraph(this.objects, createLinkResolver(this.app));
  /** Read by other plugins through `app.plugins.getPlugin(ATLAS_PLUGIN_ID)`; null until the vault is indexed. */
  api: AtlasApi | null = null;
  private rememberedLeftLeaf: WorkspaceLeaf | null = null;
  private syncingSidebar = false;
  private activeSyncMainLeaf: WorkspaceLeaf | null = null;
  private pendingSidebarRequest: SidebarRequest | null = null;

  async onload(): Promise<void> {
    const { metadataCache, vault, workspace } = this.app;
    const loaded: unknown = await this.loadData();
    const expandedPaths = parseExpandedBodies(loaded);
    const widePages = parseWidePages(loaded);
    let saved: Record<string, unknown> = {
      ...expandedBodiesData(expandedPaths),
      ...widePagesData(widePages),
    };
    const save = (part: Record<string, unknown>) => {
      saved = { ...saved, ...part };
      void this.saveData(saved);
    };
    const bodies = new ExpandedBodies(expandedPaths, (paths) => save(expandedBodiesData(paths)));
    const pageWidth = new PageWidth(widePages, (wide) => save(widePagesData(wide)));
    const noteLines = new NoteLines(createNoteSource(this.app));
    const actions = createPageActions(this.app, this.objects, (type) => {
      void this.openAtlasView(type, {
        reuseObjectLeaf: (leaf) => isAtlasObjectLeaf(leaf, this.objects),
      });
    });
    const pages = new PageMounter(
      this.app,
      this.objects,
      this.graph,
      actions,
      bodies,
      noteLines,
      pageWidth,
    );

    this.registerEvent(
      metadataCache.on("changed", (file) => {
        this.objects.upsert(toIndexedFile(this.app, file));
        this.syncGraphFile(file);
      }),
    );
    // A link to a note that did not exist yet resolves now, with no change event for its source.
    this.registerEvent(metadataCache.on("resolved", () => this.rebuildGraph()));
    this.registerEvent(
      vault.on("delete", (file) => {
        if (!(file instanceof TFile)) return;
        this.objects.remove(file.path);
        this.graph.remove(file.path);
        bodies.remove(file.path);
        noteLines.forget(file.path);
      }),
    );
    this.registerEvent(
      vault.on("rename", (file, oldPath) => {
        if (!(file instanceof TFile) || file.extension !== "md") return;
        this.objects.rename(oldPath, toIndexedFile(this.app, file, oldPath));
        if (this.objects.get(file.path)) {
          this.graph.rename(oldPath, toGraphFile(this.app, file, oldPath));
        } else this.graph.remove(oldPath);
        bodies.rename(oldPath, file.path);
        noteLines.forget(oldPath);
      }),
    );

    registerObjectCommands(this, this.objects);
    this.registerView(
      ATLAS_VIEW_TYPE,
      (leaf) =>
        new AtlasHomeView(leaf, {
          objects: this.objects,
          graph: this.graph,
          noteLines,
          actions,
          onScreenChange: () => this.refreshSidebars(),
        }),
    );
    this.registerView(
      ATLAS_SIDEBAR_VIEW_TYPE,
      (leaf) =>
        new AtlasSidebarView(leaf, {
          objects: this.objects,
          currentScreen: () =>
            resolveAtlasScreen(snapshotLeaf(workspace.getMostRecentLeaf()), this.objects),
          openScreen: (screen, options) => {
            void this.openAtlasView(screen, {
              newTab: options.newTab,
              reuseObjectLeaf: (target) => isAtlasObjectLeaf(target, this.objects),
            });
          },
        }),
    );
    this.addRibbonIcon("map", "Open Atlas", () => void this.openAtlasView());
    this.addCommand({
      id: OPEN_ATLAS_COMMAND,
      name: "Open Atlas",
      callback: () => void this.openAtlasView(),
    });
    this.addCommand({
      id: OPEN_ATLAS_SIDEBAR_COMMAND,
      name: "Open Atlas Sidebar",
      callback: () => void this.openAtlasSidebar(),
    });
    this.registerEditorSuggest(new ObjectLinkSuggest(this.app, this.objects));

    const refreshPages = () => pages.scheduleRefresh();
    const refreshAll = () => {
      refreshPages();
      this.refreshSidebars();
    };
    this.registerEvent(
      workspace.on("file-open", () => {
        refreshAll();
        if (workspace.layoutReady) {
          void this.syncSidebarForLeaf(workspace.getMostRecentLeaf());
        }
      }),
    );
    this.registerEvent(workspace.on("layout-change", refreshAll));
    this.registerEvent(
      workspace.on("active-leaf-change", (leaf) => {
        refreshAll();
        if (!leaf || !workspace.layoutReady) return;
        if (leaf.getRoot() === workspace.leftSplit || leaf.getRoot() === workspace.rightSplit) {
          return;
        }
        if (this.syncingSidebar && leaf === this.activeSyncMainLeaf) return;
        void this.syncSidebarForLeaf(leaf);
      }),
    );
    this.register(
      this.objects.subscribe(() => {
        refreshPages();
        if (workspace.layoutReady) {
          void this.syncSidebarForLeaf(workspace.getMostRecentLeaf());
        }
      }),
    );
    this.register(this.graph.subscribe(refreshPages));
    this.register(noteLines.subscribe(refreshPages));
    this.register(() => pages.unmountAll());

    workspace.onLayoutReady(() => {
      this.objects.rebuild(listIndexedFiles(this.app));
      this.rebuildGraph();
      this.api = createAtlasApi({
        objects: this.objects,
        graph: this.graph,
        vault: createAtlasApiVault(this.app),
        resolveLink: createLinkResolver(this.app),
      });
      this.refreshSidebars();
      void this.syncSidebarForLeaf(workspace.getMostRecentLeaf());
      void this.registerInSharedTypes();
    });
  }

  private refreshSidebars(): void {
    for (const leaf of this.app.workspace.getLeavesOfType(ATLAS_SIDEBAR_VIEW_TYPE)) {
      if (leaf.view instanceof AtlasSidebarView) leaf.view.refresh();
    }
  }

  private sidebarWorkspace(): AtlasSidebarWorkspace<WorkspaceLeaf> {
    const { workspace } = this.app;
    return {
      leftSplit: workspace.leftSplit,
      rightSplit: workspace.rightSplit,
      getLeavesOfType: (viewType) => workspace.getLeavesOfType(viewType),
      getLeftLeaves: () => {
        const leaves: WorkspaceLeaf[] = [];
        workspace.iterateAllLeaves((leaf) => {
          if (leaf.getRoot() === workspace.leftSplit) leaves.push(leaf);
        });
        return leaves;
      },
      getLeftLeaf: (split) => workspace.getLeftLeaf(split),
      revealLeaf: (leaf) => workspace.revealLeaf(leaf),
      setActiveLeaf: (leaf, params) => workspace.setActiveLeaf(leaf, params),
    };
  }

  private findAtlasSidebarLeaf(
    adapter: AtlasSidebarWorkspace<WorkspaceLeaf>,
  ): WorkspaceLeaf | null {
    return (
      adapter
        .getLeavesOfType(ATLAS_SIDEBAR_VIEW_TYPE)
        .find((leaf) => leaf.getRoot() === this.app.workspace.leftSplit) ?? null
    );
  }

  private async ensureAtlasSidebarLeaf(
    adapter: AtlasSidebarWorkspace<WorkspaceLeaf>,
  ): Promise<WorkspaceLeaf | null> {
    const existing = this.findAtlasSidebarLeaf(adapter);
    if (existing) return existing;
    const created = adapter.getLeftLeaf(false);
    if (!created) return null;
    await created.setViewState({ type: ATLAS_SIDEBAR_VIEW_TYPE, active: true });
    return created;
  }

  private async openAtlasView(screen?: AtlasScreen, options?: OpenAtlasOptions): Promise<void> {
    const leaf = await openAtlas(this.app, screen, options);
    this.refreshSidebars();
    if (this.app.workspace.layoutReady) {
      await this.syncSidebarForLeaf(leaf);
    }
    if (leaf.view instanceof AtlasHomeView) {
      leaf.view.focusView();
    }
  }

  private openAtlasSidebar(): Promise<void> {
    return this.runSidebarRequest({ kind: "open" });
  }

  private syncSidebarForLeaf(leaf: WorkspaceLeaf | null): Promise<void> {
    return this.runSidebarRequest({ kind: "sync", leaf });
  }

  private async runSidebarRequest(request: SidebarRequest): Promise<void> {
    if (this.syncingSidebar) {
      this.pendingSidebarRequest = request;
      return;
    }

    this.syncingSidebar = true;
    let current: SidebarRequest = request;
    try {
      while (true) {
        this.pendingSidebarRequest = null;
        this.activeSyncMainLeaf = current.kind === "sync" ? current.leaf : null;
        const adapter = this.sidebarWorkspace();

        if (current.kind === "open") {
          const existing = this.findAtlasSidebarLeaf(adapter);
          const currentLeft = findShownLeftSidebarLeaf(
            adapter.getLeftLeaves(),
            adapter.leftSplit,
            ATLAS_SIDEBAR_VIEW_TYPE,
            existing?.parent ?? null,
          );
          const sidebarLeaf = await this.ensureAtlasSidebarLeaf(adapter);
          if (currentLeft && sidebarLeaf && currentLeft.parent === sidebarLeaf.parent) {
            this.rememberedLeftLeaf = currentLeft;
          }
          if (sidebarLeaf) await adapter.revealLeaf(sidebarLeaf);
          this.refreshSidebars();
        } else {
          const action = resolveAtlasSidebarAction({
            workspace: adapter,
            mainLeaf: current.leaf,
            isAtlasLeaf: (target) =>
              resolveAtlasScreen(snapshotLeaf(target), this.objects) !== null,
            rememberedLeaf: this.rememberedLeftLeaf,
          });
          if (action.kind === "reveal-atlas" && current.leaf) {
            const sidebarLeaf = await this.ensureAtlasSidebarLeaf(adapter);
            if (
              action.rememberLeaf &&
              sidebarLeaf &&
              action.rememberLeaf.parent === sidebarLeaf.parent
            ) {
              this.rememberedLeftLeaf = action.rememberLeaf;
            }
            if (sidebarLeaf) {
              await revealSidebarLeaf(
                adapter,
                sidebarLeaf,
                current.leaf,
                () => this.pendingSidebarRequest === null,
              );
            }
            this.refreshSidebars();
          } else if (action.kind === "restore" && current.leaf) {
            await revealSidebarLeaf(
              adapter,
              action.leaf,
              current.leaf,
              () => this.pendingSidebarRequest === null,
            );
          }
        }

        if (!this.pendingSidebarRequest) break;
        current = this.pendingSidebarRequest;
      }
    } finally {
      this.syncingSidebar = false;
      this.activeSyncMainLeaf = null;
      this.pendingSidebarRequest = null;
    }
  }

  /** The graph holds objects only: no query reads links from other notes. */
  private syncGraphFile(file: TFile): void {
    if (this.objects.get(file.path)) this.graph.upsert(toGraphFile(this.app, file));
    else this.graph.remove(file.path);
  }

  private rebuildGraph(): void {
    const files = this.objects.list().flatMap((object) => {
      const file = this.app.vault.getFileByPath(object.path);
      return file ? [toGraphFile(this.app, file)] : [];
    });
    this.graph.rebuild(files);
  }

  private async registerInSharedTypes(): Promise<void> {
    try {
      const { invalid } = await registerAtlasInSharedTypes(createManifestStore(this.app));
      for (const type of invalid) {
        console.warn(
          `Minutiae Atlas: object.json of "${type}" is not valid, so it was left alone.`,
        );
      }
    } catch (error) {
      console.error("Minutiae Atlas: could not update object.json.", error);
    }
  }
}
