import { existsSync } from "node:fs";
import { copyFile, mkdir, readdir } from "node:fs/promises";
import { join } from "node:path";

import { installCli } from "./cli";
import { reloadPlugins } from "./reload";
import { readSavedVaults, resolveDeployTargets } from "./vault";

const distDir = "dist";
const themeDir = "theme";

async function deployToVault(baseDir: string, pluginDirs: readonly string[]): Promise<void> {
  for (const pluginDir of pluginDirs) {
    const pluginTargetDir = join(baseDir, ".obsidian/plugins", pluginDir);
    await mkdir(pluginTargetDir, { recursive: true });
    const files = await readdir(join(distDir, pluginDir));
    await Promise.all(
      files.map((file) => copyFile(join(distDir, pluginDir, file), join(pluginTargetDir, file))),
    );
    console.log(`✔ Deployed plugin: ${join(distDir, pluginDir)}/ -> ${pluginTargetDir}`);
  }

  const themeTargetDir = join(baseDir, ".obsidian/themes/minutiae");
  if (existsSync(themeDir)) {
    const themeFiles = await readdir(themeDir);
    await mkdir(themeTargetDir, { recursive: true });
    await Promise.all(
      themeFiles.map((file) => copyFile(join(themeDir, file), join(themeTargetDir, file))),
    );
    console.log(`✔ Deployed theme:  ${themeDir}/ -> ${themeTargetDir}`);
  }
}

let targets: string[];
let savedVaults: Awaited<ReturnType<typeof readSavedVaults>>;
try {
  const result = await resolveDeployTargets({
    arg: process.argv[2],
    vaults: await readSavedVaults(),
  });
  targets = result.targets;
  savedVaults = result.savedVaults;
} catch (error) {
  console.error(`❌ ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}

for (const baseDir of targets) {
  if (baseDir.includes(".obsidian")) {
    console.error(`❌ Pass the vault root, not a path inside .obsidian/: ${baseDir}`);
    process.exit(1);
  }
}

let pluginDirs: string[];
try {
  const entries = await readdir(distDir, { withFileTypes: true });
  pluginDirs = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
} catch {
  console.error("❌ dist/ not found. Run 'bun run build' first.");
  process.exit(1);
}

if (pluginDirs.length === 0) {
  console.error("❌ dist/ has no plugin folders. Run 'bun run build' first.");
  process.exit(1);
}

for (const baseDir of targets) {
  await deployToVault(baseDir, pluginDirs);
  await reloadPlugins(baseDir, pluginDirs);
}

await installCli(undefined, savedVaults);
