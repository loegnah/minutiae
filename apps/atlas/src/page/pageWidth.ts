const DATA_KEY = "widePages";

export function parseWidePages(data: unknown): boolean {
  return (
    data !== null &&
    typeof data === "object" &&
    (data as Record<string, unknown>)[DATA_KEY] === true
  );
}

export function widePagesData(wide: boolean): Record<string, boolean> {
  return { [DATA_KEY]: wide };
}

/** Whether object pages fill their pane; one choice for all pages. `onChange` receives it to save. */
export class PageWidth {
  constructor(
    private wide: boolean,
    private readonly onChange: (wide: boolean) => void,
  ) {}

  isWide(): boolean {
    return this.wide;
  }

  toggle(): void {
    this.wide = !this.wide;
    this.onChange(this.wide);
  }
}
