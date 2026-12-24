import { LeafScopeHistory } from "@minutiae/shared/singleTab";
import { TabBar } from "@minutiae/shared/tabBar";
import {
  Component,
  ItemView,
  Keymap,
  MarkdownRenderer,
  type Menu,
  Notice,
  Platform,
  Scope,
  type ViewStateResult,
  WorkspaceLeaf,
  setIcon,
} from "obsidian";

import { TrackerMenu, appendChoiceContent } from "./choiceDom";
import {
  type Choice,
  INITIATIVE_STATUS_CHOICES,
  ISSUE_PRIORITY_CHOICES,
  ISSUE_STATUS_CHOICES,
  PROJECT_STATUS_CHOICES,
} from "./choices";
import type MinutiaeTrackerPlugin from "./main";
import { AreaModal, InitiativeModal, IssueArchiveModal, IssueModal, ProjectModal } from "./modal";
import {
  type Area,
  type Initiative,
  type Issue,
  type Project,
  type BoardView,
  type StatusEntity,
} from "./model";
import type { TrackerScope } from "./query";
import { SIDEBAR_SECTION_IDS, type SidebarSectionId, TrackerSidebar } from "./sidebar";
import { resolveScopeTitle, scopeIcon, trackerScopes } from "./tabs";
import { TrackerWorkspace } from "./workspace";

export const TRACKER_VIEW_TYPE = "minutiae-tracker-view";
export const TRACKER_SIDEBAR_VIEW_TYPE = "minutiae-tracker-sidebar-view";

function runSafely(task: () => Promise<unknown>, fallbackError: string): void {
  void task().catch((error) => {
    new Notice(error instanceof Error ? error.message : fallbackError);
  });
}

function appendChoiceMenuItems<T extends string>(
  menu: Menu,
  choices: readonly Choice<T>[],
  current: T,
  onPick: (value: T) => void,
): void {
  for (const choice of choices) {
    const title = createFragment((fragment) =>
      appendChoiceContent(fragment.createSpan({ cls: "minutiae-tracker-menu-choice" }), choice),
    );
    menu.addItem((item) =>
      item
        .setTitle(title)
        .setChecked(choice.value === current)
        .onClick(() => {
          if (choice.value !== current) onPick(choice.value);
        }),
    );
  }
}

function appendIssueStatusMenuItems(menu: Menu, plugin: MinutiaeTrackerPlugin, issue: Issue): void {
  appendChoiceMenuItems(menu, ISSUE_STATUS_CHOICES, issue.status, (status) =>
    runSafely(() => plugin.store.moveIssue(issue.id, status), "Failed to update issue status."),
  );
}

function appendIssuePriorityMenuItems(
  menu: Menu,
  plugin: MinutiaeTrackerPlugin,
  issue: Issue,
): void {
  appendChoiceMenuItems(menu, ISSUE_PRIORITY_CHOICES, issue.priority, (priority) =>
    runSafely(
      () => plugin.store.updateIssue(issue.id, { priority }),
      "Failed to update issue priority.",
    ),
  );
}

function appendProjectStatusMenuItems(
  menu: Menu,
  plugin: MinutiaeTrackerPlugin,
  project: Project,
): void {
  appendChoiceMenuItems(menu, PROJECT_STATUS_CHOICES, project.status, (status) =>
    runSafely(
      () => plugin.store.moveProject(project.id, status),
      "Failed to update project status.",
    ),
  );
}

function appendInitiativeStatusMenuItems(
  menu: Menu,
  plugin: MinutiaeTrackerPlugin,
  initiative: Initiative,
): void {
  appendChoiceMenuItems(menu, INITIATIVE_STATUS_CHOICES, initiative.status, (status) =>
    runSafely(
      () => plugin.store.updateInitiative(initiative.id, { status }),
      "Failed to update initiative status.",
    ),
  );
}

function anchorPosition(anchorEl: HTMLElement): { x: number; y: number } {
  const rect = anchorEl.getBoundingClientRect();
  return { x: Math.round(rect.left + 12), y: Math.round(rect.bottom + 4) };
}

