const FRONTMATTER_BLOCK_PATTERN = /^---\r?\n(?:[\s\S]*?\r?\n)?---[ \t]*(?:\r?\n|$)/;

export function findNoteBodyStart(content: string): number {
  return FRONTMATTER_BLOCK_PATTERN.exec(content)?.[0].length ?? 0;
}

/** Leading blank lines and trailing whitespace are layout, not content. */
export function normalizeNoteBody(body: string): string {
  return body.replace(/^(?:[ \t]*\r?\n)+/, "").trimEnd();
}

export function extractNoteBody(content: string): string {
  return normalizeNoteBody(content.slice(findNoteBodyStart(content)));
}

/** Keeps the frontmatter block byte for byte; the body layout matches serializeFrontmatterNote. */
export function replaceNoteBody(content: string, body: string): string {
  let head = content.slice(0, findNoteBodyStart(content));
  if (head && !head.endsWith("\n")) head += "\n";
  const nextBody = normalizeNoteBody(body);
  if (!nextBody) return head;
  return head ? `${head}\n${nextBody}\n` : `${nextBody}\n`;
}
