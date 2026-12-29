export interface MinutiaeObjectTypeSupport {
  readonly atlas: boolean;
  readonly tracker: boolean;
  /** Whether AI/MCP/CLI entity APIs may expose non-secret notes of this type. */
  readonly api: boolean;
}

/** Single registry of which plugins treat each `minutiae/object/<type>/` folder as an object. */
export const MINUTIAE_OBJECT_TYPES = {
  decision: { atlas: true, tracker: false, api: true },
  meeting: { atlas: true, tracker: false, api: true },
  note: { atlas: true, tracker: false, api: true },
  memo: { atlas: true, tracker: false, api: true },
  log: { atlas: true, tracker: false, api: true },
  tool: { atlas: true, tracker: false, api: true },
  key: { atlas: true, tracker: false, api: false },
  issue: { atlas: true, tracker: true, api: true },
  initiative: { atlas: true, tracker: true, api: true },
  project: { atlas: true, tracker: true, api: true },
  person: { atlas: true, tracker: false, api: true },
  team: { atlas: true, tracker: true, api: true },
} as const satisfies Record<string, MinutiaeObjectTypeSupport>;

export type MinutiaeObjectType = keyof typeof MINUTIAE_OBJECT_TYPES;

export type AtlasObjectType = {
  [K in MinutiaeObjectType]: (typeof MINUTIAE_OBJECT_TYPES)[K]["atlas"] extends true ? K : never;
}[MinutiaeObjectType];

export type TrackerObjectType = {
  [K in MinutiaeObjectType]: (typeof MINUTIAE_OBJECT_TYPES)[K]["tracker"] extends true ? K : never;
}[MinutiaeObjectType];

export const ALL_MINUTIAE_OBJECT_TYPES = Object.keys(
  MINUTIAE_OBJECT_TYPES,
) as readonly MinutiaeObjectType[];

export const ATLAS_OBJECT_TYPES: readonly AtlasObjectType[] = ALL_MINUTIAE_OBJECT_TYPES.filter(
  (type): type is AtlasObjectType => MINUTIAE_OBJECT_TYPES[type].atlas,
);

export const ATLAS_TRACKER_SHARED_TYPES: readonly AtlasObjectType[] = ATLAS_OBJECT_TYPES.filter(
  (type) => MINUTIAE_OBJECT_TYPES[type].tracker,
);

export function isMinutiaeObjectType(value: unknown): value is MinutiaeObjectType {
  return (
    typeof value === "string" && Object.prototype.hasOwnProperty.call(MINUTIAE_OBJECT_TYPES, value)
  );
}

export function isAtlasObjectType(value: unknown): value is AtlasObjectType {
  return isMinutiaeObjectType(value) && MINUTIAE_OBJECT_TYPES[value].atlas;
}

export function isTrackerObjectType(value: unknown): value is TrackerObjectType {
  return isMinutiaeObjectType(value) && MINUTIAE_OBJECT_TYPES[value].tracker;
}
