import hljs from "highlight.js/lib/core";
import bash from "highlight.js/lib/languages/bash";
import cpp from "highlight.js/lib/languages/cpp";
import csharp from "highlight.js/lib/languages/csharp";
import css from "highlight.js/lib/languages/css";
import diff from "highlight.js/lib/languages/diff";
import dos from "highlight.js/lib/languages/dos";
import ini from "highlight.js/lib/languages/ini";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import lua from "highlight.js/lib/languages/lua";
import markdown from "highlight.js/lib/languages/markdown";
import powershell from "highlight.js/lib/languages/powershell";
import python from "highlight.js/lib/languages/python";
import rust from "highlight.js/lib/languages/rust";
import sql from "highlight.js/lib/languages/sql";
import typescript from "highlight.js/lib/languages/typescript";
import xml from "highlight.js/lib/languages/xml";
import yaml from "highlight.js/lib/languages/yaml";
import { escapeHtml } from "./html.js";

export interface CodeLanguage {
  /** What is written after the ```. */
  id: string;
  label: string;
  /** Other names and file extensions. */
  aliases: readonly string[];
}

const DEFINITIONS = { bash, cpp, csharp, css, diff, dos, ini, javascript, json, lua, markdown, powershell, python, rust, sql, typescript, xml, yaml };
type DefinitionName = keyof typeof DEFINITIONS;

/** One instance of its own, so what an app registers doesn't change these. */
const highlighter = hljs.newInstance();
for (const [name, definition] of Object.entries(DEFINITIONS)) highlighter.registerLanguage(name, definition);

const LANGUAGES: readonly (CodeLanguage & { uses?: DefinitionName })[] = [
  { id: "bash", label: "Bash", aliases: ["sh", "shell", "zsh", "console"], uses: "bash" },
  { id: "bat", label: "Batch", aliases: ["cmd", "dos"], uses: "dos" },
  { id: "c", label: "C", aliases: ["h"], uses: "cpp" },
  { id: "cpp", label: "C++", aliases: ["c++", "cc", "cxx", "hpp"], uses: "cpp" },
  { id: "csharp", label: "C#", aliases: ["cs", "c#"], uses: "csharp" },
  { id: "css", label: "CSS", aliases: [], uses: "css" },
  { id: "diff", label: "Diff", aliases: ["patch"], uses: "diff" },
  { id: "html", label: "HTML", aliases: ["htm", "vue", "svelte"], uses: "xml" },
  { id: "ini", label: "INI", aliases: ["cfg", "conf", "env", "properties"], uses: "ini" },
  { id: "js", label: "JavaScript", aliases: ["javascript", "mjs", "cjs", "jsx"], uses: "javascript" },
  { id: "json", label: "JSON", aliases: ["jsonc", "json5"], uses: "json" },
  { id: "lua", label: "Lua", aliases: [], uses: "lua" },
  { id: "md", label: "Markdown", aliases: ["markdown"], uses: "markdown" },
  { id: "mermaid", label: "Mermaid", aliases: [] },
  { id: "powershell", label: "PowerShell", aliases: ["ps1", "psm1", "pwsh", "ps"], uses: "powershell" },
  { id: "python", label: "Python", aliases: ["py"], uses: "python" },
  { id: "rust", label: "Rust", aliases: ["rs"], uses: "rust" },
  { id: "sql", label: "SQL", aliases: [], uses: "sql" },
  { id: "toml", label: "TOML", aliases: [], uses: "ini" },
  { id: "tsx", label: "TSX", aliases: [], uses: "typescript" },
  { id: "ts", label: "TypeScript", aliases: ["typescript", "mts", "cts"], uses: "typescript" },
  { id: "xml", label: "XML", aliases: ["svg", "xhtml", "plist"], uses: "xml" },
  { id: "yaml", label: "YAML", aliases: ["yml"], uses: "yaml" },
];

/** For a list to choose from, by name. */
export const CODE_LANGUAGES: readonly CodeLanguage[] = LANGUAGES;

const BY_NAME = new Map(LANGUAGES.flatMap((language) => [language.id, ...language.aliases].map((name) => [name, language] as const)));

/** From what follows the ```, or a file's extension. */
export function findCodeLanguage(name: string): CodeLanguage | undefined {
  return BY_NAME.get(name.trim().toLowerCase());
}

