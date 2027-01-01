import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { reloadPlugins } from "../reload";

test("reloads only enabled plugins, and only in an open vault", async () => {
  const home = await mkdtemp(join(tmpdir(), "reload-"));
  try {
    const vault = join(home, "brain");
    await Bun.write(join(vault, ".obsidian/community-plugins.json"), '["on"]');
    await Bun.write(join(home, ".obsidian-cli.sock"), "");
    const calls: string[][] = [];
    const deploy = async (open: boolean) => {
      await Bun.write(
        join(home, "Library/Application Support/obsidian/obsidian.json"),
        JSON.stringify({ vaults: { abc: { path: vault, open } } }),
      );
      await reloadPlugins(vault, ["off", "on"], home, async (args) => {
        calls.push(args);
        return true;
      });
    };

    await deploy(false);
    expect(calls).toEqual([]);
    await deploy(true);
    expect(calls).toEqual([["vault=abc", "plugin:reload", "id=on"]]);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
