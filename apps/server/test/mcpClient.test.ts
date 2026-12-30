import { afterEach, beforeEach, describe, expect, it } from "bun:test";

import { ATLAS_ENTITY_TYPES, type AtlasApi } from "@minutiae/shared/atlasApi";
import {
  TRACKER_ENTITY_TYPES,
  type TrackerApi,
  type TrackerEntitySummary,
} from "@minutiae/shared/trackerApi";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { type RunningHttpServer, startHttpServer } from "../src/httpServer";
import { createRpcHandler } from "../src/protocol";
import { createEntityTools, notEnabledMessage } from "../src/tools";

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
  team: null,
  createdAt: "2026-12-15T00:00:00.000Z",
  startedAt: "2026-12-15T01:00:00.000Z",
  completedAt: null,
  filePath: "Tracker/Issues/ISS-1 Add MCP server.md",
};

let calls: unknown[] = [];

const fakeTracker: TrackerApi = {
  version: 2,
  entitySchemas: {
    team: { title: { kind: "text", description: "Name." } },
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

const decision = {
  type: "decision" as const,
  id: "DEC-1",
  title: "Use HTTP",
  filePath: "minutiae/object/decision/DEC-1 Use HTTP.md",
  createdAt: null,
};
const atlasSchema = {
  title: { kind: "text", description: "Name." },
  duration: { kind: "number", description: "In minutes." },
  attendees: { kind: "link[]", target: "person", description: "Replaces all." },
  related: { kind: "link[]", description: "Replaces all." },
} as const;

const fakeAtlas: AtlasApi = {
  version: 1,
  entitySchemas: {
    decision: atlasSchema,
    meeting: atlasSchema,
    note: atlasSchema,
    memo: atlasSchema,
    log: atlasSchema,
    tool: atlasSchema,
    person: atlasSchema,
  },
  listEntities: (type) => {
    calls.push({ op: "atlas list", type });
    return [decision];
  },
  getEntity: async () => ({ ...decision, body: "Why", linkedFrom: [] }),
  createEntity: async () => ({ ...decision, body: "", linkedFrom: [] }),
  updateEntity: async () => null,
  deleteEntity: async (type, id) => {
    calls.push({ op: "atlas delete", type, id });
    return true;
  },
};

let tracker: TrackerApi | null = fakeTracker;
let atlas: AtlasApi | null = fakeAtlas;
let server: RunningHttpServer;
let client: Client;

beforeEach(async () => {
  tracker = fakeTracker;
  atlas = fakeAtlas;
  calls = [];
  server = await startHttpServer({
    port: 0,
    getToken: () => TOKEN,
    handle: createRpcHandler({ name: "minutiae", version: "0.1.0" }, () =>
      createEntityTools(
        [
          { pluginName: "Tracker", types: TRACKER_ENTITY_TYPES, lookup: () => tracker },
          { pluginName: "Atlas", types: ATLAS_ENTITY_TYPES, lookup: () => atlas },
        ],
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
  it("initializes and lists the generic tools and log, with the field help", async () => {
    expect(client.getServerVersion()).toEqual({ name: "minutiae", version: "0.1.0" });

    const { tools } = await client.listTools();

    expect(tools.map((tool) => tool.name)).toEqual([
      "list",
      "get",
      "create",
      "update",
      "delete",
      "log",
    ]);
    expect(tools[0].inputSchema.properties?.type).toMatchObject({
      enum: [...TRACKER_ENTITY_TYPES, ...ATLAS_ENTITY_TYPES],
    });
    const create = tools.find((tool) => tool.name === "create")!;
    expect(create.description).toContain("status: todo | progressing. Default: todo.");
    expect(create.description).toContain("project: project id. Id of a project; null unlinks.");
    expect(create.description).toContain("attendees: array of person ids. Replaces all.");
    expect(create.description).toContain("related: array of any ids. Replaces all.");
    expect(create.inputSchema.properties?.type).toMatchObject({
      enum: [...TRACKER_ENTITY_TYPES, ...ATLAS_ENTITY_TYPES].filter((type) => type !== "log"),
    });
  });

  it("adds a log entry with log, and refuses it on create", async () => {
    atlas = {
      ...fakeAtlas,
      createEntity: async (type, fields) => {
        calls.push({ op: "atlas create", type, fields });
        return { ...decision, body: "", linkedFrom: [] };
      },
    };

    const added = await client.callTool({ name: "log", arguments: { title: "Fix", body: "Done" } });

    expect(added.isError).toBeUndefined();
    expect(await callError("create", { type: "log", fields: { title: "Fix" } })).toContain(
      "with the log tool",
    );
    expect(calls).toEqual([
      { op: "atlas create", type: "log", fields: { title: "Fix", body: "Done" } },
    ]);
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

  it("sends knowledge types to Atlas", async () => {
    const list = await client.callTool({ name: "list", arguments: { type: "decision" } });
    const got = await client.callTool({
      name: "get",
      arguments: { type: "decision", id: "DEC-1" },
    });
    await client.callTool({ name: "delete", arguments: { type: "decision", id: "DEC-1" } });

    expect(JSON.parse(firstText(list))).toEqual([
      { ...decision, absolutePath: `/vault/${decision.filePath}` },
    ]);
    expect(JSON.parse(firstText(got))).toMatchObject({ body: "Why", linkedFrom: [] });
    expect(calls).toEqual([
      { op: "atlas list", type: "decision" },
      { op: "atlas delete", type: "decision", id: "DEC-1" },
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
      '"type" must be one of: team, initiative, project, issue, decision, meeting, note, memo, log, tool, person (got "task").',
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
      "Available tools: list, get, create, update, delete, log.",
    );
  });

  it("reports the plugin that is off and keeps the other one working", async () => {
    tracker = null;

    expect(await callError("list", { type: "issue" })).toBe(notEnabledMessage("Tracker"));
    const list = await client.callTool({ name: "list", arguments: { type: "decision" } });
    expect(list.isError).toBeUndefined();

    atlas = null;
    expect(await callError("list", { type: "decision" })).toBe(notEnabledMessage("Atlas"));
  });
});
