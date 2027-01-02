import { syntaxTree } from "@codemirror/language";
import type { ChangeSet, ChangeSpec, EditorState, TransactionSpec } from "@codemirror/state";
import type { SyntaxNode } from "@lezer/common";
import { toExternalLink } from "../markdown/links.js";
import { changeCallout, findCallout, findCodeBlock, linePrefix, quoteLength, removeCallout, removeCodeBlock } from "./blocks.js";
import { findTagAround, findTags, type TagPair } from "./tags.js";

/** A change to the text, made from what is selected. Never touches anything else. */
export type Edit = (state: EditorState) => TransactionSpec | null;

interface Span {
  from: number;
  to: number;
}

const INLINE = {
  bold: { node: "StrongEmphasis", mark: "EmphasisMark", text: "**" },
  italic: { node: "Emphasis", mark: "EmphasisMark", text: "*" },
  strike: { node: "Strikethrough", mark: "StrikethroughMark", text: "~~" },
  code: { node: "InlineCode", mark: "CodeMark", text: "`" },
} as const;

export type InlineFormat = keyof typeof INLINE;

/** What stands before the text of a line: quotes, a list marker, a checkbox, a heading's `#`. */
const LINE_START = /^((?:[ \t]*>)*[ \t]*)(#{1,6}(?:[ \t]+|$)|(?:[-*+]|\d{1,9}[.)])[ \t]+\[[ xX]\](?:[ \t]+|$)|(?:[-*+]|\d{1,9}[.)])(?:[ \t]+|$))?/;

/** The node of this kind around the selection, looking on both sides of a cursor. */
function findAround(state: EditorState, name: string, { from, to }: Span): SyntaxNode | null {
  for (const side of [1, -1] as const) {
    let node: SyntaxNode | null = syntaxTree(state).resolveInner(from, side);
    while (node && !(node.name === name && node.from <= from && node.to >= to)) node = node.parent;
    if (node) return node;
  }
  return null;
}

/** The selected text of each line, without what stands before it and the spaces around it. */
function selectedPieces(state: EditorState): Span[] {
  const { from, to } = state.selection.main;
  const pieces: Span[] = [];
  for (let position = from; position <= to; ) {
    const line = state.doc.lineAt(position);
    const textFrom = line.from + LINE_START.exec(line.text)![0].length;
    let start = Math.max(from, textFrom);
    let end = Math.min(to, line.to);
    while (start < end && /\s/.test(state.sliceDoc(start, start + 1))) start += 1;
    while (end > start && /\s/.test(state.sliceDoc(end - 1, end))) end -= 1;
    if (end > start) pieces.push({ from: start, to: end });
    position = line.to + 1;
  }
  return pieces;
}

function spec(state: EditorState, changes: ChangeSpec[], selection: Span, sides: [number, number] = [1, -1]): TransactionSpec | null {
  if (changes.length === 0) return null;
  const set = state.changes(changes);
  const anchor = set.mapPos(selection.from, selection.from === selection.to ? 1 : sides[0]);
  const head = selection.from === selection.to ? anchor : set.mapPos(selection.to, sides[1]);
  return { changes: set, selection: { anchor, head: Math.max(anchor, head) }, scrollIntoView: true, userEvent: "input.format" };
}

const removeMarks = (node: SyntaxNode, mark: string): ChangeSpec[] => node.getChildren(mark).map(({ from, to }) => ({ from, to }));

/** Whether only symbols, tags and spaces stand between two places, so what is on one side is also on the other. */
const isBare = (state: EditorState, from: number, to: number) => /^(?:[\s*_~`]|<[^<>]*>)*$/.test(state.sliceDoc(from, to));

export function toggleInline(format: InlineFormat): Edit {
  const { node: name, mark, text } = INLINE[format];
  return (state) => {
    const selection = state.selection.main;
    if (selection.empty) {
      const { from } = selection;
      if (state.sliceDoc(from - text.length, from) === text && state.sliceDoc(from, from + text.length) === text && !findAround(state, name, selection)) {
        return spec(state, [{ from: from - text.length, to: from + text.length }], selection);
      }
      const around = findAround(state, name, selection);
      if (around) return spec(state, removeMarks(around, mark), selection);
      return { changes: { from, insert: text + text }, selection: { anchor: from + text.length }, scrollIntoView: true, userEvent: "input.format" };
    }

    const pieces = selectedPieces(state);
    const around = pieces.map((piece) => findAround(state, name, piece));
    if (pieces.length > 0 && around.every((node) => node !== null)) {
      const nodes = [...new Map(around.map((node) => [node.from, node])).values()];
      return spec(state, nodes.flatMap((node) => removeMarks(node, mark)), selection);
    }

    const changes: ChangeSpec[] = [];
    for (const [index, piece] of pieces.entries()) {
      if (around[index]) continue;
      const whole = { ...piece };
      // Text that is partly formatted already becomes one formatted text.
      syntaxTree(state).iterate({
        from: piece.from,
        to: piece.to,
        enter: (ref) => {
          if (ref.name !== name || ref.to <= piece.from || ref.from >= piece.to) return;
          whole.from = Math.min(whole.from, ref.from);
          whole.to = Math.max(whole.to, ref.to);
          changes.push(...removeMarks(ref.node, mark));
        },
      });
      changes.push({ from: whole.from, insert: text }, { from: whole.to, insert: text });
    }
    return spec(state, changes, pieces.length > 0 ? { from: pieces[0].from, to: pieces[pieces.length - 1].to } : selection);
  };
}

/** Puts a tag around the selected text, or takes it away with `open: null`. Text beside it keeps its own. */
function paint(tag: string, open: string | null): Edit {
  const close = `</${tag}>`;
  return (state) => {
    const selection = state.selection.main;
    const pairs = findTags(state).pairs.filter((pair) => pair.tag === tag);
    if (selection.empty) {
      const around = findTagAround(pairs, tag, selection.from, selection.to);
      if (around) return spec(state, open ? [{ from: around.openFrom, to: around.openTo, insert: open }] : removePair(around), selection);
      if (!open) return null;
      return { changes: { from: selection.from, insert: open + close }, selection: { anchor: selection.from + open.length }, scrollIntoView: true, userEvent: "input.format" };
    }
    const pieces = selectedPieces(state);
    const changes: ChangeSpec[] = [];
    for (const { from, to } of pieces) {
      const before: ChangeSpec[] = [];
      const after: ChangeSpec[] = [];
      for (const pair of pairs) {
        if (pair.closeTo <= from || pair.openFrom >= to) continue;
        const written = state.sliceDoc(pair.openFrom, pair.openTo);
        if (!isBare(state, pair.openTo, from)) before.push({ from, insert: close });
        else changes.push({ from: pair.openFrom, to: pair.openTo });
        if (!isBare(state, to, pair.closeFrom)) after.push({ from: to, insert: written });
        else changes.push({ from: pair.closeFrom, to: pair.closeTo });
      }
      if (open) changes.push(...before, { from, insert: open }, { from: to, insert: close }, ...after);
      else changes.push(...before, ...after);
    }
    return spec(state, changes, pieces.length > 0 ? { from: pieces[0].from, to: pieces[pieces.length - 1].to } : selection);
  };
}

export function removePair({ openFrom, openTo, closeFrom, closeTo }: TagPair): ChangeSpec[] {
  return [
    { from: openFrom, to: openTo },
    { from: closeFrom, to: closeTo },
  ];
}

/** `null` takes the color away. */
export const setTextColor = (openTag: string | null): Edit => paint("span", openTag);

/** Two changes as one. */
function chain(first: Edit, second: Edit): Edit {
  return (state) => {
    const before = first(state);
    if (!before) return second(state);
    const { state: between, changes } = state.update(before) as { state: EditorState; changes: ChangeSet };
    const after = second(between);
    if (!after) return before;
    const last = between.update(after);
    return { changes: changes.compose(last.changes), selection: last.newSelection, scrollIntoView: true, userEvent: "input.format" };
  };
}

export type TagFormat = "highlight" | "underline" | "sub" | "sup" | "key";

const TAGS: Readonly<Record<TagFormat, string>> = { highlight: "mark", underline: "u", sub: "sub", sup: "sup", key: "kbd" };

export function toggleTag(format: TagFormat): Edit {
  const tag = TAGS[format];
  return (state) => {
    const { pairs } = findTags(state);
    const pieces = state.selection.main.empty ? [state.selection.main] : selectedPieces(state);
    const isOn = pieces.length > 0 && pieces.every(({ from, to }) => findTagAround(pairs, tag, from, to));
    const toggle = paint(tag, isOn ? null : `<${tag}>`);
    // A letter is never both low and high.
    return format === "sub" ? chain(paint("sup", null), toggle)(state) : format === "sup" ? chain(paint("sub", null), toggle)(state) : toggle(state);
  };
}

export const toggleHighlight = toggleTag("highlight");

/** Takes Markdown's own formatting off the selected text. What is formatted around it stays so. */
const clearMarks: Edit = (state) => {
  const selection = state.selection.main;
  const pieces = selection.empty ? [selection] : selectedPieces(state);
  const isSpace = (position: number) => /\s/.test(state.sliceDoc(position, position + 1));
  const changes: ChangeSpec[] = [];
  for (const piece of pieces) {
    const formats = Object.values(INLINE).flatMap(({ node: name, mark, text }) => {
      const nodes: { from: number; to: number; text: string; marks: SyntaxNode[] }[] = [];
      syntaxTree(state).iterate({
        from: piece.from,
        to: piece.to,
        enter: (ref) => {
          if (ref.name === name && ref.from <= piece.to && ref.to >= piece.from) nodes.push({ from: ref.from, to: ref.to, text, marks: ref.node.getChildren(mark) });
        },
      });
      return nodes;
    }).filter(({ marks }) => marks.length > 1).sort((a, b) => a.from - b.from || b.to - a.to);
    let before = "";
    let after = "";
    for (const { text, marks } of formats) {
      const [open, close] = [marks[0], marks[marks.length - 1]];
      if (!selection.empty && !isBare(state, open.to, piece.from)) before = text + before;
      else changes.push({ from: open.from, to: open.to });
      if (!selection.empty && !isBare(state, piece.to, close.from)) after += text;
      else changes.push({ from: close.from, to: close.to });
    }
    let start = piece.from;
    while (before && isSpace(start - 1)) start -= 1;
    let end = piece.to;
    while (after && isSpace(end)) end += 1;
    if (before) changes.push({ from: start, insert: before });
    if (after) changes.push({ from: end, insert: after });
  }
  return spec(state, changes, selection);
};

/** Plain text again: no formatting, color or highlight. Links stay. */
export const clearFormatting: Edit = [...Object.values(TAGS), "span"].map((tag) => paint(tag, null)).reduce(chain, clearMarks);

/** An address pasted over some text makes a link of it. */
export function linkSelection(state: EditorState, pasted: string): TransactionSpec | null {
  const address = /^\S+$/.test(pasted.trim()) && /^(?:https?:\/\/|mailto:)/i.test(pasted.trim()) ? toExternalLink(pasted.trim()) : null;
  const pieces = selectedPieces(state);
  if (!address || pieces.length !== 1 || findCodeBlock(state) || findAround(state, "Link", pieces[0]) || findAround(state, "InlineCode", pieces[0])) return null;
  const [{ from, to }] = pieces;
  const text = state.sliceDoc(from, to);
  if (toExternalLink(text) || /[[\]]/.test(text)) return null;
  const end = from + text.length + address.length + 4;
  return { changes: [{ from, insert: "[" }, { from: to, insert: `](${address})` }], selection: { anchor: end }, scrollIntoView: true, userEvent: "input.paste" };
}

export const toggleLink: Edit = (state) => {
  const selection = state.selection.main;
  const around = findAround(state, "Link", selection);
  if (around) {
    const marks = around.getChildren("LinkMark");
    if (marks.length < 2) return null;
    return spec(state, [{ from: around.from, to: marks[0].to }, { from: marks[1].from, to: around.to }], selection);
  }
  const piece = selection.empty ? selection : selectedPieces(state)[0];
  if (!piece) return null;
  const selected = state.sliceDoc(piece.from, piece.to);
  const address = toExternalLink(selected);
  const label = address ? "Link" : selected || "Link";
  const url = address ?? "https://";
  const urlFrom = piece.from + label.length + 3;
  return {
    changes: { from: piece.from, to: piece.to, insert: `[${label}](${url})` },
    // What is still missing is selected, ready to be typed.
    selection: address || !selected ? { anchor: piece.from + 1, head: piece.from + 1 + label.length } : { anchor: urlFrom, head: urlFrom + url.length },
    scrollIntoView: true,
    userEvent: "input.format",
  };
};

function selectedLines(state: EditorState) {
  const { from, to } = state.selection.main;
  const first = state.doc.lineAt(from).number;
  const last = state.doc.lineAt(to).number;
  return Array.from({ length: last - first + 1 }, (_, index) => state.doc.line(first + index));
}

export type LineKind = "heading" | "bullet" | "numbered" | "checklist";

function matchesKind(marker: string, kind: LineKind, level: number): boolean {
  if (kind === "heading") return /^#+/.exec(marker)?.[0].length === level;
  const isTask = /\[[ xX]\]/.test(marker);
  if (kind === "checklist") return isTask;
  return !isTask && (kind === "bullet" ? /^[-*+]/ : /^\d/).test(marker);
}

/** Turns the selected lines into headings or list items, or back into text when they all are already. */
export function toggleLines(kind: LineKind, level = 1): Edit {
  return (state) => {
    const all = selectedLines(state);
    const lines = all.length > 1 ? all.filter(({ text }) => text.trim() !== "") : all;
    const parts = lines.map((line) => {
      const [, indent, marker = ""] = LINE_START.exec(line.text)!;
      return { from: line.from + indent.length, marker };
    });
    const isOn = parts.every(({ marker }) => marker !== "" && matchesKind(marker, kind, level));
    const write = (index: number) =>
      isOn ? "" : kind === "heading" ? `${"#".repeat(level)} ` : kind === "bullet" ? "- " : kind === "numbered" ? `${index + 1}. ` : "- [ ] ";
    return spec(state, parts.map(({ from, marker }, index) => ({ from, to: from + marker.length, insert: write(index) })), state.selection.main, [1, 1]);
  };
}

export const toggleQuote: Edit = (state) => {
  const lines = selectedLines(state);
  const isOn = lines.every(({ text }) => /^[ \t]*>/.test(text));
  const changes = lines.map(({ from, text }) => {
    const mark = /^[ \t]*>[ \t]?/.exec(text)?.[0] ?? "";
    return isOn ? { from, to: from + mark.length } : { from, insert: "> " };
  });
  return spec(state, changes, state.selection.main, [1, 1]);
};

export const toggleCodeBlock: Edit = (state) => {
  const block = findCodeBlock(state);
  if (block) return removeCodeBlock(state, block);
  const selection = state.selection.main;
  const lines = selectedLines(state);
  const prefix = linePrefix(state);
  const first = lines[0];
  // In a callout, its title stays what it is.
  const from = first.from + (first.text.startsWith(prefix) ? prefix.length : 0);
  const { to } = lines[lines.length - 1];
  const longest = Math.max(2, ...[...state.sliceDoc(from, to).matchAll(/`{3,}/g)].map(([run]) => run.length));
  const fence = "`".repeat(longest + 1);
  if (findCallout(state)?.title.number === first.number) return insertBlock(state, `${fence}\n\n${fence}`, fence.length + 1, 0);
  const moved = fence.length + 1 + prefix.length;
  return {
    changes: [{ from, insert: `${fence}\n${prefix}` }, { from: to, insert: `\n${prefix}${fence}` }],
    selection: { anchor: Math.max(selection.from, from) + moved, head: Math.max(selection.to, from) + moved },
    scrollIntoView: true,
    userEvent: "input.format",
  };
};

