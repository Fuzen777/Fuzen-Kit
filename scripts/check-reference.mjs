// Checks that the Design Reference in Fuzen-Lab lists every component this package offers.
// Fuzen-Lab is a private repository beside this one, so CI and other clones skip the check.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const TIMEOUT_SECONDS = "90";
const scriptsDir = path.dirname(fileURLToPath(import.meta.url));
const labDir = path.resolve(scriptsDir, "../../Fuzen-Lab");

if (!existsSync(path.join(labDir, "package.json"))) {
  console.log("Reference check skipped: Fuzen-Lab isn't beside this repository.");
  process.exit(0);
}

const vitest = path.join(labDir, "node_modules/vitest/vitest.mjs");
if (!existsSync(vitest)) {
  console.error("Reference check can't run: run `npm install` in Fuzen-Lab first.");
  process.exit(1);
}

// CI=1 keeps Vitest from writing snapshots, so a stale REFERENCE.md fails instead of being rewritten.
const { status } = spawnSync(
  process.execPath,
  [path.join(scriptsDir, "run-with-timeout.mjs"), TIMEOUT_SECONDS, "node", vitest, "run", "src/reference"],
  { cwd: labDir, stdio: "inherit", env: { ...process.env, CI: "1" } },
);
if (status !== 0) {
  console.error(
    "\nFuzen-Lab's Reference is out of step. Update src/reference/catalog.ts there, run `npm run reference:index`, then commit it with this change.",
  );
}
process.exit(status ?? 1);
