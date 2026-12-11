---
name: deploy
description: "Deploy Minutiae plugin artifacts to target Obsidian vaults. Use when deploying, syncing build output, or testing in an Obsidian vault."
---

# Deploy Plugins to Obsidian Vault

The repo builds one plugin per `apps/<name>/` into `dist/<id>/` (`main.js`, `manifest.json`, `styles.css`). Deploy copies every `dist/<id>/` folder plus `theme/` into a vault.

## 1. Build

`bun run deploy` does not build. Rebuild first after any code change:

```bash
bun run build
```

The build empties `dist/` and recreates one folder per app, so renamed or removed apps never get deployed.

## 2. Deploy

Always pass the **vault root**. Paths containing `.obsidian` are rejected.

```bash
# Saved target from .deploy.json (set with `bun run setup [vault]`)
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

## 3. Post-Deployment (Obsidian)

1. Settings -> Community plugins: reload or toggle **Minutiae Pack** and **Minutiae Explorer** (plugin code changes need Cmd+R or a toggle; theme-only changes apply immediately).
2. Vaults that still have the old single plugin: disable **Minutiae** and delete `.obsidian/plugins/minutiae/`, otherwise every feature registers twice.
