import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { fuzenLocalKit } from "../scripts/vite-local-kit.mjs";

const ENV_KEYS = ["CI", "FUZEN_USE_PINNED_KIT", "FUZEN_LOCAL_KIT"] as const;
const ORIGINAL_ENV: Record<string, string | undefined> = {};
for (const key of ENV_KEYS) ORIGINAL_ENV[key] = process.env[key];

const tempDirs: string[] = [];

function makeTempApp(packages: string[]): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fuzen-local-kit-test-"));
  tempDirs.push(dir);
  for (const pkg of packages) {
    const pkgDir = path.join(dir, "node_modules", pkg);
    fs.mkdirSync(pkgDir, { recursive: true });
    if (pkg === "react") {
      fs.writeFileSync(path.join(pkgDir, "jsx-runtime.js"), "export {};\n");
      fs.writeFileSync(path.join(pkgDir, "jsx-dev-runtime.js"), "export {};\n");
    }
    if (pkg === "react-dom") {
      fs.writeFileSync(path.join(pkgDir, "client.js"), "export {};\n");
    }
  }
  return dir;
}

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (ORIGINAL_ENV[key] === undefined) delete process.env[key];
    else process.env[key] = ORIGINAL_ENV[key];
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("fuzenLocalKit", () => {
  it("activates only on serve outside CI/test unless overridden", () => {
    delete process.env.CI;
    delete process.env.FUZEN_USE_PINNED_KIT;
    delete process.env.FUZEN_LOCAL_KIT;

    const appRoot = makeTempApp([]);
    const plugin = fuzenLocalKit({ appRoot });

    expect(plugin.config({}, { command: "serve", mode: "development" })).toBeDefined();
    expect(plugin.config({}, { command: "build", mode: "production" })).toBeUndefined();
    expect(plugin.config({}, { command: "serve", mode: "test" })).toBeUndefined();

    process.env.FUZEN_LOCAL_KIT = "1";
    expect(plugin.config({}, { command: "serve", mode: "test" })).toBeDefined();
    delete process.env.FUZEN_LOCAL_KIT;

    process.env.FUZEN_USE_PINNED_KIT = "1";
    expect(plugin.config({}, { command: "serve", mode: "development" })).toBeUndefined();
    delete process.env.FUZEN_USE_PINNED_KIT;

    process.env.CI = "true";
    expect(plugin.config({}, { command: "serve", mode: "development" })).toBeUndefined();
  });

  it("aliases all @fuzen/ui entries, pins present peers, and preserves user config", () => {
    delete process.env.CI;
    delete process.env.FUZEN_USE_PINNED_KIT;
    delete process.env.FUZEN_LOCAL_KIT;

    const appRoot = makeTempApp(["react", "react-dom", "@tauri-apps/api"]);
    const plugin = fuzenLocalKit({ appRoot });
    const result = plugin.config(
      {
        resolve: {
          alias: { custom: "/custom/path" },
          dedupe: ["custom-pkg"],
        },
        server: {
          fs: { allow: [".."] },
        },
        optimizeDeps: {
          exclude: ["other-pkg"],
        },
      },
      { command: "serve", mode: "development" },
    );

    expect(result).toBeDefined();
    const aliases = result!.resolve.alias as Array<{ find: string | RegExp; replacement: string }>;
    const matchFind = (target: string) =>
      aliases.find((entry) =>
        entry.find instanceof RegExp ? entry.find.test(target) : entry.find === target,
      );

    expect(matchFind("@fuzen/ui")?.replacement).toMatch(/src[\\/]index\.ts$/);
    expect(matchFind("@fuzen/ui/core")?.replacement).toMatch(/src[\\/]core[\\/]index\.ts$/);
    expect(matchFind("@fuzen/ui/react")?.replacement).toMatch(/src[\\/]react[\\/]index\.ts$/);
    expect(matchFind("@fuzen/ui/vanilla")?.replacement).toMatch(/src[\\/]vanilla[\\/]index\.ts$/);
    expect(matchFind("@fuzen/ui/tauri/react")?.replacement).toMatch(/src[\\/]tauri[\\/]react[\\/]index\.ts$/);
    expect(matchFind("@fuzen/ui/tauri/vanilla")?.replacement).toMatch(/src[\\/]tauri[\\/]vanilla[\\/]index\.ts$/);
    expect(matchFind("@fuzen/ui/styles.css")?.replacement).toMatch(/src[\\/]styles[\\/]styles\.css$/);
    expect(matchFind("custom")?.replacement).toBe("/custom/path");

    expect(matchFind("react")?.replacement).toBe(path.join(appRoot, "node_modules", "react"));
    expect(matchFind("react/jsx-runtime")?.replacement).toBe(path.join(appRoot, "node_modules", "react", "jsx-runtime.js"));
    expect(matchFind("react-dom/client")?.replacement).toBe(path.join(appRoot, "node_modules", "react-dom", "client.js"));
    expect(matchFind("@tauri-apps/api/core")?.replacement).toBe(path.join(appRoot, "node_modules", "@tauri-apps", "api"));

    expect(result!.resolve.dedupe).toEqual(
      expect.arrayContaining(["custom-pkg", "react", "react-dom", "@tauri-apps/api"]),
    );
    expect(result!.server.fs.allow).toEqual(
      expect.arrayContaining(["..", path.resolve(import.meta.dirname, "..")]),
    );
    expect(result!.optimizeDeps.exclude).toEqual(
      expect.arrayContaining(["other-pkg", "@fuzen/ui", "@fuzen/ui/styles.css".replace("/styles.css", "/core")]),
    );
  });

  it("skips missing peers for vanilla apps", () => {
    delete process.env.CI;
    delete process.env.FUZEN_USE_PINNED_KIT;

    const appRoot = makeTempApp(["@tauri-apps/api"]);
    const plugin = fuzenLocalKit({ appRoot });
    const result = plugin.config({}, { command: "serve", mode: "development" });

    expect(result!.resolve.dedupe).toEqual(["@tauri-apps/api"]);
  });

  it("rewrites @import @fuzen/ui/styles.css inside CSS files when active", () => {
    delete process.env.CI;
    delete process.env.FUZEN_USE_PINNED_KIT;

    const appRoot = makeTempApp([]);
    const plugin = fuzenLocalKit({ appRoot });

    expect(plugin.transform?.('@import "@fuzen/ui/styles.css";', "/app/src/index.css")).toBeNull();

    plugin.config({}, { command: "serve", mode: "development" });
    const transformed = plugin.transform?.(
      '@import "tailwindcss";\n@import "@fuzen/ui/styles.css";\n',
      "/app/src/index.css",
    );
    expect(transformed?.code).toMatch(/@import "[^"]*src\/styles\/styles\.css";/);
    expect(plugin.transform?.('@import "@fuzen/ui/styles.css";', "/app/src/file.ts")).toBeNull();
  });
});
