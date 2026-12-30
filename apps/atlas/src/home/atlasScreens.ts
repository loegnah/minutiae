import { TYPE_LOOKS } from "@minutiae/shared/typeLooks";

import type { PageActions } from "../page/context";
import { type ChipView, type HomeContext, type PreparedIndex } from "./common";
import { type ScreenFrame, buildFrame } from "./frame";
import { toolbarChip } from "./homeBlocks";
import { homeDescription, homeModel, renderHome, renderQuickCreate } from "./homePage";
import { indexFor } from "./indexes";
import type { OwnPosition, OwnScreen } from "./ownScreen";
import {
  type AtlasScreen,
  HOME_GLYPH,
  HOME_SCREEN,
  type HomeEnv,
  type ListedType,
  type OwnScreenType,
  TYPE_PLURALS,
  isOwnScreenType,
} from "./types";

export interface ScreensDeps {
  /** A fresh snapshot for each draw. */
  env(): HomeEnv;
  actions: PageActions;
  vaultName: string;
  /** The user asks for another screen; the tabs decide which one `show` gets. */
  go: HomeContext["go"];
  /** Builds a screen that draws itself inside `scroller`. */
  buildOwnScreen(type: OwnScreenType, scroller: HTMLElement): OwnScreen;
}

/** What the user set on a screen, kept while another tab or a note takes its place. */
export interface ScreenSnapshot {
  screen: AtlasScreen;
  query: string;
  chips: readonly string[];
  scrollTop: number;
  own?: OwnPosition;
}

/** The content of the active Atlas tab: one screen, home or the index of a type; the explorer draws the nav. */
export class AtlasScreens {
  private screen: AtlasScreen = HOME_SCREEN;
  private query = "";
  private chips = new Set<string>();
  private frame: ScreenFrame | null = null;
  private ownScreen: OwnScreen | null = null;
  private lastKey = "";
  /** The row that Enter in the search box opens. */
  private firstPath: string | null = null;
  private readonly main: HTMLElement;
  private readonly ctx: HomeContext;

  constructor(
    root: HTMLElement,
    private readonly deps: ScreensDeps,
  ) {
    this.ctx = { actions: deps.actions, go: deps.go };
    this.main = root.createDiv({ cls: "atlas-home-main" });
  }

  snapshot(): ScreenSnapshot {
    const { screen, query, chips, main } = this;
    const own = this.ownScreen?.position?.();
    return { screen, query, chips: [...chips], scrollTop: main.scrollTop, own };
  }

  restore({ screen, query, chips, scrollTop, own }: ScreenSnapshot): void {
    this.show(screen);
    this.query = query;
    this.chips = new Set(chips);
    if (this.frame) this.frame.search.value = query;
    this.refresh();
    if (!this.ownScreen) this.main.scrollTop = scrollTop;
    else if (own) this.ownScreen.restorePosition?.(own);
  }

  destroy(): void {
    this.ownScreen?.destroy();
    this.ownScreen = null;
  }

  show(screen: AtlasScreen): void {
    if ((this.frame || this.ownScreen) && screen === this.screen) {
      this.refresh();
      return;
    }
    this.screen = screen;
    this.query = "";
    this.chips = new Set();
    this.lastKey = "";
    this.destroy();
    this.main.empty();
    this.main.scrollTop = 0;
    if (isOwnScreenType(screen)) {
      this.frame = null;
      this.ownScreen = this.deps.buildOwnScreen(screen, this.main);
      this.refresh();
      return;
    }
    this.frame = buildFrame(this.main, this.ctx, this.frameSpec(screen), {
      onSearch: (query) => {
        this.query = query;
        this.refresh();
      },
      onSubmit: () => {
        if (this.firstPath) this.deps.actions.openObject(this.firstPath, false);
      },
    });
    this.refresh();
  }

  /** Draws again from the current data; a screen that looks the same is left alone. */
  refresh(): void {
    const { frame, screen, ownScreen } = this;
    if (ownScreen) ownScreen.refresh(this.deps.env());
    if (!frame || isOwnScreenType(screen)) return;
    const env = this.deps.env();
    if (screen === HOME_SCREEN) this.refreshHome(frame, env);
    else this.refreshIndex(frame, env, screen);
  }

  private frameSpec(screen: typeof HOME_SCREEN | ListedType): Parameters<typeof buildFrame>[2] {
    if (screen === HOME_SCREEN) {
      return {
        glyph: HOME_GLYPH,
        barTitle: "Atlas home",
        title: "Atlas",
        searchPlaceholder: "모든 객체 검색 (ID, 제목)",
        quick: (element) => renderQuickCreate(this.ctx, element),
      };
    }
    const look = TYPE_LOOKS[screen];
    return {
      glyph: look.glyph,
      barTitle: `${look.label} index`,
      title: `${look.glyph} ${TYPE_PLURALS[screen]}`,
      searchPlaceholder: `${look.label} 검색`,
      createType: screen,
      onHome: (newTab) => this.deps.go(HOME_SCREEN, newTab),
    };
  }

  private refreshHome(frame: ScreenFrame, env: HomeEnv): void {
    const model = homeModel(env, this.query);
    this.firstPath = model.results?.[0]?.ref.path ?? null;
    const key = JSON.stringify(model);
    if (key === this.lastKey) return;
    this.lastKey = key;
    frame.tag.setText(this.deps.vaultName);
    frame.description.setText(homeDescription(model));
    frame.toolbar.empty();
    frame.body.empty();
    renderHome(this.ctx, model, frame.body);
  }

  private refreshIndex(frame: ScreenFrame, env: HomeEnv, type: ListedType): void {
    const prepared = indexFor(type).prepare(env, { query: this.query, chips: this.chips });
    this.firstPath = prepared.firstPath;
    if (prepared.key === this.lastKey) return;
    this.lastKey = prepared.key;
    frame.tag.setText(String(prepared.total));
    frame.description.setText("");
    this.renderToolbar(frame.toolbar, prepared);
    frame.body.empty();
    prepared.render(this.ctx, frame.body);
  }

  private renderToolbar(toolbar: HTMLElement, prepared: PreparedIndex): void {
    toolbar.empty();
    for (const chip of prepared.chips) {
      toolbarChip(toolbar, {
        label: chip.label,
        on: chip.on,
        onToggle: () => this.toggleChip(chip),
      });
    }
    toolbar.createSpan({ cls: "atlas-spacer" });
    if (prepared.shown !== prepared.candidates) {
      toolbarChip(toolbar, { label: `${prepared.shown} / ${prepared.candidates}` });
    }
    toolbarChip(toolbar, { label: `정렬: ${prepared.sort}` });
  }

  private toggleChip(chip: ChipView): void {
    if (this.chips.has(chip.id)) this.chips.delete(chip.id);
    else this.chips.add(chip.id);
    this.refresh();
  }
}
