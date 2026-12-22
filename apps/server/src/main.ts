import { join } from "node:path";

import { FileSystemAdapter, Notice, Plugin } from "obsidian";

import { MCP_SERVER_NAME, type ServerSettings, generateToken, normalizeSettings } from "./config";
import { MCP_PATH, type RpcHandler, type RunningHttpServer, startHttpServer } from "./httpServer";
import { createRpcHandler } from "./protocol";
import { ServerSettingTab } from "./settings";
import { createTrackerTools, findTrackerApi } from "./tools";

type ServerState =
  | { kind: "stopped" }
  | { kind: "listening"; port: number }
  | { kind: "failed"; port: number; reason: string };

function describeListenError(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  if (code === "EADDRINUSE") return "the port is already in use";
  return typeof code === "string" ? code : String(error);
}

export default class MinutiaeServerPlugin extends Plugin {
  settings!: ServerSettings;
  private server: RunningHttpServer | null = null;
  private serverState: ServerState = { kind: "stopped" };
  /** Starts and stops run one at a time, so a late start cannot outlive a newer stop. */
  private serverQueue: Promise<void> = Promise.resolve();
  private unloaded = false;

  async onload(): Promise<void> {
    const { settings, changed } = normalizeSettings(
      ((await this.loadData()) ?? {}) as Record<string, unknown>,
    );
    this.settings = settings;
    if (changed) await this.saveData(this.settings);
    this.addSettingTab(new ServerSettingTab(this.app, this));
    await this.restartServer();
  }

  onunload(): void {
    this.unloaded = true;
    void this.enqueueServerTask(() => this.stopServer());
  }

  describeServerState(): string {
    const state = this.serverState;
    if (state.kind === "listening") return `Listening on http://127.0.0.1:${state.port}${MCP_PATH}`;
    if (state.kind === "failed") return `Not running: port ${state.port}, ${state.reason}.`;
    return "Not running.";
  }

  async changePort(port: number): Promise<void> {
    this.settings.port = port;
    await this.saveData(this.settings);
    await this.restartServer();
  }

  async regenerateToken(): Promise<void> {
    this.settings.token = generateToken();
    await this.saveData(this.settings);
  }

  private enqueueServerTask(task: () => Promise<void>): Promise<void> {
    this.serverQueue = this.serverQueue.then(task, task);
    return this.serverQueue;
  }

  private restartServer(): Promise<void> {
    return this.enqueueServerTask(async () => {
      await this.stopServer();
      if (this.unloaded) return;
      const port = this.settings.port;
      try {
        this.server = await startHttpServer({
          port,
          getToken: () => this.settings.token,
          handle: this.createRpcHandler(),
        });
        this.serverState = { kind: "listening", port };
      } catch (error) {
        const reason = describeListenError(error);
        this.serverState = { kind: "failed", port, reason };
        new Notice(
          `Minutiae Server: could not open port ${port} (${reason}). Change the port in settings.`,
        );
      }
    });
  }

  private async stopServer(): Promise<void> {
    const server = this.server;
    this.server = null;
    this.serverState = { kind: "stopped" };
    await server?.close();
  }

  private createRpcHandler(): RpcHandler {
    return createRpcHandler({ name: MCP_SERVER_NAME, version: this.manifest.version }, () =>
      createTrackerTools(
        () => findTrackerApi(this.app),
        (vaultPath) => this.resolveAbsolutePath(vaultPath),
      ),
    );
  }

  private resolveAbsolutePath(vaultPath: string): string | null {
    const adapter = this.app.vault.adapter;
    return adapter instanceof FileSystemAdapter ? join(adapter.getBasePath(), vaultPath) : null;
  }
}
