/** The part of Obsidian's `App` that keeps per-vault state on this device. */
export interface LocalStore {
  loadLocalStorage(key: string): unknown;
  saveLocalStorage(key: string, data: unknown): void;
}

/** Reads state kept on this device; the first read takes over `legacy`, what older versions left in data.json. */
export function loadLocalState(store: LocalStore, key: string, legacy: unknown): unknown {
  const stored = store.loadLocalStorage(key) ?? null;
  if (stored !== null || legacy === undefined) return stored;
  store.saveLocalStorage(key, legacy);
  return legacy;
}
