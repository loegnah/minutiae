import {
  type ChangeSpec,
  EditorSelection,
  EditorState,
  type Extension,
  StateField,
  type Transaction,
} from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, WidgetType } from "@codemirror/view";
import { findNoteBodyStart } from "@minutiae/shared/noteBody";

import { type KeyFenceRange, findKeyFenceRanges } from "./keyDocument";

const KEY_OBJECT_FRONTMATTER = /^mnt_object:[ \t]*key[ \t]*$/m;
const HIDDEN_PREVIEW_CODE_SELECTOR =
  "pre > code.language-key-account, pre > code.language-key-api, pre > code.language-env";

class HiddenKeyFenceWidget extends WidgetType {
  override eq(): boolean {
    return true;
  }

  override get estimatedHeight(): number {
    return 0;
  }

  override ignoreEvent(): boolean {
    return true;
  }

  toDOM(): HTMLElement {
    const el = document.createElement("div");
    el.className = "atlas-key-hidden-fence";
    el.setAttribute("aria-hidden", "true");
    return el;
  }
}

const hiddenFenceWidget = new HiddenKeyFenceWidget();

interface KeyFenceState {
  active: boolean;
  ranges: readonly KeyFenceRange[];
  decorations: DecorationSet;
  atomic: DecorationSet;
}

const EMPTY_STATE: KeyFenceState = {
  active: false,
  ranges: [],
  decorations: Decoration.none,
  atomic: Decoration.none,
};

/** Checks frontmatter directly so cold-start Key notes hide fences before ObjectIndex finishes. */
export function hasKeyObjectFrontmatter(text: string): boolean {
  const bodyStart = findNoteBodyStart(text);
  if (bodyStart === 0) return false;
  return KEY_OBJECT_FRONTMATTER.test(text.slice(0, bodyStart));
}

function buildFenceState(docText: string, active: boolean): KeyFenceState {
  if (!active) return EMPTY_STATE;
  const ranges = findKeyFenceRanges(docText);
  if (ranges.length === 0) {
    return { active: true, ranges, decorations: Decoration.none, atomic: Decoration.none };
  }
  const decorations = Decoration.set(
    ranges.map((range) =>
      Decoration.replace({ block: true, widget: hiddenFenceWidget }).range(range.from, range.to),
    ),
  );
  const atomic = Decoration.set(
    ranges.map((range) => Decoration.replace({}).range(range.from, range.guardTo)),
  );
  return { active: true, ranges, decorations, atomic };
}

function isUserEdit(tr: Transaction): boolean {
  return tr.isUserEvent("input") || tr.isUserEvent("delete") || tr.isUserEvent("move");
}

function needsLeadingNewline(doc: EditorState["doc"], pos: number): boolean {
  if (pos === 0) return false;
  return doc.sliceString(pos - 1, pos) !== "\n";
}

function touchesGuardedRanges(
  fromA: number,
  toA: number,
  insertedLength: number,
  doc: EditorState["doc"],
  ranges: readonly KeyFenceRange[],
): boolean {
  for (const range of ranges) {
    if (fromA < range.guardTo && toA > range.from) return true;
    if (fromA === toA && fromA >= range.from && fromA < range.guardTo) return true;
    if (
      fromA === toA &&
      insertedLength > 0 &&
      fromA === range.guardTo &&
      needsLeadingNewline(doc, range.guardTo)
    ) {
      return true;
    }
  }
  return false;
}

