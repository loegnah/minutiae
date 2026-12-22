import type { RpcHandler } from "./httpServer";

/** Newest first; an unknown requested version is answered with the newest. */
export const SUPPORTED_PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"] as const;

export interface ToolResult {
  content: { type: "text"; text: string }[];
  isError?: boolean;
}

export interface McpTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  call(args: Record<string, unknown>): Promise<ToolResult>;
}

export interface ServerInfo {
  name: string;
  version: string;
}

type RequestId = string | number;

interface RpcRequest {
  id?: RequestId;
  method: string;
  params?: Record<string, unknown>;
}

class RpcError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
  }
}

export function textResult(text: string, isError = false): ToolResult {
  return isError
    ? { content: [{ type: "text", text }], isError }
    : { content: [{ type: "text", text }] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseRequest(message: unknown): RpcRequest | null {
  if (!isRecord(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string") {
    return null;
  }
  const id = message.id;
  if (id !== undefined && typeof id !== "string" && typeof id !== "number") return null;
  return {
    id,
    method: message.method,
    params: isRecord(message.params) ? message.params : undefined,
  };
}

function negotiateProtocolVersion(requested: unknown): string {
  const supported: readonly string[] = SUPPORTED_PROTOCOL_VERSIONS;
  return typeof requested === "string" && supported.includes(requested)
    ? requested
    : SUPPORTED_PROTOCOL_VERSIONS[0];
}

async function callTool(tools: readonly McpTool[], params: RpcRequest["params"]) {
  const tool = tools.find((candidate) => candidate.name === params?.name);
  if (!tool) {
    const names = tools.map((candidate) => candidate.name).join(", ");
    throw new RpcError(-32602, `Unknown tool: ${String(params?.name)}. Available tools: ${names}.`);
  }
  const args = isRecord(params?.arguments) ? params.arguments : {};
  try {
    return await tool.call(args);
  } catch (error) {
    return textResult(error instanceof Error ? error.message : String(error), true);
  }
}

async function dispatch(
  request: RpcRequest,
  serverInfo: ServerInfo,
  getTools: () => readonly McpTool[],
): Promise<unknown> {
  switch (request.method) {
    case "initialize":
      return {
        protocolVersion: negotiateProtocolVersion(request.params?.protocolVersion),
        capabilities: { tools: {} },
        serverInfo,
      };
    case "ping":
      return {};
    case "tools/list":
      return {
        tools: getTools().map(({ name, description, inputSchema }) => ({
          name,
          description,
          inputSchema,
        })),
      };
    case "tools/call":
      return callTool(getTools(), request.params);
    default:
      throw new RpcError(-32601, `Method not found: ${request.method}`);
  }
}

/** Stateless: each POST carries one message, and every reply is plain JSON (no SSE). */
export function createRpcHandler(
  serverInfo: ServerInfo,
  getTools: () => readonly McpTool[],
): RpcHandler {
  return async (message) => {
    const request = parseRequest(message);
    if (!request) {
      // Responses the client sends back to us carry no method and need no reply.
      if (isRecord(message) && !("method" in message) && "id" in message) return undefined;
      return { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Request" } };
    }
    if (request.id === undefined) return undefined;
    try {
      return {
        jsonrpc: "2.0",
        id: request.id,
        result: await dispatch(request, serverInfo, getTools),
      };
    } catch (error) {
      const code = error instanceof RpcError ? error.code : -32603;
      const text = error instanceof Error ? error.message : String(error);
      return { jsonrpc: "2.0", id: request.id, error: { code, message: text } };
    }
  };
}
