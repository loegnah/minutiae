import type { CreatePlan } from "../src/create";
import type { AtlasObject, ObjectRef } from "../src/objectIndex";
import { type LayoutContext, type PageActions, createCleanupRegistry } from "../src/page/context";
import type { FieldChange } from "../src/page/fieldEditors";
import {
  type KeyAccountSuggestion,
  type KeyCredentials,
  serializeKeyCredentials,
} from "../src/page/keyDocument";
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
  const credentialWrites: KeyCredentials[] = [];
  const copied: string[] = [];
  const renames: string[] = [];
  const secretMoves: boolean[] = [];
  const opened: [string, boolean][] = [];
  const contextMenus: string[] = [];
  const deleted: string[] = [];
  const expansions: boolean[] = [];
  const tracker = { opens: 0 };
  const typeIndexes: [ObjectType, boolean][] = [];
  const plans: CreatePlan[] = [];
  const pickerChoices: (readonly ObjectRef[])[] = [];
  const actions: PageActions = {
    openObject: (path, newLeaf) => opened.push([path, newLeaf]),
    showObjectMenu: (path) => contextMenus.push(path),
    openLink: () => {},
    renameTitle: async (_object, title) => {
      renames.push(title);
      return title !== "taken";
    },
    deleteObject: async (path) => {
      deleted.push(path);
      return true;
    },
    setSecret: async (target, secret) => {
      secretMoves.push(secret);
      return target.path;
    },
    writeField: async (_object, key, change) => {
      writes.push([key, change]);
    },
    writeKeyCredentials: async (_object, credentials) => {
      credentialWrites.push(credentials);
      bodyWrites.push(serializeKeyCredentials(credentials));
      return options.writeBodyResult ?? true;
    },
    listKeyAccounts: async () => [...(options.keyAccounts ?? [])],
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
    credentialWrites,
    copied,
    renames,
    secretMoves,
    opened,
    contextMenus,
    deleted,
    expansions,
    tracker,
    plans,
    pickerChoices,
    typeIndexes,
  };
}
