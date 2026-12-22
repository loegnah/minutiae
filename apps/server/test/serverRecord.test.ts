import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { publishServerRecord, removeServerRecord } from "../src/serverRecord";

const record = { vaultPath: "/a/brain", port: 44000, token: "a".repeat(64), pid: 1 };

let root: string;
let folder: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "minutiae-record-"));
  folder = join(root, "servers");
});

afterEach(() => rm(root, { recursive: true, force: true }));

describe("server records", () => {
  it("replaces the vault's record and keeps it private", async () => {
    publishServerRecord(folder, record);
    publishServerRecord(folder, { ...record, port: 45000 });

    const names = await readdir(folder);
    expect(names).toHaveLength(1);
    const path = join(folder, names[0]);
    expect(await Bun.file(path).json()).toEqual({ ...record, port: 45000 });
    expect((await stat(path)).mode & 0o777).toBe(0o600);
    expect((await stat(folder)).mode & 0o777).toBe(0o700);
  });

  it("keeps vaults with the same folder name apart", async () => {
    publishServerRecord(folder, record);
    publishServerRecord(folder, { ...record, vaultPath: "/b/brain" });
    expect(await readdir(folder)).toHaveLength(2);

    removeServerRecord(folder, "/b/brain");
    const [name] = await readdir(folder);
    expect(await Bun.file(join(folder, name)).json()).toEqual(record);
  });

  it("ignores a record that is already gone", () => {
    expect(() => removeServerRecord(folder, "/a/brain")).not.toThrow();
  });
});