/** Puts a block on the line of the cursor if it is empty, or after it, with an empty line on each side. */
function insertBlock(state: EditorState, block: string, selectFrom: number, selectLength: number, over?: Span): TransactionSpec {
  const prefix = linePrefix(state);
  const quoted = (text: string) => text.replaceAll("\n", `\n${prefix}`);
  const line = state.doc.lineAt(state.selection.main.to);
  const textFrom = line.from + (line.text.startsWith(prefix) ? prefix.length : 0);
  const target = over ?? (state.sliceDoc(textFrom, line.to).trim() === "" ? { from: textFrom, to: line.to } : { from: line.to, to: line.to });
  const bare = (text: string) => (prefix ? text.replaceAll(`\n${prefix.trimEnd()}`, "\n").replace(/\n /g, "\n") : text);
  const before = bare(state.sliceDoc(0, target.from));
  const after = bare(state.sliceDoc(target.to));
  const start = before === "" || /\n[ \t]*\n$/.test(before) ? "" : before.endsWith("\n") ? "\n" : "\n\n";
  const end = after === "" || /^\n[ \t]*(?:\n|$)/.test(after) ? "" : after.startsWith("\n") ? "\n" : "\n\n";
  const anchor = target.from + quoted(start + block.slice(0, selectFrom)).length;
  const length = quoted(block.slice(selectFrom, selectFrom + selectLength)).length;
  return { changes: { ...target, insert: quoted(start + block + end) }, selection: { anchor, head: anchor + length }, scrollIntoView: true, userEvent: "input.insert" };
}

