import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { getLicenseName, type LicenseData, type LicensePart, type LicensePartKind } from "../core/licenses.js";

/** Virtual module ID provided by `fuzenLicenses()`. */
export const VIRTUAL_LICENSES_ID = "virtual:fuzen-licenses";
const RESOLVED_ID = `\0${VIRTUAL_LICENSES_ID}`;
const DATA_ID = `${VIRTUAL_LICENSES_ID}/data`;
const RESOLVED_DATA_ID = `\0${DATA_ID}`;
/** Filled in once the bundle is known. A minifier may change the quotes around them. */
const COUNT_MARK = "__FUZEN_LICENSES_COUNT__";
const DATA_MARK = "__FUZEN_LICENSES_DATA__";
const markPattern = (mark: string) => new RegExp(`["'\`]${mark}["'\`]`, "g");

/** What the app writes by hand about a part. */
export interface LicenseEntry {
  /** Replaces what the package says, when it is missing or wrong. */
  license?: string;
  /** License files of a part that ships without any, relative to the list. */
  files?: string[];
  /** Copyright line of an MIT part that ships without its license, such as `Copyright (c) 2021 Jane Doe`. */
  copyright?: string;
  /** What its license asks for besides its text. Needed for GPL, LGPL and AGPL, and written by itself for MPL and EPL. */
  note?: string;
  source?: string;
}

export interface LicenseProgram extends LicenseEntry {
  name: string;
  version?: string;
  license: string;
  files: string[];
  source: string;
}

/** The app's hand-written list. */
export interface LicenseList {
  /** Bundled programs, and libraries built in from their own source, which no package names. */
  programs?: LicenseProgram[];
  /** Corrections by package name. */
  parts?: Record<string, LicenseEntry>;
  /** npm packages the bundle can't show, such as one only used by a worker. */
  include?: string[];
  /** Packages to leave out, such as the crate around a program listed above. */
  exclude?: string[];
}

export interface FuzenLicensesOptions {
  appName: string;
  /** The app's hand-written list, relative to Vite's `root`. Defaults to `licenses.json`, which may be missing. */
  list?: string;
  /** `Cargo.toml` of the app's workspace, relative to Vite's `root`. Leave out for an app without Rust. */
  cargoManifest?: string;
}

interface FoundPackage {
  name: string;
  version: string;
  license: string;
  folder: string;
  source: string;
  kind: LicensePartKind;
}

const PREFERRED = ["MIT", "Apache-2.0", "BSD-3-Clause", "BSD-2-Clause", "ISC", "Zlib", "0BSD", "MIT-0", "CC0-1.0", "Unlicense", "BSL-1.0", "MPL-2.0", "EPL-2.0"];

/** Picks one license where the authors offer a choice, and keeps all of those that apply together. */
export function chooseLicenses(expression: string): string[] {
  const tokens = expression.replace(/\s*\/\s*/g, " OR ").match(/\(|\)|[^\s()]+/g) ?? [];
  let index = 0;
  const rank = (ids: string[]) => Math.max(...ids.map((id) => (PREFERRED.includes(id) ? PREFERRED.indexOf(id) : PREFERRED.length)));
  const readOne = (): string[] => {
    if (tokens[index] === "(") {
      index++;
      const inner = readAny();
      index++;
      return inner;
    }
    const id = tokens[index++] ?? "";
    if (tokens[index]?.toUpperCase() !== "WITH") return [id];
    index += 2;
    return [`${id} WITH ${tokens[index - 1]}`];
  };
  const readAll = (): string[] => {
    const ids = readOne();
    while (tokens[index]?.toUpperCase() === "AND") {
      index++;
      ids.push(...readOne());
    }
    return [...new Set(ids)];
  };
  const readAny = (): string[] => {
    let best = readAll();
    while (tokens[index]?.toUpperCase() === "OR") {
      index++;
      const next = readAll();
      if (rank(next) < rank(best)) best = next;
    }
    return best;
  };
  return readAny().filter(Boolean);
}

const LICENSE_FILE = /^(licen[cs]e|copying|copyright|notice|unlicense|ofl)/i;
const NOT_TEXT = /\.(spdx|rs|py|js|ts|json|html)$/i;
type LicenseFile = readonly [name: string, text: string];

const cleanText = (text: string): string => text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").replace(/^\n+|\s+$/g, "");