function showQuickStatusMenu(
  plugin: MinutiaeTrackerPlugin,
  entity: StatusEntity,
  anchorEl: HTMLElement,
): void {
  const menu = new TrackerMenu();
  const label = entity.type === "issue" ? "Status" : `Status · ${entity.id}`;
  menu.addItem((item) => item.setTitle(label).setIsLabel(true));
  if (entity.type === "issue") {
    appendIssueStatusMenuItems(menu, plugin, entity);
  } else if (entity.type === "project") {
    appendProjectStatusMenuItems(menu, plugin, entity);
  } else {
    appendInitiativeStatusMenuItems(menu, plugin, entity);
  }
  menu.showAtPosition(anchorPosition(anchorEl), anchorEl.ownerDocument);
}

function showQuickPriorityMenu(
  plugin: MinutiaeTrackerPlugin,
  issue: Issue,
  anchorEl: HTMLElement,
): void {
  const menu = new TrackerMenu();
  menu.addItem((item) => item.setTitle("Priority").setIsLabel(true));
  appendIssuePriorityMenuItems(menu, plugin, issue);
  menu.showAtPosition(anchorPosition(anchorEl), anchorEl.ownerDocument);
}

function addOpenInNewTabItem(menu: Menu, plugin: MinutiaeTrackerPlugin, scope: TrackerScope): void {
  if (Platform.isPhone) return;
  menu.addItem((item) =>
    item
      .setTitle("Open in new tab")
      .setIcon("app-window")
      .onClick(() => {
        void plugin.openScopeInNewTab(scope);
      }),
  );
}

function showViewContextMenu(
  plugin: MinutiaeTrackerPlugin,
  view: BoardView,
  event: MouseEvent,
): void {
  const menu = new TrackerMenu();

  menu.addItem((item) =>
    item
      .setTitle("Open view")
      .setIcon("layout-grid")
      .onClick(() => {
        void plugin.selectScopeFromSidebar({ kind: "view", viewId: view.id });
      }),
  );

  addOpenInNewTabItem(menu, plugin, { kind: "view", viewId: view.id });

  menu.addItem((item) =>
    item
      .setTitle("Edit view")
      .setIcon("pencil")
      .onClick(() => {
        plugin.openCustomViewModal({ existing: view });
      }),
  );

  menu.addItem((item) =>
    item
      .setTitle("Duplicate view")
      .setIcon("copy")
      .onClick(() => {
        runSafely(() => plugin.duplicateCustomView(view.id), "Failed to duplicate view.");
      }),
  );

  menu.addSeparator();
  menu.addItem((item) =>
    item
      .setTitle("Delete view")
      .setIcon("trash")
      .setWarning(true)
      .onClick(() => {
        runSafely(async () => {
          const deleted = await plugin.deleteCustomView(view.id);
          if (deleted) new Notice(`Deleted view "${view.name}".`);
        }, "Failed to delete view.");
      }),
  );

  menu.showAtMouseEvent(event);
}

function showIssueContextMenu(
  plugin: MinutiaeTrackerPlugin,
  issue: Issue,
  event: MouseEvent,
): void {
  const menu = new TrackerMenu();

  menu.addItem((item) =>
    item
      .setTitle("Edit issue")
      .setIcon("pencil")
      .onClick(() => {
        new IssueModal(plugin.app, plugin.store, {
          existing: issue,
          labelColors: plugin.settings.labelColors,
        }).open();
      }),
  );

  menu.addItem((item) =>
    item
      .setTitle("Open note")
      .setIcon("external-link")
      .onClick(() => {
        runSafely(
          () => plugin.store.openEntityNote(issue.filePath, true),
          "Failed to open issue note.",
        );
      }),
  );

  menu.addSeparator();
  menu.addItem((item) => item.setTitle("Status").setIsLabel(true));
  appendIssueStatusMenuItems(menu, plugin, issue);

  menu.addSeparator();
  menu.addItem((item) => item.setTitle("Priority").setIsLabel(true));
  appendIssuePriorityMenuItems(menu, plugin, issue);

  menu.addSeparator();
  menu.addItem((item) =>
    item
      .setTitle("Delete issue")
      .setIcon("trash")
      .setWarning(true)
      .onClick(() => {
        runSafely(async () => {
          const deleted = await plugin.store.deleteEntity("issue", issue.id);
          if (deleted) new Notice(`Deleted "${issue.title}".`);
        }, "Failed to delete issue.");
      }),
  );

  menu.showAtMouseEvent(event);
}

