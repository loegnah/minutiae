---
name: minutiae
description: Read and edit the user's Minutiae Tracker areas, initiatives, projects and issues in Obsidian with the `minutiae` CLI. Use when the user mentions the tracker (트래커), a tracked issue (이슈) or project, or an id such as ISS-12, PRJ-3, INI-6 or AREA-2, and no minutiae MCP tools are available. Not for GitHub or Jira issues.
---

# Minutiae

```bash
minutiae list issue                  # progressing issues only
minutiae list issue --status all
minutiae get issue ISS-12            # includes the note body
minutiae create issue title="Fix login" project=PRJ-3 body=@- <<'EOF'
Markdown body
EOF
minutiae update issue ISS-12 status=done labels:='["ui"]' project:=null
```

- Run `minutiae help create` for the fields and allowed values of each type before the first write.
- `body` replaces the whole note body. To add to it, run `get` first and send back the full text.
- Change a note only when the user asks for it. Run `minutiae delete` only when they ask to delete that item.
- Change notes with this CLI, not by editing the files: the tracker assigns ids and keeps start and completion times.
- If the server cannot be reached, ask the user to open Obsidian. Do not fall back to editing files.
