import { App, Modal, Notice } from "obsidian";

import {
  INITIATIVE_STATUSES,
  INITIATIVE_STATUS_LABELS,
  ISSUE_PRIORITIES,
  ISSUE_PRIORITY_META,
  ISSUE_STATUSES,
  ISSUE_STATUS_META,
  type Initiative,
  type InitiativeStatus,
  type Issue,
  type IssuePriority,
  type IssueStatus,
  PROJECT_STATUSES,
  PROJECT_STATUS_META,
  type Project,
  type ProjectStatus,
  getLabelColor,
  normalizeLabels,
} from "./model";
import { collectAllLabels, resolveInitiativeForProject, resolveProjectForIssue } from "./query";
import type { TrackerStore } from "./store";

function createField(container: HTMLElement, labelText: string): HTMLElement {
  const field = container.createDiv({ cls: "minutiae-tracker-field" });
  field.createEl("label", { cls: "minutiae-tracker-field-label", text: labelText });
  return field;
}

function bindSubmitShortcut(
  container: HTMLElement,
  titleInput: HTMLInputElement,
  onSubmit: () => void,
): void {
  container.addEventListener("keydown", (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter" && !event.isComposing) {
      event.preventDefault();
      onSubmit();
    }
  });
  titleInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.isComposing && !event.metaKey && !event.ctrlKey) {
      event.preventDefault();
      event.stopPropagation();
      onSubmit();
    }
  });
}

function createSingleFlightSubmit(
  saveBtn: HTMLButtonElement,
  run: () => Promise<void>,
): () => void {
  let submitting = false;
  return () => {
    if (submitting) return;
    submitting = true;
    saveBtn.disabled = true;
    void run().finally(() => {
      submitting = false;
      saveBtn.disabled = false;
    });
  };
}

function addOpenNoteButton(
  parent: HTMLElement,
  store: TrackerStore,
  filePath: string,
  close: () => void,
): void {
  const openBtn = parent.createEl("button", { text: "Open note" });
  openBtn.addEventListener("click", () => {
    void store
      .openEntityNote(filePath, true)
      .then(() => close())
      .catch((error) => {
        new Notice(error instanceof Error ? error.message : "Failed to open note.");
      });
  });
}

function addTwoStepDeleteButton(
  parent: HTMLElement,
  onConfirm: () => Promise<void>,
): HTMLButtonElement {
  let armed = false;
  const deleteBtn = parent.createEl("button", { text: "Delete", cls: "mod-warning" });
  deleteBtn.addEventListener("click", async () => {
    if (!armed) {
      armed = true;
      deleteBtn.setText("Confirm delete?");
      return;
    }
    try {
      await onConfirm();
    } catch (error) {
      new Notice(error instanceof Error ? error.message : "Failed to delete item.");
    }
  });
  return deleteBtn;
}

export class InitiativeModal extends Modal {
  private readonly existing: Initiative | null;
  private readonly store: TrackerStore;