export const TABLE_TEMPLATE = "| Column 1 | Column 2 |\n| --- | --- |\n|  |  |";

/** The selection is at the start of the table, so the editor can go to its first cell. */
export const insertTable: Edit = (state) => insertBlock(state, TABLE_TEMPLATE, 0, 0);

/** Changes the callout around the cursor, or makes one of the selected lines. \`isFolded\` only counts for a new one. */
export function setCallout(kind: string, isFolded = false): Edit {
  return (state) => {
    const around = findCallout(state);
    if (around) return changeCallout(state, around, { kind });
    const mark = `> [!${kind}]${isFolded ? "-" : ""}`;
    if (state.selection.main.empty) return insertBlock(state, `${mark}\n> `, mark.length + 3, 0);
    const lines = selectedLines(state);
    const over = { from: lines[0].from, to: lines[lines.length - 1].to };
    const block = `${mark}\n${lines.map(({ text }) => `> ${text}`).join("\n")}`;
    return insertBlock(state, block, block.length, 0, over);
  };
}

export const toggleCalloutFold: Edit = (state) => {
  const callout = findCallout(state);
  return callout && changeCallout(state, callout, { fold: callout.fold === "" ? "-" : "" });
};

export const unwrapCallout: Edit = (state) => {
  const callout = findCallout(state);
  return callout && removeCallout(state, callout);
};

