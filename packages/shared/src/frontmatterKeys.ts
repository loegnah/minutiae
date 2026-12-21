/** Every Minutiae frontmatter key starts with this; there is no per-plugin segment. */
export const FRONTMATTER_KEY_PREFIX = "mnt_";

/** Keys more than one Minutiae plugin reads or writes; a plugin's own keys live in that plugin. */
export const SHARED_FRONTMATTER_KEYS = {
  /** The object type; it must match the type folder the note is in. */
  object: "mnt_object",
  created: "mnt_created",
  description: "mnt_description",
  color: "mnt_color",
  related: "mnt_related",
} as const;
export type SharedFrontmatterField = keyof typeof SHARED_FRONTMATTER_KEYS;
export type SharedFrontmatterKey = (typeof SHARED_FRONTMATTER_KEYS)[SharedFrontmatterField];
