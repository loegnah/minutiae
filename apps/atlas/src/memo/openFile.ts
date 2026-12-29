import type { TFile, WorkspaceLeaf } from "obsidian";

type FileOpener = Pick<WorkspaceLeaf, "openFile">;

/**
 * Hands the files that `claims` accepts to `open` instead of showing them in the leaf, for links,
 * the quick switcher and every other way Obsidian opens a note. Returns a function that stops it.
 */
export function interceptOpenFile<Leaf extends FileOpener>(
  prototype: Leaf,
  claims: (file: TFile) => boolean,
  open: (file: TFile, leaf: Leaf) => void,
): () => void {
  const original = prototype.openFile;
  let isActive = true;
  const patched: FileOpener["openFile"] = async function (this: Leaf, file, state) {
    if (isActive && claims(file)) open(file, this);
    else await original.call(this, file, state);
  };
  prototype.openFile = patched;
  return () => {
    isActive = false;
    // Another plugin may have wrapped the method since; its wrapper must stay.
    if (prototype.openFile === patched) prototype.openFile = original;
  };
}
