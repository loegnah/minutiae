import { loadSettings } from "@minutiae/shared";
import {
  EXPLORER_API_EVENT,
  EXPLORER_API_REQUEST_EVENT,
  explorerEvents,
} from "@minutiae/shared/explorerApi";
import { Platform, Plugin, type View, type WorkspaceLeaf, setIcon } from "obsidian";

import { CoreExplorerMissingView, createCoreExplorerView } from "./explorerView";
import { PanelHost } from "./panelHost";
import { PanelController } from "./panels";
import { EXPLORER_VIEW_TYPE, type PanelWorkspace } from "./panelSync";
import { DEFAULT_SETTINGS, MinutiaeSettingTab, type MinutiaeSettings } from "./settings";
import { type SplitExplorerHandle, attachSplitExplorer } from "./splitExplorer";
import { suspendTreeInput } from "./treeInput";

export default class MinutiaeExplorerPlugin extends Plugin {
  settings: MinutiaeSettings = DEFAULT_SETTINGS;
  private readonly openExplorers = new Set<SplitExplorerHandle>();
  private panels!: PanelController<WorkspaceLeaf>;

  async onload() {
    await this.loadSettings();

    this.panels = new PanelController(this.panelWorkspace(), !Platform.isPhone);
    this.addSettingTab(new MinutiaeSettingTab(this.app, this));
    this.registerView(EXPLORER_VIEW_TYPE, (leaf) => this.createExplorerView(leaf));
    this.addCommand({
      id: "open",
      name: "Open",
      callback: () => {
        this.panels.select(null);
        void this.app.workspace.ensureSideLeaf(EXPLORER_VIEW_TYPE, "left", { active: true });
      },
    });
    this.app.workspace.onLayoutReady(async () => {
      await this.addTabOnFirstRun();
      await this.panels.followLeaf(this.app.workspace.getMostRecentLeaf());
    });
    this.followFocusWithPanels();
    this.offerPanelApi();
  }

  private followFocusWithPanels() {
    const { workspace } = this.app;
    this.registerEvent(
      workspace.on("active-leaf-change", (leaf) => void this.panels.followLeaf(leaf)),
    );
    // A leaf that goes from an Atlas or Tracker page to a note stays the active leaf.
    this.registerEvent(
      workspace.on("file-open", () => void this.panels.followLeaf(workspace.getMostRecentLeaf())),
    );
  }

  private offerPanelApi() {
    const events = explorerEvents(this);
    const announce = () => events.trigger(EXPLORER_API_EVENT, this.panels);
    this.registerEvent(events.on(EXPLORER_API_REQUEST_EVENT, announce));
    this.register(() => events.trigger(EXPLORER_API_EVENT, null));
    announce();
  }

  private panelWorkspace(): PanelWorkspace<WorkspaceLeaf> {
    const { workspace } = this.app;
    return {
      get layoutReady() {
        return workspace.layoutReady;
      },
      get leftSplit() {
        return workspace.leftSplit;
      },
      get rightSplit() {
        return workspace.rightSplit;
      },
      getMostRecentLeaf: () => workspace.getMostRecentLeaf(),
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

  followActiveFile() {
    this.openExplorers.forEach((explorer) => explorer.followActiveFile());
  }

  async loadSettings() {
    this.settings = await loadSettings(this, DEFAULT_SETTINGS);
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }

  private createExplorerView(leaf: WorkspaceLeaf): View {
    const view = createCoreExplorerView(leaf, this.app);
    if (!view) {
      const missingView = new CoreExplorerMissingView(leaf);
      this.hostPanels(missingView, () => {});
      return missingView;
    }

    const explorer = attachSplitExplorer(view, () => this.settings.followActiveFile);
    this.openExplorers.add(explorer);
    view.register(() => this.openExplorers.delete(explorer));
    this.hostPanels(view, explorer.onFilesShown);
    return view;
  }

  private hostPanels(view: View, onFilesShown: () => void) {
    let resumeTreeInput = () => {};
    const host = new PanelHost<WorkspaceLeaf>(view.containerEl, {
      setIcon,
      onSelect: (panelId) => this.panels.select(panelId),
      onFilesShownChange: (areFilesShown) => {
        if (areFilesShown) {
          resumeTreeInput();
          onFilesShown();
        } else resumeTreeInput = suspendTreeInput(view);
      },
    });
    const removeSurface = this.panels.addSurface(host);
    view.register(() => {
      removeSurface();
      host.destroy();
    });
  }

  // Runs once, so a tab that the user closed stays closed after a restart.
  private async addTabOnFirstRun() {
    if (this.settings.hasAddedTab) return;
    await this.app.workspace.ensureSideLeaf(EXPLORER_VIEW_TYPE, "left", { reveal: false });
    this.settings.hasAddedTab = true;
    await this.saveSettings();
  }
}