/** Writes another language after the ``` of the block the cursor is in. */
export function setCodeLanguage(language: string, position: number): Edit {
  return (state) => {
    const block = findCodeBlock(state, position);
    return block && { changes: { from: block.languageFrom, to: block.languageTo, insert: language }, userEvent: "input.format" };
  };
}

/** Formatting the selected text already has, by the id of its button. */
export function listApplied(state: EditorState): Set<string> {
  const applied = new Set<string>();
  const selection = state.selection.main;
  const pieces = selection.empty ? [selection] : selectedPieces(state);
  if (pieces.length === 0) return applied;
  for (const [id, { node }] of Object.entries(INLINE)) if (pieces.every((piece) => findAround(state, node, piece))) applied.add(id);
  if (pieces.every((piece) => findAround(state, "Link", piece))) applied.add("link");
  const { pairs } = findTags(state);
  if (pieces.every(({ from, to }) => findTagAround(pairs, "span", from, to))) applied.add("color");
  for (const [format, tag] of Object.entries(TAGS)) if (pieces.every(({ from, to }) => findTagAround(pairs, tag, from, to))) applied.add(format);
  const callout = findCallout(state);
  if (callout) {
    applied.add("callout");
    if (callout.fold) applied.add("callout-fold");
  }
  if (findAround(state, "FencedCode", selection)) {
    applied.add("codeblock");
    return applied;
  }
  const lines = selectedLines(state).filter(({ text }, _, all) => all.length === 1 || text.trim() !== "");
  const markers = lines.map(({ text }) => LINE_START.exec(text)![2] ?? "");
  if (markers.every((marker) => marker.startsWith("#"))) {
    applied.add("heading");
    const levels = new Set(markers.map((marker) => /^#+/.exec(marker)![0].length));
    if (levels.size === 1) applied.add(`heading-${[...levels][0]}`);
  }
  for (const kind of ["bullet", "numbered", "checklist"] as const) if (markers.every((marker) => marker !== "" && matchesKind(marker, kind, 0))) applied.add(kind);
  if (!callout && lines.every(({ text }) => /^[ \t]*>/.test(text))) applied.add("quote");
  return applied;
}

/** An empty line whose kind isn't picked yet, where something can be inserted. */
export function isNewLine(state: EditorState, text = ""): boolean {
  const { main } = state.selection;
  const line = state.doc.lineAt(main.head);
  const callout = findCallout(state, line.to);
  if (!main.empty || line.number === callout?.title.number || line.text.slice(quoteLength(line.text, callout?.depth ?? 0)).trim() !== text) return false;
  let node: SyntaxNode | null = syntaxTree(state).resolveInner(line.to, 1);
  while (node) {
    if ((callout ? /^(?:FencedCode|CodeBlock|HTMLBlock|CommentBlock)$/ : /^(?:FencedCode|CodeBlock|HTMLBlock|CommentBlock|Blockquote)$/).test(node.name) && node.from < line.from && node.to > line.to) return false;
    node = node.parent;
  }
  return true;
}
