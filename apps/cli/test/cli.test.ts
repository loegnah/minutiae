import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { serverRecordFolder } from "@minutiae/shared/serverRecord";
import {
  TRACKER_ENTITY_TYPES,
  type TrackerApi,
  type TrackerEntitySummary,
} from "@minutiae/shared/trackerApi";

import { type RunningHttpServer, startHttpServer } from "../../server/src/httpServer";
import { createRpcHandler } from "../../server/src/protocol";
import { publishServerRecord, removeServerRecord } from "../../server/src/serverRecord";
import { createEntityTools } from "../../server/src/tools";

const MAIN = join(import.meta.dir, "../src/main.ts");
const TOKEN = "a".repeat(64);
const UNREACHABLE_PROXY = "http://127.0.0.1:9";

const issue: TrackerEntitySummary = {
  type: "issue",
  id: "ISS-1",
  title: "Add CLI",
  filePath: "issue/ISS-1 Add CLI.md",
};
const LARGE_BODY = "가나다 ".repeat(50_000);

let calls: unknown[] = [];
const fakeTracker: TrackerApi = {
  version: 2,
  entitySchemas: {
    team: {},
    initiative: {},
    project: {},
    issue: { status: { kind: "choice", values: ["todo", "done"], description: "Default: todo." } },
  },
  listEntities: (type, filter) => {
    calls.push({ op: "list", type, status: filter?.status });
    return [issue];
  },
  getEntity: async (_type, id) => (id === "ISS-1" ? { ...issue, body: LARGE_BODY } : null),
  createEntity: async (type, fields) => {
    calls.push({ op: "create", type, fields });
    if (!fields.title) throw new Error('Could not create the issue:\n- "title" is required.');
    return { ...issue, body: "" };
  },
  updateEntity: async (type, id, fields) => {
    calls.push({ op: "update", type, id, fields });
    return { ...issue, body: "" };
  },
  deleteEntity: async (type, id) => {
    calls.push({ op: "delete", type, id });
    return true;
  },
};

const VAULT = "/vaults/brain";
const OTHER_VAULT = "/vaults/업무".normalize("NFD");

let home: string;
let server: RunningHttpServer;

function publish(vaultPath: string, changes: { token?: string; pid?: number } = {}): void {
  publishServerRecord(serverRecordFolder(home), {
    vaultPath,
    port: server.port,
    token: TOKEN,
    pid: process.pid,
    ...changes,
  });
}

function unpublish(vaultPath: string): void {
  removeServerRecord(serverRecordFolder(home), vaultPath);
}

async function exitedPid(): Promise<number> {
  const child = Bun.spawn(["true"]);
  await child.exited;
  return child.pid;
}

