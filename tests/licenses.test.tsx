import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { countLicenses, findLicenseParts, getLicenseName, groupLicenseParts, reflowLicense, type LicenseData, type LicensePart } from "../src/core/index.js";
import { LicensesRow } from "../src/react/index.js";
import { buildLicenseData, chooseLicenses, getPackageFolder, listShippedCrates, type CargoMetadata } from "../src/vite/licenses.js";

const part = (name: string, used: string[], extra: Partial<LicensePart> = {}): LicensePart => ({
  name, version: "1.0.0", kind: "npm", offered: used.join(" AND "), used, files: [["LICENSE", 0]], source: `https://example.com/${name}`, ...extra,
});
const PARTS = [
  part("zeta", ["MIT"]),
  part("@scope/alpha", ["MIT"]),
  part("dual", ["Apache-2.0", "MIT"], { kind: "rust" }),
  part("selectors", ["MPL-2.0"], { kind: "rust", note: "Its source code is available." }),
  part("7-Zip", ["LGPL-2.1-or-later"], { kind: "program", note: "Runs as a separate program.", files: [["License.txt", 0], ["LGPL 2.1", 1]] }),
];
const DATA: LicenseData = { parts: PARTS, texts: ["The first text.", "The LGPL text."] };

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

describe("license lists", () => {
  it("puts extra terms first, programs before libraries, then sorts without the scope", () => {
    expect(groupLicenseParts(PARTS).map((group) => [group.title, group.parts.map(({ name }) => name)])).toEqual([
      ["With Extra Terms", ["7-Zip", "selectors"]],
      ["Interface Libraries", ["@scope/alpha", "zeta"]],
      ["Engine Libraries", ["dual"]],
    ]);
  });

  it("counts and finds by the name people see", () => {
    expect(countLicenses(PARTS)).toEqual([{ name: "MIT", count: 3 }, { name: "Apache 2.0", count: 1 }, { name: "LGPL 2.1", count: 1 }, { name: "MPL 2.0", count: 1 }]);
    expect(findLicenseParts(PARTS, "mpl 2.0", null).map(({ name }) => name)).toEqual(["selectors"]);
    expect(findLicenseParts(PARTS, "", "MIT")).toHaveLength(3);
    expect(getLicenseName("Apache-2.0 WITH LLVM-exception")).toBe("Apache 2.0");
  });

  it("joins broken lines but keeps titles and lists", () => {
    const long = "Permission is hereby granted, free of charge, to any person obtaining";
    expect(reflowLicense(`MIT License\nCopyright Jane\n\n${long}\na copy of this software\n\n  - one item that is long enough to have been broken\n  - another`)).toBe(
      `MIT License\nCopyright Jane\n\n${long} a copy of this software\n\n  - one item that is long enough to have been broken\n  - another`,
    );
  });
});

