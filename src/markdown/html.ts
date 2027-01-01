import { findTextColor } from "./colors.js";

const PLAIN_TAGS = new Set(["mark", "kbd", "u", "sub", "sup", "details", "summary"]);
const COLOR_ONLY = /^\s*style\s*=\s*(["'])\s*color\s*:\s*([^;"']+?)\s*;?\s*\1\s*$/i;
const COLOR_VALUE = /^(?:#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|[a-z]+|(?:rgb|hsl)a?\([\d\s.,%/]+\))$/i;
const TAG = /<!--[\s\S]*?-->|<(\/?)([a-z][a-z0-9-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/gi;

export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** Text between tags may hold entities such as `&nbsp;`, which stay. */
function escapeText(text: string): string {
  return text.replace(/&(?!(?:#\d+|#x[0-9a-f]+|[a-z][a-z0-9]*);)/gi, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** The color of `<span style="color: …">`. Null when the tag sets anything else, since only colors are allowed. */
export function readColorStyle(attributes: string): string | null {
  const value = COLOR_ONLY.exec(attributes)?.[2];
  return value && COLOR_VALUE.test(value) ? value : null;
}

/**
 * Keeps the HTML tags that Markdown may hold, and shows every other one as written. Used for one text at a time,
 * in order, because a closing tag is treated like the one it closes.
 */
export class AllowedHtml {
  private readonly open = new Map<string, boolean[]>();

  render(html: string): string {
    let result = "";
    let end = 0;
    for (const match of html.matchAll(TAG)) {
      result += escapeText(html.slice(end, match.index)) + this.renderTag(match);
      end = match.index + match[0].length;
    }
    return result + escapeText(html.slice(end));
  }

  private renderTag([written, slash, tagName, attributes]: RegExpMatchArray): string {
    if (tagName === undefined) return "";
    const name = tagName.toLowerCase();
    const asWritten = `<span class="fui-markdown-tag">${escapeHtml(written)}</span>`;
    if (name === "br") return "<br>";
    if (slash) return this.open.get(name)?.pop() ? `</${name}>` : asWritten;

    const allowed = this.openTag(name, attributes);
    this.open.set(name, [...(this.open.get(name) ?? []), allowed !== null]);
    return allowed ?? asWritten;
  }

  private openTag(name: string, attributes: string): string | null {
    if (name === "span") {
      const color = readColorStyle(attributes);
      if (!color) return null;
      const known = findTextColor(color);
      return known ? `<span class="fui-text-color" data-color="${known.id}">` : `<span style="color: ${color}">`;
    }
    if (!PLAIN_TAGS.has(name)) return null;
    if (name === "summary" && !this.open.get("details")?.includes(true)) return null;
    if (name === "details") return /(?:^|\s)open(?:\s|=|$)/i.test(attributes) ? '<details class="fui-markdown-fold" open>' : '<details class="fui-markdown-fold">';
    return `<${name}>`;
  }
}
