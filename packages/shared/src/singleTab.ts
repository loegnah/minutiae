import { type TabScopes, TabsController, createTabsState } from "./tabs";

/** The tabs of a phone: always one, so opening a scope in a new tab moves the one there is. */
export class SingleTabController<Scope> extends TabsController<Scope> {
  constructor(scopes: TabScopes<Scope>) {
    super(scopes, createTabsState(scopes));
  }

  override open(scope: Scope): void {
    this.navigate(scope);
  }
}

export interface LeafScopeHistoryOptions<Scope, Shown extends Scope> {
  scopes: TabScopes<Scope>;
  tabs: TabsController<Scope>;
  initial: Shown;
  /** False for scopes that another view shows. */
  isShown(scope: Scope): scope is Shown;
  /** Sets the state on the view's leaf, which comes back through `restore`. */
  setLeafState(state: Record<string, unknown>): void;
}

/** Puts the scopes of a view in its leaf's own history, so Obsidian's Back and Forward move between them. */
export class LeafScopeHistory<Scope, Shown extends Scope = Scope> {
  private recorded: Shown;

  constructor(private readonly options: LeafScopeHistoryOptions<Scope, Shown>) {
    this.recorded = options.initial;
  }

  /** The scope the leaf has now; it trails the tabs until Obsidian has read the old state. */
  current(): Shown {
    return this.recorded;
  }

  getState(): Record<string, unknown> {
    return { scope: this.recorded };
  }

  /** Returns whether the scope changed, which is when Obsidian should add a history entry. */
  restore(state: unknown): boolean {
    const { scopes, tabs, isShown } = this.options;
    const raw =
      state !== null && typeof state === "object" ? (state as { scope?: unknown }).scope : null;
    const scope = scopes.parse(raw);
    if (scope === null || !isShown(scope) || this.isSame(scope, this.recorded)) return false;
    this.recorded = scope;
    if (!this.isSame(scope, tabs.getScope())) tabs.follow(scope);
    return true;
  }

  followTabs(): () => void {
    const { tabs, isShown, setLeafState } = this.options;
    return tabs.subscribe(() => {
      const scope = tabs.getScope();
      if (isShown(scope) && !this.isSame(scope, this.recorded)) setLeafState({ scope });
    });
  }

  private isSame(a: Scope, b: Scope): boolean {
    return this.options.scopes.key(a) === this.options.scopes.key(b);
  }
}
