import type { ObjectType } from "../schema";

export const PAGE_ROOT_CLASS = "minutiae-atlas-page";
export const BODY_COLLAPSED_CLASS = "minutiae-atlas-body-collapsed";
export const WIDE_PAGE_CLASS = "minutiae-atlas-wide";
export const ABOVE_CLASS = "minutiae-atlas-above";
export const BELOW_CLASS = "minutiae-atlas-below";

export function typeClass(type: ObjectType): string {
  return `minutiae-atlas-type-${type}`;
}

/** Classes on the view's content element while it shows an object page. */
export function rootClasses(type: ObjectType, bodyCollapsed: boolean): string[] {
  const classes = [PAGE_ROOT_CLASS, typeClass(type)];
  if (bodyCollapsed) classes.push(BODY_COLLAPSED_CLASS);
  return classes;
}
