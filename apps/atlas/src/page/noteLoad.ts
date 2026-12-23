import type { FileView } from "obsidian";

type LoadingView = Pick<FileView, "onLoadFile">;

/**
 * Calls `listener` when a view has its new file but not the text yet. Obsidian's own events come
 * after the note is already on screen, too late to lay the page out without a visible jump.
 * Returns a function that stops the calls.
 */
export function onNoteLoad<View extends LoadingView>(
  prototype: View,
  listener: (view: View) => void,
): () => void {
  const original = prototype.onLoadFile;
  let active = true;
  const patched: LoadingView["onLoadFile"] = function (this: View, file) {
    const loading = original.call(this, file);
    if (active) {
      try {
        listener(this);
      } catch (error) {
        // Obsidian would close the note as unreadable.
        console.error("Minutiae Atlas: could not lay out the note.", error);
      }
    }
    return loading;
  };
  prototype.onLoadFile = patched;
  return () => {
    active = false;
    // Another plugin may have wrapped the method since; its wrapper must stay.
    if (prototype.onLoadFile === patched) prototype.onLoadFile = original;
  };
}
