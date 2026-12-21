import { EditorSuggest } from "obsidian";
import type {
  App,
  Editor,
  EditorPosition,
  EditorSuggestContext,
  EditorSuggestTriggerInfo,
  TFile,
} from "obsidian";

import { detectMention, mentionLink, rankMentions } from "./mention";
import type { AtlasObject, ObjectIndex } from "./objectIndex";
import { renderObjectRow } from "./page/linkPicker";

/** Typing "@" offers every object; picking one writes a link that shows its title. */
export class ObjectLinkSuggest extends EditorSuggest<AtlasObject> {
  constructor(
    app: App,
    private readonly objects: ObjectIndex,
  ) {
    super(app);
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

  getSuggestions(context: EditorSuggestContext): AtlasObject[] {
    return rankMentions(this.objects.list(), context.query);
  }

  renderSuggestion(object: AtlasObject, element: HTMLElement): void {
    renderObjectRow(element, object);
  }

  selectSuggestion(object: AtlasObject): void {
    const { context } = this;
    const target = this.app.vault.getFileByPath(object.path);
    if (!context || !target) return;
    const linktext = this.app.metadataCache.fileToLinktext(target, context.file.path);
    context.editor.replaceRange(mentionLink(linktext, object.title), context.start, context.end);
  }
}
