/** Values the tracker accepts for `mnt_color`: a preset ID or a safe hex color. */
export interface EntityColorPreset {
  readonly id: string;
  readonly label: string;
  readonly hex: string;
}

export const ENTITY_COLOR_PRESETS = [
  { id: "crimson", label: "Crimson", hex: "#dc2626" },
  { id: "coral", label: "Coral", hex: "#ef5350" },
  { id: "vermilion", label: "Vermilion", hex: "#ea580c" },
  { id: "orange", label: "Orange", hex: "#f97316" },
  { id: "amber", label: "Amber", hex: "#d97706" },
  { id: "gold", label: "Gold", hex: "#eab308" },
  { id: "lime", label: "Lime", hex: "#84cc16" },
  { id: "moss", label: "Moss", hex: "#4d7c0f" },
  { id: "green", label: "Green", hex: "#16a34a" },
  { id: "emerald", label: "Emerald", hex: "#10b981" },
  { id: "teal", label: "Teal", hex: "#0d9488" },
  { id: "turquoise", label: "Turquoise", hex: "#06b6d4" },
  { id: "sky", label: "Sky", hex: "#38bdf8" },
  { id: "cerulean", label: "Cerulean", hex: "#0284c7" },
  { id: "blue", label: "Blue", hex: "#2563eb" },
  { id: "indigo", label: "Indigo", hex: "#4f46e5" },
  { id: "violet", label: "Violet", hex: "#7c3aed" },
  { id: "purple", label: "Purple", hex: "#a855f7" },
  { id: "berry", label: "Berry", hex: "#a21caf" },
  { id: "magenta", label: "Magenta", hex: "#db2777" },
  { id: "rose", label: "Rose", hex: "#f43f5e" },
  { id: "sienna", label: "Sienna", hex: "#9a3412" },
  { id: "bronze", label: "Bronze", hex: "#a16207" },
  { id: "slate", label: "Slate", hex: "#64748b" },
] as const satisfies readonly EntityColorPreset[];

export type EntityColorPresetId = (typeof ENTITY_COLOR_PRESETS)[number]["id"];

const ENTITY_COLOR_BY_ID: ReadonlyMap<string, EntityColorPreset> = new Map(
  ENTITY_COLOR_PRESETS.map((preset) => [preset.id, preset]),
);

const HEX_COLOR_PATTERN = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

export function getEntityColorPreset(value: string | null | undefined): EntityColorPreset | null {
  if (!value) return null;
  return ENTITY_COLOR_BY_ID.get(value.trim().toLowerCase()) ?? null;
}

/** Accepts preset IDs or #rgb/#rrggbb hex values so raw frontmatter cannot inject arbitrary CSS. */
export function normalizeEntityColor(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const raw = value.trim().toLowerCase();
  if (!raw) return null;
  if (ENTITY_COLOR_BY_ID.has(raw)) return raw;
  return HEX_COLOR_PATTERN.test(raw) ? raw : null;
}

export function resolveEntityColorHex(color: string | null | undefined): string | null {
  const normalized = normalizeEntityColor(color);
  if (!normalized) return null;
  return ENTITY_COLOR_BY_ID.get(normalized)?.hex ?? normalized;
}
