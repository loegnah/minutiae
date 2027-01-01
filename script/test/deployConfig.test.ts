import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  installAgentsInstructions,
  installSkill,
  mergeAgentsBlock,
  renderAgentsBlock,
  renderSkillContent,
} from "../cli";
import {
  type VaultEntry,
  findVaultIndex,
  parseDeployConfig,
  parseSelectionInput,
  removeVaultAt,
  resolveDeployTargets,
  updateVaultDescription,
  upsertVault,
} from "../vault";

const HOME = "/Users/tester";

describe("parseDeployConfig", () => {
  it("parses vaults with resolved paths, optional descriptions, and deduplication", () => {
    const vaults = parseDeployConfig(
      {
        vaults: [
          { path: "~/note/brain", description: "  Personal knowledge  " },
          { path: "/custom/work" },
          { path: "/Users/tester/note/brain", description: "duplicate" },
          { path: " ", description: "ignored" },
        ],
      },
      HOME,
    );

    expect(vaults).toEqual([
      { path: "/Users/tester/note/brain", description: "Personal knowledge" },
      { path: "/custom/work" },
    ]);
  });

  it("keeps backward compatibility with legacy targetDir and optional description", () => {
    expect(parseDeployConfig({ targetDir: "~/note/brain" }, HOME)).toEqual([
      { path: "/Users/tester/note/brain" },
    ]);
    expect(
      parseDeployConfig({ targetDir: "~/note/brain", description: "Personal vault" }, HOME),
    ).toEqual([{ path: "/Users/tester/note/brain", description: "Personal vault" }]);
  });
});

describe("resolveDeployTargets", () => {
  const twoVaults: VaultEntry[] = [
    { path: "/Users/tester/note/brain", description: "Personal" },
    { path: "/custom/dir/work", description: "Company" },
  ];

  it("uses the single saved vault without prompting", async () => {
    let prompted = false;
    const result = await resolveDeployTargets({
      vaults: [twoVaults[0]],
      home: HOME,
      isTTY: true,
      askChoose: async () => {
        prompted = true;
        return [];
      },
    });

    expect(prompted).toBe(false);
    expect(result.targets).toEqual(["/Users/tester/note/brain"]);
  });

  it("prompts to choose when multiple vaults are saved in a TTY", async () => {
    const result = await resolveDeployTargets({
      vaults: twoVaults,
      home: HOME,
      isTTY: true,
      askChoose: async () => [twoVaults[1].path],
    });

    expect(result.targets).toEqual(["/custom/dir/work"]);
  });

  it("lists saved vaults when multiple vaults exist in a non-TTY", async () => {
    await expect(
      resolveDeployTargets({ vaults: twoVaults, home: HOME, isTTY: false }),
    ).rejects.toThrow("Several vaults are saved");
  });

  it("matches a saved vault by folder name even outside ~/note", async () => {
    const result = await resolveDeployTargets({
      arg: "work",
      vaults: twoVaults,
      home: HOME,
      isTTY: false,
    });

    expect(result.targets).toEqual(["/custom/dir/work"]);
  });

  it("deploys to all saved vaults with --all", async () => {
    const result = await resolveDeployTargets({
      arg: "--all",
      vaults: twoVaults,
      home: HOME,
      isTTY: false,
    });

    expect(result.targets).toEqual(["/Users/tester/note/brain", "/custom/dir/work"]);
  });

  it("rejects ambiguous saved vault folder names", async () => {
    const dupes: VaultEntry[] = [{ path: "/a/notes" }, { path: "/b/notes" }];

    await expect(
      resolveDeployTargets({ arg: "notes", vaults: dupes, home: HOME, isTTY: false }),
    ).rejects.toThrow('Several saved vaults are named "notes"');
  });

  it("resolves an ad-hoc vault path without mutating savedVaults", async () => {
    const result = await resolveDeployTargets({
      arg: "~/sandbox",
      vaults: twoVaults,
      home: HOME,
      isTTY: false,
    });

    expect(result.targets).toEqual(["/Users/tester/sandbox"]);
    expect(result.savedVaults).toEqual(twoVaults);
  });
});

describe("parseSelectionInput", () => {
  const vaults: VaultEntry[] = [
    { path: "/Users/tester/note/brain" },
    { path: "/Users/tester/note/work" },
  ];

  it("accepts 1-based index, vault name, and all", () => {
    expect(parseSelectionInput("1", vaults)).toEqual(["/Users/tester/note/brain"]);
    expect(parseSelectionInput("work", vaults)).toEqual(["/Users/tester/note/work"]);
    expect(parseSelectionInput("a", vaults)).toEqual([
      "/Users/tester/note/brain",
      "/Users/tester/note/work",
    ]);
    expect(parseSelectionInput("all", vaults)).toEqual([
      "/Users/tester/note/brain",
      "/Users/tester/note/work",
    ]);
    expect(parseSelectionInput("3", vaults)).toBeNull();
    expect(parseSelectionInput("unknown", vaults)).toBeNull();
  });
});

