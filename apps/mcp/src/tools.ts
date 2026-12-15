import {
  TRACKER_PLUGIN_ID,
  type TrackerApi,
  type TrackerIssueSummary,
} from "@minutiae/shared/trackerApi";
import type { App } from "obsidian";

import { type McpTool, textResult } from "./protocol";

export const TRACKER_NOT_ENABLED_MESSAGE =
  "Minutiae Tracker plugin is not enabled in this vault. Enable it in Obsidian and try again.";

export type TrackerApiLookup = () => TrackerApi | null;
/** Vault-relative path to an absolute one; null when the vault is not on a local disk. */
export type AbsolutePathResolver = (vaultPath: string) => string | null;

const ISSUE_FIELDS_DESCRIPTION =
  "Fields: filePath is relative to the vault; absolutePath is the note on disk. " +
  "createdAt, startedAt, and completedAt are ISO 8601 UTC or null when the note has no record " +
  "(startedAt is set when work first starts, completedAt only while status is done).";

/** `app.plugins` is not in the public Obsidian API, so a missing piece means "not enabled". */
export function findTrackerApi(app: App): TrackerApi | null {
  const plugins = (app as unknown as { plugins?: { getPlugin(id: string): unknown } }).plugins;
  const tracker = plugins?.getPlugin(TRACKER_PLUGIN_ID) as { api?: TrackerApi } | null | undefined;
  return tracker?.api?.version === 1 ? tracker.api : null;
}

function toJsonText(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

export function createTrackerTools(
  lookup: TrackerApiLookup,
  resolveAbsolutePath: AbsolutePathResolver,
): McpTool[] {
  const withAbsolutePath = <T extends TrackerIssueSummary>(issue: T) => ({
    ...issue,
    absolutePath: resolveAbsolutePath(issue.filePath),
  });
  const statuses = lookup()?.issueStatuses;
  return [
    {
      name: "list_issues",
      description:
        "List Minutiae Tracker issues with one status (default: progressing, the issues in progress). " +
        "Each issue has its project, initiative, area, priority, labels, and timestamps. " +
        "Call get_issue for the note body. " +
        ISSUE_FIELDS_DESCRIPTION,
      inputSchema: {
        type: "object",
        properties: {
          status: {
            type: "string",
            description: "Issue status to list. Default: progressing.",
            ...(statuses ? { enum: [...statuses] } : {}),
          },
        },
      },
      async call(args) {
        const api = lookup();
        if (!api) return textResult(TRACKER_NOT_ENABLED_MESSAGE, true);
        const status = typeof args.status === "string" ? args.status : undefined;
        return textResult(toJsonText(api.listIssues({ status }).map(withAbsolutePath)));
      },
    },
    {
      name: "get_issue",
      description:
        "Get one Minutiae Tracker issue by id with the same fields as list_issues plus body: " +
        "the note's Markdown after the frontmatter, or an empty string when the note has no text. " +
        ISSUE_FIELDS_DESCRIPTION,
      inputSchema: {
        type: "object",
        properties: { id: { type: "string", description: "Issue id, for example ISS-12." } },
        required: ["id"],
      },
      async call(args) {
        const api = lookup();
        if (!api) return textResult(TRACKER_NOT_ENABLED_MESSAGE, true);
        if (typeof args.id !== "string" || args.id === "") {
          return textResult('"id" must be a non-empty string.', true);
        }
        const issue = await api.getIssue(args.id);
        if (!issue) return textResult(`No issue with id "${args.id}".`, true);
        return textResult(toJsonText(withAbsolutePath(issue)));
      },
    },
  ];
}
