#!/usr/bin/env bun
import { type Command, USAGE, UsageError, parseCommand } from "./command";
import { callTool, describeTool, findServer } from "./server";

async function readText(source: string): Promise<string> {
  if (source === "-") return Bun.stdin.text();
  const file = Bun.file(source);
  if (!(await file.exists())) throw new UsageError(`File not found: ${source}`);
  return file.text();
}

async function run(command: Command): Promise<string> {
  switch (command.kind) {
    case "usage":
      return USAGE;
    case "describe":
      return describeTool(await findServer(), command.tool);
    case "call":
      return callTool(await findServer(), command.tool, command.args);
  }
}

try {
  console.log(await run(await parseCommand(process.argv.slice(2), readText)));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  if (error instanceof UsageError) console.error('Run "minutiae help" for usage.');
  process.exitCode = 1;
}