/** What is shown as the language: its full name, what was written if it isn't known, or Plain Text. */
export function nameCodeLanguage(name: string): string {
  const written = name.trim();
  return findCodeLanguage(written)?.label ?? (written === "" || /^(?:text|txt|plain|plaintext)$/i.test(written) ? "Plain Text" : written);
}

type Kind = "keyword" | "operator" | "string" | "number" | "comment" | "function" | "type" | "property" | "bold" | "italic";

export interface CodeToken {
  from: number;
  to: number;
  kind: Kind;
}

/** Highlight.js's own names, by the color each one takes. Names left out keep the color of the text. */
const KINDS: Readonly<Record<string, Kind>> = {
  keyword: "keyword", "selector-tag": "keyword", section: "keyword", name: "keyword", doctag: "keyword", tag: "operator",
  operator: "operator", punctuation: "operator", bullet: "operator",
  string: "string", regexp: "string", code: "string", addition: "string", "template-tag": "string",
  number: "number", literal: "number", symbol: "property",
  comment: "comment", quote: "comment", meta: "comment",
  title: "function", built_in: "function",
  type: "type", "selector-class": "type", "selector-id": "type", "selector-pseudo": "type",
  attr: "property", attribute: "property", property: "property", link: "property", "template-variable": "property", "selector-attr": "property",
  strong: "bold", emphasis: "italic", deletion: "number",
};
/** `subst` is code again inside a string. */
const PLAIN = new Set(["subst", "params", "variable"]);

const ENTITIES: Readonly<Record<string, string>> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#x27;": "'" };
/** A longer text isn't colored, so opening it never makes the app wait. */
const MOST_COLORED = 150_000;
const MOST_KEPT = 60;
const kept = new Map<string, readonly CodeToken[]>();

/** The colored parts of some code, in order. Empty for a language that isn't known. */
export function tokenizeCode(code: string, language: string): readonly CodeToken[] {
  const known = BY_NAME.get(language.trim().toLowerCase());
  if (!known?.uses || code.length > MOST_COLORED) return [];
  const key = `${known.uses}\n${code}`;
  const before = kept.get(key);
  if (before) {
    kept.delete(key);
    kept.set(key, before);
    return before;
  }

  const tokens: CodeToken[] = [];
  const open: (Kind | null)[] = [];
  let position = 0;
  const { value } = highlighter.highlight(code, { language: known.uses, ignoreIllegals: true });
  for (const [part, classes] of value.matchAll(/<span class="([^"]*)">|<\/span>|&(?:amp|lt|gt|quot|#x27);|[^<&]+/g)) {
    if (classes !== undefined) {
      const name = classes.split(" ")[0].replace(/^hljs-/, "");
      open.push(PLAIN.has(name) ? null : (KINDS[name] ?? open[open.length - 1] ?? null));
    } else if (part === "</span>") open.pop();
    else {
      const to = position + (ENTITIES[part] ?? part).length;
      const kind = open[open.length - 1];
      const last = tokens[tokens.length - 1];
      if (kind && last?.to === position && last.kind === kind) last.to = to;
      else if (kind) tokens.push({ from: position, to, kind });
      position = to;
    }
  }
  kept.set(key, tokens);
  if (kept.size > MOST_KEPT) kept.delete(kept.keys().next().value!);
  return tokens;
}

/** Each line of some code as safe HTML, colored when its language is known. */
export function highlightCode(code: string, language = ""): string[] {
  const tokens = tokenizeCode(code, language);
  let index = 0;
  let lineFrom = 0;
  return code.split("\n").map((line) => {
    const lineTo = lineFrom + line.length;
    let html = "";
    let position = lineFrom;
    while (index < tokens.length && tokens[index].from < lineTo) {
      const { from, to, kind } = tokens[index];
      const start = Math.max(from, lineFrom);
      const end = Math.min(to, lineTo);
      html += escapeHtml(code.slice(position, start));
      if (end > start) html += `<span class="fui-code-${kind}">${escapeHtml(code.slice(start, end))}</span>`;
      position = Math.max(end, start);
      if (to > lineTo) break;
      index += 1;
    }
    html += escapeHtml(code.slice(position, lineTo));
    lineFrom = lineTo + 1;
    return html;
  });
}