function showProjectContextMenu(
  plugin: MinutiaeTrackerPlugin,
  project: Project,
  event: MouseEvent,
): void {
  const menu = new TrackerMenu();

  menu.addItem((item) =>
    item
      .setTitle("Open project")
      .setIcon("folder-open")
      .onClick(() => {
        void plugin.selectScopeFromSidebar({ kind: "project", projectId: project.id });
      }),
  );

  addOpenInNewTabItem(menu, plugin, { kind: "project", projectId: project.id });

  menu.addItem((item) =>
    item
      .setTitle("New issue in project")
      .setIcon("plus")
      .onClick(() => {
        new IssueModal(plugin.app, plugin.store, {
          defaultProjectId: project.id,
          labelColors: plugin.settings.labelColors,
        }).open();
      }),
  );

  menu.addItem((item) =>
    item
      .setTitle("Edit project")
      .setIcon("pencil")
      .onClick(() => {
        new ProjectModal(plugin.app, plugin.store, { existing: project }).open();
      }),
  );

  menu.addItem((item) =>
    item
      .setTitle("Open note")
      .setIcon("external-link")
      .onClick(() => {
        runSafely(
          () => plugin.store.openEntityNote(project.filePath, true),
          "Failed to open project note.",
        );
      }),
  );

  menu.addSeparator();
  menu.addItem((item) => item.setTitle("Status").setIsLabel(true));
  appendProjectStatusMenuItems(menu, plugin, project);

  menu.addSeparator();
  menu.addItem((item) =>
    item
      .setTitle("Delete project")
      .setIcon("trash")
      .setWarning(true)
      .onClick(() => {
        runSafely(async () => {
          const deleted = await plugin.store.deleteEntity("project", project.id);
          if (deleted) new Notice(`Deleted ${project.id}.`);
        }, "Failed to delete project.");
      }),
  );

  menu.showAtMouseEvent(event);
}

function showAreaContextMenu(plugin: MinutiaeTrackerPlugin, area: Area, event: MouseEvent): void {
  const menu = new TrackerMenu();

  menu.addItem((item) =>
    item
      .setTitle("New initiative in area")
      .setIcon("plus")
      .onClick(() => {
        new InitiativeModal(plugin.app, plugin.store, null, area.id).open();
      }),
  );

  menu.addItem((item) =>
    item
      .setTitle("Edit area")
      .setIcon("pencil")
      .onClick(() => {
        new AreaModal(plugin.app, plugin.store, area).open();
      }),
  );

  menu.addItem((item) =>
    item
      .setTitle("Open note")
      .setIcon("external-link")
      .onClick(() => {
        runSafely(
          () => plugin.store.openEntityNote(area.filePath, true),
          "Failed to open area note.",
        );
      }),
  );

  menu.addSeparator();
  menu.addItem((item) =>
    item
      .setTitle("Delete area")
      .setIcon("trash")
      .setWarning(true)
      .onClick(() => {
        runSafely(async () => {
          const deleted = await plugin.store.deleteEntity("area", area.id);
          if (deleted) new Notice(`Deleted ${area.id}.`);
        }, "Failed to delete area.");
      }),
  );

  menu.showAtMouseEvent(event);
}

function showInitiativeContextMenu(
  plugin: MinutiaeTrackerPlugin,
  initiative: Initiative,
  event: MouseEvent,
): void {
  const menu = new TrackerMenu();

  menu.addItem((item) =>
    item
      .setTitle("Open initiative")
      .setIcon("layers")
      .onClick(() => {
        void plugin.selectScopeFromSidebar({ kind: "initiative", initiativeId: initiative.id });
      }),
  );

  addOpenInNewTabItem(menu, plugin, { kind: "initiative", initiativeId: initiative.id });

  menu.addItem((item) =>
    item
      .setTitle("New project in initiative")
      .setIcon("plus")
      .onClick(() => {
        new ProjectModal(plugin.app, plugin.store, {
          defaultInitiativeId: initiative.id,
        }).open();
      }),
  );

  menu.addItem((item) =>
    item
      .setTitle("Edit initiative")
      .setIcon("pencil")
      .onClick(() => {
        new InitiativeModal(plugin.app, plugin.store, initiative).open();
      }),
  );

  menu.addItem((item) =>
    item
      .setTitle("Open note")
      .setIcon("external-link")
      .onClick(() => {
        runSafely(
          () => plugin.store.openEntityNote(initiative.filePath, true),
          "Failed to open initiative note.",
        );
      }),
  );

  menu.addSeparator();
  menu.addItem((item) => item.setTitle("Status").setIsLabel(true));
  appendInitiativeStatusMenuItems(menu, plugin, initiative);

  menu.addSeparator();
  menu.addItem((item) =>
    item
      .setTitle("Delete initiative")
      .setIcon("trash")
      .setWarning(true)
      .onClick(() => {
        runSafely(async () => {
          const deleted = await plugin.store.deleteEntity("initiative", initiative.id);
          if (deleted) new Notice(`Deleted ${initiative.id}.`);
        }, "Failed to delete initiative.");
      }),
  );

  menu.showAtMouseEvent(event);
}

