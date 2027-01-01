import { homedir } from "node:os";
import { basename, isAbsolute, join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";

const DEFAULT_DEPLOY_PATH = "note/brain";
export const DEPLOY_CONFIG_PATH = ".deploy.json";

export interface VaultEntry {
  path: string;
  description?: string;
}

export function vaultName(vault: VaultEntry | string): string {
  return basename(typeof vault === "string" ? vault : vault.path);
}

function isSameText(a: string, b: string): boolean {
  return a.normalize("NFC") === b.normalize("NFC");
}

export function resolveDeployPath(input: string, home = homedir()): string {
  const trimmed = input.trim();
  if (!trimmed) {
    return join(home, DEFAULT_DEPLOY_PATH);
  }
  if (trimmed.startsWith("~/")) {
    return join(home, trimmed.slice(2));
  }
  if (trimmed === "~") {
    return home;
  }
  if (isAbsolute(trimmed)) {
    return resolve(trimmed);
  }
  if (!trimmed.includes("/")) {
    return join(home, "note", trimmed);
  }
  return join(home, trimmed);
}

function parseVaultEntry(raw: unknown, home: string): VaultEntry | null {
  if (typeof raw === "string" && raw.trim()) {
    return { path: resolveDeployPath(raw, home) };
  }
  if (typeof raw !== "object" || raw === null) return null;
  const { path, description } = raw as { path?: unknown; description?: unknown };
  if (typeof path !== "string" || !path.trim()) return null;
  const entry: VaultEntry = { path: resolveDeployPath(path, home) };
  if (typeof description === "string" && description.trim()) {
    entry.description = description.trim();
  }
  return entry;
}

export function parseDeployConfig(raw: unknown, home = homedir()): VaultEntry[] {
  if (typeof raw !== "object" || raw === null) return [];
  const config = raw as { vaults?: unknown; targetDir?: unknown; description?: unknown };
  const items = Array.isArray(config.vaults)
    ? config.vaults
    : typeof config.targetDir === "string" && config.targetDir.trim()
      ? [{ path: config.targetDir, description: config.description }]
      : [];

  const seen = new Set<string>();
  const vaults: VaultEntry[] = [];
  for (const item of items) {
    const entry = parseVaultEntry(item, home);
    if (!entry) continue;
    const key = entry.path.normalize("NFC");
    if (seen.has(key)) continue;
    seen.add(key);
    vaults.push(entry);
  }
  return vaults;
}

export async function readSavedVaults(
  configPath = DEPLOY_CONFIG_PATH,
  home = homedir(),
): Promise<VaultEntry[]> {
  try {
    return parseDeployConfig(await Bun.file(configPath).json(), home);
  } catch {
    return [];
  }
}

export async function saveVaults(
  vaults: readonly VaultEntry[],
  configPath = DEPLOY_CONFIG_PATH,
): Promise<void> {
  await Bun.write(configPath, `${JSON.stringify({ vaults }, null, 2)}\n`);
}

export function findVaultIndex(vaults: readonly VaultEntry[], input: string): number {
  const trimmed = input.trim();
  if (!trimmed) return -1;
  if (/^\d+$/.test(trimmed)) {
    const index = Number(trimmed) - 1;
    return index >= 0 && index < vaults.length ? index : -1;
  }
  const byName = vaults
    .map((vault, index) => ({ vault, index }))
    .filter(({ vault }) => isSameText(vaultName(vault), trimmed));
  if (byName.length === 1) return byName[0].index;
  return vaults.findIndex((vault) => isSameText(vault.path, trimmed));
}

export function upsertVault(vaults: readonly VaultEntry[], entry: VaultEntry): VaultEntry[] {
  const normalized: VaultEntry = {
    path: entry.path,
    ...(entry.description?.trim() ? { description: entry.description.trim() } : {}),
  };
  const index = vaults.findIndex((vault) => isSameText(vault.path, normalized.path));
  if (index === -1) return [...vaults, normalized];
  return vaults.map((vault, i) => (i === index ? normalized : vault));
}

export function updateVaultDescription(
  vaults: readonly VaultEntry[],
  index: number,
  description: string,
): VaultEntry[] {
  const trimmed = description.trim();
  return vaults.map((vault, i) => {
    if (i !== index) return vault;
    return trimmed ? { path: vault.path, description: trimmed } : { path: vault.path };
  });
}

export function removeVaultAt(vaults: readonly VaultEntry[], index: number): VaultEntry[] {
  return vaults.filter((_, i) => i !== index);
}

export function formatVaultLine(vault: VaultEntry): string {
  const summary = vault.description ? ` - ${vault.description}` : "";
  return `${vaultName(vault)} (${vault.path})${summary}`;
}

export function parseSelectionInput(
  answer: string,
  vaults: readonly VaultEntry[],
): string[] | null {
  const trimmed = answer.trim();
  if (!trimmed) return null;
  if (trimmed.toLowerCase() === "a" || trimmed.toLowerCase() === "all") {
    return vaults.map((vault) => vault.path);
  }
  if (/^\d+$/.test(trimmed)) {
    const index = Number(trimmed) - 1;
    return index >= 0 && index < vaults.length ? [vaults[index].path] : null;
  }
  const matches = vaults.filter((vault) => isSameText(vaultName(vault), trimmed));
  return matches.length === 1 ? [matches[0].path] : null;
}

async function promptForNewVault(configPath: string, home: string): Promise<VaultEntry> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await rl.question("Vault to deploy to [default: ~/note/brain]: ");
    const description = (await rl.question("Vault description (optional): ")).trim();
    const entry: VaultEntry = {
      path: resolveDeployPath(answer, home),
      ...(description ? { description } : {}),
    };
    await Bun.write(configPath, `${JSON.stringify({ vaults: [entry] }, null, 2)}\n`);
    console.log(`✔ Vault saved to ${configPath}: ${entry.path}`);
    return entry;
  } finally {
    rl.close();
  }
}

