import { describe, expect, it } from "bun:test";

import {
  MINUTIAE_ROOT_FOLDER,
  OBJECT_MANIFEST_FILE_NAME,
  OBJECT_ROOT_FOLDER,
  SECRETS_FOLDER_NAME,
  addObjectManifestIdPrefix,
  addObjectManifestUser,
  canonicalObjectPath,
  isInObjectTypeFolder,
  isInSecretsFolder,
  objectIdPrefix,
  objectManifestPath,
  objectTypeFolder,
  parseObjectManifest,
  secretTogglePath,
  secretTypeFolder,
  serializeObjectManifest,
} from "../src/objectFolders";

describe("object folder paths", () => {
  it("puts every type in its own folder under minutiae/object with an object.json", () => {
    expect(MINUTIAE_ROOT_FOLDER).toBe("minutiae");
    expect(OBJECT_ROOT_FOLDER).toBe("minutiae/object");
    expect(OBJECT_MANIFEST_FILE_NAME).toBe("object.json");
    expect(SECRETS_FOLDER_NAME).toBe("secrets");
    expect(objectTypeFolder("issue")).toBe("minutiae/object/issue");
    expect(secretTypeFolder("issue")).toBe("minutiae/object/issue/secrets");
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

  it("toggles a note path into and out of secrets/ idempotently", () => {
    const plain = "minutiae/object/note/NOTE-1 Key.md";
    const secret = "minutiae/object/note/secrets/NOTE-1 Key.md";
    expect(isInSecretsFolder(plain)).toBe(false);
    expect(isInSecretsFolder(secret)).toBe(true);
    expect(isInSecretsFolder("minutiae/object/note/secrets.md")).toBe(false);

    expect(secretTogglePath(plain, "note", true)).toBe(secret);
    expect(secretTogglePath(secret, "note", false)).toBe(plain);
    expect(secretTogglePath(plain, "note", false)).toBeNull();
    expect(secretTogglePath(secret, "note", true)).toBeNull();
    expect(secretTogglePath(plain, "decision", true)).toBeNull();

    expect(secretTogglePath("minutiae/object/note/sub/NOTE-2 A.md", "note", true)).toBe(
      "minutiae/object/note/secrets/sub/NOTE-2 A.md",
    );
    expect(secretTogglePath("minutiae/object/note/sub/secrets/NOTE-2 A.md", "note", false)).toBe(
      "minutiae/object/note/sub/NOTE-2 A.md",
    );
    expect(secretTogglePath("minutiae/object/note/secrets/secrets.md", "note", false)).toBe(
      "minutiae/object/note/secrets.md",
    );
    expect(canonicalObjectPath(secret, "note")).toBe(plain);
    expect(canonicalObjectPath(plain, "note")).toBe(plain);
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
