import { afterEach, describe, expect, it } from "bun:test";

import { type RpcHandler, type RunningHttpServer, startHttpServer } from "../src/httpServer";

const TOKEN = "test-token";
const running: RunningHttpServer[] = [];

async function start(handle: RpcHandler = async (message) => ({ echo: message })) {
  const server = await startHttpServer({ port: 0, getToken: () => TOKEN, handle });
  running.push(server);
  return server;
}

function post(port: number, body: string, headers: Record<string, string> = {}) {
  return fetch(`http://127.0.0.1:${port}/mcp`, {
    method: "POST",
    body,
    headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json", ...headers },
  });
}

afterEach(async () => {
  await Promise.all(running.splice(0).map((server) => server.close()));
});

describe("startHttpServer", () => {
  it("passes the parsed message to the handler and returns its reply", async () => {
    const { port } = await start();

    const res = await post(port, '{"jsonrpc":"2.0","id":1,"method":"ping"}');

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ echo: { jsonrpc: "2.0", id: 1, method: "ping" } });
  });

  it("answers 202 with no body when the handler has no reply", async () => {
    const { port } = await start(async () => undefined);

    const res = await post(port, '{"jsonrpc":"2.0","method":"notifications/initialized"}');

    expect(res.status).toBe(202);
    expect(await res.text()).toBe("");
  });

  it("rejects a missing or wrong token with 401", async () => {
    const { port } = await start();

    expect((await post(port, "{}", { Authorization: "" })).status).toBe(401);
    expect((await post(port, "{}", { Authorization: "Bearer wrong" })).status).toBe(401);
  });

  it("rejects requests that carry an Origin header with 403", async () => {
    const { port } = await start();

    const res = await post(port, "{}", { Origin: "http://evil.example" });

    expect(res.status).toBe(403);
  });

  it("allows only POST on the MCP path", async () => {
    const { port } = await start();
    const auth = { Authorization: `Bearer ${TOKEN}` };

    const get = await fetch(`http://127.0.0.1:${port}/mcp`, { headers: auth });
    const otherPath = await fetch(`http://127.0.0.1:${port}/other`, {
      method: "POST",
      headers: auth,
    });

    expect(get.status).toBe(405);
    expect(get.headers.get("allow")).toBe("POST");
    expect(otherPath.status).toBe(404);
  });

  it("answers invalid JSON with a JSON-RPC parse error", async () => {
    const { port } = await start();

    const res = await post(port, "{not json");

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32700, message: "Parse error" },
    });
  });

  it("frees the port on close even without closeAllConnections", async () => {
    const server = await startHttpServer({
      port: 0,
      getToken: () => TOKEN,
      handle: async () => ({}),
    });
    const nodeServerProto = Object.getPrototypeOf((await import("node:http")).createServer()) as {
      closeAllConnections?: unknown;
    };
    const original = nodeServerProto.closeAllConnections;
    delete nodeServerProto.closeAllConnections;
    try {
      await server.close();
    } finally {
      nodeServerProto.closeAllConnections = original;
    }

    const reopened = await startHttpServer({
      port: server.port,
      getToken: () => TOKEN,
      handle: async () => ({}),
    });
    running.push(reopened);
    expect(reopened.port).toBe(server.port);
  });

  it("rejects with EADDRINUSE when the port is taken", async () => {
    const { port } = await start();

    const error = await startHttpServer({
      port,
      getToken: () => TOKEN,
      handle: async () => undefined,
    })
      .then(() => null)
      .catch((reason: unknown) => reason);

    expect((error as { code?: string }).code).toBe("EADDRINUSE");
  });
});
