import { describe, expect, it } from "bun:test";

import {
  MINUTIAE_ROOT_FOLDER,
  OBJECT_MANIFEST_FILE_NAME,
  OBJECT_ROOT_FOLDER,
  SECRETS_FOLDER_NAME,
  addObjectManifestIdPrefix,
  addObjectManifestUser,
  isInObjectTypeFolder,
  objectIdPrefix,
  objectManifestPath,
  objectTypeFolder,
  parseObjectManifest,
  serializeObjectManifest,
} from "../src/objectFolders";

describe("object folder paths", () => {
  it("puts every type in its own folder under minutiae/object with an object.json", () => {
    expect(MINUTIAE_ROOT_FOLDER).toBe("minutiae");
    expect(OBJECT_ROOT_FOLDER).toBe("minutiae/object");
    expect(OBJECT_MANIFEST_FILE_NAME).toBe("object.json");
    expect(SECRETS_FOLDER_NAME).toBe("secrets");
    expect(objectTypeFolder("issue")).toBe("minutiae/object/issue");
    expect(objectManifestPath("team")).toBe("minutiae/object/team/object.json");
  });

  it("matches a type folder at any depth, secrets included, and nothing beside it", () => {
    expect(isInObjectTypeFolder("minutiae/object/issue/ISS-1 Fix.md", "issue")).toBe(true);
    expect(isInObjectTypeFolder("minutiae/object/issue/secrets/ISS-2 Key.md", "issue")).toBe(true);
    expect(isInObjectTypeFolder("minutiae/object/issue/a/b/ISS-3.md", "issue")).toBe(true);
    expect(isInObjectTypeFolder("minutiae/object/project/PRJ-1.md", "issue")).toBe(false);
    expect(isInObjectTypeFolder("minutiae/object/issues/ISS-4.md", "issue")).toBe(false);
    expect(isInObjectTypeFolder("minutiae/object/issue", "issue")).toBe(false);
    expect(isInObjectTypeFolder("Tracker/Issues/ISS-5.md", "issue")).toBe(false);
  });
});

describe("object.json", () => {
  it("parses usedBy and keeps other fields", () => {
    expect(parseObjectManifest('{"usedBy": ["atlas"], "note": "x"}')).toEqual({
      usedBy: ["atlas"],
      note: "x",
    });
    expect(parseObjectManifest("{}")).toEqual({ usedBy: [] });
  });

  it("rejects text that is not an object with a list of plugin names", () => {
    expect(parseObjectManifest("not json")).toBeNull();
    expect(parseObjectManifest("[]")).toBeNull();
    expect(parseObjectManifest("null")).toBeNull();
    expect(parseObjectManifest('{"usedBy": "tracker"}')).toBeNull();
    expect(parseObjectManifest('{"usedBy": ["tracker", 3]}')).toBeNull();
    expect(parseObjectManifest('{"usedBy": [], "idPrefix": 3}')).toBeNull();
  });

  it("sets idPrefix only when there is no usable one and reads it with a fallback", () => {
    expect(addObjectManifestIdPrefix(null, "iss")).toEqual({ usedBy: [], idPrefix: "ISS" });
    expect(addObjectManifestIdPrefix({ usedBy: ["tracker"], idPrefix: " " }, "PRJ")).toEqual({
      usedBy: ["tracker"],
      idPrefix: "PRJ",
    });
    expect(addObjectManifestIdPrefix({ usedBy: ["atlas"], idPrefix: "BUG" }, "ISS")).toBeNull();
    expect(objectIdPrefix({ usedBy: [], idPrefix: "bug" }, "ISS")).toBe("BUG");
    expect(objectIdPrefix({ usedBy: [] }, "ISS")).toBe("ISS");
    expect(objectIdPrefix(null, "TEAM")).toBe("TEAM");
  });

  it("adds a plugin once and keeps the other entries and fields", () => {
    expect(addObjectManifestUser(null, "tracker")).toEqual({ usedBy: ["tracker"] });
    expect(addObjectManifestUser({ usedBy: ["atlas"], note: "x" }, "tracker")).toEqual({
      usedBy: ["atlas", "tracker"],
      note: "x",
    });
    expect(addObjectManifestUser({ usedBy: ["atlas", "tracker"] }, "tracker")).toBeNull();
  });

  it("writes pretty JSON that parses back to the same manifest", () => {
    const text = serializeObjectManifest({ usedBy: ["tracker"] });
    expect(text).toBe('{\n  "usedBy": [\n    "tracker"\n  ]\n}\n');
    expect(parseObjectManifest(text)).toEqual({ usedBy: ["tracker"] });
  });
});
