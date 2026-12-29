import {
  ENTITY_COLOR_PRESETS,
  getEntityColorPreset,
  resolveEntityColorHex,
} from "@minutiae/shared/entityColors";
import { SHARED_FRONTMATTER_KEYS } from "@minutiae/shared/frontmatterKeys";
import { normalizeNoteBody } from "@minutiae/shared/noteBody";
import { type MinutiaeObjectType, isMinutiaeObjectType } from "@minutiae/shared/objectTypes";
import { TYPE_LOOKS } from "@minutiae/shared/typeLooks";
import {
  applyTypeFilter,
  matchesTypeName,
  splitTypeFilter,
  typeQueryOf,
} from "@minutiae/shared/typeQuery";
import { AbstractInputSuggest, App, Modal, Notice, type TFile, setIcon } from "obsidian";

import { AutoSaveController, type AutoSaveStatus, mergeAutoSaveStatuses } from "./autosave";
import { ChoiceModal, appendGlyph, createChoiceSelect, setEntityColor } from "./choiceDom";
import {
  type Choice,
  INITIATIVE_STATUS_CHOICES,
  ISSUE_PRIORITY_CHOICES,
  ISSUE_STATUS_CHOICES,
  LABEL_GLYPH,
  PROJECT_STATUS_CHOICES,
  hierarchyGlyph,
  iconGlyph,
  statusGlyph,
} from "./choices";
import { bindMarkdownTextarea } from "./markdownTextarea";
import {
  type Team,
  type BoardView,
  type BoardViewTarget,
  type FilterClause,
  type FilterOperator,
  ISSUE_PRIORITIES,
  ISSUE_PRIORITY_META,
  ISSUE_STATUSES,
  ISSUE_STATUS_META,
  type Initiative,
  type InitiativeStatus,
  type Issue,
  type IssueFilterState,
  type IssuePriority,
  type IssueStatus,
  PROJECT_STATUSES,
  PROJECT_STATUS_META,
  type Project,
  type ProjectFilterState,
  type ProjectStatus,
  type ViewMode,
  DEFAULT_NEW_ISSUE_STATUS,
  formatDateInputValue,
  getLabelColor,
  normalizeLabels,
  parseDateInputValue,
} from "./model";
import { diffNoteLinks, parseNoteLink } from "./noteLinks";
import {
  type HierarchySnapshot,
  cloneIssueFilters,
  cloneProjectFilters,
  collectAllLabels,
  createEmptyIssueFilters,
  createEmptyProjectFilters,
  groupProjectsByStatus,
  resolveTeamForInitiative,
  resolveInitiativeForProject,
  resolveInitiativeColor,
  resolveProjectColor,
  resolveProjectForIssue,
} from "./query";
import {
  WORKSPACE_SHORTCUT_HELP,
  type WorkspaceShortcutCategory,
  isDeleteIssueShortcut,
  resolveWorkspaceShortcut,
} from "./shortcuts";
import type { TrackerStore, UpdateIssuePatch } from "./store";
import type { IssueArchiveRequest } from "./workspace";

function createField(container: HTMLElement, labelText: string): HTMLElement {
  const field = container.createDiv({ cls: "minutiae-tracker-field" });
  field.createEl("label", { cls: "minutiae-tracker-field-label", text: labelText });
  return field;
}

/** Keeps a link whose target is missing selectable, so saving does not drop it. */
function unlinkedChoices(ref: string | null): Choice[] {
  return ref ? [{ value: ref, label: `${ref} (unlinked)`, glyph: hierarchyGlyph("none") }] : [];
}

function createSummaryInput(container: HTMLElement, value = ""): HTMLTextAreaElement {
  const input = createField(container, "Summary").createEl("textarea", {
    cls: "minutiae-tracker-textarea",
    placeholder: "Markdown summary shown under the title",
  });
  input.rows = 5;
  input.value = value;
  bindMarkdownTextarea(input);
  return input;
}

interface ColorPickerOptions {
  initialColor: string | null;
  emptyLabel: string;
  emptyHex: string | null;
}

interface ColorPickerControl {
  getValue(): string | null;
  setEmptyPreview(label: string, hex: string | null): void;
}

