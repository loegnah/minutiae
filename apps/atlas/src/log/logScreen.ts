import {
  type KeyedItem,
  KeyedElements,
  type OwnPosition,
  type OwnScreen,
  type RenderMarkdown,
  followLink,
  homeCrumb,
  placeInOrder,
} from "../home/ownScreen";
import type { HomeEnv } from "../home/types";
import { actionButton, opensInNewLeaf } from "../page/blocks";
import type { PageActions } from "../page/context";
import { type LogDay, type LogFold, type LogModel, logModel } from "./logModel";

export interface LogScreenDeps {
  onHome(newTab: boolean): void;
  /** Opens the note itself, where the entries can be edited. */
  openDocument(path: string): void;
  /** Asks the user for a new entry. */
  compose(): void;
  openLink: PageActions["openLink"];
  renderMarkdown: RenderMarkdown;
}

/** Closer to the end than this counts as being at the end. */
const END_DISTANCE = 40;

/** Every log entry in one column, newest at the bottom, where the screen opens and stays. */
export class LogScreen implements OwnScreen {
  private readonly page: HTMLElement;
  private readonly openLatest: HTMLButtonElement;
  private readonly sections: HTMLElement;
  private readonly empty: HTMLElement;
  private readonly toEnd: HTMLButtonElement;
  private readonly elements = new KeyedElements();
  private readonly openFolds = new Set<string>();
  private readonly sizes: ResizeObserver;
  private model: LogModel | null = null;
  private followsEnd = true;
  private lastScrollTop = 0;
  /** A restored position that the content is not yet tall enough to reach. */
  private pendingTop: number | null = null;

  constructor(
    private readonly scroller: HTMLElement,
    private readonly deps: LogScreenDeps,
  ) {
    this.page = scroller.createDiv({ cls: "atlas-log" });
    homeCrumb(this.page, "≡ Log", deps.onHome);
    const head = this.page.createDiv({ cls: "atlas-home-headrow" });
    head.createDiv({ cls: "atlas-home-title", text: "Log" });
    this.openLatest = actionButton(head, {
      label: "원문 열기",
      onClick: () => {
        if (this.model?.latestPath) deps.openDocument(this.model.latestPath);
      },
    });
    this.sections = this.page.createDiv({ cls: "atlas-log-sections" });
    this.empty = this.page.createDiv({ cls: "atlas-log-empty" });
    // At the end, because the screen opens there.
    actionButton(this.page.createDiv({ cls: "atlas-log-add" }), {
      label: "+ 새 로그",
      onClick: () => deps.compose(),
    });
    this.toEnd = this.page.createEl("button", { cls: "atlas-log-to-end", text: "↓ 최신 로그" });
    this.toEnd.addEventListener("click", () => this.scrollToEnd());
    scroller.addEventListener("scroll", this.onScroll);
    // Embeds and images grow after the draw, and the pane can change its height.
    this.sizes = new ResizeObserver(() => this.keepEnd());
    this.sizes.observe(this.page);
    this.sizes.observe(scroller);
  }

  refresh(env: HomeEnv): void {
    this.model = logModel(env);
    this.draw(this.model);
  }

  position(): OwnPosition {
    const scrollTop = this.followsEnd ? null : (this.pendingTop ?? this.scroller.scrollTop);
    return { scrollTop, folds: [...this.openFolds] };
  }

  restorePosition({ scrollTop, folds }: OwnPosition): void {
    this.openFolds.clear();
    for (const fold of folds) this.openFolds.add(fold);
    this.followsEnd = scrollTop === null;
    this.pendingTop = scrollTop;
    if (this.model) this.draw(this.model);
  }

  destroy(): void {
    this.sizes.disconnect();
    this.scroller.removeEventListener("scroll", this.onScroll);
    this.elements.clear();
    this.page.remove();
  }

  private draw({ folds, days, latestPath, isComplete }: LogModel): void {
    const items = [
      ...folds.map((fold) => this.foldItem(fold)),
      ...days.map((day) => this.dayItem(day)),
    ];
    placeInOrder(this.sections, this.elements.sync(this.sections, items));
    this.openLatest.disabled = latestPath === null;
    this.empty.setText(isComplete ? emptyText(folds, days) : "");
    this.keepEnd();
  }