  constructor(app: App, store: TrackerStore, existing: Initiative | null = null) {
    super(app);
    this.store = store;
    this.existing = existing;
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("minutiae-tracker-modal");

    contentEl.createEl("h2", {
      text: this.existing ? `Edit Initiative (${this.existing.id})` : "New Initiative",
    });

    const titleField = createField(contentEl, "Title");
    const titleInput = titleField.createEl("input", {
      type: "text",
      cls: "minutiae-tracker-input",
      placeholder: "Initiative title",
      value: this.existing?.title ?? "",
    });

    const statusField = createField(contentEl, "Status");
    const statusSelect = statusField.createEl("select", { cls: "minutiae-tracker-select" });
    for (const status of INITIATIVE_STATUSES) {
      const option = statusSelect.createEl("option", {
        value: status,
        text: INITIATIVE_STATUS_LABELS[status],
      });
      if (status === (this.existing?.status ?? "active")) option.selected = true;
    }

    const descField = createField(contentEl, "Summary");
    const descInput = descField.createEl("textarea", {
      cls: "minutiae-tracker-textarea",
      placeholder: "Short summary shown on initiative cards",
    });
    descInput.rows = 2;
    descInput.value = this.existing?.description ?? "";

    let bodyInput: HTMLTextAreaElement | null = null;
    if (!this.existing) {
      const bodyField = createField(contentEl, "Note body (optional)");
      bodyInput = bodyField.createEl("textarea", {
        cls: "minutiae-tracker-textarea",
        placeholder: "Markdown details written to the note body",
      });
      bodyInput.rows = 4;
    }

    const submit = async () => {
      const title = titleInput.value.trim();
      if (!title) {
        new Notice("Title is required.");
        titleInput.focus();
        return;
      }
      const status = statusSelect.value as InitiativeStatus;
      const description = descInput.value.trim();
      try {
        if (this.existing) {
          await this.store.updateInitiative(this.existing.id, { title, status, description });
        } else {
          await this.store.createInitiative({
            title,
            status,
            description,
            body: bodyInput?.value ?? "",
          });
        }
        this.close();
      } catch (error) {
        new Notice(error instanceof Error ? error.message : "Failed to save initiative.");
      }
    };

    const actions = contentEl.createDiv({ cls: "minutiae-tracker-modal-actions" });
    if (this.existing) {
      const existing = this.existing;
      const left = actions.createDiv({ cls: "minutiae-tracker-modal-actions-left" });
      addOpenNoteButton(left, this.store, existing.filePath, () => this.close());
      addTwoStepDeleteButton(left, async () => {
        await this.store.deleteEntity("initiative", existing.id);
        this.close();
      });
    }

    const right = actions.createDiv({ cls: "minutiae-tracker-modal-actions-right" });
    const cancelBtn = right.createEl("button", { text: "Cancel" });
    cancelBtn.addEventListener("click", () => this.close());
    const saveBtn = right.createEl("button", {
      text: this.existing ? "Save" : "Create",
      cls: "mod-cta",
    });
    const runSubmit = createSingleFlightSubmit(saveBtn, submit);
    saveBtn.addEventListener("click", runSubmit);

    bindSubmitShortcut(contentEl, titleInput, runSubmit);
    titleInput.focus();
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

export interface ProjectModalOptions {
  existing?: Project | null;
  defaultInitiativeId?: string | null;
  defaultStatus?: ProjectStatus;
}

export class ProjectModal extends Modal {
  private readonly store: TrackerStore;
  private readonly existing: Project | null;
  private readonly defaultInitiativeId: string | null;
  private readonly defaultStatus: ProjectStatus;

  constructor(app: App, store: TrackerStore, options: ProjectModalOptions = {}) {
    super(app);
    this.store = store;
    this.existing = options.existing ?? null;
    this.defaultInitiativeId = options.defaultInitiativeId ?? null;
    this.defaultStatus = options.defaultStatus ?? "planned";
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("minutiae-tracker-modal");

    const snapshot = this.store.getSnapshot();
    const resolvedInitiative = this.existing
      ? resolveInitiativeForProject(this.existing, snapshot.initiatives)
      : null;
    const unresolvedInitiativeRef =
      this.existing && !resolvedInitiative && this.existing.initiativeRef
        ? this.existing.initiativeRef
        : null;
    const selectedInitiativeId =
      resolvedInitiative?.id ?? unresolvedInitiativeRef ?? this.defaultInitiativeId ?? "";

    contentEl.createEl("h2", {
      text: this.existing ? `Edit Project (${this.existing.id})` : "New Project",
    });

    const titleField = createField(contentEl, "Title");
    const titleInput = titleField.createEl("input", {
      type: "text",
      cls: "minutiae-tracker-input",
      placeholder: "Project title",
      value: this.existing?.title ?? "",
    });

    const row = contentEl.createDiv({ cls: "minutiae-tracker-field-row" });

    const statusField = createField(row, "Status");
    const statusSelect = statusField.createEl("select", { cls: "minutiae-tracker-select" });
    for (const status of PROJECT_STATUSES) {
      const option = statusSelect.createEl("option", {
        value: status,
        text: PROJECT_STATUS_META[status].label,
      });
      if (status === (this.existing?.status ?? this.defaultStatus)) option.selected = true;
    }

    const initiativeField = createField(row, "Initiative");
    const initiativeSelect = initiativeField.createEl("select", { cls: "minutiae-tracker-select" });
    const noneOption = initiativeSelect.createEl("option", { value: "", text: "No initiative" });
    if (!selectedInitiativeId) noneOption.selected = true;
    if (unresolvedInitiativeRef) {
      const preserved = initiativeSelect.createEl("option", {
        value: unresolvedInitiativeRef,
        text: `${unresolvedInitiativeRef} (unlinked)`,
      });
      preserved.selected = true;
    }
    for (const initiative of snapshot.initiatives) {
      const option = initiativeSelect.createEl("option", {
        value: initiative.id,
        text: `${initiative.id} · ${initiative.title}`,
      });
      if (initiative.id === selectedInitiativeId) option.selected = true;
    }

    const descField = createField(contentEl, "Summary");
    const descInput = descField.createEl("textarea", {
      cls: "minutiae-tracker-textarea",
      placeholder: "Short summary shown on project cards",
    });
    descInput.rows = 2;
    descInput.value = this.existing?.description ?? "";

    let bodyInput: HTMLTextAreaElement | null = null;
    if (!this.existing) {
      const bodyField = createField(contentEl, "Note body (optional)");
      bodyInput = bodyField.createEl("textarea", {
        cls: "minutiae-tracker-textarea",
        placeholder: "Markdown details written to the note body",
      });
      bodyInput.rows = 4;
    }

    const submit = async () => {
      const title = titleInput.value.trim();
      if (!title) {
        new Notice("Title is required.");
        titleInput.focus();
        return;
      }
      const status = statusSelect.value as ProjectStatus;
      const initiativeId = initiativeSelect.value || null;
      const description = descInput.value.trim();
      try {
        if (this.existing) {
          await this.store.updateProject(this.existing.id, {
            title,
            status,
            initiativeId,
            description,
          });
        } else {
          await this.store.createProject({
            title,
            status,
            initiativeId,
            description,
            body: bodyInput?.value ?? "",
          });
        }
        this.close();
      } catch (error) {
        new Notice(error instanceof Error ? error.message : "Failed to save project.");
      }
    };

    const actions = contentEl.createDiv({ cls: "minutiae-tracker-modal-actions" });
    if (this.existing) {
      const existing = this.existing;
      const left = actions.createDiv({ cls: "minutiae-tracker-modal-actions-left" });
      addOpenNoteButton(left, this.store, existing.filePath, () => this.close());
      addTwoStepDeleteButton(left, async () => {
        await this.store.deleteEntity("project", existing.id);
        this.close();
      });
    }

    const right = actions.createDiv({ cls: "minutiae-tracker-modal-actions-right" });
    const cancelBtn = right.createEl("button", { text: "Cancel" });
    cancelBtn.addEventListener("click", () => this.close());
    const saveBtn = right.createEl("button", {
      text: this.existing ? "Save" : "Create",
      cls: "mod-cta",
    });
    const runSubmit = createSingleFlightSubmit(saveBtn, submit);
    saveBtn.addEventListener("click", runSubmit);

    bindSubmitShortcut(contentEl, titleInput, runSubmit);
    titleInput.focus();
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

export interface IssueModalOptions {
  existing?: Issue | null;
  defaultStatus?: IssueStatus;
  defaultProjectId?: string | null;
  labelColors?: Record<string, string>;
}

export class IssueModal extends Modal {
  private readonly store: TrackerStore;
  private readonly existing: Issue | null;
  private readonly defaultStatus: IssueStatus;
  private readonly defaultProjectId: string | null;
  private readonly labelColors: Record<string, string>;

  constructor(app: App, store: TrackerStore, options: IssueModalOptions = {}) {
    super(app);
    this.store = store;
    this.existing = options.existing ?? null;
    this.defaultStatus = options.defaultStatus ?? "todo";
    this.defaultProjectId = options.defaultProjectId ?? null;
    this.labelColors = options.labelColors ?? {};
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("minutiae-tracker-modal");

    const snapshot = this.store.getSnapshot();
    const resolvedProject = this.existing
      ? resolveProjectForIssue(this.existing, snapshot.projects)
      : null;
    const unresolvedProjectRef =
      this.existing && !resolvedProject && this.existing.projectRef
        ? this.existing.projectRef
        : null;
    const selectedProjectId =
      resolvedProject?.id ?? unresolvedProjectRef ?? this.defaultProjectId ?? "";

    contentEl.createEl("h2", {
      text: this.existing ? `Edit Issue (${this.existing.id})` : "New Issue",
    });

    const titleField = createField(contentEl, "Title");
    const titleInput = titleField.createEl("input", {
      type: "text",
      cls: "minutiae-tracker-input",
      placeholder: "Issue title",
      value: this.existing?.title ?? "",
    });

    const row = contentEl.createDiv({ cls: "minutiae-tracker-field-row" });

    const statusField = createField(row, "Status");
    const statusSelect = statusField.createEl("select", { cls: "minutiae-tracker-select" });
    for (const status of ISSUE_STATUSES) {
      const option = statusSelect.createEl("option", {
        value: status,
        text: ISSUE_STATUS_META[status].label,
      });
      if (status === (this.existing?.status ?? this.defaultStatus)) option.selected = true;
    }

    const priorityField = createField(row, "Priority");
    const prioritySelect = priorityField.createEl("select", { cls: "minutiae-tracker-select" });
    for (const priority of ISSUE_PRIORITIES) {
      const option = prioritySelect.createEl("option", {
        value: priority,
        text: ISSUE_PRIORITY_META[priority].label,
      });
      if (priority === (this.existing?.priority ?? "none")) option.selected = true;
    }

    const projectField = createField(contentEl, "Project");
    const projectSelect = projectField.createEl("select", { cls: "minutiae-tracker-select" });
    const unassignedOption = projectSelect.createEl("option", {
      value: "",
      text: "No project (Inbox)",
    });
    if (!selectedProjectId) unassignedOption.selected = true;
    if (unresolvedProjectRef) {
      const preserved = projectSelect.createEl("option", {
        value: unresolvedProjectRef,
        text: `${unresolvedProjectRef} (unlinked)`,
      });
      preserved.selected = true;
    }
    for (const project of snapshot.projects) {
      const option = projectSelect.createEl("option", {
        value: project.id,
        text: `${project.id} · ${project.title}`,
      });
      if (project.id === selectedProjectId) option.selected = true;
    }

    const labelsField = createField(contentEl, "Labels");
    let currentLabels = [...(this.existing?.labels ?? [])];
    const chipsEl = labelsField.createDiv({ cls: "minutiae-tracker-label-chips" });
    const labelInputRow = labelsField.createDiv({ cls: "minutiae-tracker-label-input-row" });
    const datalistId = `minutiae-tracker-labels-${Date.now()}`;
    const labelInput = labelInputRow.createEl("input", {
      type: "text",
      cls: "minutiae-tracker-input",
      placeholder: "Add label and press Enter",
      attr: { list: datalistId },
    });
    const datalist = labelsField.createEl("datalist", { attr: { id: datalistId } });
    for (const knownLabel of collectAllLabels(snapshot.issues)) {
      datalist.createEl("option", { attr: { value: knownLabel } });
    }
    const addLabelBtn = labelInputRow.createEl("button", {
      text: "Add",
      attr: { type: "button" },
    });

    const renderChips = () => {
      chipsEl.empty();
      for (const label of currentLabels) {
        const chip = chipsEl.createSpan({ cls: "minutiae-tracker-label-chip" });
        const color = getLabelColor(label, this.labelColors);
        chip.style.setProperty("--label-color", color);
        chip.createSpan({ cls: "minutiae-tracker-label-dot" });
        chip.createSpan({ text: label });
        const removeBtn = chip.createEl("button", {
          cls: "minutiae-tracker-label-remove",
          text: "×",
          attr: { type: "button", "aria-label": `Remove ${label}` },
        });
        removeBtn.addEventListener("click", () => {
          currentLabels = currentLabels.filter((item) => item !== label);
          renderChips();
        });
      }
    };

    const commitPendingLabels = () => {
      const raw = labelInput.value.trim();
      if (!raw) return;
      currentLabels = normalizeLabels([...currentLabels, ...raw.split(",")]);
      labelInput.value = "";
      renderChips();
    };

    addLabelBtn.addEventListener("click", commitPendingLabels);
    labelInput.addEventListener("keydown", (event) => {
      if (event.isComposing || event.metaKey || event.ctrlKey) return;
      if (event.key === "Enter" || event.key === ",") {
        event.preventDefault();
        commitPendingLabels();
      }
    });
    renderChips();

    let bodyInput: HTMLTextAreaElement | null = null;
    if (!this.existing) {
      const bodyField = createField(contentEl, "Description (optional)");
      bodyInput = bodyField.createEl("textarea", {
        cls: "minutiae-tracker-textarea",
        placeholder: "Markdown details written to the issue note",
      });
      bodyInput.rows = 4;
    }

    const submit = async () => {
      commitPendingLabels();
      const title = titleInput.value.trim();
      if (!title) {
        new Notice("Title is required.");
        titleInput.focus();
        return;
      }
      const status = statusSelect.value as IssueStatus;
      const priority = prioritySelect.value as IssuePriority;
      const projectId = projectSelect.value || null;
      try {
        if (this.existing) {
          await this.store.updateIssue(this.existing.id, {
            title,
            status,
            priority,
            labels: currentLabels,
            projectId,
          });
        } else {
          await this.store.createIssue({
            title,
            status,
            priority,
            labels: currentLabels,
            projectId,
            body: bodyInput?.value ?? "",
          });
        }
        this.close();
      } catch (error) {
        new Notice(error instanceof Error ? error.message : "Failed to save issue.");
      }
    };

    const actions = contentEl.createDiv({ cls: "minutiae-tracker-modal-actions" });
    if (this.existing) {
      const existing = this.existing;
      const left = actions.createDiv({ cls: "minutiae-tracker-modal-actions-left" });
      addOpenNoteButton(left, this.store, existing.filePath, () => this.close());
      addTwoStepDeleteButton(left, async () => {
        await this.store.deleteEntity("issue", existing.id);
        this.close();
      });
    }

    const right = actions.createDiv({ cls: "minutiae-tracker-modal-actions-right" });
    const cancelBtn = right.createEl("button", { text: "Cancel" });
    cancelBtn.addEventListener("click", () => this.close());
    const saveBtn = right.createEl("button", {
      text: this.existing ? "Save" : "Create",
      cls: "mod-cta",
    });
    const runSubmit = createSingleFlightSubmit(saveBtn, submit);
    saveBtn.addEventListener("click", runSubmit);

    bindSubmitShortcut(contentEl, titleInput, runSubmit);
    titleInput.focus();
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
