import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const KIT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const STYLES_CSS_PATH = path.join(KIT_DIR, "src", "styles", "styles.css");
const STYLES_CSS_POSIX = STYLES_CSS_PATH.replace(/\\/g, "/");

const UI_ENTRY_ALIASES = [
  { find: /^@fuzen\/ui\/styles\.css$/, replacement: STYLES_CSS_PATH },
  { find: /^@fuzen\/ui\/tauri\/react$/, replacement: path.join(KIT_DIR, "src", "tauri", "react", "index.ts") },
  { find: /^@fuzen\/ui\/tauri\/vanilla$/, replacement: path.join(KIT_DIR, "src", "tauri", "vanilla", "index.ts") },
  { find: /^@fuzen\/ui\/markdown-editor$/, replacement: path.join(KIT_DIR, "src", "markdown-editor", "index.ts") },
  { find: /^@fuzen\/ui\/markdown$/, replacement: path.join(KIT_DIR, "src", "markdown", "index.ts") },
  { find: /^@fuzen\/ui\/react$/, replacement: path.join(KIT_DIR, "src", "react", "index.ts") },
  { find: /^@fuzen\/ui\/vanilla$/, replacement: path.join(KIT_DIR, "src", "vanilla", "index.ts") },
  { find: /^@fuzen\/ui\/core$/, replacement: path.join(KIT_DIR, "src", "core", "index.ts") },
  { find: /^@fuzen\/ui$/, replacement: path.join(KIT_DIR, "src", "index.ts") },
];

const EXCLUDED_OPTIMIZE_DEPS = [
  "@fuzen/ui",
  "@fuzen/ui/core",
  "@fuzen/ui/react",
  "@fuzen/ui/markdown",
  "@fuzen/ui/markdown-editor",
  "@fuzen/ui/vanilla",
  "@fuzen/ui/tauri/react",
  "@fuzen/ui/tauri/vanilla",
];

