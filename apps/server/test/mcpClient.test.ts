import { afterEach, beforeEach, describe, expect, it } from "bun:test";

import type { TrackerApi, TrackerEntitySummary } from "@minutiae/shared/trackerApi";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { type RunningHttpServer, startHttpServer } from "../src/httpServer";
import { createRpcHandler } from "../src/protocol";
import { TRACKER_NOT_ENABLED_MESSAGE, createTrackerTools } from "../src/tools";

const TOKEN = "client-test-token";

const issue: TrackerEntitySummary = {
  type: "issue",
  id: "ISS-1",
  title: "Add MCP server",
  status: "progressing",
  priority: "high",
  labels: ["mcp"],
  project: { id: "PRJ-1", title: "Minutiae" },
  initiative: null,
  area: null,
  createdAt: "2026-12-15T00:00:00.000Z",
  startedAt: "2026-12-15T01:00:00.000Z",
  completedAt: null,
  filePath: "Tracker/Issues/ISS-1 Add MCP server.md",
};

let calls: unknown[] = [];

const fakeTracker: TrackerApi = {
  version: 2,
  entitySchemas: {
    area: { title: { kind: "text", description: "Name." } },
    initiative: { title: { kind: "text", description: "Name." } },
    project: { title: { kind: "text", description: "Name." } },
    issue: {
      title: { kind: "text", description: "Name." },
      status: { kind: "choice", values: ["todo", "progressing"], description: "Default: todo." },
      project: { kind: "link", target: "project", description: "Id of a project; null unlinks." },
    },
  },
  listEntities: (type, filter) => {
    calls.push({ op: "list", type, filter });
    return type === "issue" ? [issue] : [];
  },
  getEntity: async (type, id) => {
    calls.push({ op: "get", type, id });
    return type === "issue" && id === "ISS-1" ? { ...issue, body: "Body text" } : null;
  },
  createEntity: async (type, fields) => {
    calls.push({ op: "create", type, fields });
    if (fields.title === "bad") throw new Error("Could not create the issue:\n- first\n- second");
    return { ...issue, id: "ISS-2", title: String(fields.title), body: "" };
  },
  updateEntity: async (type, id, fields) => {
    calls.push({ op: "update", type, id, fields });
    return id === "ISS-1" ? { ...issue, ...fields, body: "" } : null;
  },
  deleteEntity: async (type, id) => {
    calls.push({ op: "delete", type, id });
    return id === "ISS-1";
  },
};

let tracker: TrackerApi | null = fakeTracker;
let server: RunningHttpServer;
let client: Client;

beforeEach(async () => {
  tracker = fakeTracker;
  calls = [];
  server = await startHttpServer({
    port: 0,
    getToken: () => TOKEN,
    handle: createRpcHandler({ name: "minutiae", version: "0.1.0" }, () =>
      createTrackerTools(
        () => tracker,
        (vaultPath) => `/vault/${vaultPath}`,
      ),
    ),
  });
  client = new Client({ name: "test-client", version: "0.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${server.port}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${TOKEN}` } },
    }),
  );
});

afterEach(async () => {
  await client.close();
  await server.close();
});

function firstText(result: Awaited<ReturnType<Client["callTool"]>>): string {
  return (result.content as { type: string; text: string }[])[0].text;
}

async function callError(name: string, args: Record<string, unknown>): Promise<string> {
  const result = await client.callTool({ name, arguments: args });
  expect(result.isError).toBe(true);
  return firstText(result);
}

