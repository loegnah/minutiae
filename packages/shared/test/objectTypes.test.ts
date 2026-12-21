import { describe, expect, it } from "bun:test";

import {
  ALL_MINUTIAE_OBJECT_TYPES,
  ATLAS_OBJECT_TYPES,
  ATLAS_TRACKER_SHARED_TYPES,
  isAtlasObjectType,
  isMinutiaeObjectType,
  isTrackerObjectType,
} from "../src/objectTypes";
import { TRACKER_ENTITY_TYPES } from "../src/trackerApi";

describe("MINUTIAE_OBJECT_TYPES", () => {
  it("lists the nine Atlas-supported types in UI order and excludes area", () => {
    expect(ATLAS_OBJECT_TYPES).toEqual([
      "decision",
      "meeting",
      "note",
      "issue",
      "initiative",
      "project",
      "person",
      "organization",
      "component",
    ]);
    expect(ATLAS_OBJECT_TYPES).not.toContain("area" as never);
  });

  it("derives the shared Atlas/Tracker types", () => {
    expect(ATLAS_TRACKER_SHARED_TYPES).toEqual(["issue", "initiative", "project"]);
  });

  it("matches every tracker-supported entry with TRACKER_ENTITY_TYPES", () => {
    const trackerFromRegistry = ALL_MINUTIAE_OBJECT_TYPES.filter(isTrackerObjectType);
    expect([...TRACKER_ENTITY_TYPES].sort()).toEqual([...trackerFromRegistry].sort());
  });

  it("guards known, plugin-specific, unknown, non-string, and prototype names", () => {
    expect(isMinutiaeObjectType("decision")).toBe(true);
    expect(isMinutiaeObjectType("area")).toBe(true);
    expect(isMinutiaeObjectType("unknown")).toBe(false);
    expect(isMinutiaeObjectType(null)).toBe(false);
    expect(isMinutiaeObjectType(123)).toBe(false);
    expect(isMinutiaeObjectType("toString")).toBe(false);
    expect(isMinutiaeObjectType("constructor")).toBe(false);

    expect(isAtlasObjectType("decision")).toBe(true);
    expect(isAtlasObjectType("issue")).toBe(true);
    expect(isAtlasObjectType("area")).toBe(false);
    expect(isAtlasObjectType("toString")).toBe(false);
    expect(isAtlasObjectType(undefined)).toBe(false);

    expect(isTrackerObjectType("area")).toBe(true);
    expect(isTrackerObjectType("issue")).toBe(true);
    expect(isTrackerObjectType("decision")).toBe(false);
    expect(isTrackerObjectType("constructor")).toBe(false);
    expect(isTrackerObjectType(undefined)).toBe(false);
  });
});
