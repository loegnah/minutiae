import { describe, expect, it } from "bun:test";

import {
  type KeyboardEventLike,
  isEditableTarget,
  resolveTabShortcut,
} from "@minutiae/shared/keyboard";

import {
  type SelectedTrackerItem,
  type SelectionLayout,
  TRACKER_GLOBAL_COMMANDS,
  WORKSPACE_SHORTCUT_HELP,
  isDeleteIssueShortcut,
  isInteractiveControlTarget,
  isItemInLayout,
  moveSelection,
  resolveWorkspaceShortcut,
} from "../src/shortcuts";

describe("tracker shortcut registry", () => {
  it("defines unique global command IDs without default Obsidian hotkeys", () => {
    const ids = TRACKER_GLOBAL_COMMANDS.map((cmd) => cmd.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain("open-tracker");

    for (const cmd of TRACKER_GLOBAL_COMMANDS) {
      expect("hotkeys" in cmd).toBe(false);
    }
  });

  it("exposes help entries covering creation, view, scope, navigation, and item actions", () => {
    const categories = new Set(WORKSPACE_SHORTCUT_HELP.map((entry) => entry.category));
    expect(categories).toEqual(new Set(["create", "view", "scope", "navigation", "item"]));
    expect(WORKSPACE_SHORTCUT_HELP.filter((entry) => entry.category === "scope")).toEqual([
      { keys: "1", description: "Go to All Issues", category: "scope" },
      { keys: "2", description: "Go to Projects", category: "scope" },
      { keys: "3", description: "Go to Initiatives", category: "scope" },
      { keys: "]", description: "Next tab", category: "scope" },
      { keys: "[", description: "Previous tab", category: "scope" },
      {
        keys: "Cmd/Ctrl+Shift+]",
        description: "Next tab, even from a text field",
        category: "scope",
      },
      {
        keys: "Cmd/Ctrl+Shift+[",
        description: "Previous tab, even from a text field",
        category: "scope",
      },
      { keys: "Cmd/Ctrl+1–8", description: "Go to tab by position", category: "scope" },
      { keys: "Cmd/Ctrl+9", description: "Go to last tab", category: "scope" },
      { keys: "Cmd/Ctrl+W", description: "Close tab", category: "scope" },
      { keys: "Cmd/Ctrl+[", description: "Back in tab history", category: "scope" },
      { keys: "Cmd/Ctrl+]", description: "Forward in tab history", category: "scope" },
    ]);
    expect(WORKSPACE_SHORTCUT_HELP.some((entry) => entry.keys === "Ctrl+Shift+Backspace")).toBe(
      true,
    );
  });
});

describe("resolveTabShortcut", () => {
  it("resolves Mod+W with Cmd on macOS and Ctrl elsewhere", () => {
    expect(resolveTabShortcut({ key: "w", code: "KeyW", metaKey: true }, true)).toBe("close-tab");
    expect(resolveTabShortcut({ key: "w", code: "KeyW", ctrlKey: true }, false)).toBe("close-tab");
    expect(resolveTabShortcut({ key: "ㅈ", code: "KeyW", metaKey: true }, true)).toBe("close-tab");
    expect(resolveTabShortcut({ key: "w", metaKey: true }, true)).toBe("close-tab");

    expect(resolveTabShortcut({ key: "w", code: "KeyW", ctrlKey: true }, true)).toBeNull();
    expect(resolveTabShortcut({ key: "w", code: "KeyW", metaKey: true }, false)).toBeNull();
    expect(resolveTabShortcut({ key: "w", code: "KeyW" }, true)).toBeNull();
    expect(
      resolveTabShortcut({ key: "W", code: "KeyW", metaKey: true, shiftKey: true }, true),
    ).toBeNull();
    expect(
      resolveTabShortcut({ key: "w", code: "KeyW", metaKey: true, altKey: true }, true),
    ).toBeNull();
  });

  it("keeps Mod+brackets for tab history apart from plain bracket tab cycling", () => {
    const back = { key: "[", code: "BracketLeft" };
    const forward = { key: "]", code: "BracketRight" };
    expect(resolveTabShortcut({ ...back, metaKey: true }, true)).toBe("tab-back");
    expect(resolveTabShortcut({ ...forward, ctrlKey: true }, false)).toBe("tab-forward");
    expect(resolveTabShortcut(back, true)).toBeNull();
    expect(resolveTabShortcut(forward, false)).toBeNull();

    expect(resolveWorkspaceShortcut({ ...back, metaKey: true })).toBeNull();
    expect(resolveWorkspaceShortcut({ ...forward, ctrlKey: true })).toBeNull();
    expect(resolveWorkspaceShortcut(back)).toBe("prev-tab");
  });

  it("resolves Mod+Shift+brackets to tab switching by code, with each bracket combo meaning one action", () => {
    const shiftedBack = { key: "{", code: "BracketLeft", shiftKey: true };
    const shiftedForward = { key: "}", code: "BracketRight", shiftKey: true };
    expect(resolveTabShortcut({ ...shiftedBack, metaKey: true }, true)).toBe("tab-prev");
    expect(resolveTabShortcut({ ...shiftedForward, metaKey: true }, true)).toBe("tab-next");
    expect(resolveTabShortcut({ ...shiftedForward, ctrlKey: true }, false)).toBe("tab-next");
    expect(resolveTabShortcut({ ...shiftedForward, key: "]", metaKey: true }, true)).toBe(
      "tab-next",
    );
    expect(resolveTabShortcut({ key: "{", shiftKey: true, metaKey: true }, true)).toBe("tab-prev");
    expect(resolveTabShortcut({ ...shiftedBack, ctrlKey: true }, true)).toBeNull();
    expect(resolveTabShortcut({ ...shiftedBack, metaKey: true, altKey: true }, true)).toBeNull();

    const resolveBoth = (event: KeyboardEventLike) =>
      [resolveTabShortcut(event, true), resolveWorkspaceShortcut(event)].filter(Boolean);
    expect(resolveBoth({ ...shiftedBack, metaKey: true })).toEqual(["tab-prev"]);
    expect(resolveBoth({ ...shiftedForward, metaKey: true })).toEqual(["tab-next"]);
    expect(resolveBoth({ key: "[", code: "BracketLeft", metaKey: true })).toEqual(["tab-back"]);
    expect(resolveBoth({ key: "]", code: "BracketRight", metaKey: true })).toEqual(["tab-forward"]);
    expect(resolveBoth({ key: "[", code: "BracketLeft" })).toEqual(["prev-tab"]);
    expect(resolveBoth({ key: "]", code: "BracketRight" })).toEqual(["next-tab"]);
    expect(resolveBoth(shiftedBack)).toEqual([]);
  });

  it("resolves Mod+digits to a tab number, apart from the plain digits that switch scope", () => {
    const one = { key: "1", code: "Digit1" };
    expect(resolveTabShortcut({ ...one, metaKey: true }, true)).toBe(1);
    expect(resolveTabShortcut({ key: "9", code: "Digit9", ctrlKey: true }, false)).toBe(9);
    expect(resolveTabShortcut({ key: "&", code: "Digit1", ctrlKey: true }, false)).toBe(1);
    expect(resolveTabShortcut({ key: "2", code: "Numpad2", metaKey: true }, true)).toBe(2);

    expect(resolveTabShortcut({ key: "End", code: "Numpad1", ctrlKey: true }, false)).toBeNull();
    expect(resolveTabShortcut({ key: "0", code: "Digit0", metaKey: true }, true)).toBeNull();
    expect(resolveTabShortcut({ ...one, ctrlKey: true }, true)).toBeNull();
    expect(resolveTabShortcut({ ...one, metaKey: true, shiftKey: true }, true)).toBeNull();
    expect(resolveTabShortcut({ ...one, metaKey: true, altKey: true }, true)).toBeNull();
    expect(resolveTabShortcut(one, true)).toBeNull();
    expect(resolveWorkspaceShortcut({ ...one, metaKey: true })).toBeNull();
    expect(resolveWorkspaceShortcut({ ...one, ctrlKey: true })).toBeNull();
  });
});

describe("resolveWorkspaceShortcut", () => {
  it("resolves single-key and shifted workspace shortcuts by physical code", () => {
    expect(resolveWorkspaceShortcut({ key: "c", code: "KeyC" })).toBe("create-issue");
    expect(resolveWorkspaceShortcut({ key: "P", code: "KeyP", shiftKey: true })).toBe(
      "create-project",
    );
    expect(resolveWorkspaceShortcut({ key: "I", code: "KeyI", shiftKey: true })).toBe(
      "create-initiative",
    );
    expect(resolveWorkspaceShortcut({ key: "V", code: "KeyV", shiftKey: true })).toBe(
      "create-view",
    );
    expect(resolveWorkspaceShortcut({ key: "v", code: "KeyV" })).toBe("toggle-view-mode");
    expect(resolveWorkspaceShortcut({ key: "/", code: "Slash" })).toBe("focus-search");
    expect(resolveWorkspaceShortcut({ key: "?", code: "Slash", shiftKey: true })).toBe("show-help");
    expect(resolveWorkspaceShortcut({ key: "f", code: "KeyF" })).toBe("toggle-filter");
    expect(resolveWorkspaceShortcut({ key: "d", code: "KeyD" })).toBe("toggle-display");
    expect(resolveWorkspaceShortcut({ key: "X", code: "KeyX", shiftKey: true })).toBe(
      "clear-filters",
    );
    expect(resolveWorkspaceShortcut({ key: "1", code: "Digit1" })).toBe("scope-all");
    expect(resolveWorkspaceShortcut({ key: "2", code: "Digit2" })).toBe("scope-projects");
    expect(resolveWorkspaceShortcut({ key: "3", code: "Digit3" })).toBe("scope-initiatives");
    expect(resolveWorkspaceShortcut({ key: "4", code: "Digit4" })).toBeNull();
    expect(resolveWorkspaceShortcut({ key: "]", code: "BracketRight" })).toBe("next-tab");
    expect(resolveWorkspaceShortcut({ key: "[", code: "BracketLeft" })).toBe("prev-tab");
  });

  it("works under Korean IME layouts via physical key codes", () => {
    expect(resolveWorkspaceShortcut({ key: "ㅊ", code: "KeyC" })).toBe("create-issue");
    expect(resolveWorkspaceShortcut({ key: "ㅍ", code: "KeyV" })).toBe("toggle-view-mode");
    expect(resolveWorkspaceShortcut({ key: "ㅇ", code: "KeyD" })).toBe("toggle-display");
    expect(resolveWorkspaceShortcut({ key: "ㅖ", code: "KeyP", shiftKey: true })).toBe(
      "create-project",
    );
    expect(resolveWorkspaceShortcut({ key: "ㅓ", code: "KeyJ" })).toBe("select-next");
    expect(resolveWorkspaceShortcut({ key: "ㄴ", code: "KeyS" })).toBe("change-selected-status");
    expect(resolveWorkspaceShortcut({ key: "ㅔ", code: "KeyP" })).toBe("change-selected-priority");
  });

  it("falls back to key matching when code is omitted and supports non-US question mark and NumpadEnter", () => {
    expect(resolveWorkspaceShortcut({ key: "c" })).toBe("create-issue");
    expect(resolveWorkspaceShortcut({ key: "j" })).toBe("select-next");
    expect(resolveWorkspaceShortcut({ key: "ArrowDown" })).toBe("select-next");
    expect(resolveWorkspaceShortcut({ key: "Enter", code: "NumpadEnter" })).toBe("open-selected");
    expect(resolveWorkspaceShortcut({ key: "?", code: "Minus", shiftKey: true })).toBe("show-help");
  });

  it("resolves Ctrl+Shift+Backspace as delete-selected-issue and guards modifiers, repeat, and IME", () => {
    expect(
      resolveWorkspaceShortcut({
        key: "Backspace",
        code: "Backspace",
        ctrlKey: true,
        shiftKey: true,
      }),
    ).toBe("delete-selected-issue");
    expect(
      resolveWorkspaceShortcut({
        key: "Backspace",
        ctrlKey: true,
        shiftKey: true,
      }),
    ).toBe("delete-selected-issue");
    expect(
      isDeleteIssueShortcut({
        key: "Backspace",
        code: "Backspace",
        ctrlKey: true,
        shiftKey: true,
      }),
    ).toBe(true);
    expect(isDeleteIssueShortcut({ key: "Backspace", code: "Backspace" })).toBe(false);
    expect(isDeleteIssueShortcut({ key: "Backspace", code: "Backspace", shiftKey: true })).toBe(
      false,
    );
    expect(isDeleteIssueShortcut({ key: "Backspace", code: "Backspace", ctrlKey: true })).toBe(
      false,
    );
    expect(
      isDeleteIssueShortcut({
        key: "Backspace",
        code: "Backspace",
        metaKey: true,
        shiftKey: true,
      }),
    ).toBe(false);
    expect(
      isDeleteIssueShortcut({
        key: "Backspace",
        code: "Backspace",
        ctrlKey: true,
        shiftKey: true,
        repeat: true,
      }),
    ).toBe(false);
    expect(
      isDeleteIssueShortcut({
        key: "Backspace",
        code: "Backspace",
        ctrlKey: true,
        shiftKey: true,
        isComposing: true,
      }),
    ).toBe(false);
  });

  it("ignores events with Meta, Ctrl, or Alt modifiers so global hotkeys pass through", () => {
    expect(resolveWorkspaceShortcut({ key: "c", code: "KeyC", metaKey: true })).toBeNull();
    expect(
      resolveWorkspaceShortcut({ key: "I", code: "KeyI", ctrlKey: true, shiftKey: true }),
    ).toBeNull();
    expect(resolveWorkspaceShortcut({ key: "d", code: "KeyD", altKey: true })).toBeNull();
  });

  it("allows key repeat for navigation only and suppresses repeat for actions", () => {
    expect(resolveWorkspaceShortcut({ key: "j", code: "KeyJ", repeat: true })).toBe("select-next");
    expect(resolveWorkspaceShortcut({ key: "ArrowUp", code: "ArrowUp", repeat: true })).toBe(
      "select-prev",
    );
    expect(resolveWorkspaceShortcut({ key: "c", code: "KeyC", repeat: true })).toBeNull();
    expect(resolveWorkspaceShortcut({ key: "Enter", code: "Enter", repeat: true })).toBeNull();
    expect(
      resolveWorkspaceShortcut({ key: "?", code: "Slash", shiftKey: true, repeat: true }),
    ).toBeNull();
  });
});

describe("editable target guards", () => {
  it("identifies inputs, textareas, selects, and contenteditable elements", () => {
    expect(isEditableTarget({ tagName: "INPUT" })).toBe(true);
    expect(isEditableTarget({ tagName: "textarea" })).toBe(true);
    expect(isEditableTarget({ tagName: "SELECT" })).toBe(true);
    expect(isEditableTarget({ tagName: "DIV", isContentEditable: true })).toBe(true);
    expect(
      isEditableTarget({
        tagName: "DIV",
        getAttribute: (name: string) => (name === "contenteditable" ? "true" : null),
      }),
    ).toBe(true);
    expect(isEditableTarget({ tagName: "DIV" })).toBe(false);
    expect(isEditableTarget({ tagName: "BUTTON" })).toBe(false);
    expect(isInteractiveControlTarget({ tagName: "BUTTON" })).toBe(true);
    expect(isInteractiveControlTarget({ tagName: "A" })).toBe(true);
    expect(isInteractiveControlTarget({ tagName: "ARTICLE" })).toBe(false);
  });
});

describe("moveSelection", () => {
  const issue = (id: string): SelectedTrackerItem => ({ kind: "issue", id });

  it("navigates across non-empty Kanban columns and clamps vertical position", () => {
    const layout: SelectionLayout = {
      kind: "columns",
      columns: [[issue("ISS-1"), issue("ISS-2"), issue("ISS-3")], [], [issue("ISS-4")]],
    };

    expect(moveSelection(layout, null, "down")).toEqual(issue("ISS-1"));
    expect(moveSelection(layout, issue("ISS-1"), "down")).toEqual(issue("ISS-2"));
    expect(moveSelection(layout, issue("ISS-3"), "down")).toEqual(issue("ISS-3"));
    expect(moveSelection(layout, issue("ISS-3"), "right")).toEqual(issue("ISS-4"));
    expect(moveSelection(layout, issue("ISS-4"), "left")).toEqual(issue("ISS-1"));
    expect(moveSelection(layout, issue("ISS-1"), "left")).toEqual(issue("ISS-1"));
    expect(moveSelection(layout, issue("ISS-4"), "right")).toEqual(issue("ISS-4"));
    expect(isItemInLayout(layout, issue("ISS-4"))).toBe(true);
    expect(isItemInLayout(layout, issue("ISS-99"))).toBe(false);
  });

  it("keeps left and right inside a Kanban lane and walks a status column across lanes", () => {
    const layout: SelectionLayout = {
      kind: "lanes",
      lanes: [
        [[issue("ISS-1")], [issue("ISS-2")]],
        [[issue("ISS-3")], []],
      ],
    };

    expect(moveSelection(layout, null, "down")).toEqual(issue("ISS-1"));
    expect(moveSelection(layout, issue("ISS-3"), "right")).toEqual(issue("ISS-3"));
    expect(moveSelection(layout, issue("ISS-1"), "right")).toEqual(issue("ISS-2"));
    expect(moveSelection(layout, issue("ISS-1"), "down")).toEqual(issue("ISS-3"));
    expect(moveSelection(layout, issue("ISS-3"), "up")).toEqual(issue("ISS-1"));
    expect(isItemInLayout(layout, issue("ISS-3"))).toBe(true);
  });

  it("navigates list and grid layouts cleanly", () => {
    const listLayout: SelectionLayout = {
      kind: "list",
      items: [issue("ISS-1"), issue("ISS-2")],
    };
    expect(moveSelection(listLayout, null, "down")).toEqual(issue("ISS-1"));
    expect(moveSelection(listLayout, null, "up")).toEqual(issue("ISS-2"));
    expect(moveSelection(listLayout, issue("ISS-1"), "down")).toEqual(issue("ISS-2"));
    expect(moveSelection(listLayout, issue("ISS-2"), "right")).toEqual(issue("ISS-2"));

    const gridLayout: SelectionLayout = {
      kind: "grid",
      items: [
        { kind: "initiative", id: "INI-1" },
        { kind: "initiative", id: "INI-2" },
      ],
    };
    expect(moveSelection(gridLayout, null, "right")).toEqual({ kind: "initiative", id: "INI-1" });
    expect(moveSelection(gridLayout, { kind: "initiative", id: "INI-1" }, "right")).toEqual({
      kind: "initiative",
      id: "INI-2",
    });
    expect(moveSelection(gridLayout, { kind: "initiative", id: "INI-2" }, "left")).toEqual({
      kind: "initiative",
      id: "INI-1",
    });
    expect(moveSelection({ kind: "list", items: [] }, null, "down")).toBeNull();
  });
});
