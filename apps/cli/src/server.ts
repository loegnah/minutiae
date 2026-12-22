import { readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";

import { SERVER_RECORD_FOLDER, type ServerRecord } from "@minutiae/shared/serverRecord";

const REQUEST_TIMEOUT_MS = 30_000;

export type ServerAddress = Pick<ServerRecord, "port" | "token">;

function isServerRecord(value: unknown): value is ServerRecord {
  const record = value as Partial<ServerRecord> | null;
  return (
    typeof record?.vaultPath === "string" &&
    typeof record.port === "number" &&
    typeof record.token === "string" &&
    typeof record.pid === "number"
  );
}

/** A crashed Obsidian leaves its record behind. */
function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as { code?: unknown }).code === "EPERM";
  }
}

async function readRecord(path: string): Promise<ServerRecord | null> {
  try {
    const record: unknown = await Bun.file(path).json();
    return isServerRecord(record) ? record : null;
  } catch (error) {
    // A server that stops between the listing and this read removes its record.
    if (error instanceof SyntaxError || (error as { code?: unknown }).code === "ENOENT")
      return null;
    throw error;
  }
}

async function findRunningServers(): Promise<ServerRecord[]> {
  const folder = join(homedir(), SERVER_RECORD_FOLDER);
  try {
    const names = (await readdir(folder)).filter((name) => name.endsWith(".json"));
    const records = await Promise.all(names.map((name) => readRecord(join(folder, name))));
    return records.filter((record) => record !== null).filter(({ pid }) => isProcessAlive(pid));
  } catch (error) {
    if ((error as { code?: unknown }).code === "ENOENT") return [];
    throw new Error(`Could not read ${folder}: ${String(error)}`);
  }
}

/** macOS may spell the same Korean folder name with composed or decomposed letters. */
function isSameText(a: string, b: string): boolean {
  return a.normalize("NFC") === b.normalize("NFC");
}

function describeVaults(servers: readonly ServerRecord[]): string {
  return servers.map(({ vaultPath }) => `${basename(vaultPath)} (${vaultPath})`).join(", ");
}

export async function findServer(vault?: string): Promise<ServerAddress> {
  const running = await findRunningServers();
  if (running.length === 0) {
    throw new Error(
      "No Minutiae Server is running. Open Obsidian and turn on the Minutiae Server plugin.",
    );
  }
  const matches =
    vault === undefined
      ? running
      : running.filter(
          ({ vaultPath }) =>
            isSameText(basename(vaultPath), vault) || isSameText(vaultPath, resolve(vault)),
        );
  if (matches.length === 0) {
    throw new Error(`Vault "${vault}" is not open. Open vaults: ${describeVaults(running)}.`);
  }
  if (matches.length > 1) {
    throw new Error(
      `Several vaults are open: ${describeVaults(matches)}. Choose one with --vault <name or path>.`,
    );
  }
  return matches[0];
}

async function post(address: ServerAddress, message: unknown): Promise<Response> {
  // Bun sends even localhost requests to HTTP_PROXY, which would hand the token to the proxy.
  process.env.NO_PROXY = "127.0.0.1";
  try {
    return await fetch(`http://127.0.0.1:${address.port}/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${address.token}` },
      body: JSON.stringify(message),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") {
      throw new Error(
        "The server did not answer in time. A write may still have happened; check with get.",
      );
    }
    throw new Error(
      `Could not reach Minutiae Server on port ${address.port}. Open Obsidian and turn on the Minutiae Server plugin.`,
    );
  }
}

async function request<T>(address: ServerAddress, method: string, params: unknown): Promise<T> {
  const response = await post(address, { jsonrpc: "2.0", id: 1, method, params });
  if (response.status === 401) {
    throw new Error(
      `The server on port ${address.port} rejected the token. Another vault may be using that port.`,
    );
  }
  if (response.status === 413) throw new Error("The request is larger than the server accepts.");
  if (!response.ok) throw new Error(`The server answered with HTTP ${response.status}.`);
  const reply = (await response.json()) as { result?: T; error?: { message: string } };
  if (reply.error) throw new Error(reply.error.message);
  return reply.result as T;
}

export async function callTool(
  address: ServerAddress,
  name: string,
  args: Record<string, unknown>,
): Promise<string> {
  const result = await request<{ content: { text: string }[]; isError?: boolean }>(
    address,
    "tools/call",
    { name, arguments: args },
  );
  const text = result.content.map((part) => part.text).join("\n");
  if (result.isError) throw new Error(text);
  return text;
}

export async function describeTool(address: ServerAddress, name: string): Promise<string> {
  const { tools } = await request<{ tools: { name: string; description: string }[] }>(
    address,
    "tools/list",
    {},
  );
  const tool = tools.find((candidate) => candidate.name === name);
  if (!tool) throw new Error(`The server has no "${name}" tool.`);
  return tool.description;
}
