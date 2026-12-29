import { SHARED_FRONTMATTER_KEYS } from "@minutiae/shared/frontmatterKeys";
import { extractNoteBody, normalizeNoteBody, replaceNoteBody } from "@minutiae/shared/noteBody";

import type { AtlasApiVault } from "../api";
import { type CreatedObject, createObject } from "../create";
import type { AtlasObject } from "../objectIndex";
import { titleRenamePath } from "../page/fieldEditors";
import { type MemoColor, memoTitle } from "./memoText";

export interface MemoContent {
  text: string;
  color: MemoColor;
}

export function createMemo(
  vault: AtlasApiVault,
  { text, color }: MemoContent,
  now: number,
): Promise<CreatedObject> {
  const prefill = { [SHARED_FRONTMATTER_KEYS.color]: color };
  return createObject(vault, "memo", memoTitle(text), prefill, now, normalizeNoteBody(text));
}

export async function readMemoText(vault: AtlasApiVault, path: string): Promise<string> {
  return extractNoteBody(await vault.readNote(path));
}

/** Writes only what changed; resolves false, with the note as it is, when its text is not `before` anymore. */
export async function updateMemo(
  vault: AtlasApiVault,
  memo: AtlasObject,
  before: MemoContent,
  after: MemoContent,
): Promise<boolean> {
  const text = normalizeNoteBody(after.text);
  const changesText = text !== "" && text !== before.text;
  if (changesText) {
    let isCurrent = true;
    await vault.processNote(memo.path, (content) => {
      isCurrent = extractNoteBody(content) === before.text;
      return isCurrent ? replaceNoteBody(content, text) : content;
    });
    if (!isCurrent) return false;
  }
  if (after.color !== before.color) {
    await vault.updateFrontmatter(memo.path, (frontmatter) => {
      frontmatter[SHARED_FRONTMATTER_KEYS.color] = after.color;
    });
  }
  const newPath = changesText ? titleRenamePath(memo, memoTitle(text)) : null;
  if (newPath && !vault.hasPath(newPath)) await vault.renameNote(memo.path, newPath);
  return true;
}
