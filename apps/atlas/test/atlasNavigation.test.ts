import { describe, expect, it } from "bun:test";

import { ALL_MINUTIAE_OBJECT_TYPES, ATLAS_OBJECT_TYPES } from "@minutiae/shared/objectTypes";

import { resolveAtlasScreen, resolveAtlasTargetLeaf } from "../src/atlasNavigation";
import { ObjectIndex } from "../src/objectIndex";

function makeIndex() {
  const index = new ObjectIndex();
  index.rebuild([
    ...ALL_MINUTIAE_OBJECT_TYPES.map((type) => ({
      path: `minutiae/object/${type}/${type.toUpperCase()}-1 Sample.md`,
      basename: `${type.toUpperCase()}-1 Sample`,
      frontmatter: { mnt_object: type },
    })),
    {
      path: "notes/regular.md",
      basename: "regular",
      frontmatter: null,
    },
  ]);
  return index;
}

describe("resolveAtlasScreen", () => {
  const objects = makeIndex();

  it("returns the current screen for Atlas tabs", () => {
    expect(resolveAtlasScreen({ kind: "atlas", screen: "home" }, objects)).toBe("home");
    expect(resolveAtlasScreen({ kind: "atlas", screen: "decision" }, objects)).toBe("decision");
  });

  it("returns the object type for all nine Atlas-supported object notes, including tracker-shared types", () => {
    for (const type of ATLAS_OBJECT_TYPES) {
      const filePath = `minutiae/object/${type}/${type.toUpperCase()}-1 Sample.md`;
      expect(resolveAtlasScreen({ kind: "markdown", filePath }, objects)).toBe(type);
    }
  });

  it("returns null for tracker-only area notes, regular notes, empty markdown leaves, other views, and null", () => {
    expect(
      resolveAtlasScreen(
        { kind: "markdown", filePath: "minutiae/object/area/AREA-1 Sample.md" },
        objects,
      ),
    ).toBeNull();
    expect(
      resolveAtlasScreen({ kind: "markdown", filePath: "notes/regular.md" }, objects),
    ).toBeNull();
    expect(resolveAtlasScreen({ kind: "markdown", filePath: null }, objects)).toBeNull();
    expect(resolveAtlasScreen({ kind: "other" }, objects)).toBeNull();
    expect(resolveAtlasScreen(null, objects)).toBeNull();
  });

  it("guards against a non-Atlas object type appearing in the index lookup", () => {
    const fakeObjects = {
      get: () => ({ type: "area" }) as unknown as ReturnType<ObjectIndex["get"]>,
    };
    expect(
      resolveAtlasScreen(
        { kind: "markdown", filePath: "minutiae/object/area/AREA-1 Sample.md" },
        fakeObjects,
      ),
    ).toBeNull();
  });
});

describe("resolveAtlasTargetLeaf", () => {
  interface Leaf {
    id: string;
    atlas?: boolean;
    object?: boolean;
    pinned?: boolean;
  }

  const atlasRecent: Leaf = { id: "atlas-recent", atlas: true };
  const atlasExisting: Leaf = { id: "atlas-existing", atlas: true };
  const objectLeaf: Leaf = { id: "object", object: true };
  const pinnedObjectLeaf: Leaf = { id: "pinned-object", object: true, pinned: true };
  const regularLeaf: Leaf = { id: "regular" };

  const resolve = (overrides: {
    newTab?: boolean;
    recent: Leaf | null;
    existingAtlasLeaf: Leaf | null;
    allowObjectReuse?: boolean;
  }) =>
    resolveAtlasTargetLeaf({
      newTab: overrides.newTab ?? false,
      recent: overrides.recent,
      existingAtlasLeaf: overrides.existingAtlasLeaf,
      isAtlasLeaf: (leaf) => Boolean(leaf.atlas),
      isReusableObjectLeaf: overrides.allowObjectReuse ? (leaf) => Boolean(leaf.object) : undefined,
      isPinned: (leaf) => Boolean(leaf.pinned),
    });

  it("opens a new tab when newTab is true", () => {
    expect(
      resolve({
        newTab: true,
        recent: atlasRecent,
        existingAtlasLeaf: atlasExisting,
        allowObjectReuse: true,
      }),
    ).toBeNull();
  });

  it("prefers the most recent Atlas leaf, then any existing Atlas tab", () => {
    expect(
      resolve({ recent: atlasRecent, existingAtlasLeaf: atlasExisting, allowObjectReuse: true }),
    ).toBe(atlasRecent);
    expect(
      resolve({ recent: objectLeaf, existingAtlasLeaf: atlasExisting, allowObjectReuse: true }),
    ).toBe(atlasExisting);
  });

  it("reuses an unpinned Atlas object leaf only when no Atlas tab exists and reuse is enabled", () => {
    expect(resolve({ recent: objectLeaf, existingAtlasLeaf: null, allowObjectReuse: true })).toBe(
      objectLeaf,
    );
    expect(
      resolve({ recent: pinnedObjectLeaf, existingAtlasLeaf: null, allowObjectReuse: true }),
    ).toBeNull();
    expect(
      resolve({ recent: regularLeaf, existingAtlasLeaf: null, allowObjectReuse: true }),
    ).toBeNull();
    expect(
      resolve({ recent: objectLeaf, existingAtlasLeaf: null, allowObjectReuse: false }),
    ).toBeNull();
  });
});
