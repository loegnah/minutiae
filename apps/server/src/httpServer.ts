import { type IncomingMessage, type ServerResponse, createServer } from "node:http";

export const MCP_PATH = "/mcp";
const MAX_BODY_BYTES = 1024 * 1024;

/** Resolves the JSON-RPC reply, or undefined when the message needs none (a notification). */
export type RpcHandler = (message: unknown) => Promise<unknown>;

export interface HttpServerOptions {
  port: number;
  getToken: () => string;
  handle: RpcHandler;
}

export interface RunningHttpServer {
  port: number;
  close(): Promise<void>;
}

class BodyTooLargeError extends Error {}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new BodyTooLargeError();
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

function sendRpcError(res: ServerResponse, status: number, code: number, message: string): void {
  sendJson(res, status, { jsonrpc: "2.0", id: null, error: { code, message } });
}

async function serve(
  req: IncomingMessage,
  res: ServerResponse,
  options: HttpServerOptions,
): Promise<void> {
  // A browser page may call localhost; MCP clients send no Origin (DNS rebinding guard).
  if (req.headers.origin !== undefined) return void res.writeHead(403).end();
  if (req.headers.authorization !== `Bearer ${options.getToken()}`) {
    return void res.writeHead(401).end();
  }
  if (req.url?.split("?")[0] !== MCP_PATH) return void res.writeHead(404).end();
  if (req.method !== "POST") return void res.writeHead(405, { Allow: "POST" }).end();

  let message: unknown;
  try {
    message = JSON.parse(await readBody(req));
  } catch (error) {
    if (error instanceof BodyTooLargeError) return void res.writeHead(413).end();
    return sendRpcError(res, 400, -32700, "Parse error");
  }

  const reply = await options.handle(message);
  if (reply === undefined) return void res.writeHead(202).end();
  sendJson(res, 200, reply);
}

/** Listens on 127.0.0.1 only; rejects with the listen error (e.g. `EADDRINUSE`). */
export function startHttpServer(options: HttpServerOptions): Promise<RunningHttpServer> {
  const server = createServer((req, res) => {
    serve(req, res, options).catch((error: unknown) => {
      if (!res.headersSent) sendRpcError(res, 500, -32603, String(error));
    });
  });

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port, "127.0.0.1", () => {
      server.off("error", reject);
      const address = server.address();
      resolve({
        port: typeof address === "object" && address ? address.port : options.port,
        close: () =>
          new Promise<void>((done) => {
            server.close(() => done());
            // Missing before Node 18.2, which older Obsidian installers still bundle.
            server.closeAllConnections?.();
          }),
      });
    });
  });
}
