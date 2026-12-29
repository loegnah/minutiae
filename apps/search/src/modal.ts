import { resolveEntityColorHex } from "@minutiae/shared/entityColors";
import type { MinutiaeObjectType } from "@minutiae/shared/objectTypes";
import { TYPE_LOOKS } from "@minutiae/shared/typeLooks";
import {
  matchesTypeName,
  typeQueryOf,
  withTypeTrigger,
  withoutTypeQuery,
} from "@minutiae/shared/typeQuery";
import { type App, Keymap, Platform, SuggestModal } from "obsidian";

import { SearchEngine, type SearchHit, type SearchNote, type TextRange } from "./engine";
import type { NoteStore } from "./noteStore";
import { type PickRecord, pickBoosts, pickFrequency } from "./picks";

const RESULT_LIMIT = 50;
const SUGGESTION_LIMIT = 10;

type Row =
  | { kind: "note"; hit: SearchHit }
  | { kind: "type"; type: MinutiaeObjectType; count: number };

export interface SearchModalOptions {
  store: NoteStore;
  picks: readonly PickRecord[];
  onPick(note: SearchNote, query: string, newTab: boolean): void;
}

function renderTypeBadge(parent: HTMLElement, type: MinutiaeObjectType): HTMLElement {
  const badge = parent.createSpan({ cls: "minutiae-search-type", text: type });
  const color = resolveEntityColorHex(TYPE_LOOKS[type].color);
  if (color) badge.style.setProperty("--minutiae-search-type-color", color);
  return badge;
}

function renderHighlighted(parent: HTMLElement, text: string, ranges: readonly TextRange[]): void {
  let at = 0;
  for (const { start, end } of ranges) {
    parent.appendText(text.slice(at, start));
    parent.createSpan({ cls: "suggestion-highlight", text: text.slice(start, end) });
    at = end;
  }
  parent.appendText(text.slice(at));
}

export class SearchModal extends SuggestModal<Row> {
  private engine: SearchEngine;
  private type: MinutiaeObjectType | null = null;
  private chip: HTMLElement | null = null;
  private pickingType = false;

  constructor(
    app: App,
    private readonly options: SearchModalOptions,
  ) {
    super(app);
    this.engine = new SearchEngine(options.store.notes());
    this.limit = RESULT_LIMIT;
    this.emptyStateText = "결과가 없습니다";
    this.modalEl.addClass("minutiae-search");
    this.setPlaceholder("minutiae 검색");
    this.setInstructions([
      { command: "↵", purpose: "열기" },
      { command: Platform.isMacOS ? "⌘ ↵" : "ctrl ↵", purpose: "새 탭" },
      { command: "tab / #", purpose: "타입 고르기" },
      { command: "esc", purpose: "닫기" },
    ]);
    this.scope.register(["Mod"], "Enter", (event) => {
      if (event.isComposing) return;
      this.selectActiveSuggestion(event);
      return false;
    });
    this.scope.register([], "Tab", (event) => {
      if (event.isComposing) return;
      if (this.pickingType) this.selectActiveSuggestion(event);
      else {
        this.inputEl.value = withTypeTrigger(this.inputEl.value);
        this.refresh();
      }
      return false;
    });
    this.scope.register(["Shift"], "Tab", (event) => {
      if (event.isComposing) return;
      this.setType(null);
      return false;
    });
    this.inputEl.addEventListener("keydown", (event) => {
      if (event.key === "Backspace" && this.inputEl.value === "") this.setType(null);
    });
  }

  onOpen(): void {
    void super.onOpen();
    void this.refreshBodies();
  }

  getSuggestions(input: string): Row[] {
    const typeQuery = typeQueryOf(input);
    if (typeQuery !== null) {
      const types = this.engine.typeCounts().filter(([type]) => matchesTypeName(type, typeQuery));
      if (types.length > 0) {
        this.pickingType = true;
        this.setHeading("타입 고르기");
        return types.map(([type, count]) => ({ kind: "type", type, count }));
      }
    }
    this.pickingType = false;
    const hits = input.trim() ? this.search(input) : this.suggest();
    return hits.map((hit) => ({ kind: "note", hit }));
  }

  renderSuggestion(row: Row, element: HTMLElement): void {
    element.addClass("minutiae-search-row");
    if (row.kind === "type") {
      renderTypeBadge(element, row.type);
      element.createSpan({ cls: "minutiae-search-trail", text: `${row.count}개` });
      return;
    }
    const { note, trail, titleRanges, excerpt } = row.hit;
    // Minutiae Pack looks the note up by this; without it, it guesses from the text.
    element.dataset.path = note.path;
    if (note.type) renderTypeBadge(element, note.type);
    const content = element.createDiv({ cls: "minutiae-search-content" });
    renderHighlighted(content.createDiv({ cls: "minutiae-search-title" }), note.title, titleRanges);
    if (excerpt) {
      const excerptEl = content.createDiv({ cls: "minutiae-search-excerpt" });
      renderHighlighted(excerptEl, excerpt.text, excerpt.ranges);
    }
    if (trail.length > 0) {
      element.createSpan({ cls: "minutiae-search-trail", text: trail.join(" › ") });
    }
  }

  selectSuggestion(row: Row, event: MouseEvent | KeyboardEvent): void {
    if (row.kind === "note") {
      super.selectSuggestion(row, event);
      return;
    }
    this.inputEl.value = withoutTypeQuery(this.inputEl.value);
    this.setType(row.type);
    this.inputEl.focus();
  }

  onChooseSuggestion(row: Row, event: MouseEvent | KeyboardEvent): void {
    if (row.kind !== "note") return;
    this.options.onPick(row.hit.note, this.inputEl.value, Boolean(Keymap.isModEvent(event)));
  }

  private search(query: string): SearchHit[] {
    const boosts = pickBoosts(this.options.picks, query, Date.now());
    const { hits, total } = this.engine.search(query, this.type, boosts, RESULT_LIMIT);
    this.setHeading(total > 0 ? `${total}개` : null);
    return hits;
  }

  private suggest(): SearchHit[] {
    const { workspace } = this.app;
    this.setHeading("추천");
    return this.engine.suggest(
      this.type,
      {
        recent: workspace.getLastOpenFiles(),
        frequency: pickFrequency(this.options.picks, Date.now()),
        exclude: workspace.getActiveFile()?.path ?? null,
      },
      this.type ? RESULT_LIMIT : SUGGESTION_LIMIT,
    );
  }

  /** Titles are searchable at once; a changed body joins as soon as it is read. */
  private async refreshBodies(): Promise<void> {
    if (!(await this.options.store.loadBodies())) return;
    this.engine = new SearchEngine(this.options.store.notes());
    this.refresh();
  }

  private setType(type: MinutiaeObjectType | null): void {
    if (this.type === null && type === null) return;
    this.type = type;
    this.chip?.remove();
    this.chip = null;
    if (type) {
      this.chip = renderTypeBadge(this.modalEl, type);
      this.inputEl.before(this.chip);
    }
    this.refresh();
  }

  private setHeading(heading: string | null): void {
    if (heading === null) delete this.resultContainerEl.dataset.heading;
    else this.resultContainerEl.dataset.heading = heading;
  }

  /** SuggestModal asks for suggestions again on input events only. */
  private refresh(): void {
    this.inputEl.dispatchEvent(new Event("input"));
  }
}