describe("MCP server with the official SDK client", () => {
  it("initializes and lists the five generic tools with the field help", async () => {
    expect(client.getServerVersion()).toEqual({ name: "minutiae", version: "0.1.0" });

    const { tools } = await client.listTools();

    expect(tools.map((tool) => tool.name)).toEqual(["list", "get", "create", "update", "delete"]);
    expect(tools[0].inputSchema.properties?.type).toMatchObject({
      enum: ["area", "initiative", "project", "issue"],
    });
    const create = tools.find((tool) => tool.name === "create")!;
    expect(create.description).toContain("status: todo | progressing. Default: todo.");
    expect(create.description).toContain("project: project id. Id of a project; null unlinks.");
  });

  it("lists with the given type and status", async () => {
    const result = await client.callTool({
      name: "list",
      arguments: { type: "issue", status: "all" },
    });

    expect(result.isError).toBeUndefined();
    expect(JSON.parse(firstText(result))).toEqual([
      { ...issue, absolutePath: `/vault/${issue.filePath}` },
    ]);
    expect(calls).toEqual([{ op: "list", type: "issue", filter: { status: "all" } }]);
  });

  it("returns one entity with its body", async () => {
    const result = await client.callTool({
      name: "get",
      arguments: { type: "issue", id: "ISS-1" },
    });

    expect(JSON.parse(firstText(result))).toMatchObject({
      id: "ISS-1",
      body: "Body text",
      absolutePath: `/vault/${issue.filePath}`,
    });
  });

  it("passes fields to create and update untouched, including null", async () => {
    const created = await client.callTool({
      name: "create",
      arguments: { type: "issue", fields: { title: "New", project: null } },
    });
    const updated = await client.callTool({
      name: "update",
      arguments: { type: "issue", id: "ISS-1", fields: { status: "todo", project: null } },
    });

    expect(JSON.parse(firstText(created))).toMatchObject({ id: "ISS-2", title: "New" });
    expect(JSON.parse(firstText(updated))).toMatchObject({ status: "todo", project: null });
    expect(calls).toEqual([
      { op: "create", type: "issue", fields: { title: "New", project: null } },
      { op: "update", type: "issue", id: "ISS-1", fields: { status: "todo", project: null } },
    ]);
  });

  it("deletes and reports it", async () => {
    const result = await client.callTool({
      name: "delete",
      arguments: { type: "issue", id: "ISS-1" },
    });

    expect(firstText(result)).toBe("Deleted issue ISS-1.");
  });
});

describe("MCP tool errors tell the model how to fix the call", () => {
  it("names the valid types for a wrong type", async () => {
    expect(await callError("list", { type: "task" })).toBe(
      '"type" must be one of: area, initiative, project, issue (got "task").',
    );
    expect(await callError("get", {})).toContain('"type" must be one of:');
  });

  it("points to list for an unknown id, on get, update and delete", async () => {
    const hint = 'No issue with id "ISS-9". Call list with type "issue" to see the ids.';

    expect(await callError("get", { type: "issue", id: "ISS-9" })).toBe(hint);
    expect(await callError("update", { type: "issue", id: "ISS-9", fields: { title: "x" } })).toBe(
      hint,
    );
    expect(await callError("delete", { type: "issue", id: "ISS-9" })).toBe(hint);
  });

  it("rejects malformed arguments before calling the tracker", async () => {
    expect(await callError("get", { type: "issue" })).toContain('"id" must be a non-empty string');
    expect(await callError("list", { type: "issue", status: 3 })).toBe(
      '"status" must be a string.',
    );
    expect(await callError("create", { type: "issue", fields: '{"title":"x"}' })).toBe(
      '"fields" must be an object such as {"title": "..."}, not string. Valid fields for issue: title, status, project.',
    );
    expect(await callError("update", { type: "issue", id: "ISS-1", fields: ["a"] })).toContain(
      "not an array",
    );
    expect(calls).toEqual([]);
  });

  it("forwards the tracker's validation error unchanged", async () => {
    expect(await callError("create", { type: "issue", fields: { title: "bad" } })).toBe(
      "Could not create the issue:\n- first\n- second",
    );
  });

  it("lists the available tools for an unknown tool name", async () => {
    const error = await client
      .callTool({ name: "list_issues", arguments: {} })
      .catch((caught: Error) => caught);

    expect((error as Error).message).toContain(
      "Available tools: list, get, create, update, delete.",
    );
  });

  it("reports a disabled or mismatched tracker plugin", async () => {
    tracker = null;

    expect(await callError("list", { type: "issue" })).toBe(TRACKER_NOT_ENABLED_MESSAGE);
  });
});
