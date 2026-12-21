import type { ObjectGraph } from "../objectGraph";
import type { AtlasObject } from "../objectIndex";

/** Obsidian adds the frontmatter's offsets, which move with every edit above them and show nothing. */
const IGNORED_FRONTMATTER_KEYS = new Set(["position"]);

/** The objects the frontmatter links to; the header shows their titles. */
function linkedTitles(graph: ObjectGraph, object: AtlasObject): unknown[] {
  return graph
    .outgoing(object.path)
    .filter((edge) => edge.key !== null)
    .map((edge) => {
      const target = graph.index.get(edge.to);
      return [edge.key, edge.to, target?.id ?? null, target?.title ?? null];
    });
}

/**
 * Two renders with the same key look the same. The key holds the object's own fields and
 * everything its layout derived (`model`); the note body is not part of it.
 */
export function renderKey(object: AtlasObject, graph: ObjectGraph, model: unknown): string {
  const frontmatter = Object.fromEntries(
    Object.entries(object.frontmatter).filter(([key]) => !IGNORED_FRONTMATTER_KEYS.has(key)),
  );
  return JSON.stringify([
    object.path,
    object.id,
    object.title,
    frontmatter,
    linkedTitles(graph, object),
    model,
  ]);
}
