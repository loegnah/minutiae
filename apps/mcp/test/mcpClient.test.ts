import { afterEach, beforeEach, describe, expect, it } from "bun:test";

import type { TrackerApi, TrackerIssueSummary } from "@minutiae/shared/trackerApi";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { type RunningHttpServer, startHttpServer } from "../src/httpServer";
import { createRpcHandler } from "../src/protocol";
import { TRACKER_NOT_ENABLED_MESSAGE, createTrackerTools } from "../src/tools";

const TOKEN = "client-test-token";

const progressingIssue: TrackerIssueSummary = {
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

const fakeTracker: TrackerApi = {
  version: 1,
  issueStatuses: ["todo", "progressing"],
  listIssues: ({ status = "progressing" } = {}) => {
    if (status !== "todo" && status !== "progressing")
      throw new Error(`Unknown issue status "${status}".`);
    return status === "progressing" ? [progressingIssue] : [];
  },
  getIssue: async (id) => (id === "ISS-1" ? { ...progressingIssue, body: "Body text" } : null),
};

let tracker: TrackerApi | null = fakeTracker;
let server: RunningHttpServer;
let client: Client;

beforeEach(async () => {
  tracker = fakeTracker;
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

describe("MCP server with the official SDK client", () => {
  it("initializes and lists the tracker tools", async () => {
    expect(client.getServerVersion()).toEqual({ name: "minutiae", version: "0.1.0" });

    const { tools } = await client.listTools();

    expect(tools.map((tool) => tool.name)).toEqual(["list_issues", "get_issue"]);
    expect(tools[0].inputSchema.properties?.status).toMatchObject({
      enum: ["todo", "progressing"],
    });
  });

  it("lists progressing issues by default", async () => {
    const result = await client.callTool({ name: "list_issues", arguments: {} });

    expect(result.isError).toBeUndefined();
    expect(JSON.parse(firstText(result))).toEqual([
      { ...progressingIssue, absolutePath: `/vault/${progressingIssue.filePath}` },
    ]);
  });

  it("returns one issue with its body", async () => {
    const result = await client.callTool({ name: "get_issue", arguments: { id: "ISS-1" } });

    expect(JSON.parse(firstText(result))).toMatchObject({
      id: "ISS-1",
      body: "Body text",
      absolutePath: `/vault/${progressingIssue.filePath}`,
    });
  });

  it("reports tool failures as isError results", async () => {
    const unknownStatus = await client.callTool({
      name: "list_issues",
      arguments: { status: "doing" },
    });
    const missingIssue = await client.callTool({ name: "get_issue", arguments: { id: "ISS-404" } });

    expect(unknownStatus.isError).toBe(true);
    expect(firstText(unknownStatus)).toBe('Unknown issue status "doing".');
    expect(missingIssue.isError).toBe(true);
  });

  it("reports a disabled tracker plugin", async () => {
    tracker = null;

    const result = await client.callTool({ name: "list_issues", arguments: {} });

    expect(result.isError).toBe(true);
    expect(firstText(result)).toBe(TRACKER_NOT_ENABLED_MESSAGE);
  });
});
