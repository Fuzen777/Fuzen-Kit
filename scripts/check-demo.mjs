// Runs Fuzen-Demo's checks on this checkout before a release. They fail when Fuzen-Demo doesn't show and
// stress test every component. Fuzen-Demo is a private repository beside this one, so other clones skip it.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const TIMEOUT_SECONDS = "1200";
const scriptsDir = path.dirname(fileURLToPath(import.meta.url));
const demoDir = path.resolve(scriptsDir, "../../Fuzen-Demo");
const checkScript = path.join(demoDir, "Scripts", "Check.ps1");

if (process.platform !== "win32" || !existsSync(checkScript)) {
  console.log("Fuzen-Demo check skipped: it needs Windows, and Fuzen-Demo beside this repository.");
  process.exit(0);
}

const { CI: _ci, ...env } = process.env; // CI would make Fuzen-Demo test its pinned Fuzen-Kit instead of this one.
const { status } = spawnSync(
  process.execPath,
  [path.join(scriptsDir, "run-with-timeout.mjs"), TIMEOUT_SECONDS, "pwsh", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", checkScript],
  { cwd: demoDir, stdio: "inherit", env },
);
if (status !== 0) {
  console.error("\nFuzen-Demo's checks failed. A component it doesn't cover yet goes in fuzen-demo/src/coverage.ts there, with a stress case.");
}
process.exit(status ?? 1);
