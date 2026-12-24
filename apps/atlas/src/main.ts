import type { AtlasApi, AtlasPlugin } from "@minutiae/shared/atlasApi";
import { loadLocalState } from "@minutiae/shared/localState";
import { isAtlasObjectType } from "@minutiae/shared/objectTypes";
import { SingleTabController } from "@minutiae/shared/singleTab";
import { createLocalTabs } from "@minutiae/shared/tabs";
import { MarkdownView, Platform, Plugin, TFile, type WorkspaceLeaf } from "obsidian";

import { createAtlasApi } from "./api";
import { AtlasLeafSync, type ShownInLeaf } from "./atlasLeaf";
import { type AtlasLeafSnapshot, resolveAtlasScreen } from "./atlasNavigation";
import { registerObjectCommands } from "./commands";
import type { AtlasScreen } from "./home/types";
import { ATLAS_VIEW_TYPE, AtlasHomeView, OPEN_ATLAS_COMMAND } from "./home/view";
import { AtlasLeafHeader, type LeafHeader } from "./leafHeader";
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
import { ExpandedBodies, parseExpandedBodies } from "./page/expandedBodies";
import { PageMounter } from "./page/mount";
import { NoteLines } from "./page/noteLines";
import { onNoteLoad } from "./page/noteLoad";
import { createPageActions } from "./page/pageActions";
import { PageWidth } from "./page/pageWidth";
import { AtlasSidebarView } from "./sidebar";
import { NoteSidebarButton } from "./sidebarButton";
import {
  ATLAS_SIDEBAR_VIEW_TYPE,
  type AtlasSidebarWorkspace,
  activateAtlasLeaf,
  findShownLeftSidebarLeaf,
  resolveAtlasSidebarAction,
  revealSidebarLeaf,
} from "./sidebarSync";
import {
  type AtlasScope,
  type AtlasTabs,
  atlasScopes,
  currentScreen,
  objectPathOf,
  renameObjectScope,
} from "./tabs";
import { NoteTabStrip } from "./tabStrip";

const OPEN_ATLAS_SIDEBAR_COMMAND = "open-atlas-sidebar";
const TABS_STORAGE_KEY = "minutiae-atlas-tabs";
const EXPANDED_BODIES_STORAGE_KEY = "minutiae-atlas-expanded-bodies";
const WIDE_PAGES_STORAGE_KEY = "minutiae-atlas-wide-pages";