const CSS_IMPORT_RE = /@import\s+(?:url\(\s*)?["']@fuzen\/ui\/styles\.css["'](?:\s*\))?/g;
const CSS_FILE_RE = /\.css(?:$|\?)/;

function isTruthy(value) {
  if (!value) return false;
  const normalized = String(value).trim().toLowerCase();
  return normalized !== "" && normalized !== "0" && normalized !== "false";
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeAliases(alias) {
  if (!alias) return [];
  if (Array.isArray(alias)) return [...alias];
  return Object.entries(alias).map(([find, replacement]) => ({ find, replacement }));
}

function buildPeerPinning(appRoot) {
  const aliases = [];
  const dedupe = [];
  const nodeModulesDir = path.join(appRoot, "node_modules");

  const reactDir = path.join(nodeModulesDir, "react");
  if (fs.existsSync(reactDir)) {
    dedupe.push("react");
    const jsxDevRuntime = path.join(reactDir, "jsx-dev-runtime.js");
    if (fs.existsSync(jsxDevRuntime)) {
      aliases.push({ find: /^react\/jsx-dev-runtime$/, replacement: jsxDevRuntime });
    }
    const jsxRuntime = path.join(reactDir, "jsx-runtime.js");
    if (fs.existsSync(jsxRuntime)) {
      aliases.push({ find: /^react\/jsx-runtime$/, replacement: jsxRuntime });
    }
    aliases.push({ find: /^react$/, replacement: reactDir });
  }

  const reactDomDir = path.join(nodeModulesDir, "react-dom");
  if (fs.existsSync(reactDomDir)) {
    dedupe.push("react-dom");
    const clientEntry = path.join(reactDomDir, "client.js");
    if (fs.existsSync(clientEntry)) {
      aliases.push({ find: /^react-dom\/client$/, replacement: clientEntry });
    }
    aliases.push({ find: /^react-dom$/, replacement: reactDomDir });
  }

  const tauriApiDir = path.join(nodeModulesDir, "@tauri-apps", "api");
  if (fs.existsSync(tauriApiDir)) {
    dedupe.push("@tauri-apps/api");
    aliases.push({ find: new RegExp(`^${escapeRegExp("@tauri-apps/api")}(?=/|$)`), replacement: tauriApiDir });
  }

  // Only apps with Markdown have these. Deduping makes them resolve from the app, not from this checkout:
  // CodeMirror doesn't work at all with two copies of itself.
  const markdownPackages = [
    "marked",
    "dompurify",
    "@codemirror/commands",
    "@codemirror/lang-markdown",
    "@codemirror/language",
    "@codemirror/state",
    "@codemirror/view",
    "@lezer/common",
    "@lezer/highlight",
  ];
  for (const name of markdownPackages) {
    if (fs.existsSync(path.join(nodeModulesDir, name))) dedupe.push(name);
  }

  return { aliases, dedupe };
}

function readLocalKitVersion() {
  try {
    const raw = fs.readFileSync(path.join(KIT_DIR, "package.json"), "utf8");
    const parsed = JSON.parse(raw);
    return typeof parsed.version === "string" ? parsed.version : "local";
  } catch {
    return "local";
  }
}

/**
 * Vite plugin that aliases `@fuzen/ui/*` directly to the sibling `Fuzen-Kit/src/*`
 * checkout during `vite serve`, giving instant HMR without cutting a release first.
 * Inactive during builds, CI, and vitest (unless `FUZEN_LOCAL_KIT=1` is set).
 */
export function fuzenLocalKit(options = {}) {
  const appRoot = options.appRoot ? path.resolve(options.appRoot) : process.cwd();
  let active = false;

  return {
    name: "fuzen-local-kit",
    enforce: "pre",
    config(userConfig, env) {
      const isServe = env.command === "serve";
      const isCi = isTruthy(process.env.CI);
      const usePinned = isTruthy(process.env.FUZEN_USE_PINNED_KIT);
      const isTest = env.mode === "test";
      const forceLocal = isTruthy(process.env.FUZEN_LOCAL_KIT);

      active = isServe && !isCi && !usePinned && (!isTest || forceLocal);
      if (!active) return undefined;

      const peer = buildPeerPinning(appRoot);
      const existingAliases = normalizeAliases(userConfig.resolve?.alias);
      const existingDedupe = Array.isArray(userConfig.resolve?.dedupe) ? userConfig.resolve.dedupe : [];
      const existingAllow = Array.isArray(userConfig.server?.fs?.allow) ? userConfig.server.fs.allow : [appRoot];
      const existingExclude = Array.isArray(userConfig.optimizeDeps?.exclude) ? userConfig.optimizeDeps.exclude : [];

      const mergedDedupe = [...new Set([...existingDedupe, ...peer.dedupe])];
      const mergedAllow = [...new Set([...existingAllow, KIT_DIR])];
      const mergedExclude = [...new Set([...existingExclude, ...EXCLUDED_OPTIMIZE_DEPS])];

      return {
        resolve: {
          alias: [...UI_ENTRY_ALIASES, ...peer.aliases, ...existingAliases],
          dedupe: mergedDedupe,
        },
        server: {
          fs: {
            allow: mergedAllow,
          },
        },
        optimizeDeps: {
          exclude: mergedExclude,
        },
      };
    },
    transform(code, id) {
      if (!active || !CSS_FILE_RE.test(id)) return null;
      if (!code.includes("@fuzen/ui/styles.css")) return null;
      CSS_IMPORT_RE.lastIndex = 0;
      const rewritten = code.replace(CSS_IMPORT_RE, `@import "${STYLES_CSS_POSIX}"`);
      if (rewritten === code) return null;
      return { code: rewritten, map: null };
    },
    configureServer(server) {
      if (!active) return;
      const version = readLocalKitVersion();
      server.watcher.add(STYLES_CSS_PATH);
      server.config.logger.info(`[fuzen-kit] Dev server using local Fuzen-Kit ${version} (src/ with live HMR)`);
    },
  };
}
