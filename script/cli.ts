import { chmod, copyFile, cp, lstat, mkdir, rename, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, dirname, join } from "node:path";

const CLI_ENTRY = "apps/cli/src/main.ts";
const CLI_BINARY = "dist/minutiae";
const SKILL_SOURCE = "apps/cli/skill";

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

async function installSkill(home: string): Promise<string> {
  const target = join(home, ".agents/skills/minutiae");
  const isLink = await lstat(target).then(
    (stats) => stats.isSymbolicLink(),
    () => false,
  );
  if (isLink) await rm(target);
  await cp(SKILL_SOURCE, target, { recursive: true });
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

export async function installCli(home = homedir()): Promise<void> {
  const binary = await installBinary(home);
  console.log(`✔ Installed CLI:   ${binary}`);
  console.log(`✔ Installed skill: ${await installSkill(home)}`);
  warnAboutPath(binary);
}
