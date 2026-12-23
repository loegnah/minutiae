import { TYPE_LOOKS } from "@minutiae/shared/typeLooks";

import { type OpenHandler, opensInNewLeaf } from "../page/blocks";
import { taskButton } from "../page/layouts/common";
import { type ObjectType } from "../schema";
import type { HomeContext } from "./common";
import { HOME_GLYPH } from "./types";

export interface FrameSpec {
  glyph: string;
  /** The title bar text, for example "Decision index". */
  barTitle: string;
  title: string;
  searchPlaceholder: string;
  /** Adds a "+ New" button for objects of this type. */
  createType?: ObjectType;
  /** Fills the quick create row under the title. */
  quick?: (element: HTMLElement) => void;
  /** Adds a way back to the home screen at the start of the title bar. */
  onHome?: OpenHandler;
}

/**
 * The top of a screen. The search box lives here and is built once, so a typing user
 * keeps focus and an input method keeps its composition while the content below is redrawn.
 */
export interface ScreenFrame {
  page: HTMLElement;
  /** The tag at the end of the title bar. */
  tag: HTMLElement;
  description: HTMLElement;
  search: HTMLInputElement;
  toolbar: HTMLElement;
  body: HTMLElement;
}

export interface FrameHandlers {
  onSearch(query: string): void;
  /** Enter in the search box. */
  onSubmit(): void;
}

export function buildFrame(
  parent: HTMLElement,
  ctx: HomeContext,
  spec: FrameSpec,
  handlers: FrameHandlers,
): ScreenFrame {
  const page = parent.createDiv({ cls: "atlas-home-page" });
  const header = page.createDiv({ cls: "atlas-page-header" });
  const bar = header.createDiv({ cls: "atlas-titlebar" });
  const { onHome } = spec;
  if (onHome) {
    const home = bar.createEl("button", {
      cls: "atlas-titlebar-home",
      text: `${HOME_GLYPH} Atlas`,
    });
    home.addEventListener("click", (event) => onHome(opensInNewLeaf(event)));
    bar.createSpan({ cls: "atlas-titlebar-sep", text: "/" });
  }
  bar.createSpan({ text: `${spec.glyph} ${spec.barTitle}` });
  const tag = bar.createSpan({ cls: "atlas-idtag" });

  const head = header.createDiv({ cls: "atlas-objhead atlas-home-head" });
  const top = head.createDiv({ cls: "atlas-home-headrow" });
  const heading = top.createDiv({ cls: "atlas-home-heading" });
  heading.createDiv({ cls: "atlas-home-title", text: spec.title });
  const description = heading.createDiv({ cls: "atlas-home-desc" });

  const controls = top.createDiv({ cls: "atlas-home-controls" });
  const field = controls.createEl("label", { cls: "atlas-search" });
  field.createSpan({ cls: "atlas-search-glyph", text: "⌕" });
  const search = field.createEl("input", {
    cls: "atlas-search-input",
    type: "text",
    placeholder: spec.searchPlaceholder,
  });
  search.addEventListener("input", () => handlers.onSearch(search.value));
  search.addEventListener("keydown", (event) => {
    if (event.key === "Enter") handlers.onSubmit();
    else if (event.key === "Escape" && search.value) {
      search.value = "";
      handlers.onSearch("");
    }
  });
  if (spec.createType) {
    const { createType } = spec;
    taskButton(controls, {
      label: `+ New ${TYPE_LOOKS[createType].label.toLowerCase()}`,
      primary: true,
      run: () => ctx.actions.createObject({ type: createType, prefill: {} }),
    });
  }
  if (spec.quick) spec.quick(head.createDiv({ cls: "atlas-home-quick" }));

  const toolbar = header.createDiv({ cls: "atlas-toolbar" });
  const body = page.createDiv({ cls: "atlas-home-body" });
  return { page, tag, description, search, toolbar, body };
}
