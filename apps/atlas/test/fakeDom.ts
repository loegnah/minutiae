/** Just enough of Obsidian's element helpers (createEl, addClass, ...) for the block builders. */
export class FakeElement {
  readonly children: FakeElement[] = [];
  parent: FakeElement | null = null;
  readonly classes = new Set<string>();
  readonly attrs = new Map<string, string>();
  readonly styles = new Map<string, string>();
  readonly style = { setProperty: (name: string, value: string) => this.styles.set(name, value) };
  private readonly listeners = new Map<string, ((event: unknown) => void)[]>();
  private ownText = "";
  value = "";
  scrollTop = 0;
  checked = false;
  disabled = false;
  selected = false;
  focused = false;
  placeholder = "";
  type = "";
  rows = 0;
  tabIndex = -1;

  constructor(readonly tag: string) {}

  createEl(tag: string, info?: unknown): FakeElement {
    const options =
      typeof info === "string" ? { cls: info } : ((info ?? {}) as Record<string, unknown>);
    const child = new FakeElement(tag);
    const cls = options.cls;
    if (cls)
      for (const name of String(Array.isArray(cls) ? cls.join(" ") : cls).split(" "))
        child.addClass(name);
    if (typeof options.text === "string") child.ownText = options.text;
    if (typeof options.value === "string") child.value = options.value;
    if (typeof options.type === "string") child.type = options.type;
    if (typeof options.placeholder === "string") child.placeholder = options.placeholder;
    if (typeof options.title === "string") child.attrs.set("title", options.title);
    child.parent = this;
    this.children.push(child);
    return child;
  }

  createDiv(info?: unknown): FakeElement {
    return this.createEl("div", info);
  }

  createSpan(info?: unknown): FakeElement {
    return this.createEl("span", info);
  }

  empty(): void {
    for (const child of this.children) child.parent = null;
    this.children.length = 0;
    this.ownText = "";
  }

  remove(): void {
    if (!this.parent) return;
    const index = this.parent.children.indexOf(this);
    if (index >= 0) this.parent.children.splice(index, 1);
    this.parent = null;
  }

  insertBefore(child: FakeElement, before: FakeElement | null): void {
    child.remove();
    child.parent = this;
    const at = before ? this.children.indexOf(before) : this.children.length;
    this.children.splice(at, 0, child);
  }

  focus(): void {
    this.focused = true;
    this.dispatch("focus");
  }

  blur(): void {
    this.focused = false;
    this.dispatch("blur");
  }

  addClass(...names: string[]): void {
    for (const name of names) if (name) this.classes.add(name);
  }

  toggleClass(name: string, force: boolean): void {
    if (force) this.classes.add(name);
    else this.classes.delete(name);
  }

  hasClass(name: string): boolean {
    return this.classes.has(name);
  }

  querySelector(selector: string): FakeElement | null {
    if (!selector.startsWith(".")) return null;
    const cls = selector.slice(1);
    return this.all().find((element) => element.hasClass(cls)) ?? null;
  }

  setAttr(name: string, value: string): void {
    this.attrs.set(name, value);
  }

  setText(text: string): void {
    this.ownText = text;
  }

  removeEventListener(type: string, listener: (event: unknown) => void): void {
    this.listeners.set(
      type,
      (this.listeners.get(type) ?? []).filter((other) => other !== listener),
    );
  }

  addEventListener(type: string, listener: (event: unknown) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  dispatch(type: string, event: unknown = {}): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }

  get text(): string {
    return this.ownText + this.children.map((child) => child.text).join("");
  }

  all(): FakeElement[] {
    return this.children.flatMap((child) => [child, ...child.all()]);
  }

  find(className: string): FakeElement {
    const found = this.all().find((element) => element.hasClass(className));
    if (!found) throw new Error(`No element with class ${className}`);
    return found;
  }

  findAll(className: string): FakeElement[] {
    return this.all().filter((element) => element.hasClass(className));
  }
}

export function fakeRoot(): FakeElement & HTMLElement {
  return new FakeElement("div") as unknown as FakeElement & HTMLElement;
}
