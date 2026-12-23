/** Reads the saved notes whose body was left open; anything else is dropped. */
export function parseExpandedBodies(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.filter((path): path is string => typeof path === "string") : [];
}

/** The hub notes whose body is shown instead of folded; `onChange` receives the new list to save. */
export class ExpandedBodies {
  private readonly paths: Set<string>;

  constructor(
    paths: readonly string[],
    private readonly onChange: (paths: string[]) => void,
  ) {
    this.paths = new Set(paths);
  }

  has(path: string): boolean {
    return this.paths.has(path);
  }

  set(path: string, expanded: boolean): void {
    if (expanded === this.paths.has(path)) return;
    if (expanded) this.paths.add(path);
    else this.paths.delete(path);
    this.save();
  }

  remove(path: string): void {
    if (this.paths.delete(path)) this.save();
  }

  rename(oldPath: string, newPath: string): void {
    if (!this.paths.delete(oldPath)) return;
    this.paths.add(newPath);
    this.save();
  }

  private save(): void {
    this.onChange([...this.paths]);
  }
}
