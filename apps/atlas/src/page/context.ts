import type { CreatePlan, CreatedObject } from "../create";
import type { ObjectGraph } from "../objectGraph";
import type { AtlasObject, ObjectRef } from "../objectIndex";
import type { ObjectType, TypeSchema } from "../schema";
import type { FieldChange } from "./fieldEditors";
import type { KeyAccountSuggestion, KeyCredentials } from "./keyDocument";
import { renderKey } from "./renderKey";

/** What a page needs from Obsidian; main wires the real one, tests pass a fake. */
export interface PageActions {
  /** `newLeaf` is true for a modifier click. */
  openObject(path: string, newLeaf: boolean): void;
  /** Opens the object's action menu at the mouse event. */
  showObjectMenu(path: string, event: MouseEvent): void;
  openLink(linktext: string, sourcePath: string, newLeaf: boolean): void;
  /** Resolves false when nothing was renamed. */
  renameTitle(object: AtlasObject, title: string): Promise<boolean>;
  /** Moves the object's note to trash; resolves false when nothing was deleted. */
  deleteObject(path: string): Promise<boolean>;
  /** Moves the note into or out of its type's `secrets/` folder; resolves the new path, or null. */
  setSecret(object: AtlasObject, secret: boolean): Promise<string | null>;
  /** Touches only `key` in the frontmatter. */
  writeField(object: AtlasObject, key: string, change: FieldChange): Promise<void>;
  /** Replaces only the structured Key credential blocks while preserving the live memo body. */
  writeKeyCredentials(
    object: AtlasObject,
    credentials: KeyCredentials,
    expectedBase?: string,
  ): Promise<boolean>;
  /** Lists non-empty accounts saved in other Key notes for reuse autocomplete. */
  listKeyAccounts(excludePath: string): Promise<KeyAccountSuggestion[]>;
  /** Copies plain text to the system clipboard. */
  copyText(text: string): Promise<boolean>;
  /** Shows the index of `type` in the active Atlas tab, or in a tab of its own. */
  openTypeIndex(type: ObjectType, newTab: boolean): void;
  /** Opens the tracker board; the tracker has no call that opens a single entity. */
  openInTracker(): void;
  linktextFor(path: string, sourcePath: string): string;
  resolveObject(linktext: string, sourcePath: string): AtlasObject | null;
  /**
   * Asks for the title when the plan has none, makes the note and opens it; null when the user
   * cancels or it fails. A memo opens as an empty sheet, so there is no note to return yet.
   */
  createObject(plan: CreatePlan): Promise<CreatedObject | null>;
  /** Lets the user pick one of `choices`; null when the user cancels. */
  /** A popup over `choices`, recent ones first; `byType` adds the `#type` filter. */
  chooseObject(
    choices: readonly ObjectRef[],
    placeholder: string,
    byType?: boolean,
  ): Promise<ObjectRef | null>;
  /** Lists objects of `target` under the input; returns a function that removes the list. */
  attachObjectPicker(
    input: HTMLInputElement,
    target: ObjectType | undefined,
    onPick: (object: AtlasObject) => void,
    /** The object the field belongs to, which is not offered. */
    excludedPath?: string,
  ): () => void;
}

/** Collects what a render must undo before the next render or when the page goes away. */
export interface CleanupRegistry {
  add(cleanup: () => void): void;
}

export function createCleanupRegistry(): CleanupRegistry & { run(): void } {
  let cleanups: (() => void)[] = [];
  return {
    add: (cleanup) => {
      cleanups.push(cleanup);
    },
    run: () => {
      const pending = cleanups;
      cleanups = [];
      for (const cleanup of pending.reverse()) cleanup();
    },
  };
}

export interface LayoutContext {
  object: AtlasObject;
  schema: TypeSchema;
  actions: PageActions;
  cleanup: CleanupRegistry;
  /** For layouts with `collapseBody`: whether the note body is shown now. */
  body: { expanded: boolean; setExpanded(expanded: boolean): void };
  /** Adds the button that moves the note into or out of its `secrets/` folder in place. */
  renderSecretToggle(parent: HTMLElement): void;
  /** Adds the button that switches pages between the normal and the full width. */
  renderWidthToggle(parent: HTMLElement): void;
}

/** What a layout reads to decide what its page shows. */
export interface ModelEnv {
  object: AtlasObject;
  graph: ObjectGraph;
  /** The note's lines, for layouts with `readsNote`; null until they are read. */
  lines: readonly string[] | null;
}

/** A page ready to draw. Equal keys mean equal pages, so the mounter keeps the one it has. */
export interface PreparedPage {
  key: string;
  above(ctx: LayoutContext, container: HTMLElement): void;
  below(ctx: LayoutContext, container: HTMLElement): void;
}

/** A type's page: what goes above and below the note body, and whether the body folds away. */
export interface AtlasLayout {
  collapseBody?: boolean;
  /** The page quotes the note's text (the action items of a meeting do). */
  readsNote?: boolean;
  prepare(env: ModelEnv): PreparedPage;
}

export interface LayoutSpec<Model> {
  collapseBody?: boolean;
  readsNote?: boolean;
  /** Plain data that holds everything the page shows beyond the object's own fields. */
  model(env: ModelEnv): Model;
  above(ctx: LayoutContext, model: Model, container: HTMLElement): void;
  /** Hubs put everything above the folded note, so they have no part below. */
  below?(ctx: LayoutContext, model: Model, container: HTMLElement): void;
}

export function defineLayout<Model>(spec: LayoutSpec<Model>): AtlasLayout {
  return {
    collapseBody: spec.collapseBody,
    readsNote: spec.readsNote,
    prepare(env) {
      const model = spec.model(env);
      return {
        key: renderKey(env.object, env.graph, model),
        above: (ctx, container) => spec.above(ctx, model, container),
        below: (ctx, container) => spec.below?.(ctx, model, container),
      };
    },
  };
}
