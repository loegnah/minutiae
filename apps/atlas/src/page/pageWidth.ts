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
