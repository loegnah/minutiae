import type { ObjectType } from "../schema";

export const PAGE_ROOT_CLASS = "minutiae-atlas-page";
export const BODY_COLLAPSED_CLASS = "minutiae-atlas-body-collapsed";
export const WIDE_PAGE_CLASS = "minutiae-atlas-wide";
export const ABOVE_CLASS = "minutiae-atlas-above";
export const BELOW_CLASS = "minutiae-atlas-below";
export const TABBAR_HOST_CLASS = "atlas-tabbar-host";
export const HAS_TABBAR_CLASS = "minutiae-atlas-has-tabbar";

export interface NoteTabHostContainer<TChild> {
  firstElementChild: unknown;
  classList: Pick<DOMTokenList, "add" | "remove">;
  prepend(node: TChild): void;
}

export interface NoteTabHostElement {
  parentElement: unknown;
  remove(): void;
}

/** Places the tab bar inside `.view-content` so Obsidian mobile's header clearance applies identically to AtlasHomeView. */
export function attachNoteTabHost<TChild extends NoteTabHostElement>(
  contentEl: NoteTabHostContainer<NoInfer<TChild>>,
  host: TChild,
): void {
  contentEl.classList.add(HAS_TABBAR_CLASS);
  if (host.parentElement !== contentEl || contentEl.firstElementChild !== host) {
    contentEl.prepend(host);
  }
}

export function detachNoteTabHost(
  contentEl: Pick<NoteTabHostContainer<unknown>, "classList"> | null,
  host: Pick<NoteTabHostElement, "remove"> | null,
): void {
  contentEl?.classList.remove(HAS_TABBAR_CLASS);
  host?.remove();
}

export function typeClass(type: ObjectType): string {
  return `minutiae-atlas-type-${type}`;
}

/** Classes on the view's content element while it shows an object page. */
export function rootClasses(type: ObjectType, bodyCollapsed: boolean): string[] {
  const classes = [PAGE_ROOT_CLASS, typeClass(type)];
  if (bodyCollapsed) classes.push(BODY_COLLAPSED_CLASS);
  return classes;
}