async function promptToChooseVault(vaults: readonly VaultEntry[]): Promise<string[]> {
  console.log("Select a vault to deploy to:");
  vaults.forEach((vault, index) => console.log(`  ${index + 1}. ${formatVaultLine(vault)}`));
  console.log("  a. All vaults");

  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await rl.question(`Choose [1-${vaults.length}, a]: `);
    const selected = parseSelectionInput(answer, vaults);
    if (!selected) {
      throw new Error(`Invalid selection "${answer.trim()}".`);
    }
    return selected;
  } finally {
    rl.close();
  }
}

export interface ResolveTargetsOptions {
  arg?: string;
  vaults: readonly VaultEntry[];
  home?: string;
  isTTY?: boolean;
  askNew?: () => Promise<VaultEntry>;
  askChoose?: (vaults: readonly VaultEntry[]) => Promise<string[]>;
}

export async function resolveDeployTargets({
  arg,
  vaults,
  home = homedir(),
  isTTY = Boolean(process.stdin.isTTY),
  askNew = () => promptForNewVault(DEPLOY_CONFIG_PATH, home),
  askChoose = promptToChooseVault,
}: ResolveTargetsOptions): Promise<{ targets: string[]; savedVaults: VaultEntry[] }> {
  const trimmed = arg?.trim();

  if (trimmed === "--all") {
    if (vaults.length === 0) {
      throw new Error(
        `No vaults are saved in ${DEPLOY_CONFIG_PATH}. Pass a vault: bun run deploy <vault>`,
      );
    }
    return { targets: vaults.map((vault) => vault.path), savedVaults: [...vaults] };
  }

  if (trimmed) {
    const resolved = resolveDeployPath(trimmed, home);
    const byPath = vaults.filter((vault) => isSameText(vault.path, resolved));
    if (byPath.length === 1) {
      return { targets: [byPath[0].path], savedVaults: [...vaults] };
    }
    const byName = vaults.filter((vault) => isSameText(vaultName(vault), trimmed));
    if (byName.length === 1) {
      return { targets: [byName[0].path], savedVaults: [...vaults] };
    }
    if (byName.length > 1) {
      const list = byName.map((vault) => vault.path).join(", ");
      throw new Error(`Several saved vaults are named "${trimmed}": ${list}. Pass the full path.`);
    }
    return { targets: [resolved], savedVaults: [...vaults] };
  }

  if (vaults.length === 1) {
    return { targets: [vaults[0].path], savedVaults: [...vaults] };
  }

  if (vaults.length > 1) {
    if (!isTTY) {
      const names = vaults.map((vault) => formatVaultLine(vault)).join("\n  ");
      throw new Error(
        `Several vaults are saved in ${DEPLOY_CONFIG_PATH}:\n  ${names}\nPass one: bun run deploy <name> or bun run deploy --all`,
      );
    }
    return { targets: await askChoose(vaults), savedVaults: [...vaults] };
  }

  if (!isTTY) {
    throw new Error("No vault is saved. Pass one: bun run deploy <vault>");
  }
  const created = await askNew();
  return { targets: [created.path], savedVaults: [created] };
}
