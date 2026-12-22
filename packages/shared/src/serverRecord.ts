import { homedir } from "node:os";
import { join } from "node:path";

/** Each running Minutiae Server leaves one record here. Agent sandboxes often hide home dot folders. */
export function serverRecordFolder(home = homedir()): string {
  const appFolder =
    process.platform === "darwin" ? "Library/Application Support/minutiae" : ".minutiae";
  return join(home, appFolder, "servers");
}

/** How a local client reaches the Minutiae Server of one open vault. */
export interface ServerRecord {
  vaultPath: string;
  port: number;
  token: string;
  pid: number;
}
