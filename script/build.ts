import { watch } from "node:fs";
import { copyFile, mkdir, readdir, rm } from "node:fs/promises";
import { builtinModules } from "node:module";
import { join } from "node:path";

import { compileCli } from "./cli";

const prod = process.argv.includes("production");
const isWatch = process.argv.includes("--watch");
const appsDir = "apps";
const outdir = "dist";

const external = [
  "obsidian",
  "electron",
  "@codemirror/*",
  "@lezer/*",
  ...builtinModules,
  ...builtinModules.map((m) => `node:${m}`),
];

interface AppInfo {
  dir: string;
  id: string;
  /** Desktop-only apps may import Node built-ins, which `target: "browser"` replaces with polyfills. */
  desktopOnly: boolean;
}

async function findApps(): Promise<AppInfo[]> {
  const entries = await readdir(appsDir, { withFileTypes: true });
  const apps: AppInfo[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const manifestPath = join(appsDir, entry.name, "manifest.json");
    const manifestFile = Bun.file(manifestPath);
    if (!(await manifestFile.exists())) continue;
    const manifest = (await manifestFile.json()) as { id?: unknown; isDesktopOnly?: unknown };
    if (typeof manifest.id !== "string" || manifest.id.length === 0) {
      throw new Error(`${manifestPath} has no "id".`);
    }
    apps.push({ dir: entry.name, id: manifest.id, desktopOnly: manifest.isDesktopOnly === true });
  }
  return apps;
}

const SHARED_STYLE_IMPORT = /^@import "(@minutiae\/shared\/[^"]+)";$/gm;

/** Obsidian loads only a plugin's `styles.css`, so shared stylesheets are copied into it. */
async function bundleStyles(source: string, target: string) {
  let styles = await Bun.file(source).text();
  for (const [statement, specifier] of styles.matchAll(SHARED_STYLE_IMPORT)) {
    const shared = await Bun.file(Bun.resolveSync(specifier, process.cwd())).text();
    styles = styles.replace(statement, () => shared.trimEnd());
  }
  await Bun.write(target, styles);
}

async function bundleApp(app: AppInfo) {
  const appOutdir = join(outdir, app.id);
  await mkdir(appOutdir, { recursive: true });
  const result = await Bun.build({
    entrypoints: [join(appsDir, app.dir, "src/main.ts")],
    outdir: appOutdir,
    naming: "main.js",
    format: "cjs",
    target: app.desktopOnly ? "node" : "browser",
    external,
    sourcemap: prod ? "none" : "inline",
    minify: prod,
  });

  if (!result.success) {
    for (const log of result.logs) console.error(log);
    if (!isWatch) process.exit(1);
    return;
  }
  await Promise.all([
    copyFile(join(appsDir, app.dir, "manifest.json"), join(appOutdir, "manifest.json")),
    bundleStyles(join(appsDir, app.dir, "styles.css"), join(appOutdir, "styles.css")),
  ]);
  console.log(`[${new Date().toLocaleTimeString()}] Built ${app.id} to ${appOutdir}/`);
}

async function bundle() {
  const apps = await findApps();
  if (apps.length === 0) {
    console.error(`❌ No apps found in ${appsDir}/. Each app needs a manifest.json.`);
    if (!isWatch) process.exit(1);
    return;
  }
  await Promise.all(apps.map((app) => bundleApp(app)));
}

// deploy copies every dist/ folder, so drop outputs of renamed or removed apps.
// Once per run, so a failed watch rebuild keeps the last good output.
await rm(outdir, { recursive: true, force: true });
await bundle();
if (prod) await compileCli();

if (isWatch) {
  console.log(`Watching ${appsDir}/ and packages/ for changes...`);
  watch(appsDir, { recursive: true }, async () => {
    await bundle();
  });
  watch("packages", { recursive: true }, async () => {
    await bundle();
  });
}
