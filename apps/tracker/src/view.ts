import { ItemView, Menu, Notice, WorkspaceLeaf } from "obsidian";

import type MinutiaeTrackerPlugin from "./main";
import { InitiativeModal, IssueModal, ProjectModal } from "./modal";
import {
  INITIATIVE_STATUSES,
  INITIATIVE_STATUS_LABELS,
  ISSUE_PRIORITIES,
  ISSUE_PRIORITY_META,
  ISSUE_STATUSES,
  ISSUE_STATUS_META,
  type Initiative,
  type Issue,
  PROJECT_STATUSES,
  PROJECT_STATUS_META,
  type Project,
} from "./model";
import { TrackerWorkspace } from "./workspace";

export const TRACKER_VIEW_TYPE = "minutiae-tracker-view";

export class TrackerView extends ItemView {
  private readonly plugin: MinutiaeTrackerPlugin;
  private workspace: TrackerWorkspace | null = null;

  constructor(leaf: WorkspaceLeaf, plugin: MinutiaeTrackerPlugin) {
    super(leaf);
    this.plugin = plugin;
  }

  getViewType(): string {
    return TRACKER_VIEW_TYPE;
  }

  getDisplayText(): string {
    return "Minutiae Tracker";
  }

  getIcon(): string {
    return "list-todo";
  }

