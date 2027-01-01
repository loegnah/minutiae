import { compileCli, installCli } from "./cli";
import { readSavedVaults } from "./vault";

await compileCli();
await installCli(undefined, await readSavedVaults());
