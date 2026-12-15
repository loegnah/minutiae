import type {
  TrackerApi,
  TrackerEntityRef,
  TrackerIssueFilter,
  TrackerIssueSummary,
} from "@minutiae/shared/trackerApi";

import { ISSUE_STATUSES, type Issue, type IssueStatus, type TrackerSnapshot } from "./model";
import { compareIssuesManual, resolveIssueAncestry } from "./query";
import type { TrackerStore } from "./store";

const DEFAULT_ISSUE_STATUS: IssueStatus = "progressing";

/** A hand-written timestamp outside the Date range becomes null instead of failing the whole list. */
function toIsoOrNull(epochMs: number | null): string | null {
  if (epochMs === null) return null;
  const date = new Date(epochMs);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function toRef(entity: { id: string; title: string } | null): TrackerEntityRef | null {
  return entity ? { id: entity.id, title: entity.title } : null;
}

function parseIssueStatus(value: string | undefined): IssueStatus {
  if (value === undefined) return DEFAULT_ISSUE_STATUS;
  if ((ISSUE_STATUSES as readonly string[]).includes(value)) return value as IssueStatus;
  throw new Error(`Unknown issue status "${value}". Use one of: ${ISSUE_STATUSES.join(", ")}.`);
}

function summarizeIssue(issue: Issue, snapshot: TrackerSnapshot): TrackerIssueSummary {
  const ancestry = resolveIssueAncestry(issue, snapshot);
  return {
    id: issue.id,
    title: issue.title,
    status: issue.status,
    priority: issue.priority,
    labels: [...issue.labels],
    project: toRef(ancestry.project),
    initiative: toRef(ancestry.initiative),
    area: toRef(ancestry.area),
    createdAt: toIsoOrNull(issue.createdAt),
    startedAt: toIsoOrNull(issue.startedAt),
    completedAt: toIsoOrNull(issue.completedAt),
    filePath: issue.filePath,
  };
}

export function createTrackerApi(store: TrackerStore): TrackerApi {
  return {
    version: 1,
    issueStatuses: ISSUE_STATUSES,
    listIssues(filter: TrackerIssueFilter = {}) {
      const status = parseIssueStatus(filter.status);
      const snapshot = store.getSnapshot();
      return snapshot.issues
        .filter((issue) => issue.status === status)
        .sort(compareIssuesManual)
        .map((issue) => summarizeIssue(issue, snapshot));
    },
    async getIssue(id: string) {
      const snapshot = store.getSnapshot();
      const issue = snapshot.issues.find((item) => item.id === id);
      if (!issue) return null;
      return { ...summarizeIssue(issue, snapshot), body: await store.readIssueBody(id) };
    },
  };
}
