---
name: minutiae
description: Read and edit the user's Minutiae notes in Obsidian with the `minutiae` CLI - Tracker teams, initiatives, projects and issues, and Atlas decisions, meetings, notes, tools (services, libraries, frameworks) and people. Use when the user mentions the tracker (트래커) or Atlas, a tracked issue (이슈) or project, a recorded decision or meeting (결정, 회의록), or an id such as ISS-12, PRJ-3, DEC-4 or MTG-2, and no minutiae MCP tools are available. Not for GitHub or Jira issues.
---

# Minutiae

```bash
minutiae list issue                  # progressing issues only
minutiae list issue --status all
minutiae list decision               # every status
minutiae get decision DEC-4          # body, plus linkedFrom: notes that link to it
minutiae create issue title="Fix login" project=PRJ-3 body=@- <<'EOF'
Markdown body
EOF
minutiae create meeting title="Weekly" date=2026-12-22T10:30 attendees:='["PER-1"]'
minutiae update issue ISS-12 status=done labels:='["ui"]' project:=null
```

- Types: team, initiative, project, issue (work) and decision, meeting, note, tool, person (knowledge). A tool is a service, library or framework: `description` says what it is, the body says when it was used.
- Run `minutiae help create` for the fields and allowed values of each type before the first write.
- `body` and list fields replace the whole value. To add to them, run `get` first and send back everything.
- Links take ids, not titles. Find the id with `minutiae list <type>`. A link whose `type` is null has no usable id: send back its `link` text to keep it.
- Change a note only when the user asks for it. Run `minutiae delete` only when they ask to delete that item.
- Change notes with this CLI, not by editing the files: the plugins assign ids and keep links and times correct.
- If no server is running or it cannot be reached, ask the user to open Obsidian. Do not fall back to editing files.
- If several vaults are open, add `--vault <name>`. Ask the user which vault when the request does not make it clear.
