import { Menu, Modal, Scope, setIcon } from "obsidian";

import type { Choice, ChoiceGlyph } from "./choices";
import { leaveKeyToOpenPicker } from "./shortcuts";

export function setEntityColor(el: HTMLElement, hex: string | null): void {
  el.toggleClass("has-entity-color", hex !== null);
  // An empty value removes the property, so a colorless pick drops the previous color.
  el.style.setProperty("--mt-entity-color", hex ?? "");
}

export function appendGlyph(
  parent: HTMLElement,
  glyph: ChoiceGlyph,
  color: string | null = null,
): HTMLElement {
  const el = parent.createSpan({ cls: glyph.className });
  if (glyph.icon) setIcon(el, glyph.icon);
  if (color) setEntityColor(el, color);
  return el;
}

export function appendChoiceContent(parent: HTMLElement, choice: Choice): void {
  if (choice.glyph) appendGlyph(parent, choice.glyph, choice.color);
  parent.createSpan({ cls: "minutiae-tracker-choice-label", text: choice.label });
}

/** Without customizable-select support the options fall back to their plain text. */
export function createChoiceSelect<T extends string>(
  parent: HTMLElement,
  choices: readonly Choice<T>[],
  selected: T,
  cls = "minutiae-tracker-select",
): HTMLSelectElement {
  const select = parent.createEl("select", { cls });
  for (const choice of choices) {
    const option = select.createEl("option", { value: choice.value });
    appendChoiceContent(option, choice);
    if (choice.color) setEntityColor(option, choice.color);
    if (choice.value === selected) option.selected = true;
  }
  // <selectedcontent> copies the picked option once, on insertion, so it goes in after the options.
  select
    .createEl("button", { attr: { type: "button" }, prepend: true })
    .createEl("selectedcontent" as keyof HTMLElementTagNameMap);
  return select;
}

type FocusTrapScope = Scope & { setTabFocusContainerEl?: (el: HTMLElement) => void };

/** Escape in an open select picker closes the picker; a plain Modal would close itself instead. */
export abstract class ChoiceModal extends Modal {
  constructor(...args: ConstructorParameters<typeof Modal>) {
    super(...args);
    this.scope = new Scope(this.scope);
    (this.scope as FocusTrapScope).setTabFocusContainerEl?.(this.containerEl);
    this.scope.register(null, null, (event) => (leaveKeyToOpenPicker(event) ? true : undefined));
  }
}

/** Always drawn as DOM, because macOS native menus drop colored glyphs. */
export class TrackerMenu extends Menu {
  constructor() {
    super();
    this.setUseNativeMenu(false);
  }

  /** Obsidian passes the closing Escape here but leaves it unhandled, which then focuses another leaf. */
  override hide(event?: Event): this {
    if (event && "key" in event && event.key === "Escape") event.preventDefault();
    return super.hide();
  }
}