export class TrackerView extends ItemView {
  private readonly plugin: MinutiaeTrackerPlugin;
  private workspace: TrackerWorkspace | null = null;
  private tabBar: TabBar<TrackerScope> | null = null;
  private readonly phoneHistory: LeafScopeHistory<TrackerScope> | null;

  constructor(leaf: WorkspaceLeaf, plugin: MinutiaeTrackerPlugin) {
    super(leaf);
    this.plugin = plugin;
    this.navigation = Platform.isPhone;
    this.phoneHistory = Platform.isPhone ? this.createPhoneHistory() : null;
  }

  private createPhoneHistory(): LeafScopeHistory<TrackerScope> {
    return new LeafScopeHistory<TrackerScope>({
      scopes: {
        ...trackerScopes,
        parse: (raw) => {
          const scope = trackerScopes.parse(raw);
          return scope && this.plugin.canShowScope(scope) ? scope : null;
        },
      },
      tabs: this.plugin.tabs,
      initial: this.plugin.getScope(),
      isShown: (_scope): _scope is TrackerScope => true,
      setLeafState: (state) => void this.leaf.setViewState({ type: TRACKER_VIEW_TYPE, state }),
    });
  }

  getState(): Record<string, unknown> {
    return { ...super.getState(), ...this.phoneHistory?.getState() };
  }

  async setState(state: unknown, result: ViewStateResult): Promise<void> {
    if (this.phoneHistory?.restore(state)) result.history = true;
    await super.setState(state, result);
  }

  getViewType(): string {
    return TRACKER_VIEW_TYPE;
  }

  getDisplayText(): string {
    return this.phoneHistory ? this.scopeTitle(this.phoneHistory.current()) : "Tracker";
  }

  private scopeTitle(scope: TrackerScope): string {
    return resolveScopeTitle(scope, this.plugin.store.getSnapshot(), this.plugin.getViews());
  }

  getIcon(): string {
    return "list-todo";
  }

  private mountPhoneHeader(history: LeafScopeHistory<TrackerScope>): void {
    this.register(history.followTabs());
    this.addAction("panel-right", "Open Tracker sidebar", () => {
      void this.plugin.ensureSidebarRevealed();
    });
    this.refreshPhoneTitle();
    this.register(this.plugin.tabs.subscribe(() => this.refreshPhoneTitle()));
    this.register(this.plugin.store.subscribe(() => this.refreshPhoneTitle()));
  }

  private refreshPhoneTitle(): void {
    if (!this.phoneHistory) return;
    // Obsidian writes the title of an ItemView only once, when it loads.
    this.containerEl
      .querySelector(".view-header-title")
      ?.setText(this.scopeTitle(this.plugin.getScope()));
  }

  private mountTabBar(): void {
    const { tabs } = this.plugin;
    this.tabBar = new TabBar({
      container: this.contentEl.createDiv({ cls: "minutiae-tracker-tabbar-host" }),
      tabs,
      describeScope: (scope) => ({ title: this.scopeTitle(scope), icon: scopeIcon(scope) }),
      subscribeTitles: (listener) => this.plugin.store.subscribe(listener),
      renderIcon: setIcon,
      showContextMenu: (event, items) => {
        const menu = new TrackerMenu();
        for (const { title, icon, onClick } of items) {
          menu.addItem((item) => item.setTitle(title).setIcon(icon).onClick(onClick));
        }
        menu.showAtMouseEvent(event);
      },
    });
    this.tabBar.mount();
  }

