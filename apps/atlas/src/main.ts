import type { AtlasApi, AtlasPlugin } from "@minutiae/shared/atlasApi";
import { connectExplorerPanel } from "@minutiae/shared/explorerApi";
import { loadLocalState } from "@minutiae/shared/localState";
import { isInObjectTypeFolder } from "@minutiae/shared/objectFolders";
import { isAtlasObjectType } from "@minutiae/shared/objectTypes";
import { SingleTabController } from "@minutiae/shared/singleTab";
import { createLocalTabs, forgetClosedTabs } from "@minutiae/shared/tabs";
import {
  Component,
  MarkdownRenderer,
  MarkdownView,
  Notice,
  Platform,
  Plugin,
  TFile,
  WorkspaceLeaf,
  debounce,
  editorInfoField,
} from "obsidian";

import { activateAtlasLeaf } from "./activateLeaf";
import { createAtlasApi } from "./api";
import { AtlasLeafSync, type ShownInLeaf } from "./atlasLeaf";
import { type AtlasLeafSnapshot, resolveAtlasScreen } from "./atlasNavigation";
import { registerObjectCommands } from "./commands";
import { linkedObjectPlan } from "./createPlans";
import type { RenderMarkdown } from "./home/ownScreen";
import type { AtlasScreen } from "./home/types";
import { ATLAS_VIEW_TYPE, AtlasHomeView, OPEN_ATLAS_COMMAND } from "./home/view";
import { AtlasLeafHeader, type LeafHeader } from "./leafHeader";
import { ObjectLinkSuggest } from "./linkSuggest";
import { type LogDraft, LogModal } from "./log/logModal";
import { MEMO_BOARD_PATH, MemoBoard, boardKeys } from "./memo/memoBoard";
import { MemoDesk } from "./memo/memoDesk";
import type { MemoViewState } from "./memo/memoScreen";
import { interceptOpenFile } from "./memo/openFile";
import { ObjectGraph } from "./objectGraph";
import { ObjectIndex } from "./objectIndex";
import { ObjectKeys, parseObjectKeys } from "./objectKeys";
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
import type { PageActions } from "./page/context";
import { ExpandedBodies, parseExpandedBodies } from "./page/expandedBodies";
import {
  createKeyFenceHiderExtension,
  hasKeyObjectFrontmatter,
  hideKeyFenceBlocksInPreview,
} from "./page/keyEditorHider";
import { PageMounter } from "./page/mount";
import { NoteLines } from "./page/noteLines";
import { onNoteLoad } from "./page/noteLoad";
import { createPageActions } from "./page/pageActions";
import { PageWidth } from "./page/pageWidth";
import { isLinkableType } from "./schema";
import { AtlasSidebar } from "./sidebar";
import { NoteSidebarButton } from "./sidebarButton";
import { SIDEBAR_VIEWS, parseSidebarState } from "./sidebarModel";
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
const REPLACED_SIDEBAR_VIEW_TYPE = "minutiae-atlas-sidebar";
const TABS_STORAGE_KEY = "minutiae-atlas-tabs";
const EXPANDED_BODIES_STORAGE_KEY = "minutiae-atlas-expanded-bodies";
const WIDE_PAGES_STORAGE_KEY = "minutiae-atlas-wide-pages";
const SIDEBAR_STORAGE_KEY = "minutiae-atlas-sidebar";
const RECENTS_STORAGE_KEY = "minutiae-atlas-recents";
const MEMO_GRID_STORAGE_KEY = "minutiae-atlas-memo-grid";
/** More than the sidebar shows, so that deleted objects leave no gap. */
const MAX_RECENTS = 20;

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

