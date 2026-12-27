import { isInSecretsFolder } from "@minutiae/shared/objectFolders";
import { MINUTIAE_OBJECT_TYPES } from "@minutiae/shared/objectTypes";
import { MarkdownView, setIcon } from "obsidian";
import type { App } from "obsidian";

import type { ObjectGraph } from "../objectGraph";
import type { AtlasObject, ObjectIndex } from "../objectIndex";
import { TYPE_SCHEMAS } from "../schema";
import {
  type AtlasLayout,
  type LayoutContext,
  type PageActions,
  type PreparedPage,
  createCleanupRegistry,
} from "./context";
import type { ExpandedBodies } from "./expandedBodies";
import { layoutFor } from "./layouts";
import type { NoteLines } from "./noteLines";
import {
  ABOVE_CLASS,
  BELOW_CLASS,
  TABBAR_HOST_CLASS,
  WIDE_PAGE_CLASS,
  rootClasses,
} from "./pageClasses";
import type { PageWidth } from "./pageWidth";
import {
  SecretMoveQueue,
  createSecretToggle,
  isSecretOnlyMove,
  syncSecretToggle,
} from "./secretToggle";
import { createWidthToggle, syncWidthToggle } from "./widthToggle";

type ViewMode = "source" | "preview";

/** Events come in bursts (a vault scan, a rename); one pass handles them all. */
const REFRESH_DELAY_MS = 40;
const MAX_MISSING_SIZER_RETRIES = 10;

interface MountedPage {
  path: string;
  /** Mutable copy shared with rendered closures so secret moves keep live paths without rerendering. */
  object: AtlasObject;
  mode: ViewMode;
  /** The key of the page as drawn; a refresh with the same key leaves the page alone. */
  key: string;
  above: HTMLElement;
  below: HTMLElement;
  rootClasses: string[];
  widthToggle: HTMLElement | null;
  secretToggle: HTMLElement | null;
  secretMoves: SecretMoveQueue;
  cleanup: ReturnType<typeof createCleanupRegistry>;
  observers: MutationObserver[];
  /** A refresh is waiting for the focused input inside the page to lose focus. */
  refreshDeferred: boolean;
}

function isAtlasContainer(element: Element | null): boolean {
  return (
    !!element &&
    (element.hasClass(ABOVE_CLASS) ||
      element.hasClass(BELOW_CLASS) ||
      element.hasClass(TABBAR_HOST_CLASS))
  );
}

// The only place that knows Obsidian's editor and reading-view DOM.
function findSizer(view: MarkdownView, mode: ViewMode): HTMLElement | null {
  const selector =
    mode === "preview"
      ? ".markdown-reading-view .markdown-preview-sizer"
      : ".markdown-source-view .cm-sizer";
  return view.contentEl.querySelector<HTMLElement>(selector);
}

function childWithClass(parent: HTMLElement, className: string): HTMLElement | null {
  return parent.querySelector<HTMLElement>(`:scope > .${className}`);
}

function placeAbove(sizer: HTMLElement, element: HTMLElement): void {
  const anchor =
    childWithClass(sizer, "inline-title") ??
    Array.from(sizer.children).find((child) => !isAtlasContainer(child)) ??
    null;
  if (element.parentElement === sizer && element.nextElementSibling === anchor) return;
  sizer.insertBefore(element, anchor);
}

function placeBelow(sizer: HTMLElement, mode: ViewMode, element: HTMLElement): void {
  // Obsidian puts embedded backlinks after the editor; the page goes in front of them.
  const anchor =
    mode === "preview"
      ? childWithClass(sizer, "mod-footer")
      : childWithClass(sizer, "cm-contentContainer");
  if (mode === "source" && anchor) {
    if (element.parentElement === sizer && element.previousElementSibling === anchor) return;
    anchor.after(element);
    return;
  }
  if (element.parentElement === sizer && element.nextElementSibling === anchor) return;
  sizer.insertBefore(element, anchor);
}

function changesOnlyAtlasNodes(records: MutationRecord[]): boolean {
  return records.every((record) =>
    [...Array.from(record.addedNodes), ...Array.from(record.removedNodes)].every(
      (node) => node instanceof Element && isAtlasContainer(node),
    ),
  );
}

/** Puts an object page above and below the note body of every open markdown view whose note is an object. */
export class PageMounter {
  private readonly pages = new Map<MarkdownView, MountedPage>();
  private readonly retries = new Map<MarkdownView, number>();
  private refreshTimer: number | null = null;

