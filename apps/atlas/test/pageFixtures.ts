import type { CreatePlan } from "../src/create";
import type { AtlasObject, ObjectRef } from "../src/objectIndex";
import { type LayoutContext, type PageActions, createCleanupRegistry } from "../src/page/context";
import type { FieldChange } from "../src/page/fieldEditors";
import type { KeyAccountSuggestion } from "../src/page/keyDocument";
import { type ObjectType, TYPE_SCHEMAS } from "../src/schema";

export interface ContextOptions {
  expanded?: boolean;
  /** What the project picker returns; null stands for a cancelled pick. */
  chosen?: (choices: readonly ObjectRef[]) => ObjectRef | null;
  /** True when the user cancels the title prompt. */
  cancelCreate?: boolean;
  keyAccounts?: readonly KeyAccountSuggestion[];
  resolveObject?: PageActions["resolveObject"];
  writeBodyResult?: boolean;
  onAttachPicker?: (
    input: HTMLInputElement,
    target: ObjectType | undefined,
    onPick: (object: AtlasObject) => void,
  ) => void;
}

export function makeContext(object: AtlasObject, options: ContextOptions = {}) {
  const writes: [string, FieldChange][] = [];
  const bodyWrites: string[] = [];
  const copied: string[] = [];
  const renderedMarkdown: string[] = [];
  const renames: string[] = [];
  const secretMoves: boolean[] = [];
  const opened: [string, boolean][] = [];
  const expansions: boolean[] = [];
  const tracker = { opens: 0 };
  const typeIndexes: [ObjectType, boolean][] = [];
  const plans: CreatePlan[] = [];
  const pickerChoices: (readonly ObjectRef[])[] = [];
  const actions: PageActions = {
    openObject: (path, newLeaf) => opened.push([path, newLeaf]),
    openLink: () => {},
    renameTitle: async (_object, title) => {
      renames.push(title);
      return title !== "taken";
    },
    setSecret: async (target, secret) => {
      secretMoves.push(secret);
      return target.path;
    },
    writeField: async (_object, key, change) => {
      writes.push([key, change]);
    },
    writeBody: async (_object, body) => {
      bodyWrites.push(body);
      return options.writeBodyResult ?? true;
    },
    listKeyAccounts: async () => [...(options.keyAccounts ?? [])],
    renderMarkdown: (target, markdown) => {
      renderedMarkdown.push(markdown);
      target.createDiv({ cls: "atlas-rendered-md", text: markdown });
      return () => {};
    },
    copyText: async (text) => {
      copied.push(text);
      return true;
    },
    openTypeIndex: (type, newTab) => typeIndexes.push([type, newTab]),
    openInTracker: () => {
      tracker.opens += 1;
    },
    linktextFor: (path) => path.replace(/^.*\//, "").replace(/\.md$/, ""),
    resolveObject: (linktext, sourcePath) => options.resolveObject?.(linktext, sourcePath) ?? null,
    attachObjectPicker: (input, target, onPick) => {
      options.onAttachPicker?.(input, target, onPick);
      return () => {};
    },
    createObject: async (plan) => {
      plans.push(plan);
      if (options.cancelCreate) return null;
      const title = plan.title ?? plan.titleHint ?? "Untitled";
      return {
        type: plan.type,
        path: "minutiae/object/" + plan.type + "/NEW-1 " + title + ".md",
        id: "NEW-1",
        title,
        basename: "NEW-1 " + title,
      };
    },
    chooseObject: async (choices) => {
      pickerChoices.push(choices);
      return options.chosen ? options.chosen(choices) : (choices[0] ?? null);
    },
  };
  const ctx: LayoutContext = {
    object,
    schema: TYPE_SCHEMAS[object.type],
    actions,
    cleanup: createCleanupRegistry(),
    body: {
      expanded: options.expanded === true,
      setExpanded: (expanded) => {
        expansions.push(expanded);
      },
    },
    renderSecretToggle: () => {},
    renderWidthToggle: () => {},
  };
  return {
    ctx,
    writes,
    bodyWrites,
    copied,
    renderedMarkdown,
    renames,
    secretMoves,
    opened,
    expansions,
    tracker,
    plans,
    pickerChoices,
    typeIndexes,
  };
}