function snapshotLeaf(
  leaf: WorkspaceLeaf | null,
  activeScreen: AtlasScreen,
): AtlasLeafSnapshot | null {
  if (!leaf) return null;
  if (leaf.view.getViewType() === ATLAS_VIEW_TYPE) return { kind: "atlas", screen: activeScreen };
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

export default class MinutiaeAtlasPlugin extends Plugin implements AtlasPlugin {
  readonly objects = new ObjectIndex();
  readonly graph = new ObjectGraph(this.objects, createLinkResolver(this.app));
  /** Read by other plugins through `app.plugins.getPlugin(ATLAS_PLUGIN_ID)`; null until the vault is indexed. */
  api: AtlasApi | null = null;
  private tabs!: AtlasTabs;
  private atlasLeaf!: AtlasLeafSync<WorkspaceLeaf>;
  private rememberedLeftLeaf: WorkspaceLeaf | null = null;
  private syncingSidebar = false;
  private activeSyncMainLeaf: WorkspaceLeaf | null = null;
  private pendingSidebarRequest: SidebarRequest | null = null;

  async onload(): Promise<void> {
    const { metadataCache, vault, workspace } = this.app;
    // Older versions kept this state in data.json, which syncs and conflicts between devices.
    const legacy = ((await this.loadData()) ?? {}) as Record<string, unknown>;
    const bodies = new ExpandedBodies(
      parseExpandedBodies(
        loadLocalState(this.app, EXPANDED_BODIES_STORAGE_KEY, legacy.expandedBodies),
      ),
      (paths) => this.app.saveLocalStorage(EXPANDED_BODIES_STORAGE_KEY, paths),
    );
    const pageWidth = new PageWidth(
      loadLocalState(this.app, WIDE_PAGES_STORAGE_KEY, legacy.widePages) === true,
      (wide) => this.app.saveLocalStorage(WIDE_PAGES_STORAGE_KEY, wide),
    );
    this.tabs = Platform.isPhone
      ? new SingleTabController(atlasScopes)
      : createLocalTabs(this.app, TABS_STORAGE_KEY, atlasScopes, legacy.tabs);
    if (Object.keys(legacy).length > 0) await this.saveData({});
    this.atlasLeaf = this.createLeafSync();
    this.register(this.tabs.subscribe(() => void this.atlasLeaf.showActive()));
    const noteLines = new NoteLines(createNoteSource(this.app));
    const actions = createPageActions(
      this.app,
      this.objects,
      (type, newTab) => void this.openScreen(type, newTab),
      (path, newLeaf) => this.openObject(path, newLeaf),
    );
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
        this.tabs.keepScopes((scope) => objectPathOf(scope) !== file.path);
      }),
    );
    this.registerEvent(
      vault.on("rename", (file, oldPath) => {
        if (!(file instanceof TFile) || file.extension !== "md") return;
        this.tabs.mapScopes(renameObjectScope(oldPath, file.path));
        this.objects.rename(oldPath, toIndexedFile(this.app, file, oldPath));
        if (this.objects.get(file.path)) {
          this.graph.rename(oldPath, toGraphFile(this.app, file, oldPath));
        } else this.graph.remove(oldPath);
        bodies.rename(oldPath, file.path);
        noteLines.forget(oldPath);
      }),
    );

    registerObjectCommands(this, this.objects, actions.openObject);
    const resume = { snapshot: null };
    this.registerView(
      ATLAS_VIEW_TYPE,
      (leaf) =>
        new AtlasHomeView(leaf, {
          objects: this.objects,
          graph: this.graph,
          noteLines,
          actions,
          tabs: this.tabs,
          resume,
          openSidebar: () => void this.openAtlasSidebar(),
        }),
    );
    this.registerView(
      ATLAS_SIDEBAR_VIEW_TYPE,
      (leaf) =>
        new AtlasSidebarView(leaf, {
          objects: this.objects,
          currentScreen: () => this.screenOf(workspace.getMostRecentLeaf()),
          openScreen: (screen, { newTab }) => {
            void this.openScreen(screen, newTab);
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
    const refreshSidebarButton = this.createSidebarButtonRefresh();
    const refreshAll = () => {
      if (workspace.layoutReady) this.atlasLeaf.followLeaf();
      refreshSidebarButton();
      refreshPages();
      this.refreshSidebars();
    };
    this.register(
      onNoteLoad(MarkdownView.prototype, (view) => {
        if (workspace.layoutReady) this.atlasLeaf.followLeaf();
        refreshSidebarButton();
        pages.mountNow(view);
      }),
    );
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
        refreshSidebarButton();
        if (workspace.layoutReady) {
          void this.syncSidebarForLeaf(workspace.getMostRecentLeaf());
        }
      }),
    );
    this.register(this.tabs.subscribe(() => this.refreshSidebars()));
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
      this.tabs.keepScopes((scope) => {
        const path = objectPathOf(scope);
        return path === null || this.app.vault.getFileByPath(path) !== null;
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

  private screenOf(leaf: WorkspaceLeaf | null): AtlasScreen | null {
    const tabScreen = currentScreen(this.tabs.getState());
    return (
      resolveAtlasScreen(snapshotLeaf(leaf, tabScreen), this.objects) ??
      (this.atlasLeaf.carriesTabs(leaf) ? tabScreen : null)
    );
  }

  /** A phone has no tab bar on the note, so the note header leads to the other screens. */
  private createSidebarButtonRefresh(): () => void {
    if (!Platform.isPhone) return () => {};
    const button = new NoteSidebarButton(() => void this.openAtlasSidebar());
    this.register(() => button.release());
    return () => {
      const leaf = this.app.workspace.getMostRecentLeaf();
      const showsObject = leaf?.view instanceof MarkdownView && this.screenOf(leaf) !== null;
      button.update(showsObject ? (leaf.view as MarkdownView) : null);
    };
  }

  private createLeafSync(): AtlasLeafSync<WorkspaceLeaf> {
    const { vault, workspace } = this.app;
    const strip = Platform.isPhone ? null : new NoteTabStrip(this.app, this.tabs, this.objects);
    const header = Platform.isPhone ? null : new AtlasLeafHeader();
    this.register(() => strip?.destroy());
    this.register(() => header?.release());
    const sync: AtlasLeafSync<WorkspaceLeaf> = new AtlasLeafSync(this.tabs, {
      leaves: () => {
        const leaves: WorkspaceLeaf[] = [];
        workspace.iterateAllLeaves((leaf) => {
          const root = leaf.getRoot();
          if (root !== workspace.leftSplit && root !== workspace.rightSplit) leaves.push(leaf);
        });
        return leaves;
      },
      recent: () => workspace.getMostRecentLeaf(),
      shown: (leaf) => this.shownInLeaf(leaf),
      show: async (leaf, scope) => {
        const path = objectPathOf(scope);
        const active = leaf === workspace.getMostRecentLeaf();
        if (path === null) {
          await leaf.setViewState({ type: ATLAS_VIEW_TYPE, active });
          return true;
        }
        const file = vault.getFileByPath(path);
        if (file) await leaf.openFile(file, { active });
        return file !== null;
      },
      onSettled: () => {
        const leaf = sync.current();
        header?.update(leaf as LeafHeader | null);
        strip?.update(leaf, leaf?.view === workspace.getActiveViewOfType(MarkdownView));
      },
    });
    return sync;
  }

  private shownInLeaf(leaf: WorkspaceLeaf): ShownInLeaf {
    const type = leaf.view.getViewType();
    if (type === ATLAS_VIEW_TYPE) return { kind: "atlas" };
    if (type !== "markdown") return { kind: "other" };
    // The state also has the path of a note whose view Obsidian has not loaded yet.
    const path = leaf.getViewState().state?.file;
    if (typeof path !== "string") return { kind: "loading" };
    return { kind: "note", path, isObject: this.objects.get(path) !== null };
  }

  openObject(path: string, newLeaf: boolean): void {
    const { vault, workspace } = this.app;
    if (this.atlasLeaf.carriesTabs(workspace.getMostRecentLeaf())) {
      this.openScope({ object: path }, newLeaf);
      return;
    }
    const file = vault.getFileByPath(path);
    if (file) void workspace.getLeaf(newLeaf ? "tab" : false).openFile(file);
  }

  private openScope(scope: AtlasScope, newTab: boolean): void {
    if (newTab) this.tabs.open(scope);
    else this.tabs.navigate(scope);
  }

  /** A new tab leaves the object note that asked for it open. */
  private openScreen(screen: AtlasScreen, newTab: boolean): Promise<void> {
    const recent = this.app.workspace.getMostRecentLeaf();
    this.openScope(screen, newTab);
    const canReuse =
      !newTab &&
      recent !== null &&
      !recent.getViewState().pinned &&
      isAtlasObjectLeaf(recent, this.objects);
    return this.openAtlasView(canReuse ? recent : null);
  }

  /** Reveals the leaf with the tabs; without one, `reusableLeaf` or a new leaf gets them. */
  private async openAtlasView(reusableLeaf: WorkspaceLeaf | null = null): Promise<void> {
    const { workspace } = this.app;
    const recent = workspace.getMostRecentLeaf();
    if (recent && this.shownInLeaf(recent).kind === "atlas") this.atlasLeaf.adopt(recent);
    const leaf = this.atlasLeaf.current() ?? reusableLeaf ?? workspace.getLeaf("tab");
    this.atlasLeaf.adopt(leaf);
    await this.atlasLeaf.showActive();
    await activateAtlasLeaf(workspace, leaf);
    if (Platform.isPhone) workspace.leftSplit.collapse();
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

  private async syncSidebarForLeaf(leaf: WorkspaceLeaf | null): Promise<void> {
    // The sidebar of a phone covers the view, so only the user opens it.
    if (Platform.isPhone) return;
    await this.runSidebarRequest({ kind: "sync", leaf });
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
            isAtlasLeaf: (target) => this.screenOf(target) !== null,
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
