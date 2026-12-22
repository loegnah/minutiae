import { setIcon } from "obsidian";

export function createWidthToggle(
  parent: HTMLElement,
  wide: boolean,
  onToggle: () => void,
): HTMLElement {
  const button = parent.createEl("button", { cls: "clickable-icon atlas-width-toggle" });
  syncWidthToggle(button, wide);
  button.addEventListener("click", onToggle);
  return button;
}

/** The icon and the label name what a click does, not the current width. */
export function syncWidthToggle(button: HTMLElement, wide: boolean): void {
  setIcon(button, wide ? "fold-horizontal" : "unfold-horizontal");
  button.setAttr("aria-label", wide ? "일반 너비로 보기" : "전체 너비로 보기");
}