function readLicenseFiles(folder: string): LicenseFile[] {
  const read = (directory: string, matches: (name: string) => boolean): LicenseFile[] =>
    fs.readdirSync(directory, { withFileTypes: true })
      .filter((entry) => entry.isFile() && matches(entry.name) && !NOT_TEXT.test(entry.name))
      .map((entry) => [entry.name, cleanText(fs.readFileSync(path.join(directory, entry.name), "utf8"))] as const)
      .sort(([a], [b]) => a.localeCompare(b));
  if (!fs.existsSync(folder)) return [];
  const files = read(folder, (name) => LICENSE_FILE.test(name));
  if (files.length > 0) return files;
  const inner = fs.readdirSync(folder, { withFileTypes: true }).find((entry) => entry.isDirectory() && /^licen[cs]es?$/i.test(entry.name));
  return inner ? read(path.join(folder, inner.name), () => true) : [];
}

const FILE_MARKS: readonly (readonly [RegExp, RegExp])[] = [
  [/mit-?0/i, /^MIT-0$/], [/mit(?!-?0)/i, /^MIT$/], [/apache/i, /^Apache/], [/bsd/i, /^(BSD|0BSD)/], [/mpl/i, /^MPL/], [/isc/i, /^ISC$/], [/zlib/i, /^Zlib$/], [/unlicense/i, /^Unlicense$/],
  [/cc0/i, /^CC0/], [/unicode/i, /^Unicode/], [/boost|bsl/i, /^BSL/], [/gpl/i, /GPL/],
];

/** The licenses a file's name points to, or none for a plain `LICENSE`. */
function findFileMarks(name: string): RegExp[] {
  const label = /^unlicense/i.test(name) ? "unlicense" : name.replace(/licen[cs]es?/i, "");
  return FILE_MARKS.filter(([mark]) => mark.test(label)).map(([, license]) => license);
}

/** Leaves out the files of licenses the app doesn't use. When a package only ships another one it offers, that one is used. */
function matchFiles(files: LicenseFile[], offered: string): { used: string[]; files: LicenseFile[] } {
  const used = chooseLicenses(offered);
  const keep = (ids: readonly string[]) => files.filter(([name]) => {
    const marks = findFileMarks(name);
    return marks.length === 0 || marks.some((license) => ids.some((id) => license.test(id)));
  });
  const kept = keep(used);
  if (kept.length > 0 || files.length === 0 || / AND /i.test(offered)) return { used, files: kept.length > 0 ? kept : files };
  const shipped = offered.split(/ OR /i).map((id) => id.replace(/[()]/g, "").trim()).find((id) => keep([id]).length > 0);
  return shipped ? { used: [shipped], files: keep([shipped]) } : { used, files };
}

