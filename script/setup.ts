import { createInterface, type Interface } from "node:readline/promises";

import {
  DEPLOY_CONFIG_PATH,
  type VaultEntry,
  findVaultIndex,
  formatVaultLine,
  readSavedVaults,
  removeVaultAt,
  resolveDeployPath,
  saveVaults,
  updateVaultDescription,
  upsertVault,
} from "./vault";

async function promptAddVault(rl: Interface, vaults: readonly VaultEntry[]): Promise<VaultEntry[]> {
  const prompt =
    vaults.length === 0 ? "Vault path [default: ~/note/brain]: " : "Vault path (blank to cancel): ";
  const rawPath = (await rl.question(prompt)).trim();
  if (vaults.length > 0 && !rawPath) return [...vaults];

  const path = resolveDeployPath(rawPath);
  if (path.includes(".obsidian")) {
    console.log("❌ Pass the vault root, not a path inside .obsidian/.");
    return [...vaults];
  }
  const description = (await rl.question("Description (optional): ")).trim();
  return upsertVault(vaults, { path, ...(description ? { description } : {}) });
}

async function pickVaultIndex(
  rl: Interface,
  vaults: readonly VaultEntry[],
  action: string,
): Promise<number> {
  if (vaults.length === 1) return 0;
  const answer = await rl.question(`Vault number or name to ${action}: `);
  const index = findVaultIndex(vaults, answer);
  if (index === -1) console.log(`❌ Unknown vault "${answer.trim()}".`);
  return index;
}

async function promptEditVault(
  rl: Interface,
  vaults: readonly VaultEntry[],
): Promise<VaultEntry[]> {
  if (vaults.length === 0) {
    console.log("No vaults registered yet.");
    return [...vaults];
  }
  const index = await pickVaultIndex(rl, vaults, "edit");
  if (index === -1) return [...vaults];
  const current = vaults[index].description ?? "";
  const hint = current ? ` [current: ${current}]` : "";
  const description = await rl.question(`Description (blank to clear)${hint}: `);
  return updateVaultDescription(vaults, index, description);
}

async function promptRemoveVault(
  rl: Interface,
  vaults: readonly VaultEntry[],
): Promise<VaultEntry[]> {
  if (vaults.length === 0) {
    console.log("No vaults registered yet.");
    return [...vaults];
  }
  const index = await pickVaultIndex(rl, vaults, "remove");
  if (index === -1) return [...vaults];
  const target = vaults[index];
  if (vaults.length === 1) {
    const confirm = (await rl.question(`Remove ${formatVaultLine(target)}? [y/N]: `)).trim();
    if (confirm.toLowerCase() !== "y") return [...vaults];
  }
  return removeVaultAt(vaults, index);
}

function printVaults(vaults: readonly VaultEntry[]): void {
  console.log(`\nRegistered vaults (${DEPLOY_CONFIG_PATH}):`);
  if (vaults.length === 0) {
    console.log("  (none)");
    return;
  }
  vaults.forEach((vault, index) => console.log(`  ${index + 1}. ${formatVaultLine(vault)}`));
}

let vaults = await readSavedVaults();

if (!process.stdin.isTTY) {
  printVaults(vaults);
  console.error("\nRun `bun run setup` in an interactive terminal to manage vaults.");
  process.exit(1);
}

const rl = createInterface({ input: process.stdin, output: process.stdout });
try {
  if (vaults.length === 0) {
    console.log("No vaults registered yet. Add your first vault:");
    vaults = await promptAddVault(rl, vaults);
  }

  while (true) {
    printVaults(vaults);
    const choice = (
      await rl.question(
        "\n[a] Add vault  [e] Edit description  [r] Remove vault  [Enter] Save & exit\n> ",
      )
    )
      .trim()
      .toLowerCase();

    if (!choice || choice === "q" || choice === "done" || choice === "save") break;
    if (choice === "a" || choice === "add") {
      vaults = await promptAddVault(rl, vaults);
    } else if (choice === "e" || choice === "edit") {
      vaults = await promptEditVault(rl, vaults);
    } else if (choice === "r" || choice === "remove") {
      vaults = await promptRemoveVault(rl, vaults);
    } else {
      console.log(`Unknown option "${choice}".`);
    }
  }

  await saveVaults(vaults);
  console.log(
    `✔ Saved ${vaults.length} vault(s) to ${DEPLOY_CONFIG_PATH}. Run "bun run deploy" to deploy.`,
  );
} finally {
  rl.close();
}
