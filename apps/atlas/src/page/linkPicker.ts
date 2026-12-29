import { TYPE_LOOKS } from "@minutiae/shared/typeLooks";
import { applyTypeFilter } from "@minutiae/shared/typeQuery";
import { AbstractInputSuggest } from "obsidian";
import type { App } from "obsidian";

import type { AtlasObject, ObjectIndex, ObjectRef } from "../objectIndex";
import type { ObjectType } from "../schema";
import {
  MAX_PICKER_RESULTS,
  type PickerRow,
  type TypeRow,
  isTypeRow,
  pickerRows,
} from "./objectQuery";

/** One suggestion row: type glyph, title, then the id and the type name. */
export function renderObjectRow(element: HTMLElement, object: ObjectRef): void {
  element.addClass("atlas-suggestion");
  element.createSpan({ cls: "atlas-suggestion-glyph", text: TYPE_LOOKS[object.type].glyph });
  element.createSpan({ cls: "atlas-suggestion-title", text: object.title });
  const label = [object.id, TYPE_LOOKS[object.type].label].filter(Boolean).join(" · ");
  element.createSpan({ cls: "atlas-suggestion-id", text: label });
}

/** One type row of a `#` search: type glyph, name, then how many objects it has. */
export function renderTypeRow(element: HTMLElement, { typeRow, count }: TypeRow): void {
  element.addClass("atlas-suggestion");
  element.createSpan({ cls: "atlas-suggestion-glyph", text: TYPE_LOOKS[typeRow].glyph });
  element.createSpan({ cls: "atlas-suggestion-title", text: TYPE_LOOKS[typeRow].label });
  element.createSpan({ cls: "atlas-suggestion-id", text: `${count}개` });
}

export function renderPickerRow(element: HTMLElement, row: ObjectRef | TypeRow): void {
  if (isTypeRow(row)) renderTypeRow(element, row);
  else renderObjectRow(element, row);
}

/** Lists indexed objects under a text input; picking one hands it to `onPick`. */
export class ObjectPicker extends AbstractInputSuggest<PickerRow> {
  constructor(
    app: App,
    private readonly input: HTMLInputElement,
    private readonly objects: ObjectIndex,
    private readonly target: ObjectType | undefined,
    private readonly onPick: (object: AtlasObject) => void,
    private readonly recent: () => readonly AtlasObject[] = () => [],
    private readonly excludedPath?: string,
  ) {
    super(app, input);
    this.limit = MAX_PICKER_RESULTS;
  }

  protected getSuggestions(query: string): PickerRow[] {
    const objects = this.objects.linkable().filter((object) => object.path !== this.excludedPath);
    return pickerRows(objects, this.target, query, this.recent());
  }

  renderSuggestion(row: PickerRow, element: HTMLElement): void {
    renderPickerRow(element, row);
  }

  selectSuggestion(row: PickerRow): void {
    if (isTypeRow(row)) {
      this.setValue(applyTypeFilter(this.input.value, row.typeRow));
      // The list is asked for again on input events only.
      this.input.dispatchEvent(new Event("input"));
      this.input.focus();
      return;
    }
    this.onPick(row);
    this.setValue("");
    this.close();
  }
}
