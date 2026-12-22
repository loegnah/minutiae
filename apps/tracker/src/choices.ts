import {
  INITIATIVE_STATUSES,
  INITIATIVE_STATUS_META,
  ISSUE_PRIORITIES,
  ISSUE_PRIORITY_META,
  ISSUE_STATUSES,
  ISSUE_STATUS_META,
  type InitiativeStatus,
  type IssuePriority,
  type IssueSortField,
  type IssueStatus,
  PROJECT_STATUSES,
  PROJECT_STATUS_META,
  type ProjectStatus,
  type StatusTone,
} from "./model";

/** One element drawn by CSS, or an Obsidian icon when `icon` is set. */
export interface ChoiceGlyph {
  className: string;
  icon?: string;
}

/** One row of a dropdown or menu. */
export interface Choice<T extends string = string> {
  value: T;
  label: string;
  glyph?: ChoiceGlyph;
  /** Colors the glyph, for entities and labels that have their own color. */
  color?: string | null;
}

export type HierarchyGlyphKind = "area" | "initiative" | "project" | "none";

export function statusGlyph(tone: StatusTone): ChoiceGlyph {
  return { className: `minutiae-tracker-status-dot is-tone-${tone}` };
}

export function priorityGlyph(priority: IssuePriority): ChoiceGlyph {
  return { className: `minutiae-tracker-priority-icon is-${priority}` };
}

export function hierarchyGlyph(kind: HierarchyGlyphKind): ChoiceGlyph {
  return { className: `minutiae-tracker-lane-glyph is-kind-${kind}` };
}

export function iconGlyph(icon: string): ChoiceGlyph {
  return { className: "minutiae-tracker-choice-icon", icon };
}

export const LABEL_GLYPH: ChoiceGlyph = { className: "minutiae-tracker-label-dot" };

function statusChoices<T extends string>(
  statuses: readonly T[],
  meta: Record<T, { label: string; tone: StatusTone }>,
): readonly Choice<T>[] {
  return statuses.map((status) => ({
    value: status,
    label: meta[status].label,
    glyph: statusGlyph(meta[status].tone),
  }));
}

export const ISSUE_STATUS_CHOICES = statusChoices<IssueStatus>(ISSUE_STATUSES, ISSUE_STATUS_META);
export const PROJECT_STATUS_CHOICES = statusChoices<ProjectStatus>(
  PROJECT_STATUSES,
  PROJECT_STATUS_META,
);
export const INITIATIVE_STATUS_CHOICES = statusChoices<InitiativeStatus>(
  INITIATIVE_STATUSES,
  INITIATIVE_STATUS_META,
);

export const ISSUE_PRIORITY_CHOICES: readonly Choice<IssuePriority>[] = ISSUE_PRIORITIES.map(
  (priority) => ({
    value: priority,
    label: ISSUE_PRIORITY_META[priority].label,
    glyph: priorityGlyph(priority),
  }),
);

export const ISSUE_PRIORITY_SHORT_CHOICES: readonly Choice<IssuePriority>[] =
  ISSUE_PRIORITY_CHOICES.map((choice) => ({
    ...choice,
    label: ISSUE_PRIORITY_META[choice.value].shortLabel,
  }));

export const ISSUE_SORT_CHOICES: readonly Choice<IssueSortField>[] = [
  { value: "manual", label: "Sort: Status & manual", glyph: iconGlyph("grip-vertical") },
  { value: "priority", label: "Sort: Priority", glyph: iconGlyph("signal") },
  { value: "title", label: "Sort: Title", glyph: iconGlyph("arrow-down-a-z") },
  { value: "updated", label: "Sort: Recently updated", glyph: iconGlyph("clock") },
];
