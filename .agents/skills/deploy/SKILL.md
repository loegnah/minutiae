---
name: deploy
description: "Deploy Minutiae plugin artifacts to target Obsidian vaults. Use when deploying, syncing build output, or testing in an Obsidian vault."
---

# Deploy Plugins to Obsidian Vault

The repo builds one plugin per `apps/<name>/` into `dist/<id>/` (`main.js`, `manifest.json`, `styles.css`). The `minutiae` CLI is compiled to `dist/minutiae`. `bun run deploy` builds first, copies every `dist/<id>/` folder plus `theme/` into the chosen vault(s), then installs the CLI to `~/.local/bin/minutiae`, its skill to `~/.agents/skills/minutiae`, and updates the `<!-- MINUTIAE_START -->` block in `~/.agents/AGENTS.md` with the vaults registered in `.deploy.json`. To install only the CLI, skill, and `AGENTS.md` block, run `bun run setup`.

The build empties `dist/` and recreates one folder per app, so renamed or removed apps never get deployed.

## 1. Register Vaults (`.deploy.json`)

```json
{
  "vaults": [
    { "path": "/Users/you/note/brain", "description": "Personal knowledge and tracker" },
    { "path": "/Users/you/note/work", "description": "Work issues, meetings, decisions" }
  ]
}
```

Legacy `{ "targetDir": "..." }` is still accepted.

## 2. Deploy

Always pass the **vault root** (or a saved vault's folder name). Paths containing `.obsidian` are rejected.

```bash
# 1 saved vault -> deploys directly; 2+ saved vaults -> interactive picker
bun run deploy

# Deploy to all saved vaults
bun run deploy --all

# Saved vault name (or ~/note/<name> if not in .deploy.json)
bun run deploy brain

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