function rewriteGuardedChange(
  fromA: number,
  toA: number,
  inserted: string,
  doc: EditorState["doc"],
  ranges: readonly KeyFenceRange[],
): { specs: ChangeSpec[]; cursorAnchor: number | null } {
  if (fromA === toA) {
    for (const range of ranges) {
      if (fromA >= range.from && fromA < range.guardTo) {
        if (!inserted) return { specs: [], cursorAnchor: range.guardTo };
        const prefix = needsLeadingNewline(doc, range.guardTo) ? "\n\n" : "";
        return {
          specs: [{ from: range.guardTo, to: range.guardTo, insert: prefix + inserted }],
          cursorAnchor: range.guardTo + prefix.length + inserted.length,
        };
      }
      if (fromA === range.guardTo && inserted && needsLeadingNewline(doc, range.guardTo)) {
        const text = `\n\n${inserted}`;
        return {
          specs: [{ from: range.guardTo, to: range.guardTo, insert: text }],
          cursorAnchor: range.guardTo + text.length,
        };
      }
    }
    return { specs: [{ from: fromA, to: toA, insert: inserted }], cursorAnchor: null };
  }

  const visibleSegments: { from: number; to: number }[] = [];
  let cursor = fromA;
  let lastSkippedGuardTo: number | null = null;

  for (const range of ranges) {
    if (range.guardTo <= cursor) continue;
    if (range.from >= toA) break;
    if (range.from > cursor) {
      visibleSegments.push({ from: cursor, to: range.from });
    }
    cursor = Math.max(cursor, Math.min(toA, range.guardTo));
    lastSkippedGuardTo = range.guardTo;
  }
  if (cursor < toA) {
    visibleSegments.push({ from: cursor, to: toA });
  }

  if (visibleSegments.length === 0) {
    const anchor = lastSkippedGuardTo ?? toA;
    if (!inserted) return { specs: [], cursorAnchor: anchor };
    const prefix = needsLeadingNewline(doc, anchor) ? "\n\n" : "";
    return {
      specs: [{ from: anchor, to: anchor, insert: prefix + inserted }],
      cursorAnchor: anchor + prefix.length + inserted.length,
    };
  }

  // Place replacement text in the segment after the last hidden block (typically the visible memo),
  // falling back to the last visible segment when all hidden blocks are after the selection.
  const insertIndex = visibleSegments.length - 1;
  let removedBeforeInsert = 0;
  let cursorAnchor = visibleSegments[insertIndex].from;
  const specs: ChangeSpec[] = visibleSegments.map((segment, index) => {
    if (index < insertIndex) {
      removedBeforeInsert += segment.to - segment.from;
      return { from: segment.from, to: segment.to };
    }
    if (index === insertIndex) {
      const prefix =
        inserted && lastSkippedGuardTo === segment.from && needsLeadingNewline(doc, segment.from)
          ? "\n\n"
          : "";
      const text = prefix + inserted;
      cursorAnchor = segment.from - removedBeforeInsert + text.length;
      return text
        ? { from: segment.from, to: segment.to, insert: text }
        : { from: segment.from, to: segment.to };
    }
    return { from: segment.from, to: segment.to };
  });
  return { specs, cursorAnchor };
}

/**
 * Hides `key-account`, `key-api`, and `env` fences in Obsidian's native CM6 editor for Key notes
 * and protects those hidden blocks from accidental user deletion (Backspace / Cmd+A).
 */
export function createKeyFenceHiderExtension(
  isKeyState: (state: EditorState) => boolean = (state) =>
    hasKeyObjectFrontmatter(state.doc.toString()),
): Extension {
  const field = StateField.define<KeyFenceState>({
    create(state) {
      return buildFenceState(state.doc.toString(), isKeyState(state));
    },
    update(value, tr) {
      const active = isKeyState(tr.state);
      if (!tr.docChanged && active === value.active) return value;
      return buildFenceState(tr.state.doc.toString(), active);
    },
    provide(self) {
      return [
        EditorView.decorations.from(self, (value) => value.decorations),
        EditorView.atomicRanges.of((view) => view.state.field(self).atomic),
      ];
    },
  });

  const guard = EditorState.transactionFilter.of((tr) => {
    if (!tr.docChanged || !isUserEdit(tr)) return tr;
    const state = tr.startState.field(field, false);
    if (!state?.active || state.ranges.length === 0) return tr;

    let touched = false;
    tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
      if (
        !touched &&
        touchesGuardedRanges(fromA, toA, inserted.length, tr.startState.doc, state.ranges)
      ) {
        touched = true;
      }
    });
    if (!touched) return tr;

    const specs: ChangeSpec[] = [];
    let fallbackAnchor: number | null = null;
    tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
      const rewritten = rewriteGuardedChange(
        fromA,
        toA,
        inserted.toString(),
        tr.startState.doc,
        state.ranges,
      );
      specs.push(...rewritten.specs);
      if (rewritten.cursorAnchor !== null) fallbackAnchor = rewritten.cursorAnchor;
    });

    if (specs.length === 0) {
      if (fallbackAnchor !== null) {
        return { selection: EditorSelection.cursor(fallbackAnchor) };
      }
      return [];
    }
    if (fallbackAnchor !== null) {
      return {
        changes: specs,
        selection: EditorSelection.cursor(fallbackAnchor),
        sequential: false,
      };
    }
    return { changes: specs, sequential: false };
  });

  return [field, guard];
}

/** Hides rendered credential codeblocks in Reading View for Key notes while keeping memo blocks visible. */
export function hideKeyFenceBlocksInPreview(container: HTMLElement): void {
  const matches = container.querySelectorAll(HIDDEN_PREVIEW_CODE_SELECTOR);
  for (const code of Array.from(matches)) {
    const pre = code.parentElement;
    if (!pre) continue;
    pre.classList.add("atlas-key-hidden-block");
    if (container.children.length === 1 && container.firstElementChild === pre) {
      container.classList.add("atlas-key-hidden-block");
    }
  }
}
