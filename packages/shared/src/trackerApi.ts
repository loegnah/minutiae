export const TRACKER_PLUGIN_ID = "minutiae-tracker";

export interface TrackerEntityRef {
  id: string;
  title: string;
}

export interface TrackerIssueSummary {
  id: string;
  title: string;
  status: string;
  priority: string;
  labels: string[];
  project: TrackerEntityRef | null;
  initiative: TrackerEntityRef | null;
  area: TrackerEntityRef | null;
  /** ISO 8601 in UTC; null when the note has no value. */
  createdAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  filePath: string;
}

export interface TrackerIssueDetail extends TrackerIssueSummary {
  body: string;
}

export interface TrackerIssueFilter {
  status?: string;
}

/** What `minutiae-tracker` exposes as `plugin.api` for other plugins; values are plain JSON. */
export interface TrackerApi {
  readonly version: 1;
  readonly issueStatuses: readonly string[];
  /** Throws on a status outside `issueStatuses`. */
  listIssues(filter?: TrackerIssueFilter): TrackerIssueSummary[];
  getIssue(id: string): Promise<TrackerIssueDetail | null>;
}
