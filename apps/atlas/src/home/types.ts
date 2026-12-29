import type { ObjectGraph } from "../objectGraph";
import { type ObjectType, isObjectType } from "../schema";

export type AtlasScreen = "home" | ObjectType;

/** Types whose screen draws itself instead of a searchable list. */
export type OwnScreenType = "memo" | "log";
export type ListedType = Exclude<ObjectType, OwnScreenType>;

export function isOwnScreenType(screen: AtlasScreen): screen is OwnScreenType {
  return screen === "memo" || screen === "log";
}

export const HOME_SCREEN = "home";
export const HOME_GLYPH = "◎";

export function isAtlasScreen(value: unknown): value is AtlasScreen {
  return value === HOME_SCREEN || isObjectType(value);
}

/** What the Atlas screens read; main wires Obsidian, tests pass fakes. */
export interface HomeEnv {
  graph: ObjectGraph;
  /** File modification time in ms; 0 when the file is unknown. */
  modifiedAt(path: string): number;
  /** The note's lines, or null until they are read. */
  lines(path: string): readonly string[] | null;
  /** Now, in ms. */
  now: number;
}

/** Plural names for the nav and the index titles. */
export const TYPE_PLURALS: Readonly<Record<ObjectType, string>> = {
  decision: "Decisions",
  meeting: "Meetings",
  note: "Notes",
  memo: "Memos",
  log: "Log",
  tool: "Tools",
  key: "Keys",
  issue: "Issues",
  initiative: "Initiatives",
  project: "Projects",
  person: "People",
  team: "Teams",
};
