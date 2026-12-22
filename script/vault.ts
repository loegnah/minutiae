import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";

const DEFAULT_DEPLOY_PATH = "note/brain";
const DEPLOY_CONFIG_PATH = ".deploy.json";

export function resolveDeployPath(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) {
    return join(homedir(), DEFAULT_DEPLOY_PATH);
  }
  if (trimmed.startsWith("~/")) {
    return join(homedir(), trimmed.slice(2));
  }
  if (trimmed === "~") {
    return homedir();
  }
  if (isAbsolute(trimmed)) {
    return resolve(trimmed);
  }
  if (!trimmed.includes("/")) {
    return join(homedir(), "note", trimmed);
  }
  return join(homedir(), trimmed);
}

async function readSavedVault(): Promise<string | null> {
  try {
    const { targetDir } = (await Bun.file(DEPLOY_CONFIG_PATH).json()) as { targetDir?: unknown };
    return typeof targetDir === "string" && targetDir ? targetDir : null;
  } catch {
    return null;
  }
}

async function askVault(): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question("Vault to deploy to [default: ~/note/brain]: ");
  rl.close();
  const vault = resolveDeployPath(answer);
  await Bun.write(DEPLOY_CONFIG_PATH, `${JSON.stringify({ targetDir: vault }, null, 2)}\n`);
  console.log(`✔ Vault saved to ${DEPLOY_CONFIG_PATH}: ${vault}`);
  return vault;
}

/** Asks once and remembers the answer; without a terminal there is nobody to ask. */
export async function findDeployVault(): Promise<string | null> {
  return (await readSavedVault()) ?? (process.stdin.isTTY ? askVault() : null);
}