  private foldItem(fold: LogFold): KeyedItem {
    const isOpen = this.openFolds.has(fold.path);
    return {
      key: `fold:${fold.path}`,
      signature: JSON.stringify([isOpen, fold.label, fold.count, isOpen ? fold.days : null]),
      build: (parent) => {
        const element = parent.createDiv({ cls: "atlas-log-fold" });
        const head = element.createDiv({ cls: "atlas-log-fold-head" });
        const toggle = head.createEl("button", { cls: "atlas-log-fold-toggle" });
        toggle.setAttr("aria-expanded", String(isOpen));
        toggle.createSpan({ cls: "atlas-log-caret", text: "›" });
        toggle.createEl("b", { text: fold.label });
        toggle.createSpan({ cls: "atlas-log-count", text: `로그 ${fold.count}개` });
        toggle.addEventListener("click", () => this.toggleFold(fold.path));
        actionButton(head, {
          label: "원문",
          small: true,
          onClick: () => this.deps.openDocument(fold.path),
        });
        const body = isOpen ? element.createDiv({ cls: "atlas-log-fold-days" }) : null;
        const disposals = body ? fold.days.map((day) => this.buildDay(body, day).dispose) : [];
        return { element, dispose: () => disposals.forEach((dispose) => dispose()) };
      },
    };
  }

  private toggleFold(path: string): void {
    if (this.openFolds.has(path)) this.openFolds.delete(path);
    else this.openFolds.add(path);
    this.followsEnd = false;
    if (this.model) this.draw(this.model);
    const fold = this.elements.get(`fold:${path}`);
    fold?.querySelector<HTMLElement>(".atlas-log-fold-toggle")?.focus({ preventScroll: true });
    this.updateToEnd();
  }

  private dayItem(day: LogDay): KeyedItem {
    return {
      key: `day:${day.day}`,
      signature: JSON.stringify(day),
      build: (parent) => this.buildDay(parent, day),
    };
  }

  private buildDay(parent: HTMLElement, day: LogDay): ReturnType<KeyedItem["build"]> {
    const element = parent.createDiv({
      cls: day.isToday ? "atlas-log-day is-today" : "atlas-log-day",
    });
    const date = element.createDiv({ cls: "atlas-log-date" });
    date.createEl("b", { text: String(day.date) });
    date.createSpan({ cls: "atlas-log-day-name", text: day.name });
    date.createSpan({ text: day.month });
    const list = element.createDiv({ cls: "atlas-log-entries" });
    const disposals = day.entries.map(({ time, title, body, path }) => {
      const entry = list.createDiv({ cls: "atlas-log-entry" });
      const stamp = entry.createEl("time", { text: time });
      stamp.setAttr("datetime", `${day.day}T${time}`);
      const content = entry.createDiv({ cls: "atlas-log-content" });
      const heading = content.createDiv({ cls: "atlas-log-title" });
      heading.setAttr("role", "heading");
      heading.setAttr("aria-level", "3");
      const text = content.createDiv({ cls: "atlas-log-text markdown-rendered" });
      content.addEventListener("click", (event) => {
        if (followLink(event.target, path, this.deps.openLink, opensInNewLeaf(event))) {
          event.preventDefault();
        }
      });
      const releaseTitle = this.deps.renderMarkdown(title, heading, path);
      const releaseText = body ? this.deps.renderMarkdown(body, text, path) : () => {};
      return () => {
        releaseTitle();
        releaseText();
      };
    });
    return { element, dispose: () => disposals.forEach((dispose) => dispose()) };
  }

  /** Text that grows below also leaves the end behind, so only a move up counts as leaving it. */
  private readonly onScroll = (): void => {
    const { scrollTop } = this.scroller;
    if (scrollTop < this.lastScrollTop) this.pendingTop = null;
    // A clamped restore sits at the end without the user having gone there.
    if (this.pendingTop === null) {
      if (this.distanceToEnd() < END_DISTANCE) this.followsEnd = true;
      else if (scrollTop < this.lastScrollTop) this.followsEnd = false;
    }
    this.lastScrollTop = scrollTop;
    this.updateToEnd();
  };

  private distanceToEnd(): number {
    const { scrollHeight, scrollTop, clientHeight } = this.scroller;
    return scrollHeight - scrollTop - clientHeight;
  }

  private keepEnd(): void {
    if (this.followsEnd) return this.scrollToEnd();
    if (this.pendingTop !== null) {
      this.scroller.scrollTop = this.pendingTop;
      this.lastScrollTop = this.scroller.scrollTop;
      if (this.lastScrollTop >= this.pendingTop - 1) this.pendingTop = null;
    }
    this.updateToEnd();
  }

  private scrollToEnd(): void {
    this.followsEnd = true;
    this.pendingTop = null;
    this.scroller.scrollTop = this.scroller.scrollHeight;
    this.updateToEnd();
  }

  private updateToEnd(): void {
    this.toEnd.toggleClass("is-hidden", this.followsEnd);
  }
}

function emptyText(folds: readonly LogFold[], days: readonly LogDay[]): string {
  if (days.length > 0) return "";
  if (folds.length > 0) return "최근 10일 동안 쓴 로그가 없습니다.";
  return "아직 로그가 없습니다. AI나 minutiae CLI로 쓴 로그도 여기에 쌓입니다.";
}
