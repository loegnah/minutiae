import type { PageActions } from "../page/context";
import { HOME_GLYPH, type HomeEnv } from "./types";

/** Where the user left a screen that scrolls by its own rules. */
export interface OwnPosition {
  /** Null while the screen follows its end. */
  scrollTop: number | null;
  folds: readonly string[];
}

/** A screen that keeps its own elements; `refresh` draws what changed. */
export interface OwnScreen {
  refresh(env: HomeEnv): void;
  destroy(): void;
  position?(): OwnPosition;
  restorePosition?(position: OwnPosition): void;
}

/** Draws Markdown into `element`; the returned function lets go of what it loaded. */
export type RenderMarkdown = (
  markdown: string,
  element: HTMLElement,
  sourcePath: string,
) => () => void;

/** Follows the link of rendered Markdown under `target`; false when there is none. */
export function followLink(
  target: EventTarget | null,
  sourcePath: string,
  openLink: PageActions["openLink"],
  newTab: boolean,
): boolean {
  const link = target instanceof Element ? target.closest("a") : null;
  if (!link) return false;
  const href = link.getAttribute("data-href") ?? link.getAttribute("href") ?? "";
  if (link.classList.contains("internal-link")) openLink(href, sourcePath, newTab);
  else if (/^[a-z][a-z\d+.-]*:/i.test(href)) window.open(href, "_blank");
  return true;
}

export function homeCrumb(parent: HTMLElement, label: string, onHome: (newTab: boolean) => void) {
  const bar = parent.createDiv({ cls: "atlas-titlebar" });
  const home = bar.createEl("button", { cls: "atlas-titlebar-home", text: `${HOME_GLYPH} Atlas` });
  home.addEventListener("click", (event) => onHome(event.metaKey || event.ctrlKey));
  bar.createSpan({ cls: "atlas-titlebar-sep", text: "/" });
  bar.createSpan({ text: label });
  return bar;
}

export interface KeyedItem {
  key: string;
  /** Equal signatures mean equal looks, so the element stays. */
  signature: string;
  /** Adds the element to `parent` and returns it with what must be undone when it goes. */
  build(parent: HTMLElement): { element: HTMLElement; dispose(): void };
}

/** Keeps the element of every item that did not change, so a redraw neither flickers nor scrolls. */
export class KeyedElements {
  private readonly built = new Map<
    string,
    { signature: string; element: HTMLElement; dispose(): void }
  >();

  /** The elements in item order; new ones are added at the end of `parent`. */
  sync(parent: HTMLElement, items: readonly KeyedItem[]): HTMLElement[] {
    const wanted = new Map(items.map((item) => [item.key, item.signature]));
    for (const [key, { signature }] of this.built) {
      if (wanted.get(key) !== signature) this.drop(key);
    }
    return items.map((item) => {
      const existing = this.built.get(item.key);
      if (existing) return existing.element;
      const { element, dispose } = item.build(parent);
      this.built.set(item.key, { signature: item.signature, element, dispose });
      return element;
    });
  }

  get(key: string): HTMLElement | null {
    return this.built.get(key)?.element ?? null;
  }

  clear(): void {
    for (const key of this.built.keys()) this.drop(key);
  }

  private drop(key: string): void {
    const item = this.built.get(key);
    this.built.delete(key);
    item?.dispose();
    item?.element.remove();
  }
}

/** Moves only the elements that are out of order. */
export function placeInOrder(parent: HTMLElement, elements: readonly HTMLElement[]): void {
  elements.forEach((element, at) => {
    const current = parent.children[at];
    if (current !== element) parent.insertBefore(element, current ?? null);
  });
}
