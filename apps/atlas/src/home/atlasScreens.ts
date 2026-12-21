import type { PageActions } from "../page/context";
import { TYPE_LOOKS } from "../page/typeLook";
import { type ObjectType, OBJECT_TYPES, TYPE_SCHEMAS } from "../schema";
import { type ChipView, type HomeContext, type PreparedIndex } from "./common";
import { type ScreenFrame, buildFrame } from "./frame";
import { toolbarChip } from "./homeBlocks";
import { homeDescription, homeModel, renderHome, renderQuickCreate } from "./homePage";
import { indexFor } from "./indexes";
import { type AtlasScreen, HOME_SCREEN, type HomeEnv, TYPE_PLURALS } from "./types";

const HOME_GLYPH = "◎";
const NAV_GROUPS = [
  { group: "doc", label: "문서형" },
  { group: "hub", label: "허브형" },
] as const;

export interface ScreensDeps {
  /** A fresh snapshot for each draw. */
  env(): HomeEnv;
  actions: PageActions;
  vaultName: string;
  /** The user moved to another screen, so the view should save it. */
  onScreenChange(): void;
}

interface NavItem {
  button: HTMLElement;
  count: HTMLElement | null;
}

/** The Atlas tab: a nav on the left and the selected screen on the right. */
export class AtlasScreens {
  private screen: AtlasScreen = HOME_SCREEN;
  private query = "";
  private chips = new Set<string>();
  private frame: ScreenFrame | null = null;
  private lastKey = "";
  /** The row that Enter in the search box opens. */
  private firstPath: string | null = null;
  private readonly navItems = new Map<AtlasScreen, NavItem>();
  private readonly main: HTMLElement;
  private readonly ctx: HomeContext;

  constructor(
    root: HTMLElement,
    private readonly deps: ScreensDeps,
  ) {
    this.ctx = { actions: deps.actions, go: (screen) => this.go(screen) };
    this.buildNav(root.createDiv({ cls: "atlas-nav" }));
    this.main = root.createDiv({ cls: "atlas-home-main" });
  }

  current(): AtlasScreen {
    return this.screen;
  }

  /** Shows a screen without telling the view; the view asked for it. */
  show(screen: AtlasScreen): void {
    if (this.frame && screen === this.screen) {
      this.refresh();
      return;
    }
    this.screen = screen;
    this.query = "";
    this.chips = new Set();
    this.lastKey = "";
    this.main.empty();
    this.main.scrollTop = 0;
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
    const { frame } = this;
    if (!frame) return;
    const env = this.deps.env();
    this.updateNav(env);
    if (this.screen === HOME_SCREEN) this.refreshHome(frame, env);
    else this.refreshIndex(frame, env, this.screen);
  }

  private go(screen: AtlasScreen): void {
    this.show(screen);
    this.deps.onScreenChange();
  }

  private frameSpec(screen: AtlasScreen): Parameters<typeof buildFrame>[2] {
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

  private refreshIndex(frame: ScreenFrame, env: HomeEnv, type: ObjectType): void {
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

  private buildNav(nav: HTMLElement): void {
    const brand = nav.createDiv({ cls: "atlas-nav-brand" });
    brand.createEl("b", { text: "ATLAS" });
    brand.createSpan({ cls: "atlas-stripes" });
    this.addNavItem(nav.createDiv({ cls: "atlas-nav-group" }), HOME_SCREEN, HOME_GLYPH, "Home");
    for (const { group, label } of NAV_GROUPS) {
      const element = nav.createDiv({ cls: "atlas-nav-group" });
      element.createDiv({ cls: "atlas-nav-label", text: label });
      for (const type of OBJECT_TYPES.filter((type) => TYPE_SCHEMAS[type].group === group)) {
        this.addNavItem(element, type, TYPE_LOOKS[type].glyph, TYPE_PLURALS[type], true);
      }
    }
  }

  private addNavItem(
    parent: HTMLElement,
    screen: AtlasScreen,
    glyph: string,
    label: string,
    withCount = false,
  ): void {
    const button = parent.createEl("button", { cls: "atlas-nav-item" });
    button.createSpan({ cls: "atlas-nav-glyph", text: glyph });
    button.createSpan({ cls: "atlas-nav-name", text: label });
    const count = withCount ? button.createSpan({ cls: "atlas-nav-count" }) : null;
    button.addEventListener("click", () => this.go(screen));
    this.navItems.set(screen, { button, count });
  }

  private updateNav(env: HomeEnv): void {
    for (const [screen, item] of this.navItems) {
      item.button.setAttr("aria-current", String(screen === this.screen));
      if (item.count && screen !== HOME_SCREEN) {
        item.count.setText(String(env.graph.index.list(screen).length));
      }
    }
  }
}
