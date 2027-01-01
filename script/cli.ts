import { chmod, copyFile, cp, lstat, mkdir, rename, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, dirname, join } from "node:path";

import { type VaultEntry, vaultName } from "./vault";

const CLI_ENTRY = "apps/cli/src/main.ts";
const CLI_BINARY = "dist/minutiae";
const SKILL_SOURCE = "apps/cli/skill";
const AGENTS_SOURCE = "apps/cli/agents.md";

const AGENTS_MARKER_START = "<!-- MINUTIAE_START -->";
const AGENTS_MARKER_END = "<!-- MINUTIAE_END -->";
const MARKER_BLOCK_PATTERN = /<!-- MINUTIAE_START -->[\s\S]*?<!-- MINUTIAE_END -->/;
const LEGACY_SECTION_PATTERN =
  /(^|\r?\n)## Minutiae\r?\n[\s\S]*?(?=\r?\n## |\r?\n<!-- [A-Z0-9_]+_START -->|$)/;

function formatVaultItems(vaults: readonly VaultEntry[]): string[] {
  const counts = new Map<string, number>();
  for (const vault of vaults) {
    const key = vaultName(vault).normalize("NFC");
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return vaults.map((vault) => {
    const name = vaultName(vault);
    const label =
      (counts.get(name.normalize("NFC")) ?? 0) > 1
        ? `\`${name}\` (\`${vault.path}\`)`
        : `\`${name}\``;
    return vault.description ? `- ${label}: ${vault.description}` : `- ${label}`;
  });
}

export function renderSkillContent(template: string, vaults: readonly VaultEntry[]): string {
  const base = template.trimEnd();
  if (vaults.length === 0) return `${base}\n`;
  return `${base}\n\n## Vaults\n\n${formatVaultItems(vaults).join("\n")}\n`;
}

export function renderAgentsBlock(template: string, vaults: readonly VaultEntry[]): string {
  const body =
    vaults.length === 0
      ? template.trimEnd()
      : `${template.trimEnd()}\n\n### Vaults\n\n${formatVaultItems(vaults).join("\n")}`;
  return `${AGENTS_MARKER_START}\n${body}\n${AGENTS_MARKER_END}`;
}

export function mergeAgentsBlock(existing: string, block: string): string {
  if (MARKER_BLOCK_PATTERN.test(existing)) {
    return `${existing.replace(MARKER_BLOCK_PATTERN, () => block).trimEnd()}\n`;
  }
  if (LEGACY_SECTION_PATTERN.test(existing)) {
    return `${existing
      .replace(LEGACY_SECTION_PATTERN, (_match, prefix: string) => `${prefix}${block}\n`)
      .trimEnd()}\n`;
  }
  if (!existing.trim()) {
    return `${block}\n`;
  }
  return `${existing.trimEnd()}\n\n${block}\n`;
}

export async function compileCli(): Promise<void> {
  await mkdir(dirname(CLI_BINARY), { recursive: true });
  const compiler = Bun.spawn(
    [process.execPath, "compile", "--trim", CLI_ENTRY, "--outfile", CLI_BINARY],
    { stdout: "inherit", stderr: "inherit" },
  );
  if ((await compiler.exited) !== 0) throw new Error("Could not compile the minutiae CLI.");
}

async function installBinary(home: string): Promise<string> {
  const target = join(home, ".local/bin/minutiae");
  const draft = `${target}.${process.pid}.tmp`;
  await mkdir(dirname(target), { recursive: true });
  await copyFile(CLI_BINARY, draft);
  await chmod(draft, 0o755);
  // macOS may kill a signed binary that is overwritten in place.
  await rename(draft, target);
  return target;
}

export async function installSkill(
  home: string,
  vaults: readonly VaultEntry[] = [],
): Promise<string> {
  const target = join(home, ".agents/skills/minutiae");
  const isLink = await lstat(target).then(
    (stats) => stats.isSymbolicLink(),
    () => false,
  );
  if (isLink) await rm(target);
  await cp(SKILL_SOURCE, target, { recursive: true });
  const template = await Bun.file(join(SKILL_SOURCE, "SKILL.md")).text();
  await Bun.write(join(target, "SKILL.md"), renderSkillContent(template, vaults));
  return target;
}

export async function installAgentsInstructions(
  home: string,
  vaults: readonly VaultEntry[] = [],
): Promise<string> {
  const target = join(home, ".agents/AGENTS.md");
  await mkdir(dirname(target), { recursive: true });
  const existing = (await Bun.file(target).exists()) ? await Bun.file(target).text() : "";
  const template = await Bun.file(AGENTS_SOURCE).text();
  const updated = mergeAgentsBlock(existing, renderAgentsBlock(template, vaults));
  await Bun.write(target, updated);
  return target;
}

function warnAboutPath(binary: string): void {
  const folder = dirname(binary);
  if (!process.env.PATH?.split(delimiter).includes(folder)) {
    console.warn(`⚠ ${folder} is not in PATH. Add it to run "minutiae".`);
    return;
  }
  const found = Bun.which("minutiae");
  if (found && found !== binary) console.warn(`⚠ "minutiae" runs ${found}. Remove that file.`);
}

export async function installCli(
  home = homedir(),
  vaults: readonly VaultEntry[] = [],
): Promise<void> {
  const binary = await installBinary(home);
  console.log(`✔ Installed CLI:    ${binary}`);
  console.log(`✔ Installed skill:  ${await installSkill(home, vaults)}`);
  console.log(`✔ Updated agents:   ${await installAgentsInstructions(home, vaults)}`);
  warnAboutPath(binary);
}
