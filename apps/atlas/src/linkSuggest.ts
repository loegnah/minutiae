import { applyTypeFilter } from "@minutiae/shared/typeQuery";
import { EditorSuggest } from "obsidian";
import type {
  App,
  Editor,
  EditorPosition,
  EditorSuggestContext,
  EditorSuggestTriggerInfo,
  TFile,
} from "obsidian";

import { MAX_MENTION_RESULTS, detectMention, mentionLink, mentionRows } from "./mention";
import type { AtlasObject, ObjectIndex } from "./objectIndex";
import { renderPickerRow } from "./page/linkPicker";
import { type PickerRow, isTypeRow } from "./page/objectQuery";

/** Typing "@" offers every object; picking one writes a link that shows its title. */
export class ObjectLinkSuggest extends EditorSuggest<PickerRow> {
  constructor(
    app: App,
    private readonly objects: ObjectIndex,
    private readonly recent: () => readonly AtlasObject[] = () => [],
  ) {
    super(app);
    this.limit = MAX_MENTION_RESULTS;
  }

  onTrigger(
    cursor: EditorPosition,
    editor: Editor,
    file: TFile | null,
  ): EditorSuggestTriggerInfo | null {
    if (!file) return null;
    const mention = detectMention(editor.getLine(cursor.line), cursor.ch);
    if (!mention) return null;
    return {
      start: { line: cursor.line, ch: mention.start },
      end: cursor,
      query: mention.query,
    };
  }

  getSuggestions(context: EditorSuggestContext): PickerRow[] {
    const objects = this.objects.linkable().filter((object) => object.path !== context.file.path);
    return mentionRows(objects, context.query, this.recent());
  }

  renderSuggestion(row: PickerRow, element: HTMLElement): void {
    renderPickerRow(element, row);
  }

  selectSuggestion(row: PickerRow): void {
    const { context } = this;
    if (!context) return;
    const { editor, start, end } = context;
    if (isTypeRow(row)) {
      const mention = `@${applyTypeFilter(context.query, row.typeRow)}`;
      editor.replaceRange(mention, start, end);
      editor.setCursor({ line: start.line, ch: start.ch + mention.length });
      return;
    }
    const target = this.app.vault.getFileByPath(row.path);
    if (!target) return;
    const linktext = this.app.metadataCache.fileToLinktext(target, context.file.path);
    editor.replaceRange(mentionLink(linktext, row.title), start, end);
  }
}
