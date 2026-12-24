// One-time: turns the vault's area notes into team notes. Delete this file after it has run.
// Usage: bun run script/migrate-team.ts <vault> [--write]   (without --write it only reports)
import { existsSync } from "node:fs";
import { readFile, readdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

const [vault, flag] = process.argv.slice(2);
if (!vault) throw new Error("Usage: bun run script/migrate-team.ts <vault> [--write]");
const write = flag === "--write";
const objects = join(vault, "minutiae/object");
const areaFolder = join(objects, "area");
const teamFolder = join(objects, "team");

// Both would need new ids or a merge, which this script does not do.
for (const folder of [teamFolder, join(objects, "organization")]) {
  if (existsSync(folder)) throw new Error(`${folder} already exists; nothing was changed.`);
}
if (!existsSync(areaFolder)) throw new Error(`${areaFolder} does not exist; nothing was changed.`);

/** Links to area notes, by bare name or by path. */
const AREA_LINK = /(!?\[\[)(minutiae\/object\/area\/(?:[^\]|#]*\/)?)?AREA-(?=\d)/g;

function migrateText(text: string): string {
  const linked = text.replace(
    AREA_LINK,
    (_, open: string, folder = "") =>
      `${open}${folder.replace("object/area/", "object/team/")}TEAM-`,
  );
  return linked.replace(/^---\r?\n[\s\S]*?\r?\n---(?=\r?\n|$)/, (frontmatter) =>
    frontmatter
      .replace(/^mnt_area:/m, "mnt_team:")
      .replace(/^(mnt_object:\s*["']?)area(["']?\s*)$/m, "$1team$2"),
  );
}

const entries = await readdir(vault, { recursive: true });
const notes = entries.filter(
  (path) => path.endsWith(".md") && !path.split("/").some((part) => part.startsWith(".")),
);
for (const path of notes) {
  const text = await readFile(join(vault, path), "utf8");
  const next = migrateText(text);
  if (next === text) continue;
  console.log(`edit    ${path}`);
  if (write) await writeFile(join(vault, path), next);
}

const manifestPath = join(areaFolder, "object.json");
if (existsSync(manifestPath)) {
  const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as Record<string, unknown>;
  console.log("edit    minutiae/object/area/object.json");
  if (write) {
    await writeFile(
      manifestPath,
      `${JSON.stringify({ ...manifest, idPrefix: "TEAM" }, null, 2)}\n`,
    );
  }
}

for (const path of notes) {
  const match = /^(minutiae\/object\/area\/(?:.*\/)?)AREA-(\d[^/]*)$/.exec(path);
  if (!match) continue;
  console.log(`rename  ${path} -> TEAM-${match[2]}`);
  if (write) await rename(join(vault, path), join(vault, `${match[1]}TEAM-${match[2]}`));
}
console.log("rename  minutiae/object/area -> minutiae/object/team");
if (write) await rename(areaFolder, teamFolder);
else console.log("Dry run. Add --write to apply.");