  constructor(
    private readonly app: App,
    private readonly objects: ObjectIndex,
    private readonly graph: ObjectGraph,
    private readonly actions: PageActions,
    private readonly bodies: ExpandedBodies,
    private readonly noteLines: NoteLines,
    private readonly width: PageWidth,
  ) {}

  scheduleRefresh(): void {
    if (this.refreshTimer !== null) return;
    this.refreshTimer = window.setTimeout(() => {
      this.refreshTimer = null;
      this.refreshAll();
    }, REFRESH_DELAY_MS);
  }

  /** Lays the page out at once, so the note never shows in Obsidian's own layout first. */
  mountNow(view: MarkdownView): void {
    this.mount(view, true);
  }

  unmountAll(): void {
    if (this.refreshTimer !== null) window.clearTimeout(this.refreshTimer);
    this.refreshTimer = null;
    for (const view of this.pages.keys()) this.unmount(view);
    this.retries.clear();
  }

  private refreshAll(): void {
    const open = new Set<MarkdownView>();
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      if (!(leaf.view instanceof MarkdownView)) continue;
      open.add(leaf.view);
      this.mount(leaf.view, true);
    }
    for (const view of this.pages.keys()) if (!open.has(view)) this.unmount(view);
  }

  /** `rerender` false only puts the existing page back where it belongs. */
  private mount(view: MarkdownView, rerender: boolean): void {
    const object = view.file ? this.objects.get(view.file.path) : null;
    if (!object) {
      this.unmount(view);
      return;
    }
    const mode: ViewMode = view.getMode() === "preview" ? "preview" : "source";
    const sizer = findSizer(view, mode);
    if (!sizer) {
      this.retryWhenRendered(view);
      return;
    }
    this.retries.delete(view);

    const existing = this.pages.get(view);
    const page = existing ?? this.createPage(view, object, mode);
    const secretMoved =
      existing !== undefined &&
      existing.mode === mode &&
      isSecretOnlyMove(existing.path, object.path, object.type);
    if (secretMoved) {
      page.path = object.path;
      page.object.path = object.path;
      if (page.secretToggle && !page.secretMoves.isBusy()) {
        syncSecretToggle(
          page.secretToggle,
          isInSecretsFolder(object.path),
          setIcon,
          MINUTIAE_OBJECT_TYPES[object.type].api,
        );
      }
    }
    const moved =
      !existing || (existing.path !== object.path && !secretMoved) || existing.mode !== mode;
    if (rerender || moved) {
      const layout = layoutFor(object.type);
      const prepared = layout.prepare({
        object,
        graph: this.graph,
        lines: layout.readsNote ? this.noteLines.get(object.path) : null,
      });
      if (moved || prepared.key !== page.key) {
        if (!moved && this.isEditingInside(page)) {
          this.rerenderAfterEditing(page);
          return;
        }
        this.render(view, page, object, mode, layout, prepared);
      }
    }

    placeAbove(sizer, page.above);
    placeBelow(sizer, mode, page.below);
    this.observe(view, page, sizer);
  }

  private createPage(view: MarkdownView, object: AtlasObject, mode: ViewMode): MountedPage {
    const page: MountedPage = {
      path: object.path,
      object: { ...object },
      mode,
      key: "",
      above: createDiv({ cls: ABOVE_CLASS }),
      below: createDiv({ cls: BELOW_CLASS }),
      rootClasses: [],
      widthToggle: null,
      secretToggle: null,
      secretMoves: null!,
      cleanup: createCleanupRegistry(),
      observers: [],
      refreshDeferred: false,
    };
    page.secretMoves = new SecretMoveQueue({
      getObject: () => page.object,
      applyMovedPath: (nextPath) => {
        page.path = nextPath;
        page.object.path = nextPath;
      },
      renderState: (secret) => {
        if (page.secretToggle) {
          syncSecretToggle(
            page.secretToggle,
            secret,
            setIcon,
            MINUTIAE_OBJECT_TYPES[page.object.type].api,
          );
        }
      },
      move: (target, secret) => this.actions.setSecret(target, secret),
    });
    this.pages.set(view, page);
    return page;
  }

  private render(
    view: MarkdownView,
    page: MountedPage,
    object: AtlasObject,
    mode: ViewMode,
    layout: AtlasLayout,
    prepared: PreparedPage,
  ): void {
    const switchedNote = page.path !== object.path;
    page.path = object.path;
    page.object = { ...object };
    page.mode = mode;
    page.key = prepared.key;
    if (switchedNote) page.secretMoves.reset();
    page.widthToggle = null;
    page.secretToggle = null;
    page.cleanup.run();
    page.above.empty();
    page.below.empty();

    const applyBodyState = (expanded: boolean) =>
      this.setRootClasses(view, page, page.object, layout.collapseBody === true && !expanded);
    const expanded = this.bodies.has(page.object.path);
    applyBodyState(expanded);
    view.contentEl.toggleClass(WIDE_PAGE_CLASS, this.width.isWide());

    const ctx: LayoutContext = {
      object: page.object,
      schema: TYPE_SCHEMAS[page.object.type],
      actions: this.actions,
      cleanup: page.cleanup,
      body: {
        expanded,
        setExpanded: (next: boolean) => {
          this.bodies.set(page.object.path, next);
          applyBodyState(next);
        },
      },
      renderSecretToggle: (parent) => {
        page.secretToggle = createSecretToggle(
          parent,
          page.secretMoves.displayedSecret(),
          () => page.secretMoves.toggle(),
          setIcon,
          MINUTIAE_OBJECT_TYPES[page.object.type].api,
        );
      },
      renderWidthToggle: (parent) => {
        page.widthToggle = createWidthToggle(parent, this.width.isWide(), () => this.toggleWidth());
      },
    };
    prepared.above(ctx, page.above);
    prepared.below(ctx, page.below);
  }

  private toggleWidth(): void {
    this.width.toggle();
    const wide = this.width.isWide();
    for (const [view, page] of this.pages) {
      view.contentEl.toggleClass(WIDE_PAGE_CLASS, wide);
      if (page.widthToggle) syncWidthToggle(page.widthToggle, wide);
    }
  }

  private setRootClasses(
    view: MarkdownView,
    page: MountedPage,
    object: AtlasObject,
    bodyCollapsed: boolean,
  ): void {
    view.contentEl.removeClasses(page.rootClasses);
    page.rootClasses = rootClasses(object.type, bodyCollapsed);
    view.contentEl.addClasses(page.rootClasses);
  }

  /** Re-rendering under a focused input would drop the user's caret; wait until it loses focus. */
  private isEditingInside(page: MountedPage): boolean {
    const active = page.above.ownerDocument.activeElement;
    return (
      active !== null &&
      (page.above.contains(active) || page.below.contains(active)) &&
      ["INPUT", "SELECT", "TEXTAREA"].includes(active.tagName)
    );
  }

  private rerenderAfterEditing(page: MountedPage): void {
    if (page.refreshDeferred) return;
    page.refreshDeferred = true;
    const onFocusOut = () => {
      page.refreshDeferred = false;
      this.scheduleRefresh();
    };
    page.above.addEventListener("focusout", onFocusOut, { once: true });
    page.below.addEventListener("focusout", onFocusOut, { once: true });
  }

  /** The sizer is rebuilt on mode switches and reading mode appends sections; keep the page in place. */
  private observe(view: MarkdownView, page: MountedPage, sizer: HTMLElement): void {
    for (const observer of page.observers) observer.disconnect();
    const onMutation = (records: MutationRecord[]) => {
      // The reading view can drop the page's own nodes when it renders a new note.
      const inPlace = page.above.parentElement === sizer && page.below.parentElement === sizer;
      if (!inPlace || !changesOnlyAtlasNodes(records)) this.mount(view, false);
    };
    const sizerObserver = new MutationObserver(onMutation);
    sizerObserver.observe(sizer, { childList: true });
    const contentObserver = new MutationObserver(onMutation);
    contentObserver.observe(view.contentEl, { childList: true });
    page.observers = [sizerObserver, contentObserver];
  }

  private retryWhenRendered(view: MarkdownView): void {
    const attempts = (this.retries.get(view) ?? 0) + 1;
    if (attempts > MAX_MISSING_SIZER_RETRIES) {
      this.retries.delete(view);
      return;
    }
    this.retries.set(view, attempts);
    this.scheduleRefresh();
  }

  private unmount(view: MarkdownView): void {
    const page = this.pages.get(view);
    this.retries.delete(view);
    if (!page) return;
    page.secretMoves.reset();
    for (const observer of page.observers) observer.disconnect();
    page.cleanup.run();
    page.above.remove();
    page.below.remove();
    view.contentEl.removeClasses([...page.rootClasses, WIDE_PAGE_CLASS]);
    this.pages.delete(view);
  }
}