function createColorPickerField(
  container: HTMLElement,
  options: ColorPickerOptions,
): ColorPickerControl {
  let selectedColor: string | null = options.initialColor;
  let emptyLabel = options.emptyLabel;
  let emptyHex = options.emptyHex;

  const field = container.createDiv({ cls: "minutiae-tracker-field minutiae-tracker-color-field" });
  const header = field.createDiv({ cls: "minutiae-tracker-color-header" });
  header.createEl("label", { cls: "minutiae-tracker-field-label", text: "Color" });
  const controls = header.createDiv({ cls: "minutiae-tracker-color-controls" });

  const resetBtn = controls.createEl("button", {
    type: "button",
    cls: "minutiae-tracker-color-reset",
  });
  const resetDot = resetBtn.createSpan({ cls: "minutiae-tracker-color-reset-dot" });
  const resetText = resetBtn.createSpan({ cls: "minutiae-tracker-color-reset-label" });

  let customBtn: HTMLButtonElement | null = null;
  const customHex =
    options.initialColor && !getEntityColorPreset(options.initialColor)
      ? resolveEntityColorHex(options.initialColor)
      : null;
  if (customHex && options.initialColor) {
    const preservedValue = options.initialColor;
    customBtn = controls.createEl("button", {
      type: "button",
      cls: "minutiae-tracker-color-reset",
    });
    customBtn.dataset.color = preservedValue;
    const customDot = customBtn.createSpan({ cls: "minutiae-tracker-color-reset-dot" });
    customDot.style.setProperty("--swatch-color", customHex);
    customBtn.createSpan({ cls: "minutiae-tracker-color-reset-label", text: preservedValue });
    customBtn.addEventListener("click", () => {
      selectedColor = preservedValue;
      syncSelection();
    });
  }

  const selectedName = controls.createSpan({ cls: "minutiae-tracker-color-selected-name" });

  const grid = field.createDiv({ cls: "minutiae-tracker-color-grid" });
  const swatchButtons: { id: string; btn: HTMLButtonElement }[] = [];
  for (const preset of ENTITY_COLOR_PRESETS) {
    const btn = grid.createEl("button", {
      type: "button",
      cls: "minutiae-tracker-color-swatch",
    });
    btn.title = preset.label;
    btn.setAttribute("aria-label", `Color: ${preset.label}`);
    btn.dataset.color = preset.id;
    btn.style.setProperty("--swatch-color", preset.hex);
    btn.addEventListener("click", () => {
      selectedColor = preset.id;
      syncSelection();
    });
    swatchButtons.push({ id: preset.id, btn });
  }

  resetBtn.addEventListener("click", () => {
    selectedColor = null;
    syncSelection();
  });

  const syncEmptyPreview = () => {
    resetText.setText(emptyLabel);
    if (emptyHex) {
      resetDot.removeClass("is-none");
      resetDot.style.setProperty("--swatch-color", emptyHex);
    } else {
      resetDot.addClass("is-none");
      resetDot.style.removeProperty?.("--swatch-color");
    }
  };

  const syncSelection = () => {
    const isEmpty = selectedColor === null;
    resetBtn.toggleClass("is-selected", isEmpty);
    resetBtn.setAttribute("aria-pressed", String(isEmpty));
    if (customBtn) {
      const isCustom = selectedColor === customBtn.dataset.color;
      customBtn.toggleClass("is-selected", isCustom);
      customBtn.setAttribute("aria-pressed", String(isCustom));
    }
    for (const swatch of swatchButtons) {
      const active = selectedColor === swatch.id;
      swatch.btn.toggleClass("is-selected", active);
      swatch.btn.setAttribute("aria-pressed", String(active));
    }
    selectedName.setText(getEntityColorPreset(selectedColor)?.label ?? "");
  };

  syncEmptyPreview();
  syncSelection();

  return {
    getValue: () => selectedColor,
    setEmptyPreview(label: string, hex: string | null) {
      emptyLabel = label;
      emptyHex = hex;
      syncEmptyPreview();
    },
  };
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

const RELATED_NOTE_SUGGESTION_LIMIT = 20;

/** Position among the recently opened files, the latest first; unopened files share the last one. */
function recentRankOf(app: App): (path: string) => number {
  // The note on screen is the latest one opened, and getLastOpenFiles can leave it out.
  const active = app.workspace.getActiveFile()?.path;
  const opened = app.workspace.getLastOpenFiles();
  const recent = active ? [active, ...opened] : opened;
  return (path) => {
    const at = recent.indexOf(path);
    return at < 0 ? recent.length : at;
  };
}

type RelatedRow = TFile | { typeRow: MinutiaeObjectType; count: number };

/** Type-ahead over vault notes; a pick becomes a wikilink written the way Obsidian links it. */
class RelatedNoteSuggest extends AbstractInputSuggest<RelatedRow> {
  constructor(
    app: App,
    private readonly inputEl: HTMLInputElement,
    private readonly sourcePath: string,
    private readonly onPick: (link: string) => void,
  ) {
    super(app, inputEl);
    this.limit = RELATED_NOTE_SUGGESTION_LIMIT;
  }

  protected getSuggestions(query: string): RelatedRow[] {
    const files = this.app.vault
      .getMarkdownFiles()
      .filter((file) => file.path !== this.sourcePath && this.typeOf(file) !== "log");
    const typeQuery = typeQueryOf(query);
    if (typeQuery !== null) {
      const counts = new Map<MinutiaeObjectType, number>();
      for (const file of files) {
        const type = this.typeOf(file);
        if (type) counts.set(type, (counts.get(type) ?? 0) + 1);
      }
      const types = [...counts].filter(([type]) => matchesTypeName(type, typeQuery));
      if (types.length > 0) return types.map(([typeRow, count]) => ({ typeRow, count }));
    }
    const { type, text } = splitTypeFilter(query);
    const needle = text.trim().toLowerCase();
    const rank = recentRankOf(this.app);
    return files
      .filter((file) => !type || this.typeOf(file) === type)
      .filter((file) => file.path.toLowerCase().includes(needle))
      .sort((a, b) => rank(a.path) - rank(b.path) || a.basename.localeCompare(b.basename))
      .slice(0, RELATED_NOTE_SUGGESTION_LIMIT);
  }

  renderSuggestion(row: RelatedRow, el: HTMLElement): void {
    el.addClass("minutiae-tracker-suggestion");
    if ("typeRow" in row) {
      appendGlyph(el, iconGlyph("hash"));
      el.createSpan({ cls: "minutiae-tracker-choice-label", text: TYPE_LOOKS[row.typeRow].label });
      el.createSpan({ cls: "minutiae-tracker-suggestion-path", text: `${row.count}개` });
      return;
    }
    appendGlyph(el, iconGlyph("file-text"));
    el.createSpan({ cls: "minutiae-tracker-choice-label", text: row.basename });
    const folder = row.parent?.path;
    if (folder && folder !== "/") {
      el.createSpan({ cls: "minutiae-tracker-suggestion-path", text: folder });
    }
  }

  selectSuggestion(row: RelatedRow): void {
    if ("typeRow" in row) {
      this.setValue(applyTypeFilter(this.inputEl.value, row.typeRow));
      // The list is asked for again on input events only.
      this.inputEl.dispatchEvent(new Event("input"));
      this.inputEl.focus();
      return;
    }
    this.onPick(`[[${this.app.metadataCache.fileToLinktext(row, this.sourcePath, true)}]]`);
    this.setValue("");
    this.close();
  }

  private typeOf(file: TFile): MinutiaeObjectType | null {
    const frontmatter = this.app.metadataCache.getFileCache(file)?.frontmatter;
    const type: unknown = frontmatter?.[SHARED_FRONTMATTER_KEYS.object];
    return isMinutiaeObjectType(type) ? type : null;
  }
}

interface RelatedLinksFieldOptions {
  /** Links resolve against this note; empty for an entity that has no note yet. */
  sourcePath: string;
  initialLinks: readonly string[];
  onOpenLink: (linktext: string) => void;
  onChange: () => void;
}

interface RelatedLinksField {
  getLinks(): string[];
}

/** Plain note links from `mnt_related`; the tracker does not care what the notes are. */
function createRelatedLinksField(
  container: HTMLElement,
  app: App,
  options: RelatedLinksFieldOptions,
): RelatedLinksField {
  let links = [...options.initialLinks];
  const field = createField(container, "Related");
  const list = field.createDiv({ cls: "minutiae-tracker-related-links" });
  const input = field.createEl("input", {
    type: "text",
    cls: "minutiae-tracker-input",
    placeholder: "Add a related note — type to search",
  });

  const render = () => {
    list.empty();
    for (const link of links) {
      const { linktext, display } = parseNoteLink(link);
      const chip = list.createSpan({ cls: "minutiae-tracker-related-link" });
      const openBtn = chip.createEl("button", {
        cls: "minutiae-tracker-related-link-open",
        text: display,
        attr: { type: "button", title: `Open ${linktext}` },
      });
      openBtn.addEventListener("click", () => options.onOpenLink(linktext));
      const removeBtn = chip.createEl("button", {
        cls: "minutiae-tracker-label-remove",
        text: "×",
        attr: { type: "button", "aria-label": `Remove ${display}` },
      });
      removeBtn.addEventListener("click", () => {
        links = links.filter((item) => item !== link);
        render();
        options.onChange();
      });
    }
  };

  new RelatedNoteSuggest(app, input, options.sourcePath, (link) => {
    if (links.includes(link)) return;
    links = [...links, link];
    render();
    options.onChange();
  });
  render();
  return { getLinks: () => [...links] };
}

function openRelatedNote(app: App, linktext: string, sourcePath: string, close: () => void): void {
  void app.workspace
    .openLinkText(linktext, sourcePath, "tab")
    .then(() => close())
    .catch((error) => {
      new Notice(error instanceof Error ? error.message : "Failed to open note.");
    });
}

export class TeamModal extends Modal {
  constructor(
    app: App,
    private readonly store: TrackerStore,
    private readonly existing: Team | null = null,
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("minutiae-tracker-modal");

    contentEl.createEl("h2", {
      text: this.existing ? `Edit Team (${this.existing.id})` : "New Team",
    });

    const titleField = createField(contentEl, "Title");
    const titleInput = titleField.createEl("input", {
      type: "text",
      cls: "minutiae-tracker-input",
      placeholder: "Team title (for example Platform, Personal)",
      value: this.existing?.title ?? "",
    });

    const descField = createField(contentEl, "Summary");
    const descInput = descField.createEl("textarea", {
      cls: "minutiae-tracker-textarea",
      placeholder: "What this team is responsible for",
    });
    descInput.rows = 2;
    descInput.value = this.existing?.description ?? "";

    const sourcePath = this.existing?.filePath ?? "";
    const initialRelated = this.existing?.related ?? [];
    const relatedField = createRelatedLinksField(contentEl, this.app, {
      sourcePath,
      initialLinks: initialRelated,
      onOpenLink: (linktext) => openRelatedNote(this.app, linktext, sourcePath, () => this.close()),
      onChange: () => {},
    });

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
      const description = descInput.value.trim();
      try {
        if (this.existing) {
          await this.store.updateTeam(this.existing.id, {
            title,
            description,
            relatedChanges: diffNoteLinks(initialRelated, relatedField.getLinks()),
          });
        } else {
          await this.store.createTeam({
            title,
            description,
            related: relatedField.getLinks(),
            body: bodyInput?.value ?? "",
          });
        }
        this.close();
      } catch (error) {
        new Notice(error instanceof Error ? error.message : "Failed to save team.");
      }
    };

    const actions = contentEl.createDiv({ cls: "minutiae-tracker-modal-actions" });
    if (this.existing) {
      const existing = this.existing;
      const left = actions.createDiv({ cls: "minutiae-tracker-modal-actions-left" });
      addOpenNoteButton(left, this.store, existing.filePath, () => this.close());
      addTwoStepDeleteButton(left, async () => {
        await this.store.deleteEntity("team", existing.id);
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

export class InitiativeModal extends ChoiceModal {
  private readonly existing: Initiative | null;
  private readonly store: TrackerStore;
  private readonly defaultTeamId: string | null;

  constructor(
    app: App,
    store: TrackerStore,
    existing: Initiative | null = null,
    defaultTeamId: string | null = null,
  ) {
    super(app);
    this.store = store;
    this.existing = existing;
    this.defaultTeamId = defaultTeamId;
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

    const row = contentEl.createDiv({ cls: "minutiae-tracker-field-row" });

    const statusField = createField(row, "Status");
    const statusSelect = createChoiceSelect(
      statusField,
      INITIATIVE_STATUS_CHOICES,
      this.existing?.status ?? "active",
    );

    const snapshot = this.store.getSnapshot();
    const resolvedTeam = this.existing
      ? resolveTeamForInitiative(this.existing, snapshot.teams)
      : null;
    const unresolvedTeamRef =
      this.existing && !resolvedTeam && this.existing.teamRef ? this.existing.teamRef : null;
    const currentTeamId = this.existing
      ? (resolvedTeam?.id ?? unresolvedTeamRef ?? "")
      : (this.defaultTeamId ?? "");
    const teamField = createField(row, "Team");
    const teamSelect = createChoiceSelect(
      teamField,
      [
        { value: "", label: "No team", glyph: hierarchyGlyph("none") },
        ...unlinkedChoices(unresolvedTeamRef),
        ...snapshot.teams.map((team) => ({
          value: team.id,
          label: team.title,
          glyph: hierarchyGlyph("team"),
        })),
      ],
      currentTeamId,
    );

    const colorPicker = createColorPickerField(contentEl, {
      initialColor: this.existing?.color ?? null,
      emptyLabel: "None",
      emptyHex: null,
    });

    const descInput = createSummaryInput(contentEl, this.existing?.description);

    const sourcePath = this.existing?.filePath ?? "";
    const initialRelated = this.existing?.related ?? [];
    const relatedField = createRelatedLinksField(contentEl, this.app, {
      sourcePath,
      initialLinks: initialRelated,
      onOpenLink: (linktext) => openRelatedNote(this.app, linktext, sourcePath, () => this.close()),
      onChange: () => {},
    });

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
      const teamId = teamSelect.value || null;
      const description = descInput.value.trim();
      const color = colorPicker.getValue();
      try {
        if (this.existing) {
          await this.store.updateInitiative(this.existing.id, {
            relatedChanges: diffNoteLinks(initialRelated, relatedField.getLinks()),
            title,
            status,
            teamId,
            description,
            color,
          });
        } else {
          await this.store.createInitiative({
            related: relatedField.getLinks(),
            title,
            status,
            teamId,
            description,
            color,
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

export class ProjectModal extends ChoiceModal {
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
    const statusSelect = createChoiceSelect(
      statusField,
      PROJECT_STATUS_CHOICES,
      this.existing?.status ?? this.defaultStatus,
    );

    const initiativeField = createField(row, "Initiative");
    const initiativeColors = new Map(
      snapshot.initiatives.map((initiative) => [initiative.id, resolveInitiativeColor(initiative)]),
    );
    const initiativeSelect = createChoiceSelect(
      initiativeField,
      [
        { value: "", label: "No initiative", glyph: hierarchyGlyph("none") },
        ...unlinkedChoices(unresolvedInitiativeRef),
        ...snapshot.initiatives.map((initiative) => ({
          value: initiative.id,
          label: initiative.title,
          glyph: hierarchyGlyph("initiative"),
          color: initiativeColors.get(initiative.id),
        })),
      ],
      selectedInitiativeId,
    );
    const paintSelectedInitiative = () =>
      setEntityColor(initiativeSelect, initiativeColors.get(initiativeSelect.value) ?? null);
    paintSelectedInitiative();

    const resolveEmptyPreview = (initiativeId: string): { label: string; hex: string | null } => {
      const initiative = snapshot.initiatives.find((item) => item.id === initiativeId) ?? null;
      const hex = initiative ? resolveEntityColorHex(initiative.color) : null;
      if (!hex) return { label: "Inherit", hex: null };
      const preset = initiative ? getEntityColorPreset(initiative.color) : null;
      return { label: `Inherit (${preset?.label ?? hex})`, hex };
    };
    const initialPreview = resolveEmptyPreview(selectedInitiativeId);
    const colorPicker = createColorPickerField(contentEl, {
      initialColor: this.existing?.color ?? null,
      emptyLabel: initialPreview.label,
      emptyHex: initialPreview.hex,
    });
    initiativeSelect.addEventListener("change", () => {
      paintSelectedInitiative();
      const nextPreview = resolveEmptyPreview(initiativeSelect.value);
      colorPicker.setEmptyPreview(nextPreview.label, nextPreview.hex);
    });

    const descInput = createSummaryInput(contentEl, this.existing?.description);

    const sourcePath = this.existing?.filePath ?? "";
    const initialRelated = this.existing?.related ?? [];
    const relatedField = createRelatedLinksField(contentEl, this.app, {
      sourcePath,
      initialLinks: initialRelated,
      onOpenLink: (linktext) => openRelatedNote(this.app, linktext, sourcePath, () => this.close()),
      onChange: () => {},
    });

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
      const color = colorPicker.getValue();
      try {
        if (this.existing) {
          await this.store.updateProject(this.existing.id, {
            relatedChanges: diffNoteLinks(initialRelated, relatedField.getLinks()),
            title,
            status,
            initiativeId,
            description,
            color,
          });
        } else {
          await this.store.createProject({
            related: relatedField.getLinks(),
            title,
            status,
            initiativeId,
            description,
            color,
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

/** Active statuses first, as in the sidebar, then the rest. */
const PROJECT_PICKER_STATUS_ORDER = [
  "progressing",
  "ongoing",
  "paused",
  "planned",
  "completed",
  "canceled",
] as const satisfies readonly ProjectStatus[];

const NO_PROJECT_LABEL = "No project";
/** Rows the project and label lists show at most; typing finds the rest. */
const PICKER_SUGGESTION_LIMIT = 20;

interface ProjectPickerOption {
  /** null means the issue has no project. */
  id: string | null;
  /** Text the input shows once the option is picked. */
  label: string;
  project: Project | null;
  color: string | null;
}

function buildProjectPickerOptions(
  snapshot: Pick<HierarchySnapshot, "initiatives" | "projects">,
  unresolvedProjectRef: string | null,
): ProjectPickerOption[] {
  const options: ProjectPickerOption[] = [{ id: null, label: "", project: null, color: null }];
  if (unresolvedProjectRef) {
    options.push({
      id: unresolvedProjectRef,
      label: `${unresolvedProjectRef} (unlinked)`,
      project: null,
      color: null,
    });
  }
  const projectsByStatus = groupProjectsByStatus(snapshot.projects);
  for (const status of PROJECT_PICKER_STATUS_ORDER) {
    for (const project of projectsByStatus[status]) {
      const initiative = resolveInitiativeForProject(project, snapshot.initiatives);
      options.push({
        id: project.id,
        label: initiative ? `${initiative.title} · ${project.title}` : project.title,
        project,
        color: resolveProjectColor(project, snapshot.initiatives),
      });
    }
  }
  return options;
}

function filterProjectPickerOptions(
  options: readonly ProjectPickerOption[],
  query: string,
): ProjectPickerOption[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [...options];
  return options.filter((option) => {
    if (option.id === null) return NO_PROJECT_LABEL.toLowerCase().includes(needle);
    return option.id.toLowerCase().includes(needle) || option.label.toLowerCase().includes(needle);
  });
}

function renderProjectPickerOption(option: ProjectPickerOption, el: HTMLElement): void {
  el.addClass("minutiae-tracker-suggestion");
  const { project } = option;
  if (project) {
    const { label, tone } = PROJECT_STATUS_META[project.status];
    const dot = appendGlyph(el, statusGlyph(tone));
    dot.setAttribute("role", "img");
    dot.setAttribute("aria-label", label);
  } else {
    appendGlyph(el, hierarchyGlyph("none"));
  }
  setEntityColor(el, option.color);
  el.createSpan({
    cls: "minutiae-tracker-choice-label",
    text: option.id === null ? NO_PROJECT_LABEL : option.label,
  });
}

/** Type-ahead project field; the suggest popover owns arrow keys, Enter and Escape while open. */
class ProjectPickerSuggest extends AbstractInputSuggest<ProjectPickerOption> {
  private pickedOption: ProjectPickerOption;

  constructor(
    app: App,
    private readonly inputEl: HTMLInputElement,
    private readonly pickerOptions: readonly ProjectPickerOption[],
    selectedProjectId: string,
    private readonly onPick: () => void,
  ) {
    super(app, inputEl);
    this.limit = PICKER_SUGGESTION_LIMIT;
    // An id that matches no option falls back to "No project", like a <select> without a match.
    this.pickedOption =
      pickerOptions.find((option) => (option.id ?? "") === selectedProjectId) ?? pickerOptions[0];
    this.showPick();
    inputEl.addEventListener("focus", () => inputEl.select());
    // A typed query that was never picked must not look like the selection.
    inputEl.addEventListener("blur", () => this.showPick());
  }

  private showPick(): void {
    this.setValue(this.pickedOption.label);
    setEntityColor(this.inputEl, this.pickedOption.color);
  }

  getSelectedProjectId(): string | null {
    return this.pickedOption.id;
  }

  protected getSuggestions(query: string): ProjectPickerOption[] {
    if (query !== this.pickedOption.label) {
      return this.recentFirst(filterProjectPickerOptions(this.pickerOptions, query)).slice(
        0,
        PICKER_SUGGESTION_LIMIT,
      );
    }
    // The input still shows the current pick on focus, and the popover highlights the first row,
    // so Enter without typing must keep the pick instead of choosing "No project".
    const picked = this.pickedOption;
    const others = this.pickerOptions.filter((option) => option !== picked);
    return [picked, ...this.recentFirst(others)].slice(0, PICKER_SUGGESTION_LIMIT);
  }

  /** "No project" and an unlinked id stay on top; projects opened lately come next. */
  private recentFirst(options: readonly ProjectPickerOption[]): ProjectPickerOption[] {
    const rank = recentRankOf(this.app);
    const rankOf = ({ project }: ProjectPickerOption) => (project ? rank(project.filePath) : -1);
    return [...options].sort((a, b) => rankOf(a) - rankOf(b));
  }

  renderSuggestion(option: ProjectPickerOption, el: HTMLElement): void {
    renderProjectPickerOption(option, el);
  }

  selectSuggestion(option: ProjectPickerOption): void {
    const changed = option.id !== this.pickedOption.id;
    this.pickedOption = option;
    this.showPick();
    this.close();
    if (changed) this.onPick();
  }
}

interface LabelOption {
  label: string;
  isNew: boolean;
}

/** The typed text always comes first, so Enter adds exactly what was typed. */
class LabelSuggest extends AbstractInputSuggest<LabelOption> {
  constructor(
    app: App,
    inputEl: HTMLInputElement,
    private readonly knownLabels: readonly string[],
    private readonly getColor: (label: string) => string,
    private readonly onPick: (label: string) => void,
  ) {
    super(app, inputEl);
    this.limit = PICKER_SUGGESTION_LIMIT;
  }

  protected getSuggestions(query: string): LabelOption[] {
    const typed = query.trim();
    const needle = typed.toLowerCase();
    const isTyped = (label: string) => label.toLowerCase() === needle;
    const matches = this.knownLabels
      .filter((label) => label.toLowerCase().includes(needle))
      .sort((a, b) => Number(isTyped(b)) - Number(isTyped(a)))
      .map((label) => ({ label, isNew: false }));
    const isNew = typed !== "" && !this.knownLabels.some(isTyped);
    const rows = isNew ? [{ label: typed, isNew }, ...matches] : matches;
    return rows.slice(0, PICKER_SUGGESTION_LIMIT);
  }

  renderSuggestion({ label, isNew }: LabelOption, el: HTMLElement): void {
    el.addClass("minutiae-tracker-suggestion");
    appendGlyph(el, LABEL_GLYPH, this.getColor(label));
    el.createSpan({
      cls: "minutiae-tracker-choice-label",
      text: isNew ? `Add "${label}"` : label,
    });
  }

  selectSuggestion({ label }: LabelOption): void {
    this.onPick(label);
    this.close();
  }
}

export interface IssueModalOptions {
  existing?: Issue | null;
  defaultStatus?: IssueStatus;
  defaultProjectId?: string | null;
  labelColors?: Record<string, string>;
}

const ISSUE_DATE_FIELDS = {
  created: { label: "Created", key: "createdAt" },
  started: { label: "Started", key: "startedAt" },
  completed: { label: "Completed", key: "completedAt" },
} as const satisfies Record<string, { label: string; key: keyof Issue & keyof UpdateIssuePatch }>;
type IssueDateField = keyof typeof ISSUE_DATE_FIELDS;
const ISSUE_DATE_FIELD_NAMES = Object.keys(ISSUE_DATE_FIELDS) as IssueDateField[];

/** `<input type="date">` values, so an untouched field compares equal to the stored date. */
type IssueDateInputs = Record<IssueDateField, string>;

function issueDateInputs(issue: Issue): IssueDateInputs {
  return {
    created: formatDateInputValue(issue.createdAt),
    started: formatDateInputValue(issue.startedAt),
    completed: formatDateInputValue(issue.completedAt),
  };
}

interface IssueEditDraft {
  title: string;
  status: IssueStatus;
  priority: IssuePriority;
  labels: string[];
  projectId: string | null;
  related: string[];
  dates: IssueDateInputs;
}

function isSameStringList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((item, index) => item === b[index]);
}

function isSameIssueDraft(a: IssueEditDraft, b: IssueEditDraft): boolean {
  return (
    a.title === b.title &&
    a.status === b.status &&
    a.priority === b.priority &&
    a.projectId === b.projectId &&
    isSameStringList(a.labels, b.labels) &&
    isSameStringList(a.related, b.related) &&
    ISSUE_DATE_FIELD_NAMES.every((field) => a.dates[field] === b.dates[field])
  );
}

function renderAutoSaveBadge(badge: HTMLElement, status: AutoSaveStatus): void {
  badge.empty();
  badge.className = `minutiae-tracker-save-status is-${status.kind}`;
  badge.title = "";

  if (status.kind === "saving") {
    badge.createSpan({ cls: "minutiae-tracker-spinner" });
    badge.createSpan({ text: "Saving…" });
    return;
  }
  if (status.kind === "pending") {
    badge.createSpan({ cls: "minutiae-tracker-save-dot" });
    badge.createSpan({ text: "Unsaved" });
    return;
  }
  if (status.kind === "invalid") {
    const icon = badge.createSpan({ cls: "minutiae-tracker-save-icon" });
    setIcon(icon, "alert-circle");
    badge.createSpan({ text: status.reason });
    return;
  }
  if (status.kind === "error") {
    const icon = badge.createSpan({ cls: "minutiae-tracker-save-icon" });
    setIcon(icon, "alert-triangle");
    badge.createSpan({ text: "Save failed" });
    badge.title = status.message;
    return;
  }
  const icon = badge.createSpan({ cls: "minutiae-tracker-save-icon" });
  setIcon(icon, "check");
  badge.createSpan({ text: "Saved" });
}

export class IssueModal extends ChoiceModal {
  private readonly store: TrackerStore;
  private readonly existing: Issue | null;
  private readonly defaultStatus: IssueStatus;
  private readonly defaultProjectId: string | null;
  private readonly labelColors: Record<string, string>;
  private onCloseCleanup: (() => void) | null = null;

  constructor(app: App, store: TrackerStore, options: IssueModalOptions = {}) {
    super(app);
    this.store = store;
    this.existing = options.existing ?? null;
    this.defaultStatus = options.defaultStatus ?? DEFAULT_NEW_ISSUE_STATUS;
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

    let headerRight: HTMLElement | null = null;
    if (this.existing) {
      const header = contentEl.createDiv({ cls: "minutiae-tracker-modal-header" });
      header.createEl("h2", { text: "Edit Issue" });
      headerRight = header.createDiv({ cls: "minutiae-tracker-modal-header-right" });
    } else {
      contentEl.createEl("h2", { text: "New Issue" });
    }

    const titleField = createField(contentEl, "Title");
    const titleInput = titleField.createEl("input", {
      type: "text",
      cls: "minutiae-tracker-input",
      placeholder: "Issue title",
      value: this.existing?.title ?? "",
    });

    const row = contentEl.createDiv({ cls: "minutiae-tracker-field-row" });

    const statusField = createField(row, "Status");
    const statusSelect = createChoiceSelect(
      statusField,
      ISSUE_STATUS_CHOICES,
      this.existing?.status ?? this.defaultStatus,
    );

    const priorityField = createField(row, "Priority");
    const prioritySelect = createChoiceSelect(
      priorityField,
      ISSUE_PRIORITY_CHOICES,
      this.existing?.priority ?? "none",
    );

    const projectField = createField(contentEl, "Project");
    const projectInput = projectField.createEl("input", {
      type: "text",
      cls: "minutiae-tracker-input",
      placeholder: `${NO_PROJECT_LABEL} — type to search`,
    });
    let onDraftMutated: () => void = () => {};
    const projectPicker = new ProjectPickerSuggest(
      this.app,
      projectInput,
      buildProjectPickerOptions(snapshot, unresolvedProjectRef),
      selectedProjectId,
      () => onDraftMutated(),
    );

    const labelsField = createField(contentEl, "Labels");
    let currentLabels = [...(this.existing?.labels ?? [])];
    const chipsEl = labelsField.createDiv({ cls: "minutiae-tracker-label-chips" });
    const labelInputRow = labelsField.createDiv({ cls: "minutiae-tracker-label-input-row" });
    const labelInput = labelInputRow.createEl("input", {
      type: "text",
      cls: "minutiae-tracker-input",
      placeholder: "Add label and press Enter",
    });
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
          onDraftMutated();
        });
      }
    };

    const addLabels = (raw: string) => {
      currentLabels = normalizeLabels([...currentLabels, ...raw.split(",")]);
      labelInput.value = "";
      renderChips();
      onDraftMutated();
    };
    const labelSuggest = new LabelSuggest(
      this.app,
      labelInput,
      collectAllLabels(snapshot.issues),
      (label) => getLabelColor(label, this.labelColors),
      addLabels,
    );
    const commitPendingLabels = () => {
      const raw = labelInput.value.trim();
      if (!raw) return;
      addLabels(raw);
      labelSuggest.close();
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

    const sourcePath = this.existing?.filePath ?? "";
    let openRelatedLink = (linktext: string) =>
      openRelatedNote(this.app, linktext, sourcePath, () => this.close());
    const relatedField = createRelatedLinksField(contentEl, this.app, {
      sourcePath,
      initialLinks: this.existing?.related ?? [],
      onOpenLink: (linktext) => openRelatedLink(linktext),
      onChange: () => onDraftMutated(),
    });

    if (this.existing && headerRight) {
      const existing = this.existing;
      let closed = false;
      let deleted = false;
      let deleting = false;
      let openingNote = false;
      let armed = false;
      let lastSavedTitle = existing.title;
      let disarmTimer: ReturnType<typeof setTimeout> | null = null;
      let stored = existing;
      let lastSavedRelated = existing.related;

      const datesRow = contentEl.createDiv({ cls: "minutiae-tracker-field-row" });
      const dateInputs = {} as Record<IssueDateField, HTMLInputElement>;
      const initialDates = issueDateInputs(existing);
      for (const field of ISSUE_DATE_FIELD_NAMES) {
        dateInputs[field] = createField(datesRow, ISSUE_DATE_FIELDS[field].label).createEl(
          "input",
          {
            type: "date",
            cls: "minutiae-tracker-input",
            value: initialDates[field],
          },
        );
      }
      const syncCompletedEnabled = () => {
        dateInputs.completed.disabled = statusSelect.value !== "done";
      };
      syncCompletedEnabled();

      const readDraft = (includePendingLabelInput: boolean): IssueEditDraft => {
        const rawPending = includePendingLabelInput ? labelInput.value.trim() : "";
        const labels = rawPending
          ? normalizeLabels([...currentLabels, ...rawPending.split(",")])
          : [...currentLabels];
        return {
          title: titleInput.value.trim(),
          status: statusSelect.value as IssueStatus,
          priority: prioritySelect.value as IssuePriority,
          labels,
          projectId: projectPicker.getSelectedProjectId(),
          related: relatedField.getLinks(),
          dates: {
            created: dateInputs.created.value,
            started: dateInputs.started.value,
            completed: dateInputs.completed.value,
          },
        };
      };

      const statusBadge = headerRight.createSpan({
        cls: "minutiae-tracker-save-status is-saved",
        attr: { role: "status", "aria-live": "polite" },
      });
      let fieldsSaveStatus: AutoSaveStatus = { kind: "saved" };
      let bodySaveStatus: AutoSaveStatus = { kind: "saved" };
      const renderSaveStatus = () => {
        if (closed) return;
        renderAutoSaveBadge(statusBadge, mergeAutoSaveStatuses([fieldsSaveStatus, bodySaveStatus]));
      };
      renderSaveStatus();

      const autoSaver = new AutoSaveController<IssueEditDraft>({
        initialValue: readDraft(false),
        isEqual: isSameIssueDraft,
        validate: (draft) => (draft.title.length === 0 ? "Title required" : null),
        save: async (draft) => {
          const patch: UpdateIssuePatch = {
            title: draft.title,
            status: draft.status,
            priority: draft.priority,
            labels: draft.labels,
            projectId: draft.projectId,
            relatedChanges: diffNoteLinks(lastSavedRelated, draft.related),
          };
          const storedDates = issueDateInputs(stored);
          for (const field of ISSUE_DATE_FIELD_NAMES) {
            if (draft.dates[field] === storedDates[field]) continue;
            const key = ISSUE_DATE_FIELDS[field].key;
            patch[key] = parseDateInputValue(draft.dates[field], stored[key]);
          }
          const updated = await this.store.updateIssue(existing.id, patch);
          if (!updated) {
            throw new Error("Issue no longer exists.");
          }
          lastSavedTitle = updated.title;
          lastSavedRelated = draft.related;
          stored = updated;

          // A status change can set or clear dates; show them unless the user edited the field meanwhile.
          const updatedDates = issueDateInputs(updated);
          for (const field of ISSUE_DATE_FIELD_NAMES) {
            if (dateInputs[field].value === draft.dates[field]) {
              dateInputs[field].value = updatedDates[field];
            }
          }
          syncCompletedEnabled();
          autoSaver.notifyChange(readDraft(false));
          return { ...draft, dates: updatedDates };
        },
        onStatusChange: (status) => {
          fieldsSaveStatus = status;
          renderSaveStatus();
        },
        onError: (error) => {
          new Notice(error instanceof Error ? error.message : "Failed to save issue.");
        },
      });

      const bodyInput = createField(contentEl, "Description").createEl("textarea", {
        cls: "minutiae-tracker-textarea minutiae-tracker-body-editor",
        placeholder: "Loading note…",
      });
      bodyInput.disabled = true;
      bindMarkdownTextarea(bodyInput);
      let bodySaver: AutoSaveController<string> | null = null;
      void this.store
        .readEntityBody("issue", existing.id)
        .then((loadedBody) => {
          if (closed || deleted) return;
          let storedBody = loadedBody;
          const saver = new AutoSaveController<string>({
            initialValue: loadedBody,
            isEqual: (a, b) => normalizeNoteBody(a) === normalizeNoteBody(b),
            save: async (body) => {
              storedBody = await this.store.updateEntityBody(
                "issue",
                existing.id,
                storedBody,
                body,
              );
            },
            onStatusChange: (status) => {
              bodySaveStatus = status;
              renderSaveStatus();
            },
            onError: (error) => {
              new Notice(error instanceof Error ? error.message : "Failed to save note body.");
            },
          });
          bodySaver = saver;
          bodyInput.value = loadedBody;
          bodyInput.placeholder = "Markdown written to the issue note";
          bodyInput.disabled = false;
          bodyInput.addEventListener("input", () => saver.notifyChange(bodyInput.value));
        })
        .catch((error: unknown) => {
          bodyInput.placeholder = "Could not load the note body.";
          new Notice(error instanceof Error ? error.message : "Failed to load note body.");
        });

      onDraftMutated = () => {
        autoSaver.notifyChange(readDraft(false));
      };

      titleInput.addEventListener("input", onDraftMutated);
      statusSelect.addEventListener("change", () => {
        syncCompletedEnabled();
        onDraftMutated();
      });
      prioritySelect.addEventListener("change", onDraftMutated);
      for (const field of ISSUE_DATE_FIELD_NAMES) {
        dateInputs[field].addEventListener("change", onDraftMutated);
      }

      const actions = contentEl.createDiv({
        cls: "minutiae-tracker-modal-actions is-autosave",
      });
      const left = actions.createDiv({ cls: "minutiae-tracker-modal-actions-left" });
      const deleteBtn = left.createEl("button", {
        cls: "minutiae-tracker-modal-delete-btn",
        attr: {
          type: "button",
          "aria-label": "Delete issue",
          title: "Delete issue (Ctrl+Shift+Backspace)",
        },
      });
      const renderDeleteBtn = () => {
        deleteBtn.empty();
        deleteBtn.toggleClass("is-armed", armed);
        const iconWrap = deleteBtn.createSpan({ cls: "minutiae-tracker-modal-delete-icon" });
        setIcon(iconWrap, "trash");
        if (armed) {
          deleteBtn.createSpan({ text: "Delete?" });
        }
      };
      renderDeleteBtn();

      const right = actions.createDiv({ cls: "minutiae-tracker-modal-actions-right" });
      const openNoteBtn = right.createEl("button", {
        cls: "minutiae-tracker-modal-icon-btn",
        attr: {
          type: "button",
          "aria-label": "Open note",
          title: "Open note",
        },
      });
      setIcon(openNoteBtn, "external-link");
      const openAfterSaving = (open: () => Promise<void>) => {
        if (openingNote || deleting || deleted || closed) return;
        openingNote = true;
        commitPendingLabels();
        const draft = readDraft(false);
        void (async () => {
          try {
            await Promise.all([autoSaver.flush(draft), bodySaver?.flush(bodyInput.value)]);
            if (deleted || deleting || closed) return;
            const status = mergeAutoSaveStatuses([
              autoSaver.getStatus(),
              bodySaver?.getStatus() ?? { kind: "saved" },
            ]);
            if (status.kind !== "saved") {
              if (status.kind === "invalid") {
                new Notice("Title is required.");
                titleInput.focus();
              }
              return;
            }
            await open();
            if (!deleted && !closed) {
              this.close();
            }
          } catch (error) {
            new Notice(error instanceof Error ? error.message : "Failed to open note.");
          } finally {
            openingNote = false;
          }
        })();
      };
      // A saved title change renames the note, so the path is looked up after saving.
      const currentFilePath = () =>
        this.store.getSnapshot().issues.find((issue) => issue.id === existing.id)?.filePath ??
        existing.filePath;
      openNoteBtn.addEventListener("click", () =>
        openAfterSaving(() => this.store.openEntityNote(currentFilePath(), true)),
      );
      openRelatedLink = (linktext) =>
        openAfterSaving(() => this.app.workspace.openLinkText(linktext, currentFilePath(), "tab"));

      const triggerDelete = async () => {
        if (deleting) return;
        deleting = true;
        deleted = true;
        if (disarmTimer !== null) {
          clearTimeout(disarmTimer);
          disarmTimer = null;
        }
        try {
          await Promise.all([autoSaver.cancel(), bodySaver?.cancel()]);
          const removed = await this.store.deleteEntity("issue", existing.id);
          if (removed) {
            new Notice(`Deleted "${titleInput.value.trim() || lastSavedTitle}".`);
          }
          this.close();
        } catch (error) {
          deleting = false;
          deleted = false;
          autoSaver.resume();
          bodySaver?.resume();
          if (!closed) {
            armed = false;
            renderDeleteBtn();
            autoSaver.notifyChange(readDraft(false));
            bodySaver?.notifyChange(bodyInput.value);
          }
          new Notice(error instanceof Error ? error.message : "Failed to delete issue.");
        }
      };

      deleteBtn.addEventListener("click", () => {
        if (!armed) {
          armed = true;
          renderDeleteBtn();
          if (disarmTimer !== null) clearTimeout(disarmTimer);
          disarmTimer = setTimeout(() => {
            disarmTimer = null;
            if (closed || deleting) return;
            armed = false;
            renderDeleteBtn();
          }, 3000);
          return;
        }
        void triggerDelete();
      });

      this.scope.register(null, null, (evt) => {
        if (isDeleteIssueShortcut(evt)) {
          void triggerDelete();
          return false;
        }
      });

      bindSubmitShortcut(contentEl, titleInput, () => {
        if (titleInput.value.trim().length === 0) {
          new Notice("Title is required.");
          titleInput.focus();
          return;
        }
        this.close();
      });

      this.onCloseCleanup = () => {
        closed = true;
        if (disarmTimer !== null) {
          clearTimeout(disarmTimer);
          disarmTimer = null;
        }
        if (deleted) return;
        void bodySaver?.flush(bodyInput.value);
        const draft = readDraft(true);
        if (draft.title.length === 0) {
          new Notice("Title is required; title change was not saved.");
          void autoSaver.flush({ ...draft, title: lastSavedTitle });
          return;
        }
        void autoSaver.flush(draft);
      };

      titleInput.focus();
      return;
    }

    const bodyField = createField(contentEl, "Description (optional)");
    const bodyInput = bodyField.createEl("textarea", {
      cls: "minutiae-tracker-textarea",
      placeholder: "Markdown details written to the issue note",
    });
    bodyInput.rows = 4;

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
      const projectId = projectPicker.getSelectedProjectId();
      try {
        await this.store.createIssue({
          title,
          status,
          priority,
          labels: currentLabels,
          projectId,
          related: relatedField.getLinks(),
          body: bodyInput.value,
        });
        this.close();
      } catch (error) {
        new Notice(error instanceof Error ? error.message : "Failed to save issue.");
      }
    };

    const actions = contentEl.createDiv({ cls: "minutiae-tracker-modal-actions" });
    const right = actions.createDiv({ cls: "minutiae-tracker-modal-actions-right" });
    const cancelBtn = right.createEl("button", { text: "Cancel" });
    cancelBtn.addEventListener("click", () => this.close());
    const saveBtn = right.createEl("button", {
      text: "Create",
      cls: "mod-cta",
    });
    const runSubmit = createSingleFlightSubmit(saveBtn, submit);
    saveBtn.addEventListener("click", runSubmit);

    bindSubmitShortcut(contentEl, titleInput, runSubmit);
    titleInput.focus();
  }

  onClose(): void {
    this.onCloseCleanup?.();
    this.onCloseCleanup = null;
    this.contentEl.empty();
  }
}

export interface CustomViewModalOptions {
  existing?: BoardView | null;
  draft?: Partial<Omit<BoardView, "id">>;
  onSave: (view: Omit<BoardView, "id">, existingId?: string) => Promise<void>;
  onDelete?: (viewId: string) => Promise<void>;
}

export class CustomViewModal extends ChoiceModal {
  private readonly store: TrackerStore;
  private readonly options: CustomViewModalOptions;

  constructor(app: App, store: TrackerStore, options: CustomViewModalOptions) {
    super(app);
    this.store = store;
    this.options = options;
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("minutiae-tracker-modal");

    const existing = this.options.existing ?? null;
    const draft = this.options.draft;
    const snapshot = this.store.getSnapshot();

    let target: BoardViewTarget = existing?.target ?? draft?.target ?? "issues";
    let viewMode: ViewMode = existing?.viewMode ?? draft?.viewMode ?? "kanban";
    const sortField = existing?.sortField ?? draft?.sortField ?? "manual";
    const groupByProject = existing?.groupByProject ?? draft?.groupByProject ?? true;
    const subGroup = existing?.subGroup ?? draft?.subGroup ?? "team";
    let hiddenSet = new Set<string>(existing?.hiddenStatuses ?? draft?.hiddenStatuses ?? []);
    const issueFilters: IssueFilterState = cloneIssueFilters(
      existing?.issueFilters ?? draft?.issueFilters ?? createEmptyIssueFilters(),
    );
    const projectFilters: ProjectFilterState = cloneProjectFilters(
      existing?.projectFilters ?? draft?.projectFilters ?? createEmptyProjectFilters(),
    );

    contentEl.createEl("h2", {
      text: existing ? `Edit View (${existing.name})` : "New Custom View",
    });

    const nameField = createField(contentEl, "View name");
    const nameInput = nameField.createEl("input", {
      type: "text",
      cls: "minutiae-tracker-input",
      placeholder: "e.g. Active Urgent, Ongoing Projects",
      value: existing?.name ?? draft?.name ?? "",
    });

    const topRow = contentEl.createDiv({ cls: "minutiae-tracker-field-row" });

    const targetField = createField(topRow, "Target");
    const targetSelect = createChoiceSelect<BoardViewTarget>(
      targetField,
      [
        { value: "issues", label: "Issues", glyph: iconGlyph("circle-dot") },
        { value: "projects", label: "Projects", glyph: hierarchyGlyph("project") },
      ],
      target,
    );

    const layoutField = createField(topRow, "Layout");
    const layoutSelect = createChoiceSelect<ViewMode>(
      layoutField,
      [
        { value: "kanban", label: "Kanban", glyph: iconGlyph("square-kanban") },
        { value: "list", label: "List", glyph: iconGlyph("list") },
      ],
      viewMode,
    );
    layoutSelect.addEventListener("change", () => {
      viewMode = layoutSelect.value as ViewMode;
    });

    const dynamicArea = contentEl.createDiv({ cls: "minutiae-tracker-view-config" });

    const renderClauseEditor = <T extends string>(
      parent: HTMLElement,
      label: string,
      options: readonly { value: T; label: string }[],
      getClause: () => FilterClause<T> | null,
      setClause: (clause: FilterClause<T> | null) => void,
    ) => {
      const box = parent.createDiv({ cls: "minutiae-tracker-clause-editor" });
      const header = box.createDiv({ cls: "minutiae-tracker-clause-header" });
      header.createSpan({ cls: "minutiae-tracker-field-label", text: label });

      const current = getClause();
      const opSelect = createChoiceSelect<FilterOperator>(
        header,
        [
          { value: "is", label: "is", glyph: iconGlyph("equal") },
          { value: "is_not", label: "is not", glyph: iconGlyph("equal-not") },
        ],
        current?.operator ?? "is",
        "minutiae-tracker-inline-select",
      );

      const selected = new Set<T>(current?.values ?? []);
      const syncClause = () => {
        if (selected.size === 0) {
          setClause(null);
        } else {
          setClause({
            operator: opSelect.value as FilterOperator,
            values: Array.from(selected),
          });
        }
      };
      opSelect.addEventListener("change", syncClause);

      const chipWrap = box.createDiv({ cls: "minutiae-tracker-toggle-chips" });
      if (options.length === 0) {
        chipWrap.createSpan({ cls: "minutiae-tracker-nav-empty", text: "None available" });
        return;
      }

      for (const option of options) {
        const chip = chipWrap.createEl("button", {
          cls: `minutiae-tracker-choice-chip${selected.has(option.value) ? " is-selected" : ""}`,
          text: option.label,
          attr: { type: "button" },
        });
        chip.addEventListener("click", () => {
          if (selected.has(option.value)) {
            selected.delete(option.value);
            chip.removeClass("is-selected");
          } else {
            selected.add(option.value);
            chip.addClass("is-selected");
          }
          syncClause();
        });
      }
    };

    const renderDynamicSection = () => {
      dynamicArea.empty();

      const statusList =
        target === "projects"
          ? PROJECT_STATUSES.map((s) => ({ value: s, label: PROJECT_STATUS_META[s].label }))
          : ISSUE_STATUSES.map((s) => ({ value: s, label: ISSUE_STATUS_META[s].label }));

      const visibleField = createField(dynamicArea, "Visible statuses");
      const visibleChips = visibleField.createDiv({ cls: "minutiae-tracker-toggle-chips" });
      for (const item of statusList) {
        const isVisible = !hiddenSet.has(item.value);
        const btn = visibleChips.createEl("button", {
          cls: `minutiae-tracker-choice-chip${isVisible ? " is-selected" : ""}`,
          text: item.label,
          attr: { type: "button" },
        });
        btn.addEventListener("click", () => {
          if (hiddenSet.has(item.value)) {
            hiddenSet.delete(item.value);
            btn.addClass("is-selected");
          } else {
            hiddenSet.add(item.value);
            btn.removeClass("is-selected");
          }
        });
      }

      const searchField = createField(dynamicArea, "Search filter (optional)");
      const searchInput = searchField.createEl("input", {
        type: "text",
        cls: "minutiae-tracker-input",
        placeholder: "Match text in ID, title, labels...",
        value: target === "projects" ? projectFilters.search : issueFilters.search,
      });
      searchInput.addEventListener("input", () => {
        if (target === "projects") projectFilters.search = searchInput.value;
        else issueFilters.search = searchInput.value;
      });

      const initiativeOptions = [
        { value: "unassigned", label: "No initiative" },
        ...snapshot.initiatives.map((i) => ({ value: i.id, label: i.title })),
      ];
      const teamOptions = [
        { value: "unassigned", label: "No team" },
        ...snapshot.teams.map((a) => ({ value: a.id, label: a.title })),
      ];

      if (target === "issues") {
        renderClauseEditor(
          dynamicArea,
          "Status filter",
          ISSUE_STATUSES.map((s) => ({ value: s, label: ISSUE_STATUS_META[s].label })),
          () => issueFilters.status,
          (c) => {
            issueFilters.status = c;
          },
        );
        renderClauseEditor(
          dynamicArea,
          "Priority filter",
          ISSUE_PRIORITIES.map((p) => ({ value: p, label: ISSUE_PRIORITY_META[p].label })),
          () => issueFilters.priority,
          (c) => {
            issueFilters.priority = c;
          },
        );
        renderClauseEditor(
          dynamicArea,
          "Labels filter",
          collectAllLabels(snapshot.issues).map((l) => ({ value: l, label: l })),
          () => issueFilters.labels,
          (c) => {
            issueFilters.labels = c;
          },
        );
        renderClauseEditor(
          dynamicArea,
          "Project filter",
          [
            { value: "unassigned", label: "No project" },
            ...snapshot.projects.map((p) => ({ value: p.id, label: p.title })),
          ],
          () => issueFilters.project,
          (c) => {
            issueFilters.project = c;
          },
        );
        renderClauseEditor(
          dynamicArea,
          "Initiative filter",
          initiativeOptions,
          () => issueFilters.initiative,
          (c) => {
            issueFilters.initiative = c;
          },
        );
        renderClauseEditor(
          dynamicArea,
          "Team filter",
          teamOptions,
          () => issueFilters.team,
          (c) => {
            issueFilters.team = c;
          },
        );
      } else {
        renderClauseEditor(
          dynamicArea,
          "Status filter",
          PROJECT_STATUSES.map((s) => ({ value: s, label: PROJECT_STATUS_META[s].label })),
          () => projectFilters.status,
          (c) => {
            projectFilters.status = c;
          },
        );
        renderClauseEditor(
          dynamicArea,
          "Initiative filter",
          initiativeOptions,
          () => projectFilters.initiative,
          (c) => {
            projectFilters.initiative = c;
          },
        );
        renderClauseEditor(
          dynamicArea,
          "Team filter",
          teamOptions,
          () => projectFilters.team,
          (c) => {
            projectFilters.team = c;
          },
        );
      }
    };

    targetSelect.addEventListener("change", () => {
      target = targetSelect.value as BoardViewTarget;
      hiddenSet = new Set();
      renderDynamicSection();
    });
    renderDynamicSection();

    const submit = async () => {
      const name = nameInput.value.trim();
      if (!name) {
        new Notice("View name is required.");
        nameInput.focus();
        return;
      }
      const allowedStatuses: readonly string[] =
        target === "projects" ? PROJECT_STATUSES : ISSUE_STATUSES;
      const hiddenStatuses = allowedStatuses.filter((status) => hiddenSet.has(status));

      try {
        await this.options.onSave(
          {
            name,
            target,
            viewMode,
            sortField,
            hiddenStatuses,
            groupByProject,
            subGroup,
            issueFilters: target === "issues" ? cloneIssueFilters(issueFilters) : undefined,
            projectFilters: target === "projects" ? cloneProjectFilters(projectFilters) : undefined,
          },
          existing?.id,
        );
        this.close();
      } catch (error) {
        new Notice(error instanceof Error ? error.message : "Failed to save view.");
      }
    };

    const actions = contentEl.createDiv({ cls: "minutiae-tracker-modal-actions" });
    if (existing && this.options.onDelete) {
      const onDelete = this.options.onDelete;
      const left = actions.createDiv({ cls: "minutiae-tracker-modal-actions-left" });
      addTwoStepDeleteButton(left, async () => {
        await onDelete(existing.id);
        this.close();
      });
    }

    const right = actions.createDiv({ cls: "minutiae-tracker-modal-actions-right" });
    const cancelBtn = right.createEl("button", { text: "Cancel" });
    cancelBtn.addEventListener("click", () => this.close());
    const saveBtn = right.createEl("button", {
      text: existing ? "Save" : "Create",
      cls: "mod-cta",
    });
    const runSubmit = createSingleFlightSubmit(saveBtn, submit);
    saveBtn.addEventListener("click", runSubmit);

    bindSubmitShortcut(contentEl, nameInput, runSubmit);
    nameInput.focus();
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

const SHORTCUT_CATEGORY_LABELS: readonly { key: WorkspaceShortcutCategory; label: string }[] = [
  { key: "create", label: "Create" },
  { key: "view", label: "View & Filter" },
  { key: "scope", label: "Scopes" },
  { key: "navigation", label: "Card & Row Navigation" },
  { key: "item", label: "Selected Item" },
];

function formatShortDate(epochMs: number): string {
  return new Date(epochMs).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

/** Lists issues kept off the Kanban (all done, canceled); follows store updates while open. */
export class IssueArchiveModal extends Modal {
  private unsubscribe: (() => void) | null = null;

  constructor(
    app: App,
    private readonly store: TrackerStore,
    private readonly request: IssueArchiveRequest,
    private readonly onOpenIssue: (issue: Issue) => void,
  ) {
    super(app);
  }

  onOpen(): void {
    this.contentEl.addClass("minutiae-tracker-modal");
    this.contentEl.addClass("minutiae-tracker-archive-modal");
    this.render();
    this.unsubscribe = this.store.subscribe(() => this.render());
  }

  private render(): void {
    const { contentEl } = this;
    const prevScrollTop = contentEl.querySelector(".minutiae-tracker-archive-list")?.scrollTop ?? 0;
    contentEl.empty();
    const issues = this.request.getIssues();
    const label = ISSUE_STATUS_META[this.request.status].label;

    const header = contentEl.createDiv({ cls: "minutiae-tracker-modal-header" });
    const titleWrap = header.createDiv({ cls: "minutiae-tracker-archive-heading" });
    titleWrap.createEl("h2", { text: `${label} issues` });
    titleWrap.createSpan({ cls: "minutiae-tracker-archive-count", text: String(issues.length) });

    if (issues.length === 0) {
      contentEl.createDiv({
        cls: "minutiae-tracker-archive-empty",
        text: `No ${label.toLowerCase()} issues.`,
      });
      return;
    }

    const projects = this.store.getSnapshot().projects;
    const list = contentEl.createDiv({ cls: "minutiae-tracker-archive-list" });
    for (const issue of issues) {
      const row = list.createEl("button", { cls: "minutiae-tracker-archive-row" });
      row.type = "button";
      const main = row.createDiv({ cls: "minutiae-tracker-archive-main" });
      const project = resolveProjectForIssue(issue, projects);
      if (project) {
        main.createDiv({ cls: "minutiae-tracker-card-project", text: project.title });
      }
      main.createDiv({ cls: "minutiae-tracker-archive-title", text: issue.title });
      if (issue.completedAt !== null) {
        row.createSpan({
          cls: "minutiae-tracker-archive-date",
          text: formatShortDate(issue.completedAt),
        });
      }
      row.addEventListener("click", () => this.onOpenIssue(issue));
    }
    list.scrollTop = prevScrollTop;
  }

  onClose(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.contentEl.empty();
  }
}

export class ShortcutHelpModal extends Modal {
  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("minutiae-tracker-modal");
    contentEl.addClass("minutiae-tracker-shortcut-modal");

    this.scope.register(null, null, (evt) => {
      if (resolveWorkspaceShortcut(evt) === "show-help") {
        this.close();
        return false;
      }
    });

    contentEl.createEl("h2", { text: "Keyboard Shortcuts" });

    const scrollArea = contentEl.createDiv({ cls: "minutiae-tracker-shortcut-sections" });

    const globalSection = scrollArea.createDiv({ cls: "minutiae-tracker-shortcut-section" });
    globalSection.createEl("h3", { text: "Global (Anywhere in Obsidian)" });
    globalSection.createDiv({
      cls: "minutiae-tracker-shortcut-note",
      text: "No default global hotkeys are bound. Assign Tracker commands in Settings → Hotkeys.",
    });

    for (const category of SHORTCUT_CATEGORY_LABELS) {
      const entries = WORKSPACE_SHORTCUT_HELP.filter((entry) => entry.category === category.key);
      if (entries.length === 0) continue;
      const section = scrollArea.createDiv({ cls: "minutiae-tracker-shortcut-section" });
      section.createEl("h3", { text: category.label });
      const list = section.createDiv({ cls: "minutiae-tracker-shortcut-list" });
      for (const entry of entries) {
        const row = list.createDiv({ cls: "minutiae-tracker-shortcut-row" });
        row.createSpan({ cls: "minutiae-tracker-shortcut-desc", text: entry.description });
        row.createEl("kbd", { cls: "minutiae-tracker-kbd", text: entry.keys });
      }
    }

    const actions = contentEl.createDiv({ cls: "minutiae-tracker-modal-actions" });
    actions.createDiv({ cls: "minutiae-tracker-modal-actions-left" });
    const right = actions.createDiv({ cls: "minutiae-tracker-modal-actions-right" });
    const closeBtn = right.createEl("button", { text: "Close", cls: "mod-cta" });
    closeBtn.addEventListener("click", () => this.close());
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
