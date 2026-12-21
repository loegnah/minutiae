import { Plugin, TFile } from "obsidian";

import { createAtlasApi, isAtlasObjectLeaf } from "./api";
import { registerObjectCommands } from "./commands";
import { ATLAS_VIEW_TYPE, AtlasHomeView, OPEN_ATLAS_COMMAND, openAtlas } from "./home/view";
import { ObjectLinkSuggest } from "./linkSuggest";
import { ObjectGraph } from "./objectGraph";
import { ObjectIndex } from "./objectIndex";
import { registerAtlasInSharedTypes } from "./objectManifest";
import {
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

export default class MinutiaeAtlasPlugin extends Plugin {
  readonly objects = new ObjectIndex();
  readonly graph = new ObjectGraph(this.objects, createLinkResolver(this.app));
  private readonly published = createAtlasApi(this.app, this.objects);
  readonly api = this.published.api;

  async onload(): Promise<void> {
    const { metadataCache, vault, workspace } = this.app;
    const bodies = new ExpandedBodies(parseExpandedBodies(await this.loadData()), (paths) => {
      void this.saveData(expandedBodiesData(paths));
    });
    const noteLines = new NoteLines(createNoteSource(this.app));
    const actions = createPageActions(this.app, this.objects, (type) => {
      void openAtlas(this.app, type, {
        reuseObjectLeaf: (leaf) => isAtlasObjectLeaf(leaf, this.objects),
      });
    });
    const pages = new PageMounter(this.app, this.objects, this.graph, actions, bodies, noteLines);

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
          onScreenChange: () => this.published.notify(),
        }),
    );
    this.addRibbonIcon("map", "Open Atlas", () => void openAtlas(this.app));
    this.addCommand({
      id: OPEN_ATLAS_COMMAND,
      name: "Open Atlas",
      callback: () => void openAtlas(this.app),
    });
    this.registerEditorSuggest(new ObjectLinkSuggest(this.app, this.objects));

    const refreshPages = () => pages.scheduleRefresh();
    this.registerEvent(workspace.on("file-open", refreshPages));
    this.registerEvent(workspace.on("layout-change", refreshPages));
    this.registerEvent(workspace.on("active-leaf-change", refreshPages));
    this.register(this.objects.subscribe(refreshPages));
    this.register(this.objects.subscribe(() => this.published.notify()));
    // Runs on unload too, so the explorer drops Atlas mode once the API is gone.
    this.register(() => this.published.notify());
    this.register(this.graph.subscribe(refreshPages));
    this.register(noteLines.subscribe(refreshPages));
    this.register(() => pages.unmountAll());

    workspace.onLayoutReady(() => {
      this.objects.rebuild(listIndexedFiles(this.app));
      this.rebuildGraph();
      void this.registerInSharedTypes();
    });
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
