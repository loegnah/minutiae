import { TYPE_LOOKS } from "@minutiae/shared/typeLooks";
import { AbstractInputSuggest } from "obsidian";
import type { App } from "obsidian";

import type { AtlasObject, ObjectIndex, ObjectRef } from "../objectIndex";
import type { ObjectType } from "../schema";
import { filterPickerObjects } from "./objectQuery";

/** One suggestion row: type glyph, title, then the id and the type name. */
export function renderObjectRow(element: HTMLElement, object: ObjectRef): void {
  element.addClass("atlas-suggestion");
  element.createSpan({ cls: "atlas-suggestion-glyph", text: TYPE_LOOKS[object.type].glyph });
  element.createSpan({ cls: "atlas-suggestion-title", text: object.title });
  const label = [object.id, TYPE_LOOKS[object.type].label].filter(Boolean).join(" · ");
  element.createSpan({ cls: "atlas-suggestion-id", text: label });
}

/** Lists indexed objects of one type under a text input; picking one hands it to `onPick`. */
export class ObjectPicker extends AbstractInputSuggest<AtlasObject> {
  constructor(
    app: App,
    input: HTMLInputElement,
    private readonly objects: ObjectIndex,
    private readonly target: ObjectType | undefined,
    private readonly onPick: (object: AtlasObject) => void,
  ) {
    super(app, input);
  }

  protected getSuggestions(query: string): AtlasObject[] {
    return filterPickerObjects(this.objects.list(), this.target, query);
  }

  renderSuggestion(object: AtlasObject, element: HTMLElement): void {
    renderObjectRow(element, object);
  }

  selectSuggestion(object: AtlasObject): void {
    this.onPick(object);
    this.setValue("");
    this.close();
  }
}
