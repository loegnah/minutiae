import { join } from "node:path";

const SERVER_PLUGIN_ID = "minutiae-server";
const REQUEST_TIMEOUT_MS = 30_000;
const DEPLOY_CONFIG_PATH = join(import.meta.dir, "../../../.deploy.json");

export interface ServerAddress {
  port: number;
  token: string;
}

async function readJson(path: string): Promise<Record<string, unknown> | null> {
  try {
    return (await Bun.file(path).json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function findVault(): Promise<string> {
  const vault = process.env.MINUTIAE_VAULT || (await readJson(DEPLOY_CONFIG_PATH))?.targetDir;
  if (typeof vault === "string" && vault) return vault;
  throw new Error(
    'No vault is configured. Set MINUTIAE_VAULT to the vault root, or run "bun run setup" in the Minutiae repository.',
  );
}

export async function findServer(): Promise<ServerAddress> {
  const path = join(await findVault(), ".obsidian/plugins", SERVER_PLUGIN_ID, "data.json");
  const settings = await readJson(path);
  if (typeof settings?.port === "number" && typeof settings.token === "string") {
    return { port: settings.port, token: settings.token };
  }
  throw new Error(
    `Could not read the port and token from ${path}. Turn on the Minutiae Server plugin once in that vault.`,
  );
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