  async onOpen(): Promise<void> {
    this.contentEl.empty();
    this.contentEl.addClass("minutiae-tracker-view-content");

    const { tabs } = this.plugin;
    if (this.phoneHistory) this.mountPhoneHeader(this.phoneHistory);
    else this.mountTabBar();

    this.workspace = new TrackerWorkspace({
      container: this.contentEl.createDiv({ cls: "minutiae-tracker-workspace-host" }),
      store: this.plugin.store,
      getLabelColors: () => this.plugin.settings.labelColors,
      getScope: () => this.plugin.getScope(),
      onScopeChange: (scope) => this.plugin.setScope(scope),
      subscribeScope: (listener) => this.plugin.subscribeScope(listener),
      onOpenScopeInNewTab: (scope) => tabs.open(scope),
      onCycleTab: (offset) => tabs.cycle(offset),
      onCloseActiveTab: () => tabs.closeActive(Boolean(this.leaf.getViewState().pinned)),
      onTabHistory: (direction) => tabs.step(direction),
      isMacOS: Platform.isMacOS,
      viewSource: this.plugin.viewSource,
      renderIcon: setIcon,
      renderMarkdown: (target, markdown, sourcePath) =>
        this.renderMarkdown(target, markdown, sourcePath),
      onError: (error) => {
        new Notice(error instanceof Error ? error.message : "Tracker action failed.");
      },
      bindDocumentKeydown: false,
      actions: {
        onCreateArea: () => {
          new AreaModal(this.app, this.plugin.store).open();
        },
        onEditArea: (area) => {
          new AreaModal(this.app, this.plugin.store, area).open();
        },
        onContextMenuArea: (area, event) => showAreaContextMenu(this.plugin, area, event),
        onCreateInitiative: (defaults) => {
          new InitiativeModal(this.app, this.plugin.store, null, defaults?.areaId ?? null).open();
        },
        onEditInitiative: (initiative) => {
          new InitiativeModal(this.app, this.plugin.store, initiative).open();
        },
        onCreateProject: ({ initiativeId, status }) => {
          new ProjectModal(this.app, this.plugin.store, {
            defaultInitiativeId: initiativeId ?? null,
            defaultStatus: status,
          }).open();
        },
        onEditProject: (project) => {
          new ProjectModal(this.app, this.plugin.store, { existing: project }).open();
        },
        onCreateIssue: ({ status, projectId }) => {
          new IssueModal(this.app, this.plugin.store, {
            defaultStatus: status,
            defaultProjectId: projectId ?? null,
            labelColors: this.plugin.settings.labelColors,
          }).open();
        },
        onEditIssue: (issue) => {
          new IssueModal(this.app, this.plugin.store, {
            existing: issue,
            labelColors: this.plugin.settings.labelColors,
          }).open();
        },
        onShowIssueArchive: (request) => {
          new IssueArchiveModal(this.app, this.plugin.store, request, (issue) => {
            new IssueModal(this.app, this.plugin.store, {
              existing: issue,
              labelColors: this.plugin.settings.labelColors,
            }).open();
          }).open();
        },
        onDeleteIssue: (issue) => {
          runSafely(async () => {
            const deleted = await this.plugin.store.deleteEntity("issue", issue.id);
            if (deleted) new Notice(`Deleted "${issue.title}".`);
          }, "Failed to delete issue.");
        },
        onCreateView: () => {
          this.plugin.openCustomViewModal();
        },
        onSaveAsView: (draft) => {
          this.plugin.openCustomViewModal({ draft });
        },
        onEditView: (view) => {
          this.plugin.openCustomViewModal({ existing: view });
        },
        onShowShortcuts: () => {
          this.plugin.openShortcutHelpModal();
        },
        onQuickStatusMenu: (entity, anchorEl) => showQuickStatusMenu(this.plugin, entity, anchorEl),
        onQuickPriorityMenu: (issue, anchorEl) =>
          showQuickPriorityMenu(this.plugin, issue, anchorEl),
        onContextMenuIssue: (issue, event) => showIssueContextMenu(this.plugin, issue, event),
        onContextMenuProject: (project, event) =>
          showProjectContextMenu(this.plugin, project, event),
        onContextMenuInitiative: (initiative, event) =>
          showInitiativeContextMenu(this.plugin, initiative, event),
      },
    });
    this.workspace.mount();

    // View.scope isolates single-key shortcuts to the active Tracker leaf and yields to modals/menus.
    this.scope = new Scope(this.app.scope);
    this.scope.register(null, null, (evt) => {
      if (this.workspace?.handleKeydown(evt)) {
        return false;
      }
    });

    if (this.app.workspace.layoutReady && !this.plugin.isSyncingSidebar()) {
      void this.plugin.ensureSidebarRevealed(this.leaf, { auto: true });
    }
  }

