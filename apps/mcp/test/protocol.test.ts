import { describe, expect, it } from "bun:test";

import {
  type McpTool,
  SUPPORTED_PROTOCOL_VERSIONS,
  createRpcHandler,
  textResult,
} from "../src/protocol";

const echoTool: McpTool = {
  name: "echo",
  description: "Echo",
  inputSchema: { type: "object" },
  call: async (args) => textResult(JSON.stringify(args)),
};
const failingTool: McpTool = {
  name: "fail",
  description: "Fail",
  inputSchema: { type: "object" },
  call: async () => {
    throw new Error("boom");
  },
};
const handle = createRpcHandler({ name: "minutiae", version: "0.1.0" }, () => [
  echoTool,
  failingTool,
]);

function request(method: string, params?: Record<string, unknown>) {
  return handle({ jsonrpc: "2.0", id: 7, method, params });
}

describe("createRpcHandler", () => {
  it("echoes a supported protocol version on initialize", async () => {
    expect(await request("initialize", { protocolVersion: "2025-06-18" })).toEqual({
      jsonrpc: "2.0",
      id: 7,
      result: {
        protocolVersion: "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "minutiae", version: "0.1.0" },
      },
    });
  });

  it("answers an unknown protocol version with the newest supported one", async () => {
    const reply = (await request("initialize", { protocolVersion: "1999-01-01" })) as {
      result: { protocolVersion: string };
    };

    expect(reply.result.protocolVersion).toBe(SUPPORTED_PROTOCOL_VERSIONS[0]);
  });

  it("lists tools without their handlers", async () => {
    expect(await request("tools/list")).toEqual({
      jsonrpc: "2.0",
      id: 7,
      result: {
        tools: [
          { name: "echo", description: "Echo", inputSchema: { type: "object" } },
          { name: "fail", description: "Fail", inputSchema: { type: "object" } },
        ],
      },
    });
  });

  it("calls a tool with its arguments", async () => {
    const reply = await request("tools/call", { name: "echo", arguments: { a: 1 } });

    expect(reply).toEqual({ jsonrpc: "2.0", id: 7, result: textResult('{"a":1}') });
  });

  it("turns a thrown tool error into an isError result", async () => {
    const reply = await request("tools/call", { name: "fail" });

    expect(reply).toEqual({ jsonrpc: "2.0", id: 7, result: textResult("boom", true) });
  });

  it("returns JSON-RPC errors for an unknown tool or method", async () => {
    expect(await request("tools/call", { name: "missing" })).toMatchObject({
      error: { code: -32602 },
    });
    expect(await request("resources/list")).toMatchObject({ error: { code: -32601 } });
  });

  it("answers ping and ignores notifications and client responses", async () => {
    expect(await request("ping")).toEqual({ jsonrpc: "2.0", id: 7, result: {} });
    expect(await handle({ jsonrpc: "2.0", method: "notifications/initialized" })).toBeUndefined();
    expect(await handle({ jsonrpc: "2.0", id: 3, result: {} })).toBeUndefined();
  });

  it("rejects malformed messages and batches as invalid requests", async () => {
    const invalid = {
      jsonrpc: "2.0",
      id: null,
      error: { code: -32600, message: "Invalid Request" },
    };

    expect(await handle({ method: "ping", id: 1 })).toEqual(invalid);
    expect(await handle([{ jsonrpc: "2.0", id: 1, method: "ping" }])).toEqual(invalid);
  });
});
