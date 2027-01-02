import { Marked, Renderer, type Tokens } from "marked";
import { renderCalloutHtml, resolveCalloutKind } from "../core/callout.js";
import { highlightCode } from "./highlight.js";
import { AllowedHtml, escapeHtml } from "./html.js";
import { classifyLink, toExternalLink } from "./links.js";
import { sanitizeMarkdownHtml } from "./sanitize.js";

export interface RenderMarkdownOptions {
  /** Finds mentions of the app's own items in text. Its first group is the item's ID. */
  mentions?: RegExp;
  /** Lets checklist items be clicked. */
  canToggleTasks?: boolean;
  /** Draws links to other files as links. Without it, they are plain text that shows its path on hover. */
  canOpenPaths?: boolean;
  /** Marks `mermaid` code blocks as diagrams to draw, instead of showing their code. */
  hasDiagrams?: boolean;
  /** Numbers the lines of code blocks that have more than one. */
  lineNumbers?: boolean;
  /** Finds a picture given by its path, as an `http`, `https` or `data` address. Null keeps the path as written. */
  resolveImage?: (path: string) => string | null;
}

interface Callout {
  kind: string;
  title: string;
  folded: boolean | undefined;
  body: string;
}

/** The kind, Obsidian's own options after a bar, which aren't used, then how it folds and its title. */
export const CALLOUT_START = /^\[!([a-z0-9_-]+)(?:\|[^\]]*)?\]([+-])?(?![([])[ \t]*(.*)$/i;

/** Reads `> [!kind]- Title`, as in Obsidian and GitHub. `text` is the quote without its `>`. */
export function parseCallout(text: string): Callout | null {
  const [first, ...rest] = text.split(/\r?\n/);
  const match = CALLOUT_START.exec(first.trim());
  if (!match) return null;
  const [, kind, fold, title] = match;
  return { kind, title: title?.trim() || nameCallout(kind), folded: fold ? fold === "-" : undefined, body: rest.join("\n").trim() };
}

/** The title of a callout that has none of its own. */
export function nameCallout(kind: string): string {
  const name = kind.toLowerCase();
  if (name === "tldr") return "TL;DR";
  if (name === "faq") return "FAQ";
  if (resolveCalloutKind(name).title.toLowerCase() === name) return resolveCalloutKind(name).title;
  return name.replace(/[-_]+/g, " ").replace(/(^|\s)\S/g, (letter) => letter.toUpperCase());
}

/** Marked calls the renderer without any state of its own, so what this text needs is kept here while it runs. */
interface RenderState {
  options: RenderMarkdownOptions;
  html: AllowedHtml;
  taskCount: number;
}

let state: RenderState = { options: {}, html: new AllowedHtml(), taskCount: 0 };

function renderText(text: string): string {
  const { mentions } = state.options;
  if (!mentions) return escapeHtml(text);
  let result = "";
  let end = 0;
  for (const match of text.matchAll(new RegExp(mentions.source, [...new Set([...mentions.flags, "g"])].join("")))) {
    if (!match[0]) continue;
    result += `${escapeHtml(text.slice(end, match.index))}<button type="button" class="fui-mention" data-mention="${escapeHtml(match[1] ?? match[0])}">${escapeHtml(match[0])}</button>`;
    end = match.index + match[0].length;
  }
  return result + escapeHtml(text.slice(end));
}

const tooltip = (text: string | null | undefined) => (text ? ` data-tooltip="${escapeHtml(text)}"` : "");

const parser = new Marked({ gfm: true, breaks: true });

parser.use({
  renderer: {
    text(token: Tokens.Text | Tokens.Escape) {
      if ("tokens" in token && token.tokens) return this.parser.parseInline(token.tokens);
      // Marked has already escaped the text of these.
      return "escaped" in token && token.escaped ? token.text : renderText(token.text);
    },
    html({ text }: Tokens.HTML | Tokens.Tag) {
      return state.html.render(text);
    },
    link({ href, title, tokens }: Tokens.Link) {
      // A mention is a button, which a link can't hold.
      const { options } = state;
      state.options = { ...options, mentions: undefined };
      const label = this.parser.parseInline(tokens);
      state.options = options;
      const kind = classifyLink(href);
      if (kind === "external") return `<a href="${escapeHtml(toExternalLink(href) ?? "")}"${tooltip(title)}>${label}</a>`;
      if (kind === "anchor" || (kind === "path" && state.options.canOpenPaths)) return `<a href="${escapeHtml(href)}"${tooltip(title)}>${label}</a>`;
      return `<span class="fui-markdown-path"${tooltip(title || href)}>${label}</span>`;
    },
    image({ href, title, text }: Tokens.Image) {
      const isSafe = classifyLink(href) !== "unsafe" || /^(?:data:image\/|blob:)/i.test(href);
      const source = (classifyLink(href) === "path" && state.options.resolveImage?.(href)) || href;
      return isSafe ? `<img src="${escapeHtml(source)}" alt="${escapeHtml(text)}"${tooltip(title)}>` : escapeHtml(text || href);
    },
    table(token: Tokens.Table) {
      return `<div class="fui-markdown-table fui-scroll">${Renderer.prototype.table.call(this, token)}</div>`;
    },
    checkbox({ checked }: Tokens.Checkbox) {
      const index = state.taskCount;
      state.taskCount += 1;
      return `<input type="checkbox" data-task="${index}"${checked ? " checked" : ""}${state.options.canToggleTasks ? "" : " disabled"}> `;
    },
    blockquote({ text, tokens }: Tokens.Blockquote) {
      const callout = parseCallout(text);
      if (!callout) return `<blockquote>${this.parser.parse(tokens)}</blockquote>`;
      const { kind, title, folded, body } = callout;
      return renderCalloutHtml({
        kind,
        titleHtml: parser.parseInline(title, { async: false }),
        bodyHtml: body && parser.parse(body, { async: false }),
        folded,
      });
    },
    code({ text, lang }: Tokens.Code) {
      const language = (lang ?? "").trim().split(/\s/)[0].toLowerCase();
      if (language === "mermaid" && state.options.hasDiagrams) {
        return `<div class="fui-diagram fui-scroll" data-diagram="${encodeURIComponent(text)}"><pre><code class="language-mermaid">${escapeHtml(text)}</code></pre></div>`;
      }
      const lines = highlightCode(text, language);
      const shown = lines.map((line, index) => `<span class="fui-code-line" data-line="${index + 1}">${line}\n</span>`).join("");
      const numbers = state.options.lineNumbers && lines.length > 1 ? ' data-numbers="true"' : "";
      const digits = lines.length > 99 ? ` data-digits="${Math.min(5, String(lines.length).length)}"` : "";
      return `<div class="fui-code" data-language="${escapeHtml((lang ?? "").trim().split(/\s/)[0])}"${numbers}${digits}><pre><code${language ? ` class="language-${escapeHtml(language)}"` : ""}>${shown}</code></pre></div>`;
    },
  },
});

/** Markdown as safe HTML, to put in `.fui-markdown`. React apps use `MarkdownView` instead. */
export function renderMarkdown(markdown: string, options: RenderMarkdownOptions = {}): string {
  if (!markdown.trim()) return "";
  const before = state;
  state = { options, html: new AllowedHtml(), taskCount: 0 };
  try {
    return sanitizeMarkdownHtml(parser.parse(markdown, { async: false }));
  } finally {
    state = before;
  }
}

/** One line of Markdown, such as a table cell: formatting, without paragraphs or lists. */
export function renderInlineMarkdown(markdown: string, options: RenderMarkdownOptions = {}): string {
  if (!markdown.trim()) return "";
  const before = state;
  state = { options, html: new AllowedHtml(), taskCount: 0 };
  try {
    return sanitizeMarkdownHtml(parser.parseInline(markdown, { async: false }));
  } finally {
    state = before;
  }
}
