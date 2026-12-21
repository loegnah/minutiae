export interface Wikilink {
  /** The note part: no heading, block reference or alias. */
  linktext: string;
  alias: string | null;
}

const WIKILINK_PATTERN = /^\s*\[\[([^\]|#^]*)(?:[#^][^\]|]*)?(?:\|([^\]]*))?\]\]\s*$/;

/** Reads a whole frontmatter value such as "[[INI-6 minutiae|minutiae]]"; anything else is null. */
export function parseWikilink(value: unknown): Wikilink | null {
  if (typeof value !== "string") return null;
  const match = WIKILINK_PATTERN.exec(value);
  const linktext = match?.[1].trim();
  if (!match || !linktext) return null;
  return { linktext, alias: match[2]?.trim() || null };
}

export function toWikilink(linktext: string): string {
  return `[[${linktext}]]`;
}

/** A frontmatter value as a list: a scalar becomes one item, null and undefined none. */
export function toValueList(value: unknown): unknown[] {
  if (value === null || value === undefined || value === "") return [];
  return Array.isArray(value) ? value : [value];
}
