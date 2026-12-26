import { type App, Notice, PluginSettingTab, Setting } from "obsidian";

import { DEFAULT_PORT, parsePort, parseToken } from "./config";
import type MinutiaeServerPlugin from "./main";

export class ServerSettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private readonly plugin: MinutiaeServerPlugin,
  ) {
    super(app, plugin);
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl).setName("Server status").setDesc(this.plugin.describeServerState());

    new Setting(containerEl)
      .setName("Port")
      .setDesc(`Local port for the MCP server (1024-65535). Default ${DEFAULT_PORT}.`)
      .addText((text) => {
        text.setPlaceholder(String(DEFAULT_PORT)).setValue(String(this.plugin.settings.port));
        // "change" fires on blur or Enter, so typing does not restart the server per keystroke.
        text.inputEl.addEventListener("change", () => {
          const port = parsePort(text.getValue());
          if (port === null) {
            new Notice("Minutiae Server: enter a port between 1024 and 65535.");
            text.setValue(String(this.plugin.settings.port));
            return;
          }
          if (port === this.plugin.settings.port) return;
          void this.plugin.changePort(port).then(() => this.display());
        });
      });

    new Setting(containerEl)
      .setName("Access token")
      .setDesc(
        "Put it in the MCP client's Authorization header as Bearer <token>. " +
          "Regenerate makes a new one; clients with the old token stop working.",
      )
      .addButton((button) =>
        button
          .setCta()
          .setButtonText("Copy token")
          .onClick(() => this.copyToken()),
      )
      .addButton((button) =>
        button
          .setButtonText("Regenerate")
          .setWarning()
          .onClick(async () => {
            await this.plugin.regenerateToken();
            this.display();
          }),
      );

    new Setting(containerEl)
      .setName("Use an existing token")
      .setDesc(
        "Paste the token an MCP client already has to replace the one above. " +
          "Clients with the replaced token stop working.",
      )
      .addText((text) => {
        text.setPlaceholder("64-character token");
        text.inputEl.type = "password";
        text.inputEl.addEventListener("change", () => {
          const value = text.getValue();
          if (value.trim() === "") return;
          const token = parseToken(value);
          if (token === null) {
            new Notice("Minutiae Server: a token is 64 characters of 0-9 and a-f.");
            text.setValue("");
            return;
          }
          void this.plugin.changeToken(token).then(() => {
            new Notice("Minutiae Server: token saved.");
            this.display();
          });
        });
      });
  }

  private async copyToken(): Promise<void> {
    await navigator.clipboard.writeText(this.plugin.settings.token);
    new Notice("Minutiae Server: token copied.");
  }
}
