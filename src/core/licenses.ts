/** The licenses of everything inside an app. The `fuzenLicenses` Vite plugin writes them, and the Licenses screen shows them. */

/** `program` runs on its own or is built in from source, `npm` is part of the interface, and `rust` of the engine. */
export type LicensePartKind = "program" | "npm" | "rust";

export interface LicensePart {
  name: string;
  version: string;
  kind: LicensePartKind;
  /** What its authors offer, such as `MIT OR Apache-2.0`. */
  offered: string;
  /** The ones the app uses. Several when all of them apply. */
  used: readonly string[];
  /** Each file's name, and where its text is in `LicenseData.texts`. */
  files: readonly (readonly [name: string, text: number])[];
  /** Where its source is. */
  source: string;
  /** What its license asks for besides its text. Sets the part apart, in the first group. */
  note?: string;
  /** It ships without a license file, so its text is the standard one. */
  standard?: boolean;
}

export interface LicenseData {
  parts: readonly LicensePart[];
  /** Every different text once, since many parts share the same one. */
  texts: readonly string[];
}

/** What `virtual:fuzen-licenses` gives. The texts are only read once `load` is called. */
export interface LicenseSource {
  count: number;
  load: () => Promise<LicenseData>;
}

const LICENSE_NAMES: Readonly<Record<string, string>> = {
  "AGPL-3.0": "AGPL 3", "Apache-2.0": "Apache 2.0", "BSD-2-Clause": "BSD 2-Clause", "BSD-3-Clause": "BSD 3-Clause", "BSL-1.0": "Boost 1.0", "bzip2-1.0.6": "bzip2",
  "CC0-1.0": "CC0", "CDLA-Permissive-2.0": "CDLA Permissive 2.0", "EPL-2.0": "EPL 2.0", "GPL-2.0": "GPL 2", "GPL-3.0": "GPL 3", "LGPL-2.1": "LGPL 2.1", "LGPL-3.0": "LGPL 3",
  "MPL-2.0": "MPL 2.0", "OFL-1.1": "OFL 1.1", "Unicode-3.0": "Unicode 3.0",
};

/** `MPL-2.0` as people write it. Unknown ones stay as they are. */
export function getLicenseName(id: string): string {
  const base = id.replace(/ WITH .+$/, "").replace(/-(or-later|only)$/, "");
  return LICENSE_NAMES[base] ?? base;
}

export const describeLicenses = (part: Pick<LicensePart, "used">): string => part.used.map(getLicenseName).join(" and ");

export interface LicenseGroup {
  title: string;
  parts: LicensePart[];
}

const KIND_TITLES: readonly (readonly [LicensePartKind, string])[] = [["program", "Programs"], ["npm", "Interface Libraries"], ["rust", "Engine Libraries"]];

const sortKey = (part: LicensePart): string => part.name.replace(/^@/, "");

/** Those with extra terms first, programs before libraries, then the others by what they are. */
export function groupLicenseParts(parts: readonly LicensePart[]): LicenseGroup[] {
  const sorted = [...parts].sort((a, b) => sortKey(a).localeCompare(sortKey(b), "en", { sensitivity: "base" }));
  const byKind = (wanted: boolean) => KIND_TITLES.map(([kind, title]) => ({ title, parts: sorted.filter((part) => part.kind === kind && Boolean(part.note) === wanted) }));
  return [{ title: "With Extra Terms", parts: byKind(true).flatMap((group) => group.parts) }, ...byKind(false)].filter((group) => group.parts.length > 0);
}

/** The parts under each license, the most used first. */
export function countLicenses(parts: readonly LicensePart[]): { name: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const part of parts) for (const name of new Set(part.used.map(getLicenseName))) counts.set(name, (counts.get(name) ?? 0) + 1);
  return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

export function findLicenseParts(parts: readonly LicensePart[], query: string, license: string | null): LicensePart[] {
  const words = query.trim().toLowerCase();
  return parts.filter((part) => {
    if (license !== null && !part.used.some((id) => getLicenseName(id) === license)) return false;
    return `${part.name} ${part.used.join(" ")} ${describeLicenses(part)}`.toLowerCase().includes(words);
  });
}

const STARTS_ITEM = /^\s*([-*•=~#]|\(?[a-z0-9]{1,3}[.)]\s)/i;
/** A line this short was ended on purpose, not broken to fit 80 characters. */
const SHORT_LINE = 45;

/** Joins the lines a license breaks at 80 characters. Lists, titles and short lines stay as they are. */
export function reflowLicense(text: string): string {
  return text
    .split(/\n\s*\n/)
    .map((block) =>
      block.split("\n").reduce((joined, line, index, lines) => {
        if (index === 0) return line;
        const keeps = STARTS_ITEM.test(line) || lines[index - 1].trim().length < SHORT_LINE;
        return keeps ? `${joined}\n${line}` : `${joined} ${line.trim()}`;
      }, ""),
    )
    .join("\n\n");
}
