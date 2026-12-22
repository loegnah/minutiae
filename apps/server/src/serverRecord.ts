import { createHash } from "node:crypto";
import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";

import { SERVER_RECORD_FOLDER, type ServerRecord } from "@minutiae/shared/serverRecord";

export function defaultRecordFolder(): string {
  return join(homedir(), SERVER_RECORD_FOLDER);
}

/** The hash keeps vaults with the same folder name apart. */
function recordPath(folder: string, vaultPath: string): string {
  const hash = createHash("sha256").update(vaultPath).digest("hex").slice(0, 8);
  return join(folder, `${basename(vaultPath)}-${hash}.json`);
}

/** Written to a private file first, so a reader never sees half a record or a readable token. */
export function publishServerRecord(folder: string, record: ServerRecord): void {
  const path = recordPath(folder, record.vaultPath);
  const draftPath = `${path}.${record.pid}.tmp`;
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  rmSync(draftPath, { force: true });
  writeFileSync(draftPath, JSON.stringify(record), { mode: 0o600 });
  renameSync(draftPath, path);
}

export function removeServerRecord(folder: string, vaultPath: string): void {
  rmSync(recordPath(folder, vaultPath), { force: true });
}