  async onOpen(): Promise<void> {
    this.contentEl.empty();
    this.contentEl.addClass("minutiae-tracker-view-content");

    this.workspace = new TrackerWorkspace({
      container: this.contentEl,
      store: this.plugin.store,
      defaultViewMode: this.plugin.settings.defaultViewMode,
      getLabelColors: () => this.plugin.settings.labelColors,
      onError: (error) => {
        new Notice(error instanceof Error ? error.message : "Tracker action failed.");
      },
      actions: {
        onCreateInitiative: () => {
          new InitiativeModal(this.app, this.plugin.store, null).open();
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
        onContextMenuIssue: (issue, event) => this.openIssueContextMenu(issue, event),
        onContextMenuProject: (project, event) => this.openProjectContextMenu(project, event),
        onContextMenuInitiative: (initiative, event) =>
          this.openInitiativeContextMenu(initiative, event),
      },
    });
    this.workspace.mount();
  }

  async onClose(): Promise<void> {
    this.workspace?.destroy();
    this.workspace = null;
  }

  refresh(): void {
    this.workspace?.render();
  }

  private runSafely(task: () => Promise<unknown>, fallbackError: string): void {
    void task().catch((error) => {
      new Notice(error instanceof Error ? error.message : fallbackError);
    });
  }

  private openIssueContextMenu(issue: Issue, event: MouseEvent): void {
    const menu = new Menu();

    menu.addItem((item) =>
      item
        .setTitle("Edit issue")
        .setIcon("pencil")
        .onClick(() => {
          new IssueModal(this.app, this.plugin.store, {
            existing: issue,
            labelColors: this.plugin.settings.labelColors,
          }).open();
        }),
    );

    menu.addItem((item) =>
      item
        .setTitle("Open note")
        .setIcon("external-link")
        .onClick(() => {
          this.runSafely(
            () => this.plugin.store.openEntityNote(issue.filePath, true),
            "Failed to open issue note.",
          );
        }),
    );

    menu.addSeparator();
    menu.addItem((item) => item.setTitle("Status").setIsLabel(true));
    for (const status of ISSUE_STATUSES) {
      menu.addItem((item) =>
        item
          .setTitle(ISSUE_STATUS_META[status].label)
          .setChecked(issue.status === status)
          .onClick(() => {
            if (issue.status === status) return;
            this.runSafely(
              () => this.plugin.store.moveIssue(issue.id, status),
              "Failed to update issue status.",
            );
          }),
      );
    }

    menu.addSeparator();
    menu.addItem((item) => item.setTitle("Priority").setIsLabel(true));
    for (const priority of ISSUE_PRIORITIES) {
      menu.addItem((item) =>
        item
          .setTitle(ISSUE_PRIORITY_META[priority].label)
          .setChecked(issue.priority === priority)
          .onClick(() => {
            if (issue.priority === priority) return;
            this.runSafely(
              () => this.plugin.store.updateIssue(issue.id, { priority }),
              "Failed to update issue priority.",
            );
          }),
      );
    }

    menu.addSeparator();
    menu.addItem((item) =>
      item
        .setTitle("Delete issue")
        .setIcon("trash")
        .setWarning(true)
        .onClick(() => {
          this.runSafely(async () => {
            const deleted = await this.plugin.store.deleteEntity("issue", issue.id);
            if (deleted) new Notice(`Deleted ${issue.id}.`);
          }, "Failed to delete issue.");
        }),
    );

    menu.showAtMouseEvent(event);
  }

  private openProjectContextMenu(project: Project, event: MouseEvent): void {
    const menu = new Menu();

    menu.addItem((item) =>
      item
        .setTitle("Open project")
        .setIcon("folder-open")
        .onClick(() => {
          this.workspace?.setScope({ kind: "project", projectId: project.id });
        }),
    );

    menu.addItem((item) =>
      item
        .setTitle("New issue in project")
        .setIcon("plus")
        .onClick(() => {
          new IssueModal(this.app, this.plugin.store, {
            defaultProjectId: project.id,
            labelColors: this.plugin.settings.labelColors,
          }).open();
        }),
    );

    menu.addItem((item) =>
      item
        .setTitle("Edit project")
        .setIcon("pencil")
        .onClick(() => {
          new ProjectModal(this.app, this.plugin.store, { existing: project }).open();
        }),
    );

    menu.addItem((item) =>
      item
        .setTitle("Open note")
        .setIcon("external-link")
        .onClick(() => {
          this.runSafely(
            () => this.plugin.store.openEntityNote(project.filePath, true),
            "Failed to open project note.",
          );
        }),
    );

    menu.addSeparator();
    menu.addItem((item) => item.setTitle("Status").setIsLabel(true));
    for (const status of PROJECT_STATUSES) {
      menu.addItem((item) =>
        item
          .setTitle(PROJECT_STATUS_META[status].label)
          .setChecked(project.status === status)
          .onClick(() => {
            if (project.status === status) return;
            this.runSafely(
              () => this.plugin.store.moveProject(project.id, status),
              "Failed to update project status.",
            );
          }),
      );
    }

    menu.addSeparator();
    menu.addItem((item) =>
      item
        .setTitle("Delete project")
        .setIcon("trash")
        .setWarning(true)
        .onClick(() => {
          this.runSafely(async () => {
            const deleted = await this.plugin.store.deleteEntity("project", project.id);
            if (deleted) new Notice(`Deleted ${project.id}.`);
          }, "Failed to delete project.");
        }),
    );

    menu.showAtMouseEvent(event);
  }

  private openInitiativeContextMenu(initiative: Initiative, event: MouseEvent): void {
    const menu = new Menu();

    menu.addItem((item) =>
      item
        .setTitle("Open initiative")
        .setIcon("layers")
        .onClick(() => {
          this.workspace?.setScope({ kind: "initiative", initiativeId: initiative.id });
        }),
    );

    menu.addItem((item) =>
      item
        .setTitle("New project in initiative")
        .setIcon("plus")
        .onClick(() => {
          new ProjectModal(this.app, this.plugin.store, {
            defaultInitiativeId: initiative.id,
          }).open();
        }),
    );

    menu.addItem((item) =>
      item
        .setTitle("Edit initiative")
        .setIcon("pencil")
        .onClick(() => {
          new InitiativeModal(this.app, this.plugin.store, initiative).open();
        }),
    );

    menu.addItem((item) =>
      item
        .setTitle("Open note")
        .setIcon("external-link")
        .onClick(() => {
          this.runSafely(
            () => this.plugin.store.openEntityNote(initiative.filePath, true),
            "Failed to open initiative note.",
          );
        }),
    );

    menu.addSeparator();
    menu.addItem((item) => item.setTitle("Status").setIsLabel(true));
    for (const status of INITIATIVE_STATUSES) {
      menu.addItem((item) =>
        item
          .setTitle(INITIATIVE_STATUS_LABELS[status])
          .setChecked(initiative.status === status)
          .onClick(() => {
            if (initiative.status === status) return;
            this.runSafely(
              () => this.plugin.store.updateInitiative(initiative.id, { status }),
              "Failed to update initiative status.",
            );
          }),
      );
    }

    menu.addSeparator();
    menu.addItem((item) =>
      item
        .setTitle("Delete initiative")
        .setIcon("trash")
        .setWarning(true)
        .onClick(() => {
          this.runSafely(async () => {
            const deleted = await this.plugin.store.deleteEntity("initiative", initiative.id);
            if (deleted) new Notice(`Deleted ${initiative.id}.`);
          }, "Failed to delete initiative.");
        }),
    );

    menu.showAtMouseEvent(event);
  }
}
