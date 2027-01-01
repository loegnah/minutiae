---
name: minutiae
description: Read and edit the user's Minutiae notes in Obsidian with the `minutiae` CLI - Tracker teams, initiatives, projects and issues, and Atlas decisions, meetings, notes, tools (services, libraries, frameworks), people, sticky memos and the work log. Use when the user mentions the tracker (트래커) or Atlas, a tracked issue (이슈) or project, a recorded decision or meeting (결정, 회의록), asks to leave a work log or a memo (로그 남겨, 메모해 둬), or an id such as ISS-12, PRJ-3, DEC-4 or MTG-2, and no minutiae MCP tools are available. Not for GitHub or Jira issues.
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
minutiae log title="Deploy fixed" body="Cause and fix in Markdown"          # adds one entry, time is set for you
minutiae create memo body="Return the book to [[PER-1 Kim]]"                # no title
minutiae update issue ISS-12 status=done labels:='["ui"]' project:=null
```

- Types:
  - Work (Tracker): `team`, `initiative`, `project`, `issue`.
  - Knowledge (Atlas): `decision` (important judgment and its reason), `meeting`, `note` (guides and content worth keeping), `tool` (a service, library or framework: `description` says what it is, the body says when it was used), `person`.
  - `memo`: short reminder / sticky note (a few lines at most, `color` is optional; use `note` for longer text).
  - `log`: running work log (leave an entry after tasks with work).
- Update an existing `decision` or `note` instead of duplicating it.
- Each `minutiae log` adds one entry with the current date and time: `title` is a short subheading, `body` is Markdown. Do not write the time yourself, and do not run `get` first. The plugin picks the document, and starts a new one 10 days after the last one started.
- To correct a log entry, `get` the document, change only that entry in `body` and `update` it with the `revision` that `get` returned. When the update is refused because the document changed, `get` it again and repeat the edit. Every entry starts with `## YYYY-MM-DD HH:mm subheading`. A log document cannot be deleted.
- Run `minutiae help create` for the fields and allowed values of each type before the first write.
- `body` and list fields replace the whole value. To add to them, run `get` first and send back everything.
- Links take ids, not titles. Find the id with `minutiae list <type>`. A link whose `type` is null has no usable id: send back its `link` text to keep it.
- Run `minutiae delete` only when the user asks to delete that item.
- Change notes with this CLI, not by editing the files: the plugins assign ids and keep links and times correct.
- If no server is running or it cannot be reached, ask the user to open Obsidian. Do not fall back to editing files.
- If several vaults are open, add `--vault <name>`. Ask the user which vault when the request does not make it clear.
