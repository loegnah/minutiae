export interface TextareaEdit {
  from: number;
  to: number;
  insert: string;
  selectionStart: number;
  selectionEnd: number;
}

const INDENT_UNIT = "\t";
const SPACE_INDENT_WIDTH = 4;
const LIST_ITEM_PATTERN = /^([ \t]*)(?:([-*+])|(\d+)([.)]))([ \t]+)(\[[ xX]\][ \t]+)?/;

function lineStartAt(value: string, pos: number): number {
  return value.lastIndexOf("\n", pos - 1) + 1;
}

function lineEndAt(value: string, pos: number): number {
  const index = value.indexOf("\n", pos);
  return index === -1 ? value.length : index;
}

/** A selection that ends at the start of a line does not include that line. */
function selectedLineRange(
  value: string,
  start: number,
  end: number,
): { from: number; to: number } {
  const lastPos = end > start && value[end - 1] === "\n" ? end - 1 : end;
  return { from: lineStartAt(value, start), to: lineEndAt(value, lastPos) };
}

function leadingIndentWidth(line: string): number {
  if (line.startsWith("\t")) return 1;
  let width = 0;
  while (width < SPACE_INDENT_WIDTH && line[width] === " ") width += 1;
  return width;
}

export function indentEdit(value: string, start: number, end: number): TextareaEdit {
  const { from, to } = selectedLineRange(value, start, end);
  const block = value.slice(from, to);
  const spansLines = value.slice(start, end).includes("\n");
  if (!spansLines && !LIST_ITEM_PATTERN.test(block)) {
    const cursor = start + INDENT_UNIT.length;
    return {
      from: start,
      to: end,
      insert: INDENT_UNIT,
      selectionStart: cursor,
      selectionEnd: cursor,
    };
  }
  const lines = block.split("\n");
  return {
    from,
    to,
    insert: lines.map((line) => INDENT_UNIT + line).join("\n"),
    selectionStart: start + INDENT_UNIT.length,
    selectionEnd: end + lines.length * INDENT_UNIT.length,
  };
}

export function outdentEdit(value: string, start: number, end: number): TextareaEdit | null {
  const { from, to } = selectedLineRange(value, start, end);
  const lines = value.slice(from, to).split("\n");
  let removedTotal = 0;
  let removedBeforeStart = 0;
  const outdented = lines.map((line, index) => {
    const removed = leadingIndentWidth(line);
    if (index === 0) removedBeforeStart = Math.min(removed, start - from);
    removedTotal += removed;
    return line.slice(removed);
  });
  if (removedTotal === 0) return null;
  const selectionStart = start - removedBeforeStart;
  return {
    from,
    to,
    insert: outdented.join("\n"),
    selectionStart,
    selectionEnd: Math.max(selectionStart, end - removedTotal),
  };
}

/** Enter in a list item starts the next item; Enter in an empty item outdents or ends the list. */
export function continueListEdit(value: string, start: number, end: number): TextareaEdit | null {
  if (start !== end) return null;
  const from = lineStartAt(value, start);
  const to = lineEndAt(value, start);
  const line = value.slice(from, to);
  const match = LIST_ITEM_PATTERN.exec(line);
  if (!match || start < from + match[0].length) return null;

  const [marker, indent, bullet, number, delimiter, spacing, checkbox] = match;
  if (line.slice(marker.length).trim() === "") {
    if (indent) {
      const removed = leadingIndentWidth(line);
      return {
        from,
        to: from + removed,
        insert: "",
        selectionStart: start - removed,
        selectionEnd: start - removed,
      };
    }
    return { from, to, insert: "", selectionStart: from, selectionEnd: from };
  }

  const nextMarker = bullet ?? `${Number(number) + 1}${delimiter}`;
  const insert = `\n${indent}${nextMarker}${spacing}${checkbox ? "[ ] " : ""}`;
  const cursor = start + insert.length;
  return { from: start, to: start, insert, selectionStart: cursor, selectionEnd: cursor };
}

function applyTextareaEdit(textarea: HTMLTextAreaElement, edit: TextareaEdit): void {
  if (edit.from === edit.to && edit.insert === "") return;
  textarea.setSelectionRange(edit.from, edit.to);
  // execCommand keeps the native undo stack; setRangeText is the fallback.
  const command = edit.insert ? "insertText" : "delete";
  if (!textarea.ownerDocument.execCommand(command, false, edit.insert)) {
    textarea.setRangeText(edit.insert, edit.from, edit.to);
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
  }
  textarea.setSelectionRange(edit.selectionStart, edit.selectionEnd);
}

export function bindMarkdownTextarea(textarea: HTMLTextAreaElement): void {
  textarea.addEventListener("keydown", (event) => {
    if (event.isComposing || event.altKey || event.metaKey || event.ctrlKey) return;
    const { value, selectionStart, selectionEnd } = textarea;
    let edit: TextareaEdit | null = null;
    if (event.key === "Tab") {
      event.preventDefault();
      edit = event.shiftKey
        ? outdentEdit(value, selectionStart, selectionEnd)
        : indentEdit(value, selectionStart, selectionEnd);
    } else if (event.key === "Enter" && !event.shiftKey) {
      edit = continueListEdit(value, selectionStart, selectionEnd);
      if (edit) event.preventDefault();
    }
    if (edit) applyTextareaEdit(textarea, edit);
  });
}
