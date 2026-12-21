/** Reads `mnt_related`: a list of wikilinks such as "[[Payment revamp]]"; a lone string is one link. */
export function normalizeNoteLinks(value: unknown): string[] {
  const links: string[] = [];
  for (const item of Array.isArray(value) ? value : [value]) {
    if (typeof item !== "string") continue;
    const link = item.trim();
    if (link && !links.includes(link)) links.push(link);
  }
  return links;
}

export interface NoteLinkChanges {
  added: readonly string[];
  removed: readonly string[];
}

export function diffNoteLinks(
  previous: readonly string[],
  next: readonly string[],
): NoteLinkChanges {
  return {
    added: next.filter((link) => !previous.includes(link)),
    removed: previous.filter((link) => !next.includes(link)),
  };
}

export function hasNoteLinkChanges(changes: NoteLinkChanges): boolean {
  return changes.added.length > 0 || changes.removed.length > 0;
}

/** Edits only the named links, so entries written elsewhere in the meantime stay exactly as they are. */
export function applyNoteLinkChanges(value: unknown, changes: NoteLinkChanges): unknown[] {
  const removed = new Set(changes.removed);
  const kept = (Array.isArray(value) ? value : normalizeNoteLinks(value)).filter(
    (item) => !(typeof item === "string" && removed.has(item.trim())),
  );
  const present = new Set(normalizeNoteLinks(kept));
  for (const link of normalizeNoteLinks([...changes.added])) {
    if (present.has(link)) continue;
    kept.push(link);
    present.add(link);
  }
  return kept;
}

export interface NoteLinkParts {
  /** What `openLinkText` takes: the target with an optional #heading. */
  linktext: string;
  display: string;
}

/** Splits "[[target#heading|alias]]"; text without brackets is taken as the link text itself. */
export function parseNoteLink(link: string): NoteLinkParts {
  const trimmed = link.trim();
  const inner = /^\[\[([^\]]*)\]\]$/.exec(trimmed)?.[1] ?? trimmed;
  const separator = inner.indexOf("|");
  const linktext = (separator === -1 ? inner : inner.slice(0, separator)).trim();
  const alias = separator === -1 ? "" : inner.slice(separator + 1).trim();
  return { linktext, display: alias || linktext };
}
