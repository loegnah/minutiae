import type { CreatePlan } from "../src/create";
import type { AtlasObject, ObjectRef } from "../src/objectIndex";
import { type LayoutContext, type PageActions, createCleanupRegistry } from "../src/page/context";
import type { FieldChange } from "../src/page/fieldEditors";
import { type ObjectType, TYPE_SCHEMAS } from "../src/schema";

export interface ContextOptions {
  expanded?: boolean;
  /** What the project picker returns; null stands for a cancelled pick. */
  chosen?: (choices: readonly ObjectRef[]) => ObjectRef | null;
  /** True when the user cancels the title prompt. */
  cancelCreate?: boolean;
}

export function makeContext(object: AtlasObject, options: ContextOptions = {}) {
  const writes: [string, FieldChange][] = [];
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
    openTypeIndex: (type, newTab) => typeIndexes.push([type, newTab]),
    openInTracker: () => {
      tracker.opens += 1;
    },
    linktextFor: (path) => path.replace(/^.*\//, "").replace(/\.md$/, ""),
    resolveObject: () => null,
    attachObjectPicker: () => () => {},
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
