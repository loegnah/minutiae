import type { MemoColor, MemoDecoration } from "./memoText";

const CLIP_PATH = "M5 13v20a5 5 0 0 0 10 0V8.5a3.5 3.5 0 0 0-7 0V30";

/** Makes the element a sheet of paper: its color, and what holds it to the board. */
export function dressAsPaper(
  element: HTMLElement,
  color: MemoColor,
  decoration: MemoDecoration,
): void {
  element.addClasses(["atlas-memo-paper", `is-${decoration}`]);
  element.dataset.hue = color;
  const ornament = element.createSpan({ cls: "atlas-memo-ornament" });
  if (decoration !== "clip") return;
  const clip = ornament.createSvg("svg", { attr: { viewBox: "0 0 20 42", "aria-hidden": "true" } });
  clip.createSvg("path", { attr: { d: CLIP_PATH } });
}