describe("collecting licenses", () => {
  it.each([
    ["MIT OR Apache-2.0", ["MIT"]],
    ["MPL-2.0 OR Apache-2.0", ["Apache-2.0"]],
    ["(MIT OR Apache-2.0) AND Unicode-3.0", ["MIT", "Unicode-3.0"]],
    ["Apache-2.0/MIT", ["MIT"]],
    ["EPL-2.0 OR GPL-3.0-or-later", ["EPL-2.0"]],
    ["Apache-2.0 WITH LLVM-exception", ["Apache-2.0 WITH LLVM-exception"]],
    ["", []],
  ])("chooses from %s", (expression, used) => {
    expect(chooseLicenses(expression)).toEqual(used);
  });

  const found = (folder: string, name: string, license: string) => ({ name, version: "1.0.0", license, folder: path.join(folder, name), source: "https://example.com", kind: "rust" as const });

  it("keeps the files of the license it uses, and each text once", () => {
    const folder = makeFolder({ "both/LICENSE-MIT": "MIT text", "both/LICENSE-APACHE": "Apache text", "only/LICENSE-APACHE": "Apache  text\r\n", "plain/LICENSE": "MIT text" });
    const { data, problems } = buildLicenseData(["both", "only", "plain"].map((name) => found(folder, name, "MIT OR Apache-2.0")), {}, folder, "Demo");
    expect(problems).toEqual([]);
    expect(data.parts.map(({ used, files }) => [used, files.map(([name]) => name)])).toEqual([[["MIT"], ["LICENSE-MIT"]], [["Apache-2.0"], ["LICENSE-APACHE"]], [["MIT"], ["LICENSE"]]]);
    expect(data.texts).toEqual(["MIT text", "Apache  text"]);
  });

  it("says which parts need a hand-written entry, and accepts one", () => {
    const folder = makeFolder({ "bare/readme.md": "", "copyleft/COPYING": "GPL text", "mozilla/LICENSE": "MPL text", "mozilla-bare/readme.md": "", "texts/7-Zip.txt": "7-Zip text" });
    const packages = [found(folder, "bare", "MIT"), found(folder, "copyleft", "GPL-3.0-only"), found(folder, "mozilla", "MPL-2.0"), found(folder, "mozilla-bare", "MPL-2.0")];
    expect(buildLicenseData(packages, {}, folder, "Demo").problems).toEqual([
      { name: "bare", reason: "it ships without its license text (MIT)" },
      { name: "copyleft", reason: "GPL 3 asks for more than its text, so it needs a note" },
    ]);
    const { data, problems } = buildLicenseData(
      packages,
      {
        programs: [{ name: "7-Zip", license: "LGPL-2.1-or-later", files: ["texts/7-Zip.txt"], source: "https://www.7-zip.org/", note: "A separate program." }],
        parts: { bare: { copyright: "Copyright (c) 2021 Jane Doe" } },
        exclude: ["copyleft"],
      },
      folder,
      "Demo",
    );
    expect(problems).toEqual([]);
    expect(data.parts.map(({ name }) => name)).toEqual(["7-Zip", "bare", "mozilla", "mozilla-bare"]);
    expect(data.texts[data.parts[1].files[0][1]]).toContain("Copyright (c) 2021 Jane Doe");
    expect(data.parts[1].standard).toBe(true);
    expect(data.parts[2].note).toBe("Demo uses this library unchanged, under the MPL 2.0. Its source code is available from its authors.");
    expect(data.parts[3].files).toEqual(data.parts[2].files);
  });

  it("takes the license of a package from the same repository", () => {
    const folder = makeFolder({ "one/LICENSE": "Shared text", "two/readme.md": "" });
    const { data, problems } = buildLicenseData([found(folder, "one", "BSD-3-Clause"), found(folder, "two", "BSD-3-Clause")], {}, folder, "Demo");
    expect(problems).toEqual([]);
    expect(data.parts[1]).toMatchObject({ files: [["LICENSE", 0]] });
    expect(data.parts[1].standard).toBeUndefined();
  });

  it("leaves out crates that only run while the app is built", () => {
    const crate = (id: string, kind = "lib", source: string | null = "registry") => ({ id, name: id, version: "1.0.0", license: "MIT", license_file: null, manifest_path: `/${id}/Cargo.toml`, source, repository: null, targets: [{ kind: [kind] }] });
    const depends = (pkg: string, kind: string | null = null) => ({ pkg, dep_kinds: [{ kind }] });
    const metadata: CargoMetadata = {
      packages: [crate("app", "bin", null), crate("used"), crate("deep"), crate("macro", "proc-macro"), crate("syn"), crate("builder"), crate("own", "lib", "git+https://github.com/Fuzen777/Fuzen-Kit?tag=v1")],
      workspace_members: ["app"],
      resolve: { nodes: [{ id: "app", deps: [depends("used"), depends("macro"), depends("builder", "build"), depends("own")] }, { id: "used", deps: [depends("deep")] }, { id: "macro", deps: [depends("syn")] }, { id: "own", deps: [] }] },
    };
    expect(listShippedCrates(metadata).map(({ name }) => name).sort()).toEqual(["deep", "used"]);
  });

  it("finds the package of a bundled file", () => {
    expect(getPackageFolder("C:\\app\\node_modules\\a\\node_modules\\@s\\b\\dist\\x.js?v=1")).toBe("C:/app/node_modules/a/node_modules/@s/b");
    expect(getPackageFolder("/app/src/main.ts")).toBeNull();
  });
});

describe("LicensesRow", () => {
  const open = async (load = () => Promise.resolve(DATA)) => {
    const onOpenSource = vi.fn();
    render(<LicensesRow appName="Demo" licenses={{ count: 5, load }} onOpenSource={onOpenSource} />);
    fireEvent.click(screen.getByRole("button", { name: /Licenses/ }));
    return { dialog: await screen.findByRole("dialog"), onOpenSource };
  };

  it("only reads the texts once opened, and starts on the extra terms", async () => {
    const load = vi.fn(() => Promise.resolve(DATA));
    render(<LicensesRow appName="Demo" licenses={{ count: 5, load }} />);
    expect(screen.getByText("5 Parts")).toBeTruthy();
    expect(load).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Licenses/ }));
    expect(await screen.findByRole("heading", { name: "7-Zip" })).toBeTruthy();
    expect(screen.getByText("Runs as a separate program.")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "LGPL 2.1" }));
    expect(screen.getByText("The LGPL text.")).toBeTruthy();
  });

  it("filters, and says a row's license only when it adds something", async () => {
    const { dialog } = await open();
    await within(dialog).findByRole("heading", { name: "7-Zip" });
    fireEvent.click(within(dialog).getByRole("button", { name: /^MIT/ }));
    const rows = within(dialog).getAllByRole("option");
    expect(rows.map((row) => row.textContent)).toEqual(["@scope/alpha1.0.0", "zeta1.0.0", "dual1.0.0Apache 2.0 and MIT"]);
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "nothing" } });
    expect(within(dialog).getByText("No Matches")).toBeTruthy();
  });

  it("opens the source of the part being read, and one row takes Tab", async () => {
    const { dialog, onOpenSource } = await open();
    fireEvent.click(await within(dialog).findByRole("option", { name: /zeta/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Website" }));
    expect(onOpenSource).toHaveBeenCalledWith("https://example.com/zeta");
    expect(within(dialog).getAllByRole("option").filter((row) => row.tabIndex === 0)).toHaveLength(1);
  });

  it("offers to try again when the texts can't be read", async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error("gone")).mockResolvedValue(DATA);
    const { dialog } = await open(load);
    fireEvent.click(await within(dialog).findByRole("button", { name: "Try Again" }));
    expect(await within(dialog).findByRole("heading", { name: "7-Zip" })).toBeTruthy();
  });
});
