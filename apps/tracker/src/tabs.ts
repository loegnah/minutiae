import type { TabScopes } from "@minutiae/shared/tabs";

import type { BoardView, TrackerSnapshot } from "./model";
import type { TrackerScope } from "./query";

export function trackerScopeKey(scope: TrackerScope): string {
  if (scope.kind === "initiative") return `initiative:${scope.initiativeId}`;
  if (scope.kind === "team") return `team:${scope.teamId}`;
  if (scope.kind === "project") return `project:${scope.projectId}`;
  if (scope.kind === "view") return `view:${scope.viewId}`;
  return scope.kind;
}

function parseScope(raw: unknown): TrackerScope | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  switch (value.kind) {
    case "all":
    case "initiatives":
    case "teams":
    case "projects":
      return { kind: value.kind };
    case "initiative":
      return typeof value.initiativeId === "string"
        ? { kind: "initiative", initiativeId: value.initiativeId }
        : null;
    case "team":
      return typeof value.teamId === "string" ? { kind: "team", teamId: value.teamId } : null;
    case "project":
      return typeof value.projectId === "string"
        ? { kind: "project", projectId: value.projectId }
        : null;
    case "view":
      return typeof value.viewId === "string" ? { kind: "view", viewId: value.viewId } : null;
    default:
      return null;
  }
}

export const trackerScopes: TabScopes<TrackerScope> = {
  initial: { kind: "all" },
  key: trackerScopeKey,
  parse: parseScope,
};

export function scopeIcon(scope: TrackerScope): string {
  if (scope.kind === "all") return "layers";
  if (scope.kind === "projects" || scope.kind === "project") return "box";
  if (scope.kind === "view") return "list-filter";
  if (scope.kind === "teams" || scope.kind === "team") return "users";
  return "target";
}

export function isScopeAvailable(
  scope: TrackerScope,
  snapshot: TrackerSnapshot,
  views: readonly BoardView[],
): boolean {
  if (scope.kind === "initiative") {
    return snapshot.initiatives.some((item) => item.id === scope.initiativeId);
  }
  if (scope.kind === "project")
    return snapshot.projects.some((item) => item.id === scope.projectId);
  if (scope.kind === "team") return snapshot.teams.some((item) => item.id === scope.teamId);
  if (scope.kind === "view") return views.some((view) => view.id === scope.viewId);
  return true;
}

export function resolveScopeTitle(
  scope: TrackerScope,
  snapshot: TrackerSnapshot,
  views: readonly BoardView[],
): string {
  switch (scope.kind) {
    case "all":
      return "All Issues";
    case "projects":
      return "Projects";
    case "initiatives":
      return "Initiatives";
    case "teams":
      return "Teams";
    case "team":
      return snapshot.teams.find((item) => item.id === scope.teamId)?.title ?? scope.teamId;
    case "initiative":
      return (
        snapshot.initiatives.find((item) => item.id === scope.initiativeId)?.title ??
        scope.initiativeId
      );
    case "project":
      return (
        snapshot.projects.find((item) => item.id === scope.projectId)?.title ?? scope.projectId
      );
    case "view":
      return views.find((view) => view.id === scope.viewId)?.name ?? scope.viewId;
  }
}
