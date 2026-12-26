/** Where note text and its version come from; main wires Obsidian's vault, tests pass a fake. */
export interface NoteSource {
  /** Changes whenever the note is saved; null when the note does not exist. */
  version(path: string): string | null;
  read(path: string): Promise<string | null>;
}

interface Entry {
  version: string;
  lines: readonly string[];
}

/** Keeps the lines of notes that a page quotes. Reads are async, so a page asks and is told when the lines arrive. */
export class NoteLines {
  private readonly entries = new Map<string, Entry>();
  private readonly loading = new Map<string, string>();
  private readonly listeners = new Set<() => void>();

  constructor(private readonly source: NoteSource) {}

  /** The lines as last read; they can be one version behind while a newer read runs. */
  get(path: string): readonly string[] | null {
    const version = this.source.version(path);
    if (version === null) return null;
    const entry = this.entries.get(path);
    if (entry?.version !== version) this.load(path, version);
    return entry?.lines ?? null;
  }

  forget(path: string): void {
    this.entries.delete(path);
    this.loading.delete(path);
  }

  rename(oldPath: string, newPath: string): void {
    if (oldPath === newPath) return;
    const entry = this.entries.get(oldPath);
    if (entry) {
      this.entries.delete(oldPath);
      this.entries.set(newPath, entry);
    }
    this.loading.delete(oldPath);
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private load(path: string, version: string): void {
    if (this.loading.get(path) === version) return;
    this.loading.set(path, version);
    void this.source
      .read(path)
      .then((text) => {
        // A newer read or a forget replaced this one.
        if (this.loading.get(path) !== version) return;
        this.loading.delete(path);
        if (text === null) return;
        this.entries.set(path, { version, lines: text.split(/\r?\n/) });
        for (const listener of this.listeners) listener();
      })
      .catch(() => {
        if (this.loading.get(path) === version) this.loading.delete(path);
      });
  }
}
