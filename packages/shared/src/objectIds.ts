/** A leading `<PREFIX>-<number>` in a file name is the id; the rest is the title. */
const LEADING_ID_PATTERN = /^([A-Za-z][A-Za-z0-9]*-\d+)(?:[\s_-]+(.*))?$/;

/** Default `idPrefix` of the object types more than one plugin creates. */
export const SHARED_OBJECT_ID_PREFIXES = {
  team: "TEAM",
  initiative: "INI",
  project: "PRJ",
  issue: "ISS",
} as const;

export interface ObjectFileName {
  /** Upper-cased; null when the name does not start with an id. */
  id: string | null;
  /** The whole name when there is no id or nothing follows it. */
  title: string;
}

export function parseObjectFileName(basename: string): ObjectFileName {
  const trimmed = basename.trim();
  const match = LEADING_ID_PATTERN.exec(trimmed);
  if (!match) return { id: null, title: trimmed };
  const title = match[2]?.trim();
  return { id: match[1].toUpperCase(), title: title ? title : trimmed };
}

export function normalizePrefix(prefix: string, fallback: string): string {
  const cleaned = prefix
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  return cleaned.length > 0 ? cleaned : fallback;
}

/** Pass the names of every note in the type folder, subfolders included, so no number repeats. */
export function nextObjectId(prefix: string, basenames: readonly string[]): string {
  const normalizedPrefix = normalizePrefix(prefix, "");
  if (!normalizedPrefix) throw new Error(`"${prefix}" is not a valid id prefix.`);
  let maxNumber = 0;
  for (const basename of basenames) {
    const id = parseObjectFileName(basename).id;
    const separator = id?.lastIndexOf("-") ?? -1;
    if (!id || id.slice(0, separator) !== normalizedPrefix) continue;
    const value = Number.parseInt(id.slice(separator + 1), 10);
    if (Number.isFinite(value) && value > maxNumber) maxNumber = value;
  }
  return `${normalizedPrefix}-${maxNumber + 1}`;
}

export function sanitizeFileName(input: string): string {
  return input
    .replace(/[\\/:*?"<>|]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/\.+$/g, "")
    .trim()
    .slice(0, 80)
    .trim();
}

/** `<ID> <title>.md`; the id or the title alone when the other is empty. */
export function buildObjectFileName(id: string | null, title: string): string {
  const safeId = sanitizeFileName(id ?? "");
  const safeTitle = sanitizeFileName(title);
  if (!safeTitle) return `${safeId || "untitled"}.md`;
  if (!safeId) return `${safeTitle}.md`;
  return `${safeId} ${safeTitle}.md`;
}
