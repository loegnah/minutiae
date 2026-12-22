---
name: deploy
description: "Deploy Minutiae plugin artifacts to target Obsidian vaults. Use when deploying, syncing build output, or testing in an Obsidian vault."
---

# Deploy Plugins to Obsidian Vault

The repo builds one plugin per `apps/<name>/` into `dist/<id>/` (`main.js`, `manifest.json`, `styles.css`). The `minutiae` CLI is compiled to `dist/minutiae`. `bun run deploy` builds first, copies every `dist/<id>/` folder plus `theme/` into a vault, then installs the CLI to `~/.local/bin/minutiae` and its skill to `~/.agents/skills/minutiae`. To install only the CLI and the skill, run `bun run setup`.

The build empties `dist/` and recreates one folder per app, so renamed or removed apps never get deployed.

## 1. Deploy

Always pass the **vault root**. Paths containing `.obsidian` are rejected.

```bash
# Saved target from .deploy.json (asked once in a terminal; without one, pass the vault)
bun run deploy

# Name without "/" -> ~/note/<name>
bun run deploy dev

# ~ or absolute path to a vault root
bun run deploy ~/my-notes
bun run deploy /path/to/vault
```

Result in the vault:

```
.obsidian/plugins/minutiae-pack/
.obsidian/plugins/minutiae-explorer/
.obsidian/themes/minutiae/
```

## 2. Post-Deployment (Obsidian)

1. Settings -> Community plugins: reload or toggle **Minutiae Pack** and **Minutiae Explorer** (plugin code changes need Cmd+R or a toggle; theme-only changes apply immediately).
2. Vaults that still have the old single plugin: disable **Minutiae** and delete `.obsidian/plugins/minutiae/`, otherwise every feature registers twice.
