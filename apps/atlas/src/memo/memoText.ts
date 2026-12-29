import { SHARED_FRONTMATTER_KEYS } from "@minutiae/shared/frontmatterKeys";
import { sanitizeFileName } from "@minutiae/shared/objectIds";

import type { AtlasObject } from "../objectIndex";
import { MEMO_COLORS } from "../schema";

export type MemoColor = (typeof MEMO_COLORS)[number];

export const MEMO_DECORATIONS = ["tape", "pin", "clip", "corner", "spiral", "fold"] as const;
export type MemoDecoration = (typeof MEMO_DECORATIONS)[number];

const MAX_TITLE_LENGTH = 40;
const UNTITLED = "메모";
const LINE_MARKERS = /^\s*(?:>\s*|#{1,6}\s+|(?:[-*+]|\d+[.)])\s+(?:\[.\]\s+)?)*/;

/** The first line without its Markdown; it names the note, since a memo has no title of its own. */
export function memoTitle(text: string): string {
  const firstLine = text.split(/\r?\n/).find((line) => line.trim() !== "") ?? "";
  const plain = firstLine
    .replace(LINE_MARKERS, "")
    .replace(
      /!?\[\[([^\]|]*)(?:\|([^\]]*))?\]\]/g,
      (_, target: string, alias?: string) => alias || target,
    )
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[`*~[\]#^]/g, "");
  const cut = Array.from(sanitizeFileName(plain)).slice(0, MAX_TITLE_LENGTH).join("");
  return sanitizeFileName(cut) || UNTITLED;
}

/** The number in the id, which picks the looks of a memo that sets none itself. */
export function memoNumber(id: string | null): number {
  return Number(/\d+$/.exec(id ?? "")?.[0] ?? 0);
}

export function memoColorAt(number: number): MemoColor {
  return MEMO_COLORS[number % MEMO_COLORS.length];
}

export function memoColorOf(memo: AtlasObject): MemoColor {
  const stored = memo.frontmatter[SHARED_FRONTMATTER_KEYS.color];
  return MEMO_COLORS.find((color) => color === stored) ?? memoColorAt(memoNumber(memo.id));
}

export function memoDecorationAt(number: number): MemoDecoration {
  return MEMO_DECORATIONS[number % MEMO_DECORATIONS.length];
}
