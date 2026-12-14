import { describe, expect, it } from "bun:test";

import {
  createDefaultBoardView,
  createDefaultBoardViews,
  parseBoardViewState,
  replaceBoardView,
} from "../src/boardView";

describe("parseBoardViewState", () => {
  it("moves settings written before default viewers became views onto the default views", () => {
    const state = parseBoardViewState({
      defaultViewMode: "list",
      hiddenIssueStatuses: ["backlog", "bogus"],
      hiddenProjectStatuses: ["paused"],
      groupIssuesByProject: false,
      views: [
        {
          id: "VIEW-1",
          name: "Mine",
          target: "issues",
          viewMode: "kanban",
          sortField: "priority",
          hiddenStatuses: ["done"],
        },
      ],
    });

    expect(state.defaultViews.issues).toMatchObject({
      id: "default-issues",
      viewMode: "list",
      hiddenStatuses: ["backlog"],
      groupByProject: false,
      subGroup: "area",
    });
    expect(state.defaultViews.projects).toMatchObject({
      id: "default-projects",
      viewMode: "list",
      hiddenStatuses: ["paused"],
    });
    expect(state.views).toEqual([
      expect.objectContaining({
        id: "VIEW-1",
        sortField: "priority",
        hiddenStatuses: ["done"],
        groupByProject: false,
        subGroup: "area",
      }),
    ]);
  });

  it("prefers stored default views and falls back per field on invalid values", () => {
    const state = parseBoardViewState({
      defaultViewMode: "list",
      defaultViews: {
        issues: { viewMode: "kanban", subGroup: "initiative", sortField: "nope" },
      },
    });

    expect(state.defaultViews.issues).toMatchObject({
      viewMode: "kanban",
      subGroup: "initiative",
      sortField: "manual",
    });
    expect(state.defaultViews.projects.viewMode).toBe("list");
  });

  it("drops saved views that have no id or reuse a built-in id", () => {
    const state = parseBoardViewState({
      views: [{ name: "No id" }, { id: "default-issues", target: "issues" }, { id: "VIEW-2" }],
    });
    expect(state.views.map((view) => view.id)).toEqual(["VIEW-2"]);
  });
});

describe("replaceBoardView", () => {
  it("routes built-in ids to the default slot and other ids to saved views", () => {
    const initial = { defaultViews: createDefaultBoardViews(), views: [] };
    const withDefault = replaceBoardView(initial, {
      ...createDefaultBoardView("issues"),
      subGroup: "none",
    });
    expect(withDefault.defaultViews.issues.subGroup).toBe("none");
    expect(withDefault.views).toEqual([]);

    const saved = { ...createDefaultBoardView("projects"), id: "VIEW-1", name: "Saved" };
    const withSaved = replaceBoardView(withDefault, saved);
    expect(withSaved.views).toEqual([saved]);
    expect(withSaved.defaultViews.projects.id).toBe("default-projects");
  });
});