  private renderMarkdown(target: HTMLElement, markdown: string, sourcePath: string): () => void {
    const component = this.addChild(new Component());
    // Obsidian only wires internal links inside its own Markdown views.
    target.addEventListener("click", (event) => {
      const link = (event.target as HTMLElement).closest("a.internal-link");
      const href = link?.getAttribute("data-href");
      if (!href) return;
      event.preventDefault();
      runSafely(
        () => this.app.workspace.openLinkText(href, sourcePath, Keymap.isModEvent(event)),
        "Failed to open link.",
      );
    });
    runSafely(
      () => MarkdownRenderer.render(this.app, markdown, target, sourcePath, component),
      "Failed to render summary.",
    );
    return () => this.removeChild(component);
  }

  async onClose(): Promise<void> {
    this.scope = null;
    this.workspace?.destroy();
    this.workspace = null;
    this.tabBar?.destroy();
    this.tabBar = null;
  }

  refresh(): void {
    this.tabBar?.render();
    this.refreshPhoneTitle();
    this.workspace?.render();
  }

  focusWorkspace(): void {
    this.workspace?.focus();
  }
}

const SIDEBAR_COLLAPSED_STORAGE_KEY = "minutiae-tracker-sidebar-collapsed";

function parseCollapsedSections(raw: unknown): SidebarSectionId[] {
  if (!Array.isArray(raw)) return [];
  return SIDEBAR_SECTION_IDS.filter((id) => raw.includes(id));
}

export class TrackerSidebarView extends ItemView {
  private readonly plugin: MinutiaeTrackerPlugin;
  private sidebar: TrackerSidebar | null = null;

  constructor(leaf: WorkspaceLeaf, plugin: MinutiaeTrackerPlugin) {
    super(leaf);
    this.plugin = plugin;
  }

  getViewType(): string {
    return TRACKER_SIDEBAR_VIEW_TYPE;
  }

  getDisplayText(): string {
    return "Tracker Navigation";
  }

  getIcon(): string {
    return "list-todo";
  }

  async onOpen(): Promise<void> {
    this.contentEl.empty();
    this.contentEl.addClass("minutiae-tracker-sidebar-view");

    this.sidebar = new TrackerSidebar({
      container: this.contentEl,
      store: this.plugin.store,
      getScope: () => this.plugin.getScope(),
      getViews: () => this.plugin.getViews(),
      subscribeScope: (listener) => this.plugin.subscribeScope(listener),
      renderIcon: setIcon,
      collapsedSections: parseCollapsedSections(
        this.app.loadLocalStorage(SIDEBAR_COLLAPSED_STORAGE_KEY),
      ),
      onCollapsedSectionsChange: (collapsed) =>
        this.app.saveLocalStorage(SIDEBAR_COLLAPSED_STORAGE_KEY, collapsed),
      actions: {
        onSelectScope: (scope) => {
          void this.plugin.selectScopeFromSidebar(scope);
        },
        onOpenScopeInNewTab: (scope) => {
          void this.plugin.openScopeInNewTab(scope);
        },
        onCreateView: () => {
          this.plugin.openCustomViewModal();
        },
        onCreateInitiative: () => {
          new InitiativeModal(this.app, this.plugin.store, null).open();
        },
        onMoveInitiative: (initiativeId, targetIndex) => {
          void this.plugin.store.moveInitiative(initiativeId, targetIndex).catch((error) => {
            new Notice(error instanceof Error ? error.message : "Failed to move initiative.");
          });
        },
        onCreateProject: ({ initiativeId, status }) => {
          new ProjectModal(this.app, this.plugin.store, {
            defaultInitiativeId: initiativeId ?? null,
            defaultStatus: status,
          }).open();
        },
        onCreateIssue: ({ projectId }) => {
          new IssueModal(this.app, this.plugin.store, {
            defaultProjectId: projectId ?? null,
            labelColors: this.plugin.settings.labelColors,
          }).open();
        },
        onContextMenuView: (view, event) => showViewContextMenu(this.plugin, view, event),
        onContextMenuInitiative: (initiative, event) =>
          showInitiativeContextMenu(this.plugin, initiative, event),
        onContextMenuProject: (project, event) =>
          showProjectContextMenu(this.plugin, project, event),
      },
    });
    this.sidebar.mount();
  }

  async onClose(): Promise<void> {
    this.sidebar?.destroy();
    this.sidebar = null;
  }

  refresh(): void {
    this.sidebar?.render();
  }
}
