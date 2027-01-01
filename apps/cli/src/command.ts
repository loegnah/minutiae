export const USAGE = `Read and edit Minutiae notes through the Minutiae Server plugin (Obsidian must be running).

Usage:
  minutiae list <type> [--status <status>|all]
  minutiae get <type> <id>
  minutiae create <type> title=<text> [field...]   (memo: body=<text>)
  minutiae update <type> <id> <field...>
  minutiae delete <type> <id>
  minutiae log title=<text> [body=<text>]          adds one dated entry to the work log
  minutiae help [command]

Options:
  --vault <name or path>   needed only when several vaults are open

Types:
  team, initiative, project, issue   work, kept by Minutiae Tracker
  decision                           important judgment and its reason (update existing instead of duplicating)
  meeting, person                    meetings and people, kept by Minutiae Atlas
  note                               guides and content worth keeping (update existing instead of duplicating)
  tool                               service, library or framework
  memo                               short reminder / sticky note: body=<text>, no title
  log                                running work log; add entries with "minutiae log"

Fields:
  name=text       text value
  name=@file      text read from a file; name=@- reads stdin
  name:=json      JSON value, for lists and null: labels:='["ui"]' project:=null

"minutiae help create" shows the fields and allowed values of every type.
"list issue" shows progressing issues only, unless --status is given.
Results are JSON on stdout. Errors go to stderr with exit code 1.`;

export const TOOL_NAMES = ["list", "get", "create", "update", "delete", "log"] as const;
export type ToolName = (typeof TOOL_NAMES)[number];

export type Command =
  | { kind: "usage" }
  | { kind: "describe"; tool: ToolName }
  | { kind: "call"; tool: ToolName; args: Record<string, unknown> };

/** Reads a file, or stdin for "-". */
export type TextReader = (source: string) => Promise<string>;

export class UsageError extends Error {}

const FIELD_PATTERN = /^([A-Za-z]\w*)(:?=)([\s\S]*)$/;

function isToolName(value: string): value is ToolName {
  return TOOL_NAMES.some((name) => name === value);
}

function parseJson(name: string, text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new UsageError(`"${name}:=" needs valid JSON (got ${text}). Use "${name}=" for text.`);
  }
}

async function parseFields(
  args: readonly string[],
  readText: TextReader,
): Promise<Record<string, unknown>> {
  const fields: Record<string, unknown> = {};
  for (const arg of args) {
    const [, name, operator, text] = FIELD_PATTERN.exec(arg) ?? [];
    if (name === undefined) {
      throw new UsageError(`"${arg}" is not a field. Write name=text or name:=json.`);
    }
    if (name in fields) throw new UsageError(`"${name}" is given more than once.`);
    if (operator === ":=") fields[name] = parseJson(name, text);
    else fields[name] = text.startsWith("@") ? await readText(text.slice(1)) : text;
  }
  return fields;
}

function requirePositionals(
  tool: ToolName,
  args: readonly string[],
  names: readonly string[],
): Record<string, string> {
  const entries = names.map((name, index) => {
    const value = args[index];
    if (!value || FIELD_PATTERN.test(value)) throw new UsageError(`"${tool}" needs <${name}>.`);
    return [name, value];
  });
  return Object.fromEntries(entries) as Record<string, string>;
}

function rejectExtra(extra: readonly string[]): void {
  if (extra.length > 0) throw new UsageError(`Unexpected argument "${extra[0]}".`);
}

/** `--vault` works with every command and in any place. */
export function takeVaultOption(argv: readonly string[]): { vault?: string; rest: string[] } {
  const index = argv.findIndex((arg) => arg === "--vault" || arg.startsWith("--vault="));
  if (index === -1) return { rest: [...argv] };
  const isJoined = argv[index] !== "--vault";
  const vault = isJoined ? argv[index].slice("--vault=".length) : argv[index + 1];
  if (!vault) throw new UsageError('"--vault" needs a value.');
  const next = index + (isJoined ? 1 : 2);
  return { vault, rest: [...argv.slice(0, index), ...argv.slice(next)] };
}

function parseListOptions(options: readonly string[]): { status?: string } {
  if (options.length === 0) return {};
  const [first, ...rest] = options;
  if (first.startsWith("--status=")) {
    rejectExtra(rest);
    return { status: first.slice("--status=".length) };
  }
  if (first !== "--status") throw new UsageError(`Unexpected argument "${first}".`);
  if (rest.length === 0) throw new UsageError('"--status" needs a value.');
  rejectExtra(rest.slice(1));
  return { status: rest[0] };
}

export async function parseCommand(
  argv: readonly string[],
  readText: TextReader,
): Promise<Command> {
  const [name, ...args] = argv;
  if (name === undefined || name === "--help" || name === "-h") return { kind: "usage" };
  if (name === "help") {
    if (args.length === 0) return { kind: "usage" };
    if (!isToolName(args[0])) throw new UsageError(`Unknown command "${args[0]}".`);
    return { kind: "describe", tool: args[0] };
  }
  if (!isToolName(name)) throw new UsageError(`Unknown command "${name}".`);
  if (args.includes("--help") || args.includes("-h")) return { kind: "describe", tool: name };

  switch (name) {
    case "log":
      return { kind: "call", tool: name, args: await parseFields(args, readText) };
    case "list": {
      const positionals = requirePositionals(name, args, ["type"]);
      return {
        kind: "call",
        tool: name,
        args: { ...positionals, ...parseListOptions(args.slice(1)) },
      };
    }
    case "get":
    case "delete": {
      const positionals = requirePositionals(name, args, ["type", "id"]);
      rejectExtra(args.slice(2));
      return { kind: "call", tool: name, args: positionals };
    }
    case "create": {
      const positionals = requirePositionals(name, args, ["type"]);
      const fields = await parseFields(args.slice(1), readText);
      return { kind: "call", tool: name, args: { ...positionals, fields } };
    }
    case "update": {
      const positionals = requirePositionals(name, args, ["type", "id"]);
      const fields = await parseFields(args.slice(2), readText);
      return { kind: "call", tool: name, args: { ...positionals, fields } };
    }
  }
}
