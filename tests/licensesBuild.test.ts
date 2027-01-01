// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { build } from "vite";
import { afterEach, describe, expect, it } from "vitest";
import type { LicenseData } from "../src/core/index.js";
import { fuzenLicenses } from "../src/vite/licenses.js";

const folders: string[] = [];
function makeFolder(files: Record<string, string>): string {
  const folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "fuzen-ui-licenses-")));
  folders.push(folder);
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
    fs.writeFileSync(path.join(folder, name), text);
  }
  return folder;
}
afterEach(() => {
  for (const folder of folders.splice(0)) fs.rmSync(folder, { recursive: true, force: true });
});

describe("fuzenLicenses in a build", () => {
  const project = (extra: Record<string, string> = {}) =>
    makeFolder({
      "package.json": "{}",
      "index.html": '<script type="module" src="/main.js"></script>',
      "main.js": 'import licenses from "virtual:fuzen-licenses"; import { used } from "used"; import "unused"; window.show = [used, licenses.count, licenses.load];',
      "node_modules/used/package.json": '{"name":"used","version":"2.0.0","license":"MIT","main":"i.js","repository":"git+https://github.com/a/used.git"}',
      "node_modules/used/i.js": "export const used = Math.random();",
      "node_modules/used/LICENSE": "Used's `text` with \"quotes\" and $& signs",
      "node_modules/unused/package.json": '{"name":"unused","version":"1.0.0","license":"MIT","main":"i.js","sideEffects":false}',
      "node_modules/unused/i.js": "export const unused = 1;",
      ...extra,
    });
  const run = (root: string) => build({ root, logLevel: "silent", configFile: false, plugins: [fuzenLicenses({ appName: "Demo" })], build: { write: false } }) as Promise<{ output: { code?: string }[] }>;

  it("writes only what the bundle holds, apart from the rest of the app", async () => {
    const { output } = await run(project());
    const codes = output.map(({ code }) => code ?? "");
    const texts = codes.filter((code) => code.includes("quotes"));
    expect(texts).toHaveLength(1);
    expect(texts[0]).not.toContain("window.show");
    const written = JSON.parse(/\{"parts".*\]\}/.exec(texts[0])![0]) as LicenseData;
    expect(written.parts.map(({ name, source }) => [name, source])).toEqual([["used", "https://github.com/a/used"]]);
    expect(written.texts).toEqual(["Used's `text` with \"quotes\" and $& signs"]);
    expect(codes.join("")).not.toContain("__FUZEN_LICENSES");
    expect(codes.find((code) => code.includes(".show"))).toMatch(/count:1\b/);
  }, 30_000);

  it("stops when a part has no license text", async () => {
    const root = project();
    fs.rmSync(path.join(root, "node_modules/used/LICENSE"));
    await expect(run(root)).rejects.toThrow(/used: it ships without its license text/);
  }, 30_000);

  it("reads crates with an outdated Cargo.lock, and leaves it as it was", async () => {
    const root = project({
      "Cargo.toml": '[package]\nname = "demo"\nversion = "0.2.0"\nedition = "2021"\n[dependencies]\nhelper = { path = "helper" }\n',
      "src/lib.rs": "",
      "helper/Cargo.toml": '[package]\nname = "helper"\nversion = "0.1.0"\nedition = "2021"\n',
      "helper/src/lib.rs": "",
      "Cargo.lock": 'version = 4\n\n[[package]]\nname = "demo"\nversion = "0.1.0"\n',
    });
    const before = fs.readFileSync(path.join(root, "Cargo.lock"), "utf8");
    const { output } = await build({ root, logLevel: "silent", configFile: false, plugins: [fuzenLicenses({ appName: "Demo", cargoManifest: "Cargo.toml" })], build: { write: false } }) as { output: { code?: string }[] };
    expect(output.some(({ code }) => code?.includes('"used"'))).toBe(true);
    expect(fs.readFileSync(path.join(root, "Cargo.lock"), "utf8")).toBe(before);
  }, 30_000);
});