export default class MinutiaeAtlasPlugin extends Plugin implements AtlasPlugin {
  readonly objects = new ObjectIndex();
  readonly graph = new ObjectGraph(this.objects, createLinkResolver(this.app));
  /** Read by other plugins through `app.plugins.getPlugin(ATLAS_PLUGIN_ID)`; null until the vault is indexed. */
  api: AtlasApi | null = null;
  /** In data.json, so that every device has the same favorites. */
  private readonly favorites = new ObjectKeys([], (favorites) => void this.saveData({ favorites }));
  private tabs!: AtlasTabs;
  private recents!: ObjectKeys;
  private memoDesk!: MemoDesk;
  private readonly logDraft: LogDraft = { title: "", body: "" };
  /** The last leaf the user was on that showed something. */
  private lastFilledLeaf: WorkspaceLeaf | null = null;
  private atlasLeaf!: AtlasLeafSync<WorkspaceLeaf>;
  /** Where each tab left its note, by tab id. */
  private readonly noteScrolls = new Map<string, { path: string; scroll: number }>();
  private sidebar!: AtlasSidebar;
  private sidebarPanel!: ReturnType<typeof connectExplorerPanel>;

  async onload(): Promise<void> {
    const { metadataCache, vault, workspace } = this.app;
    // Older versions kept this state in data.json, which syncs and conflicts between devices.
    const { favorites, ...legacy } = ((await this.loadData()) ?? {}) as Record<string, unknown>;
    this.favorites.replace(parseObjectKeys(favorites));
    const recents = (this.recents = new ObjectKeys(
      parseObjectKeys(this.app.loadLocalStorage(RECENTS_STORAGE_KEY)),
      (keys) => this.app.saveLocalStorage(RECENTS_STORAGE_KEY, keys),
    ));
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
    if (Object.keys(legacy).length > 0) await this.saveData(favorites ? { favorites } : {});
    this.atlasLeaf = this.createLeafSync();
    let syncingRename = false;
    let shownTabId = this.tabs.getState().activeTabId;
    let shownPath = objectPathOf(this.tabs.getScope());
    this.register(
      this.tabs.subscribe(() => {
        const state = this.tabs.getState();
        // Only a switch keeps the position: a tab that moved on opens its next note at the top.
        if (state.activeTabId === shownTabId) this.noteScrolls.delete(shownTabId);
        else {
          // The leaf still shows what the tabs showed before this change.
          const view = this.atlasLeaf.current()?.view;
          if (view instanceof MarkdownView && view.file && view.file.path === shownPath) {
            this.noteScrolls.set(shownTabId, {
              path: shownPath,
              scroll: view.currentMode.getScroll(),
            });
          }
        }
        forgetClosedTabs(this.noteScrolls, state);
        shownTabId = state.activeTabId;
        shownPath = objectPathOf(this.tabs.getScope());
        if (!syncingRename) void this.atlasLeaf.showActive();
      }),
    );
    const noteLines = new NoteLines(createNoteSource(this.app));
    const actions = createPageActions(
      this.app,
      this.objects,
      (type, newTab) => void this.openScreen(type, newTab),
      (path, newLeaf) => this.openObject(path, newLeaf),
      {
        has: (path) => this.favorites.has(path),
        toggle: (path) => {
          this.favorites.toggle(path);
          this.sidebar.refresh();
        },
      },
      () => recents.resolve(this.objects),
      () => this.memoDesk.compose(),
    );
    const memoBoard = new MemoBoard(createManifestStore(this.app), (error) => {
      console.error("Minutiae Atlas: the memo board failed.", error);
      new Notice(`메모 보드: ${error instanceof Error ? error.message : "저장하지 못했습니다."}`);
    });
    this.memoDesk = new MemoDesk(this.app, {
      objects: this.objects,
      board: memoBoard,
      vault: createAtlasApiVault(this.app),
      actions,
      renderMarkdown: this.renderMarkdown,
    });
    this.register(() => this.memoDesk.close());
    const memoView: MemoViewState = {
      canShowBoard: !Platform.isMobile,
      showsBoard: this.app.loadLocalStorage(MEMO_GRID_STORAGE_KEY) !== true,
      camera: null,
    };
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
        const boardKey = boardKeys(this.objects.list("memo")).get(file.path);
        this.objects.remove(file.path);
        const keysInUse = [...boardKeys(this.objects.list("memo")).values()];
        if (boardKey && !keysInUse.includes(boardKey)) void memoBoard.forget(boardKey);
        this.graph.remove(file.path);
        bodies.remove(file.path);
        noteLines.forget(file.path);
        this.tabs.keepScopes((scope) => objectPathOf(scope) !== file.path);
      }),
    );
    this.registerEvent(
      vault.on("modify", (file) => {
        if (file.path === MEMO_BOARD_PATH && memoBoard.isLoaded()) void memoBoard.load();
      }),
    );
    this.registerEvent(
      vault.on("rename", (file, oldPath) => {
        if (!(file instanceof TFile) || file.extension !== "md") return;
        syncingRename = true;
        try {
          this.tabs.mapScopes(renameObjectScope(oldPath, file.path));
        } finally {
          syncingRename = false;
        }
        this.favorites.rename(oldPath, file.path);
        recents.rename(oldPath, file.path);
        this.objects.rename(oldPath, toIndexedFile(this.app, file, oldPath));
        if (this.objects.get(file.path)) {
          this.graph.rename(oldPath, toGraphFile(this.app, file, oldPath));
        } else this.graph.remove(oldPath);
        bodies.rename(oldPath, file.path);
        noteLines.rename(oldPath, file.path);
      }),
    );

    registerObjectCommands(this, this.objects, actions.openObject, {
      memo: () => this.memoDesk.compose(),
      log: () => this.composeLog(),
    });
    const resume = new Map();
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
          memos: {
            desk: this.memoDesk,
            board: memoBoard,
            view: memoView,
            saveView: (showsBoard) =>
              this.app.saveLocalStorage(MEMO_GRID_STORAGE_KEY, showsBoard ? null : true),
          },
          renderMarkdown: this.renderMarkdown,
          openLogDocument: (path) => this.openNote(path, false),
          composeLog: () => this.composeLog(),
          openSidebar: () => void this.sidebarPanel.open(),
        }),
    );
    this.sidebar = new AtlasSidebar(
      {
        graph: this.graph,
        favorites: this.favorites,
        recents,
        current: () => {
          const leaf = workspace.getMostRecentLeaf();
          const path = leaf?.view instanceof MarkdownView ? leaf.view.file?.path : undefined;
          return { screen: this.screenOf(leaf), path: path ?? null };
        },
        openScreen: (screen, newTab) => void this.openScreen(screen, newTab),
        openObject: (path, newTab) => {
          this.openObject(path, newTab);
          if (Platform.isPhone) workspace.leftSplit.collapse();
        },
        showObjectMenu: (path, event) => actions.showObjectMenu(path, event),
        addFavorite: () => void this.addFavorite(actions),
        createRecord: (type, initiativePath) => {
          const plan = initiativePath
            ? linkedObjectPlan(type, "mnt_initiative", actions.linktextFor(initiativePath, ""))
            : { type, prefill: {} };
          void actions.createObject(plan).then((created) => {
            if (created && Platform.isPhone) workspace.leftSplit.collapse();
          });
        },
        openTracker: () => actions.openInTracker(),
        saveState: (state) => this.app.saveLocalStorage(SIDEBAR_STORAGE_KEY, state),
      },
      parseSidebarState(this.app.loadLocalStorage(SIDEBAR_STORAGE_KEY)),
    );
    this.sidebarPanel = connectExplorerPanel(
      this,
      {
        id: "atlas",
        label: "Atlas",
        icon: "map",
        expandsSidebar: false,
        claims: (leaf) => this.screenOf(leaf) !== null,
        mount: (container) => this.sidebar.mount(container),
      },
      REPLACED_SIDEBAR_VIEW_TYPE,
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
      callback: () => void this.sidebarPanel.open(),
    });
    for (const { id, commandName } of SIDEBAR_VIEWS) {
      this.addCommand({
        id: `${OPEN_ATLAS_SIDEBAR_COMMAND}-${id}`,
        name: `Open Atlas Sidebar: ${commandName}`,
        callback: () => {
          this.sidebar.setState({ view: id });
          void this.sidebarPanel.open();
        },
      });
    }
    this.registerEditorSuggest(
      new ObjectLinkSuggest(this.app, this.objects, () => recents.resolve(this.objects)),
    );
    this.registerEditorExtension(
      createKeyFenceHiderExtension((state) => {
        const file = state.field(editorInfoField, false)?.file;
        if (!file) return false;
        const indexed = this.objects.get(file.path);
        if (indexed) return indexed.type === "key";
        return (
          isInObjectTypeFolder(file.path, "key") && hasKeyObjectFrontmatter(state.doc.toString())
        );
      }),
    );
    this.registerMarkdownPostProcessor((el, ctx) => {
      const indexed = this.objects.get(ctx.sourcePath);
      const isKey = indexed ? indexed.type === "key" : isInObjectTypeFolder(ctx.sourcePath, "key");
      if (isKey) hideKeyFenceBlocksInPreview(el);
    });

    const refreshPages = () => pages.scheduleRefresh();
    // Later, because Obsidian is still busy with the leaf when it sends the event.
    const closeMemoPages = debounce(() => this.closeMemoPages(), 0);
    this.register(() => closeMemoPages.cancel());
    const refreshSidebarButton = this.createSidebarButtonRefresh();
    // A new note opens before the index knows it, so this also runs when the index changes.
    const touchRecent = () => {
      const file = workspace.getActiveFile();
      const object = file && this.objects.get(file.path);
      if (object && isLinkableType(object.type)) recents.touch(object.path, MAX_RECENTS);
    };
    const refreshAll = () => {
      const recent = workspace.getMostRecentLeaf();
      if (recent && recent.view.getViewType() !== "empty") this.lastFilledLeaf = recent;
      if (workspace.layoutReady) this.atlasLeaf.followLeaf();
      closeMemoPages();
      touchRecent();
      refreshSidebarButton();
      refreshPages();
      this.sidebar.refresh();
    };
    this.register(
      onNoteLoad(MarkdownView.prototype, (view) => {
        if (workspace.layoutReady) this.atlasLeaf.followLeaf();
        refreshSidebarButton();
        pages.mountNow(view);
      }),
    );
    this.register(
      interceptOpenFile(
        WorkspaceLeaf.prototype,
        (file) => this.objects.get(file.path)?.type === "memo",
        (file, leaf) => void this.openMemo(file.path, leaf),
      ),
    );
    this.registerEvent(workspace.on("file-open", refreshAll));
    this.registerEvent(workspace.on("layout-change", refreshAll));
    this.registerEvent(workspace.on("active-leaf-change", refreshAll));
    this.register(
      this.objects.subscribe(() => {
        touchRecent();
        closeMemoPages();
        refreshPages();
        refreshSidebarButton();
        this.sidebar.refresh();
        void this.sidebarPanel.sync();
      }),
    );
    this.register(this.tabs.subscribe(() => this.sidebar.refresh()));
    this.register(
      this.graph.subscribe(() => {
        refreshPages();
        this.sidebar.refresh();
      }),
    );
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
        return path === null || (this.app.vault.getFileByPath(path) !== null && !this.isMemo(path));
      });
      this.sidebar.refresh();
      void this.sidebarPanel.sync();
      void this.registerInSharedTypes();
    });
  }

  /** Sync brought the favorites of another device. */
  async onExternalSettingsChange(): Promise<void> {
    const data = ((await this.loadData()) ?? {}) as Record<string, unknown>;
    this.favorites.replace(parseObjectKeys(data.favorites));
    this.sidebar.refresh();
  }

  private async addFavorite(actions: PageActions): Promise<void> {
    const choices = this.objects.linkable().filter((object) => !this.favorites.has(object.path));
    const picked = await actions.chooseObject(choices, "즐겨찾기에 추가할 객체", true);
    if (!picked) return;
    this.favorites.toggle(picked.path);
    this.sidebar.refresh();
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
    const button = new NoteSidebarButton(() => void this.sidebarPanel.open());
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
        const kept = this.noteScrolls.get(this.tabs.getState().activeTabId);
        const eState = kept?.path === path ? { scroll: kept.scroll } : undefined;
        if (file) await leaf.openFile(file, { active, eState });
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
    // Live file.path updates immediately on rename; state.file covers a view not loaded yet.
    const livePath = leaf.view instanceof MarkdownView ? leaf.view.file?.path : undefined;
    const path = livePath ?? leaf.getViewState().state?.file;
    if (typeof path !== "string") return { kind: "loading" };
    // A memo has no page, so no tab may hold one.
    const isObject = this.objects.get(path) !== null && !this.isMemo(path);
    return { kind: "note", path, isObject };
  }

  private isMemo(path: string): boolean {
    return this.objects.get(path)?.type === "memo";
  }

  private readonly renderMarkdown: RenderMarkdown = (markdown, element, sourcePath) => {
    const owner = this.addChild(new Component());
    void MarkdownRenderer.render(this.app, markdown, element, sourcePath, owner);
    return () => this.removeChild(owner);
  };

  openObject(path: string, newLeaf: boolean): void {
    const type = this.objects.get(path)?.type;
    if (type === "memo") void this.openMemo(path);
    else if (type === "log") void this.openScreen("log", newLeaf);
    else this.openNote(path, newLeaf);
  }

  /** Over the Atlas screen or page the user is on; from anywhere else, over the memo screen. */
  private async openMemo(path: string, askedLeaf: WorkspaceLeaf | null = null): Promise<void> {
    const { workspace } = this.app;
    const recent = workspace.getMostRecentLeaf();
    // Obsidian makes the leaf for a link in a new tab before it opens the file there.
    const isSpare =
      askedLeaf?.view.getViewType() === "empty" && askedLeaf !== this.atlasLeaf.current();
    const origin = isSpare && recent === askedLeaf ? this.leafBeforeSpare() : recent;
    const isInAtlas = this.atlasLeaf.carriesTabs(origin);
    if (!isInAtlas) await this.openScreen("memo", false);
    if (isSpare) askedLeaf.detach();
    if (isInAtlas && origin && origin !== recent) workspace.setActiveLeaf(origin, { focus: true });
    this.recents.touch(path, MAX_RECENTS);
    await this.memoDesk.open(path);
  }

  private leafBeforeSpare(): WorkspaceLeaf | null {
    let isOpen = false;
    this.app.workspace.iterateAllLeaves((leaf) => {
      if (leaf === this.lastFilledLeaf) isOpen = true;
    });
    return isOpen ? this.lastFilledLeaf : null;
  }

  /** Closes memos that got a page without `openFile`, such as the tabs of the last session. */
  private closeMemoPages(): void {
    const { workspace } = this.app;
    if (!workspace.layoutReady) return;
    for (const leaf of workspace.getLeavesOfType("markdown")) {
      const shown = this.shownInLeaf(leaf);
      if (shown.kind !== "note" || !this.isMemo(shown.path)) continue;
      const wasInUse = leaf === workspace.getMostRecentLeaf();
      leaf.detach();
      if (wasInUse) void this.openMemo(shown.path);
    }
  }

  private composeLog(): void {
    new LogModal(this.app, this.logDraft, async ({ title, body }) => {
      if (!this.api) throw new Error("볼트를 아직 읽고 있습니다. 잠시 뒤 다시 시도하세요.");
      await this.api.createEntity("log", { title, body });
    }).open();
  }

  private openNote(path: string, newLeaf: boolean): void {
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
    this.sidebar.refresh();
    await this.sidebarPanel.sync();
    if (leaf.view instanceof AtlasHomeView) {
      leaf.view.focusView();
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
