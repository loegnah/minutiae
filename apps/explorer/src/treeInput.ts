import type { View } from "obsidian";

const TREE_CLIPBOARD_HANDLERS = ["handleCopy", "handleCut", "handlePaste"] as const;

/** Keeps shortcuts away from the hidden tree, where they would delete, move, or rename notes. */
export function suspendTreeInput(view: View): () => void {
  const target = view as View &
    Partial<Record<(typeof TREE_CLIPBOARD_HANDLERS)[number], () => void>>;
  const { scope } = target;
  target.scope = null;
  for (const name of TREE_CLIPBOARD_HANDLERS) target[name] = () => {};
  return () => {
    target.scope = scope;
    for (const name of TREE_CLIPBOARD_HANDLERS) delete target[name];
  };
}