describe("vault registry helpers", () => {
  const initial: VaultEntry[] = [
    { path: "/Users/tester/note/brain", description: "Personal" },
    { path: "/Users/tester/note/work" },
  ];

  it("finds vaults by 1-based index, name, or path", () => {
    expect(findVaultIndex(initial, "1")).toBe(0);
    expect(findVaultIndex(initial, "work")).toBe(1);
    expect(findVaultIndex(initial, "/Users/tester/note/brain")).toBe(0);
    expect(findVaultIndex(initial, "99")).toBe(-1);
  });

  it("upserts, updates description, and removes vaults", () => {
    const added = upsertVault(initial, { path: "/Users/tester/note/lab", description: "  Lab  " });
    expect(added).toHaveLength(3);
    expect(added[2]).toEqual({ path: "/Users/tester/note/lab", description: "Lab" });

    const replaced = upsertVault(added, {
      path: "/Users/tester/note/brain",
      description: "Updated",
    });
    expect(replaced).toHaveLength(3);
    expect(replaced[0]).toEqual({ path: "/Users/tester/note/brain", description: "Updated" });

    const cleared = updateVaultDescription(replaced, 0, "  ");
    expect(cleared[0]).toEqual({ path: "/Users/tester/note/brain" });

    const removed = removeVaultAt(cleared, 1);
    expect(removed.map((v) => v.path)).toEqual([
      "/Users/tester/note/brain",
      "/Users/tester/note/lab",
    ]);
  });
});

describe("skill and AGENTS.md rendering", () => {
  const vaults: VaultEntry[] = [
    { path: "/Users/tester/note/brain", description: "Personal $& notes" },
    { path: "/Users/tester/note/work" },
  ];

  it("appends a Vaults section to skill only when vaults are configured", () => {
    expect(renderSkillContent("# Minutiae\n", [])).toBe("# Minutiae\n");
    expect(renderSkillContent("# Minutiae\n", vaults)).toBe(
      "# Minutiae\n\n## Vaults\n\n- `brain`: Personal $& notes\n- `work`\n",
    );
  });

  it("disambiguates vaults sharing the same folder name", () => {
    const dupes: VaultEntry[] = [
      { path: "/a/notes", description: "First" },
      { path: "/b/notes", description: "Second" },
    ];
    expect(renderAgentsBlock("## Minutiae", dupes)).toContain(
      "- `notes` (`/a/notes`): First\n- `notes` (`/b/notes`): Second",
    );
  });

  it("replaces a legacy ## Minutiae section without touching surrounding blocks", () => {
    const existing = [
      "## Code",
      "",
      "- Keep it simple.",
      "",
      "## Minutiae",
      "",
      "Old manual rules.",
      "",
      "<!-- CODEGRAPH_START -->",
      "### CodeGraph",
      "<!-- CODEGRAPH_END -->",
      "",
    ].join("\n");

    const block = renderAgentsBlock("## Minutiae\n\nNew rules.", vaults);
    const merged = mergeAgentsBlock(existing, block);

    expect(merged).toBe(
      [
        "## Code",
        "",
        "- Keep it simple.",
        "",
        block,
        "",
        "<!-- CODEGRAPH_START -->",
        "### CodeGraph",
        "<!-- CODEGRAPH_END -->",
        "",
      ].join("\n"),
    );

    const updatedBlock = renderAgentsBlock("## Minutiae\n\nUpdated rules.", [vaults[0]]);
    expect(mergeAgentsBlock(merged, updatedBlock)).toBe(
      [
        "## Code",
        "",
        "- Keep it simple.",
        "",
        updatedBlock,
        "",
        "<!-- CODEGRAPH_START -->",
        "### CodeGraph",
        "<!-- CODEGRAPH_END -->",
        "",
      ].join("\n"),
    );
  });

  it("creates or appends cleanly when no Minutiae section exists", () => {
    const block = renderAgentsBlock("## Minutiae\n\nRules.", []);

    expect(mergeAgentsBlock("", block)).toBe(`${block}\n`);
    expect(mergeAgentsBlock("## Language\n\n- Korean\n", block)).toBe(
      `## Language\n\n- Korean\n\n${block}\n`,
    );
  });
});

describe("installSkill and installAgentsInstructions", () => {
  let home: string;

  beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), "minutiae-install-"));
  });

  afterEach(() => rm(home, { recursive: true, force: true }));

  it("installs skill and AGENTS.md with configured vaults", async () => {
    const vaults: VaultEntry[] = [
      { path: "/Users/tester/note/brain", description: "Personal vault" },
    ];

    const skillDir = await installSkill(home, vaults);
    const agentsPath = await installAgentsInstructions(home, vaults);

    const skillText = await Bun.file(join(skillDir, "SKILL.md")).text();
    const agentsText = await Bun.file(agentsPath).text();

    expect(skillText).toContain("## Vaults\n\n- `brain`: Personal vault");
    expect(agentsText).toContain("<!-- MINUTIAE_START -->");
    expect(agentsText).toContain("### Vaults\n\n- `brain`: Personal vault");
    expect(agentsText).toContain("<!-- MINUTIAE_END -->");
  });
});
