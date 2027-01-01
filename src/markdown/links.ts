const MAILTO = /^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/i;
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;

/** An address that may be opened outside the app (`https`, `http`, `mailto` or `www.`), or null. */
export function toExternalLink(href: string): string | null {
  const address = href.trim();
  if (!address || /\s/.test(address)) return null;
  if (/^mailto:/i.test(address)) return MAILTO.test(address) ? address : null;
  const full = /^www\./i.test(address) ? `https://${address}` : address;
  if (!/^https?:\/\//i.test(full) || !URL.canParse(full)) return null;
  return full;
}

export type LinkKind = "external" | "anchor" | "path" | "unsafe";

/** A path is relative to the file the Markdown comes from, so only the app knows what it opens. */
export function classifyLink(href: string): LinkKind {
  const address = href.trim();
  if (toExternalLink(address)) return "external";
  if (address.startsWith("#")) return "anchor";
  return address === "" || address.startsWith("//") || SCHEME.test(address) ? "unsafe" : "path";
}
