import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

interface ObsidianRegistry {
  vaults?: Record<string, { path: string; open?: boolean }>;
}

async function readJson<T>(path: string, fallback: T): Promise<T> {
  try {
    return (await Bun.file(path).json()) as T;
  } catch {
    return fallback;
  }
}

async function runObsidian(args: string[]): Promise<boolean> {
  const child = Bun.spawn(["obsidian", ...args], { stdout: "inherit", stderr: "inherit" });
  return (await child.exited) === 0;
}

// Reloads the enabled plugins among `pluginIds` if the vault is open in Obsidian.
export async function reloadPlugins(
  vaultDir: string,
  pluginIds: readonly string[],
  home = homedir(),
  run = runObsidian,
): Promise<void> {
  const enabled = await readJson<string[]>(join(vaultDir, ".obsidian/community-plugins.json"), []);
  const targets = pluginIds.filter((id) => enabled.includes(id));
  if (targets.length === 0) return;

  // macOS paths. The socket check also keeps the CLI from launching a closed Obsidian.
  const registry = await readJson<ObsidianRegistry>(
    join(home, "Library/Application Support/obsidian/obsidian.json"),
    {},
  );
  const vault = Object.entries(registry.vaults ?? {}).find(
    ([, entry]) => entry.path.normalize("NFC") === vaultDir.normalize("NFC"),
  );
  if (!vault?.[1].open || !existsSync(join(home, ".obsidian-cli.sock"))) {
    console.log(
      `ℹ Plugins not reloaded (vault closed or Obsidian CLI unavailable). Restart Obsidian: ${vaultDir}`,
    );
    return;
  }

  for (const id of targets) {
    if (!(await run([`vault=${vault[0]}`, "plugin:reload", `id=${id}`]))) {
      console.warn(`⚠ Could not reload ${id}. Restart Obsidian: ${vaultDir}`);
      return;
    }
  }
}