const MIT_TERMS = `Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;

/** Licenses whose text names no author, so another part's copy is the same one. */
const SAME_FOR_ALL = /^(Apache-2\.0|MPL-2\.0)$/;
/** Ship without a license file, though their repository has one. Kept here because most Tauri apps have them. */
const KNOWN_COPYRIGHTS: Readonly<Record<string, string>> = {
  "ts-rs": "Copyright (c) 2020 Aleph Alpha GmbH",
  "webview2-com": "Copyright (c) 2021 Bill Avery",
  "webview2-com-sys": "Copyright (c) 2021 Bill Avery",
};
/** These ask for their source to stay available. */
const NEEDS_SOURCE = /^(MPL|EPL)-/;
/** These ask for more than a screen can know by itself. */
const NEEDS_NOTE = /^(A|L)?GPL-/;

export interface LicenseProblem {
  name: string;
  reason: string;
}

/** Puts every part's license together, and says which ones need a hand-written entry. */
export function buildLicenseData(packages: readonly FoundPackage[], list: LicenseList, listFolder: string, appName: string): { data: LicenseData; problems: LicenseProblem[] } {
  const problems: LicenseProblem[] = [];
  const texts: string[] = [];
  const textIndex = new Map<string, number>();
  const store = (text: string): number => {
    const key = text.replace(/\s+/g, " ");
    const known = textIndex.get(key);
    if (known !== undefined) return known;
    textIndex.set(key, texts.length);
    return texts.push(text) - 1;
  };
  const readListed = (name: string, files: readonly string[]): LicenseFile[] =>
    files.flatMap((file) => {
      const fullPath = path.resolve(listFolder, file);
      if (fs.existsSync(fullPath)) return [[path.basename(file), cleanText(fs.readFileSync(fullPath, "utf8"))] as const];
      problems.push({ name, reason: `its file ${file} is missing` });
      return [];
    });

  const programs = (list.programs ?? []).map((program): { found: FoundPackage; entry: LicenseEntry } => ({
    found: { name: program.name, version: program.version ?? "", license: program.license, folder: "", source: program.source, kind: "program" },
    entry: program,
  }));
  const libraries = packages
    .filter((found) => !list.exclude?.includes(found.name))
    .map((found) => ({ found, entry: list.parts?.[found.name] ?? {} }));

  const read = [...programs, ...libraries].map(({ found, entry }) => {
    const offered = (entry.license ?? found.license).replace(/\s*\/\s*/g, " OR ").trim();
    if (entry.files) return { found, entry, offered, used: chooseLicenses(offered), own: readListed(found.name, entry.files) };
    const { used, files: own } = matchFiles(found.folder ? readLicenseFiles(found.folder) : [], offered);
    return { found, entry, offered, used, own };
  });

  const parts = read.map(({ found, entry, offered, used, own }): LicensePart => {
    if (used.length === 0) problems.push({ name: found.name, reason: "it doesn't say its license" });
    // Packages published from the same repository often leave its license in only one of them.
    const sibling = own.length > 0 ? undefined : read.find((other) => other.own.length > 0 && other.found.source === found.source && other.used.join() === used.join());
    let files = own.length > 0 ? own : (sibling?.own ?? []);
    const standard = files.length === 0;
    const copyright = entry.copyright ?? KNOWN_COPYRIGHTS[found.name];
    if (standard && used.length === 1) {
      if (SAME_FOR_ALL.test(used[0])) files = read.find((other) => other.own.length === 1 && other.used.length === 1 && other.used[0] === used[0])?.own ?? [];
      else if (used[0] === "MIT" && copyright) files = [["LICENSE", `MIT License\n\n${copyright}\n\n${MIT_TERMS}`]];
    }
    if (files.length === 0 && used.length > 0) problems.push({ name: found.name, reason: `it ships without its license text (${offered})` });

    const needsNote = used.find((id) => NEEDS_NOTE.test(id));
    if (needsNote && !entry.note) problems.push({ name: found.name, reason: `${getLicenseName(needsNote)} asks for more than its text, so it needs a note` });
    const needsSource = used.find((id) => NEEDS_SOURCE.test(id));
    const note = entry.note ?? (needsSource ? `${appName} uses this library unchanged, under the ${getLicenseName(needsSource)}. Its source code is available from its authors.` : undefined);
    return {
      name: found.name,
      version: found.version,
      kind: found.kind,
      offered,
      used,
      files: files.map(([name, text]) => [name, store(text)] as const),
      source: entry.source ?? found.source,
      ...(note ? { note } : {}),
      ...(standard && files.length > 0 ? { standard: true } : {}),
    };
  });
  return { data: { parts, texts }, problems };
}

/** Fuzen's own packages, under each app's own license. */
const OWN_PACKAGE = /^@fuzen\//;
const OWN_SOURCE = /github\.com\/Fuzen777\//i;

interface PackageJson {
  name?: string;
  version?: string;
  license?: string | { type?: string };
  licenses?: { type?: string }[];
  repository?: string | { url?: string };
  dependencies?: Record<string, string>;
}

function readNpmPackage(folder: string): { found: FoundPackage; dependencies: string[] } | null {
  const file = path.join(folder, "package.json");
  if (!fs.existsSync(file)) return null;
  const json = JSON.parse(fs.readFileSync(file, "utf8")) as PackageJson;
  if (!json.name || OWN_PACKAGE.test(json.name)) return null;
  const license = typeof json.license === "string" ? json.license : (json.license?.type ?? json.licenses?.map((entry) => entry.type).join(" OR ") ?? "");
  const repository = (typeof json.repository === "string" ? json.repository : (json.repository?.url ?? ""))
    .replace(/^git\+/, "")
    .replace(/^(github:|git:\/\/github\.com\/|(ssh:\/\/)?git@github\.com[:/])/, "https://github.com/")
    .replace(/\.git$/, "");
  const source = /^https?:/.test(repository) ? repository : /^[\w.-]+\/[\w.-]+$/.test(repository) ? `https://github.com/${repository}` : `https://www.npmjs.com/package/${json.name}`;
  return { found: { name: json.name, version: json.version ?? "", license, folder, source, kind: "npm" }, dependencies: Object.keys(json.dependencies ?? {}) };
}

function findNpmFolder(name: string, from: string): string | null {
  for (let current = from; ; current = path.dirname(current)) {
    const folder = path.join(current, "node_modules", name);
    if (fs.existsSync(path.join(folder, "package.json"))) return fs.realpathSync(folder);
    if (path.dirname(current) === current) return null;
  }
}

