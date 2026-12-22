/** Folder under the home directory where each running Minutiae Server leaves one record. */
export const SERVER_RECORD_FOLDER = ".minutiae/servers";

/** How a local client reaches the Minutiae Server of one open vault. */
export interface ServerRecord {
  vaultPath: string;
  port: number;
  token: string;
  pid: number;
}
