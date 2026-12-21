import { describe, expect, it } from "bun:test";

import { FRONTMATTER_KEY_PREFIX, SHARED_FRONTMATTER_KEYS } from "../src/frontmatterKeys";

describe("SHARED_FRONTMATTER_KEYS", () => {
  it("names the keys several plugins use, each mnt_<field> with no plugin segment", () => {
    expect(SHARED_FRONTMATTER_KEYS).toEqual({
      object: "mnt_object",
      created: "mnt_created",
      description: "mnt_description",
      color: "mnt_color",
      related: "mnt_related",
    });
    for (const [field, key] of Object.entries<string>(SHARED_FRONTMATTER_KEYS)) {
      expect(key).toBe(`${FRONTMATTER_KEY_PREFIX}${field}`);
    }
  });
});