async function minutiae(
  args: string[],
  options: { stdin?: string; env?: Record<string, string> } = {},
) {
  const child = Bun.spawn([process.execPath, MAIN, ...args], {
    cwd: home,
    env: { ...process.env, HOME: home, ...options.env },
    stdin: new Blob([options.stdin ?? ""]),
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { stdout, stderr, exitCode };
}

beforeAll(async () => {
  home = await mkdtemp(join(tmpdir(), "minutiae-cli-"));
});

afterAll(() => rm(home, { recursive: true, force: true }));

beforeEach(async () => {
  calls = [];
  server = await startHttpServer({
    port: 0,
    getToken: () => TOKEN,
    handle: createRpcHandler({ name: "minutiae", version: "0.1.0" }, () =>
      createEntityTools(
        [
          { pluginName: "Tracker", types: TRACKER_ENTITY_TYPES, lookup: () => fakeTracker },
          { pluginName: "Atlas", types: ["log"], lookup: () => fakeTracker },
        ],
        (path) => `/vault/${path}`,
      ),
    ),
  });
  publish(VAULT);
});

afterEach(async () => {
  unpublish(VAULT);
  unpublish(OTHER_VAULT);
  await server.close();
});

describe("minutiae commands", () => {
  it("lists as JSON, with and without a status", async () => {
    const all = await minutiae(["list", "issue", "--status", "all"]);
    await minutiae(["list", "issue", "--status=todo"]);
    await minutiae(["list", "issue"]);

    expect(all.exitCode).toBe(0);
    expect(JSON.parse(all.stdout)).toMatchObject([{ id: "ISS-1" }]);
    expect(calls).toEqual([
      { op: "list", type: "issue", status: "all" },
      { op: "list", type: "issue", status: "todo" },
      { op: "list", type: "issue", status: undefined },
    ]);
  });

  it("prints a large note whole through a pipe", async () => {
    const { stdout } = await minutiae(["get", "issue", "ISS-1"]);

    expect(JSON.parse(stdout).body).toBe(LARGE_BODY);
  });

  it("reads fields as text, JSON, stdin and files", async () => {
    await Bun.write(join(home, "body.md"), "from file");
    await minutiae(["create", "issue", "title=a=b:=c", "body=@-"], { stdin: "line 1\n한글\n" });
    await minutiae([
      "update",
      "issue",
      "ISS-1",
      'labels:=["ui"]',
      "project:=null",
      "body=@body.md",
    ]);

    expect(calls).toEqual([
      { op: "create", type: "issue", fields: { title: "a=b:=c", body: "line 1\n한글\n" } },
      {
        op: "update",
        type: "issue",
        id: "ISS-1",
        fields: { labels: ["ui"], project: null, body: "from file" },
      },
    ]);
  });

  it("adds a log entry from fields", async () => {
    const { exitCode } = await minutiae(["log", "title=Fix", "body=@-"], { stdin: "done\n" });

    expect(exitCode).toBe(0);
    expect(calls).toEqual([
      { op: "create", type: "log", fields: { title: "Fix", body: "done\n" } },
    ]);
  });

  it("deletes by id", async () => {
    const { stdout } = await minutiae(["delete", "issue", "ISS-1"]);

    expect(stdout).toBe("Deleted issue ISS-1.\n");
  });

  it("shows the server's field help", async () => {
    const { stdout } = await minutiae(["help", "create"]);

    expect(stdout).toContain("status: todo | done. Default: todo.");
  });

  it("never uses a proxy", async () => {
    const env = {
      HTTP_PROXY: UNREACHABLE_PROXY,
      http_proxy: UNREACHABLE_PROXY,
      NO_PROXY: "",
      no_proxy: "",
    };

    const { stderr, exitCode } = await minutiae(["list", "issue"], { env });

    expect(stderr).toBe("");
    expect(exitCode).toBe(0);
  });
});

describe("minutiae finds the open vault", () => {
  it("picks one of several vaults by name or path", async () => {
    publish(OTHER_VAULT, { token: "b".repeat(64) });

    const ambiguous = await minutiae(["list", "issue"]);
    expect(ambiguous.exitCode).toBe(1);
    expect(ambiguous.stderr).toContain("Several vaults are open");
    expect(calls).toEqual([]);

    expect((await minutiae(["list", "issue", "--vault", "brain"])).exitCode).toBe(0);
    expect((await minutiae([`--vault=${VAULT}`, "list", "issue"])).exitCode).toBe(0);
    const other = await minutiae(["list", "issue", "--vault", "업무".normalize("NFC")]);
    expect(other.stderr).toContain("rejected the token");
  });

  it("ignores the record of an Obsidian that crashed", async () => {
    publish(OTHER_VAULT, { pid: await exitedPid() });

    expect((await minutiae(["list", "issue"])).exitCode).toBe(0);
  });
});

describe("minutiae failures go to stderr with exit code 1", () => {
  async function failure(args: string[]): Promise<string> {
    const { stdout, stderr, exitCode } = await minutiae(args);
    expect(stdout).toBe("");
    expect(exitCode).toBe(1);
    return stderr;
  }

  it("rejects malformed commands before calling the server", async () => {
    expect(await failure(["remove", "issue"])).toContain('Unknown command "remove"');
    expect(await failure(["get", "issue"])).toContain('"get" needs <id>');
    expect(await failure(["update", "issue", "status=done"])).toContain('"update" needs <id>');
    expect(await failure(["create", "issue", "title"])).toContain('"title" is not a field');
    expect(await failure(["create", "issue", "title=a", "title=b"])).toContain("more than once");
    expect(await failure(["create", "issue", "labels:=ui"])).toContain("needs valid JSON");
    expect(await failure(["create", "issue", "body=@missing.md"])).toContain("File not found");
    expect(await failure(["list", "issue", "status=todo"])).toContain("Unexpected argument");
    expect(calls).toEqual([]);
  });

  it("passes on the server's explanation", async () => {
    expect(await failure(["get", "issue", "ISS-9"])).toContain('No issue with id "ISS-9"');
    expect(await failure(["create", "issue"])).toContain('- "title" is required.');
  });

  it("explains a closed vault, a wrong token and a stopped server", async () => {
    expect(await failure(["list", "issue", "--vault", "work"])).toContain('"work" is not open');
    expect(await failure(["list", "issue", "--vault"])).toContain('"--vault" needs a value');

    publish(VAULT, { token: "b".repeat(64) });
    expect(await failure(["list", "issue"])).toContain("rejected the token");

    publish(VAULT);
    await server.close();
    expect(await failure(["list", "issue"])).toContain("Could not reach Minutiae Server");

    unpublish(VAULT);
    expect(await failure(["list", "issue"])).toContain("No Minutiae Server is running");
  });
});