/** The package a bundled file comes from: the last `node_modules` in its path. */
export function getPackageFolder(moduleId: string): string | null {
  const file = moduleId.replace(/^\0/, "").replace(/\\/g, "/").split("?")[0];
  return /^(.*\/node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(file)?.[1] ?? null;
}

function readNpmFolders(folders: Iterable<string>): FoundPackage[] {
  const found = new Map<string, FoundPackage>();
  for (const folder of folders) {
    const entry = readNpmPackage(folder)?.found;
    if (entry) found.set(`${entry.name}@${entry.version}`, entry);
  }
  return [...found.values()];
}

/** Everything `package.json` leads to, for the dev server, which has no bundle to look at. */
function listInstalledFolders(root: string): string[] {
  const folders = new Set<string>();
  const visit = (names: readonly string[], from: string) => {
    for (const name of names) {
      const folder = findNpmFolder(name, from);
      if (!folder || folders.has(folder)) continue;
      folders.add(folder);
      visit(readNpmPackage(folder)?.dependencies ?? [], folder);
    }
  };
  const file = path.join(root, "package.json");
  if (fs.existsSync(file)) visit(Object.keys((JSON.parse(fs.readFileSync(file, "utf8")) as PackageJson).dependencies ?? {}), root);
  return [...folders];
}

export interface CargoMetadata {
  packages: { id: string; name: string; version: string; license: string | null; license_file: string | null; manifest_path: string; source: string | null; repository: string | null; targets: { kind: string[] }[] }[];
  workspace_members: string[];
  resolve: { nodes: { id: string; deps: { pkg: string; dep_kinds: { kind: string | null }[] }[] }[] };
}

/** The crates that end up in the program: not those that only run while it is built. */
export function listShippedCrates(metadata: CargoMetadata): FoundPackage[] {
  const packages = new Map(metadata.packages.map((entry) => [entry.id, entry]));
  const nodes = new Map(metadata.resolve.nodes.map((node) => [node.id, node]));
  const seen = new Set<string>();
  const waiting = [...metadata.workspace_members];
  while (waiting.length > 0) {
    const id = waiting.pop()!;
    if (seen.has(id) || packages.get(id)?.targets.some((target) => target.kind.includes("proc-macro"))) continue;
    seen.add(id);
    for (const dependency of nodes.get(id)?.deps ?? []) {
      if (dependency.dep_kinds.some(({ kind }) => kind === null)) waiting.push(dependency.pkg);
    }
  }
  return [...seen].flatMap((id) => {
    const entry = packages.get(id);
    if (!entry || entry.source === null || OWN_SOURCE.test(entry.source)) return [];
    return [{ name: entry.name, version: entry.version, license: entry.license ?? "", folder: path.dirname(entry.manifest_path), source: entry.repository ?? `https://crates.io/crates/${entry.name}`, kind: "rust" as const }];
  });
}

function runTool(command: string, commandArguments: string[], folder: string): string {
  return execFileSync(command, commandArguments, { cwd: folder, encoding: "utf8", maxBuffer: 256 * 1024 * 1024, timeout: 120_000, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
}

/** Puts a file back as it was, whatever happens in between. */
function keepFile<Result>(file: string, action: () => Result): Result {
  const before = fs.existsSync(file) ? fs.readFileSync(file) : null;
  try {
    return action();
  } finally {
    if (before && !fs.readFileSync(file).equals(before)) fs.writeFileSync(file, before);
  }
}

function readCrates(manifest: string): FoundPackage[] {
  const folder = path.dirname(manifest);
  // Tauri says what it builds for, such as Android. Otherwise it is this computer.
  const target = process.env.TAURI_ENV_TARGET_TRIPLE || /^host: (.+)$/m.exec(runTool("rustc", ["-vV"], folder))?.[1].trim();
  const read = (...extra: string[]) =>
    listShippedCrates(JSON.parse(runTool("cargo", ["metadata", "--format-version", "1", "--manifest-path", manifest, ...(target ? ["--filter-platform", target] : []), ...extra], folder)) as CargoMetadata);
  try {
    return read("--locked");
  } catch (error) {
    // Cargo.lock doesn't match Cargo.toml: a version was just changed, or a local Fuzen-Kit took the place of the pinned one.
    if (!String((error as { stderr?: string }).stderr ?? error).includes("--locked")) throw error;
    const root = (JSON.parse(runTool("cargo", ["metadata", "--format-version", "1", "--no-deps", "--manifest-path", manifest], folder)) as { workspace_root: string }).workspace_root;
    return keepFile(path.join(root, "Cargo.lock"), () => read());
  }
}

interface BundleChunk {
  type: string;
  code?: string;
  modules?: Record<string, { renderedLength: number }>;
}

/** Structural Vite plugin shape kept dependency-free for compatibility with Vite 5/6/7+. */
export interface FuzenLicensesPlugin {
  name: string;
  configResolved: (config: { root: string; command?: string; plugins?: readonly { name: string }[] }) => void;
  resolveId: (id: string) => string | null;
  load: (id: string) => string | null;
  generateBundle: (this: { getModuleIds: () => Iterable<string> }, options: unknown, bundle: Record<string, BundleChunk>) => void;
}

/**
 * Vite plugin that collects the licenses of the npm packages and crates inside the app, as `virtual:fuzen-licenses`.
 * A build stops when a part has no license text, until the app's hand-written list has it.
 */
export function fuzenLicenses(options: FuzenLicensesOptions): FuzenLicensesPlugin {
  let root = process.cwd();
  let isBuild = false;
  let usesTailwind = false;
  let served: LicenseData | null = null;

  const collect = (npmFolders: Iterable<string>): { data: LicenseData; problems: LicenseProblem[] } => {
    const listPath = path.resolve(root, options.list ?? "licenses.json");
    if (options.list && !fs.existsSync(listPath)) throw new Error(`[fuzen-licenses] ${options.list} is missing.`);
    const list = fs.existsSync(listPath) ? (JSON.parse(fs.readFileSync(listPath, "utf8")) as LicenseList) : {};
    const included = [...(usesTailwind ? ["tailwindcss"] : []), ...(list.include ?? [])].map((name) => {
      const folder = findNpmFolder(name, root);
      if (!folder) throw new Error(`[fuzen-licenses] ${name} isn't installed.`);
      return folder;
    });
    const crates = options.cargoManifest ? readCrates(path.resolve(root, options.cargoManifest)) : [];
    return buildLicenseData([...readNpmFolders([...npmFolders, ...included]), ...crates], list, path.dirname(listPath), options.appName);
  };
  const describe = (problems: readonly LicenseProblem[]) =>
    `[fuzen-licenses] ${problems.length === 1 ? "One part needs" : `${problems.length} parts need`} an entry in ${options.list ?? "licenses.json"}:\n${problems.map(({ name, reason }) => `  - ${name}: ${reason}`).join("\n")}`;
  const serve = (): LicenseData => {
    if (served) return served;
    const { data, problems } = collect(listInstalledFolders(root));
    if (problems.length > 0) console.warn(describe(problems));
    return (served = data);
  };

  return {
    name: "fuzen-licenses",
    configResolved(config) {
      root = config.root;
      isBuild = config.command === "build";
      usesTailwind = config.plugins?.some((plugin) => plugin.name.startsWith("@tailwindcss/vite")) ?? false;
    },
    resolveId(id) {
      if (id === VIRTUAL_LICENSES_ID) return RESOLVED_ID;
      return id === DATA_ID ? RESOLVED_DATA_ID : null;
    },
    load(id) {
      if (id === RESOLVED_ID) {
        const count = isBuild ? `"${COUNT_MARK}"` : serve().parts.length;
        return `export const licenses = { count: ${count}, load: () => import("${DATA_ID}").then((loaded) => loaded.default) };\nexport default licenses;\n`;
      }
      if (id === RESOLVED_DATA_ID) return `export default ${isBuild ? `"${DATA_MARK}"` : JSON.stringify(serve())};\n`;
      return null;
    },
    generateBundle(_options, bundle) {
      const chunks = Object.values(bundle).filter((chunk) => chunk.type === "chunk" && chunk.code !== undefined);
      if (!chunks.some((chunk) => chunk.code!.includes(COUNT_MARK))) return;
      const moduleIds = [
        ...chunks.flatMap((chunk) => Object.entries(chunk.modules ?? {}).filter(([, { renderedLength }]) => renderedLength > 0).map(([id]) => id)),
        ...[...this.getModuleIds()].filter((id) => /\.css(\?|$)/.test(id)),
      ];
      const folders = new Set(moduleIds.flatMap((id) => getPackageFolder(id) ?? []));
      const { data, problems } = collect(folders);
      if (problems.length > 0) throw new Error(describe(problems));
      for (const chunk of chunks) {
        chunk.code = chunk.code!.replace(markPattern(COUNT_MARK), () => String(data.parts.length)).replace(markPattern(DATA_MARK), () => JSON.stringify(data));
      }
    },
  };
}
