import { syntaxTree } from "@codemirror/language";
import { EditorState, type ChangeSpec, type Extension, type Line, type TransactionSpec } from "@codemirror/state";
import { EditorView, keymap, type Command } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";
import { resolveCalloutKind } from "../core/callout.js";
import { CALLOUT_START } from "../markdown/render.js";

/** Code blocks and callouts, which are drawn while they are written in: where they are, and the keys that act on them. */

const QUOTE_MARK = /^[ \t]{0,3}>[ \t]?/;

/** How many characters of a line belong to the quotes around it. */
export function quoteLength(text: string, depth: number): number {
  let length = 0;
  for (let level = 0; level < depth; level += 1) length += QUOTE_MARK.exec(text.slice(length))?.[0].length ?? 0;
  return length;
}

/** How many quotes are around a node, itself included. */
export function quoteDepth(node: SyntaxNode | null): number {
  let depth = 0;
  for (let current = node; current; current = current.parent) if (current.name === "Blockquote") depth += 1;
  return depth;
}

export interface CodeBlock {
  from: number;
  to: number;
  first: Line;
  last: Line;
  depth: number;
  /** The spaces before its ```, such as in a list, which aren't part of the code. */
  indent: number;
  /** The language as written. */
  language: string;
  languageFrom: number;
  languageTo: number;
  /** From the start of its first line of code to the end of the last one. */
  codeFrom: number;
  codeTo: number;
}

/** How many characters of a line stand before its code. */
export function codeOffset(text: string, { depth, indent }: Pick<CodeBlock, "depth" | "indent">): number {
  const quotes = quoteLength(text, depth);
  return quotes + Math.min(indent, /^ */.exec(text.slice(quotes))![0].length);
}

/** A finished code block, with its closing ```. One that is still being typed has none. */
export function readCodeBlock(state: EditorState, node: SyntaxNode): CodeBlock | null {
  const { doc } = state;
  const first = doc.lineAt(node.from);
  const last = doc.lineAt(node.to);
  const marks = node.getChildren("CodeMark");
  if (marks.length < 2 || last.number - first.number < 2 || marks[marks.length - 1].from < last.from) return null;
  const depth = quoteDepth(node);
  const info = node.getChild("CodeInfo");
  const written = info ? /^\S*/.exec(state.sliceDoc(info.from, info.to))![0] : "";
  const languageFrom = info?.from ?? marks[0].to;
  const indent = node.from - first.from - quoteLength(first.text, depth);
  const start = doc.line(first.number + 1);
  return {
    from: node.from, to: node.to, first, last, depth, indent, language: written, languageFrom, languageTo: languageFrom + written.length,
    codeFrom: start.from + codeOffset(start.text, { depth, indent }),
    codeTo: last.from - 1,
  };
}

export function readCode(state: EditorState, block: CodeBlock): string {
  const { first, last } = block;
  const lines: string[] = [];
  for (let number = first.number + 1; number < last.number; number += 1) {
    const { text } = state.doc.line(number);
    lines.push(text.slice(codeOffset(text, block)));
  }
  return lines.join("\n");
}

function findNode(state: EditorState, position: number, name: string): SyntaxNode | null {
  for (const side of [1, -1] as const) {
    let node: SyntaxNode | null = syntaxTree(state).resolveInner(position, side);
    while (node && node.name !== name) node = node.parent;
    if (node) return node;
  }
  return null;
}

export function findCodeBlock(state: EditorState, position = state.selection.main.head): CodeBlock | null {
  const node = findNode(state, position, "FencedCode");
  return node && readCodeBlock(state, node);
}

export interface CalloutBlock {
  from: number;
  to: number;
  title: Line;
  depth: number;
  kind: string;
  /** The `[!kind]` with what follows it, up to the title. */
  markFrom: number;
  markTo: number;
  titleFrom: number;
  /** `-` or `+` when it folds. */
  fold: string;
}

export function readCalloutBlock(state: EditorState, node: SyntaxNode): CalloutBlock | null {
  const title = state.doc.lineAt(node.from);
  const depth = quoteDepth(node);
  const markFrom = title.from + quoteLength(title.text, depth);
  const match = CALLOUT_START.exec(state.sliceDoc(markFrom, title.to));
  if (!match) return null;
  const titleFrom = title.to - match[3].length;
  return { from: title.from, to: node.to, title, depth, kind: match[1], markFrom, markTo: titleFrom, titleFrom, fold: match[2] ?? "" };
}

/** The innermost callout around a position. */
export function findCallout(state: EditorState, position = state.selection.main.head): CalloutBlock | null {
  for (const side of [1, -1] as const) {
    for (let node: SyntaxNode | null = syntaxTree(state).resolveInner(position, side); node; node = node.parent) {
      const callout = node.name === "Blockquote" ? readCalloutBlock(state, node) : null;
      if (callout) return callout;
    }
  }
  return null;
}

/** What a new line needs before its text, to stay in the callout it is in. */
export function linePrefix(state: EditorState, position = state.selection.main.head): string {
  const callout = findCallout(state, position);
  return callout ? "> ".repeat(callout.depth) : "";
}

const isNamed = (callout: CalloutBlock, title: string) => title.trim() === "" || title.trim().toLowerCase() === resolveCalloutKind(callout.kind).title.toLowerCase();

export function changeCallout(state: EditorState, callout: CalloutBlock, change: { kind?: string; fold?: string }): TransactionSpec {
  const title = state.sliceDoc(callout.titleFrom, callout.title.to);
  // A title that only says what kind it was goes with that kind.
  const keepsTitle = change.kind === undefined || !isNamed(callout, title);
  const mark = `[!${change.kind ?? callout.kind}]${change.fold ?? callout.fold}${keepsTitle && title ? " " : ""}`;
  return { changes: { from: callout.markFrom, to: keepsTitle ? callout.markTo : callout.title.to, insert: mark }, userEvent: "input.format" };
}

/** Leaves the text of a callout, without the callout around it. */
export function removeCallout(state: EditorState, callout: CalloutBlock): TransactionSpec {
  const changes: ChangeSpec[] = [];
  const last = state.doc.lineAt(callout.to).number;
  for (let number = callout.title.number; number <= last; number += 1) {
    const line = state.doc.line(number);
    const inner = quoteLength(line.text, callout.depth - 1);
    const outer = quoteLength(line.text, callout.depth);
    const isTitle = number === callout.title.number;
    const isEmptyTitle = isTitle && isNamed(callout, state.sliceDoc(callout.titleFrom, line.to));
    if (isEmptyTitle && number < last) changes.push({ from: line.from, to: line.to + 1 });
    else if (isTitle) changes.push({ from: line.from + inner, to: isEmptyTitle ? line.to : callout.titleFrom });
    else if (outer > inner) changes.push({ from: line.from + inner, to: line.from + outer });
  }
  return { changes, scrollIntoView: true, userEvent: "delete.format" };
}

/** Leaves the code of a block as text. An empty one goes away whole. */
export function removeCodeBlock(state: EditorState, block: CodeBlock): TransactionSpec {
  const isEmpty = readCode(state, block).trim() === "";
  const changes: ChangeSpec[] = isEmpty
    ? [{ from: block.from, to: block.last.to }]
    : [{ from: block.from, to: block.codeFrom }, { from: block.codeTo, to: block.last.to }];
  return { changes, scrollIntoView: true, userEvent: "delete.format" };
}

const moveTo = (view: EditorView, anchor: number): true => {
  view.dispatch({ selection: { anchor }, scrollIntoView: true, userEvent: "select" });
  return true;
};

const backspace: Command = (view) => {
  const { state } = view;
  const { main } = state.selection;
  if (!main.empty) return false;
  const line = state.doc.lineAt(main.head);
  const code = findCodeBlock(state);
  if (code && main.head === code.codeFrom) {
    view.dispatch(state.update(removeCodeBlock(state, code)));
    return true;
  }
  const above = line.from > 0 && main.head === line.from ? findCodeBlock(state, line.from - 1) : null;
  if (above && above.last.to === line.from - 1) {
    // The line under a block never joins its hidden end.
    if (line.text === "" && line.to < state.doc.length) view.dispatch({ changes: { from: line.from, to: line.to + 1 }, selection: { anchor: above.codeTo }, scrollIntoView: true, userEvent: "delete.backward" });
    else moveTo(view, above.codeTo);
    return true;
  }
  const callout = findCallout(state);
  if (!callout) return false;
  if (main.head <= callout.titleFrom && line.number === callout.title.number) {
    view.dispatch(state.update(removeCallout(state, callout)));
    return true;
  }
  const textFrom = line.from + quoteLength(line.text, callout.depth);
  if (main.head !== textFrom || line.number === callout.title.number) return false;
  view.dispatch({ changes: { from: line.from - 1, to: textFrom }, scrollIntoView: true, userEvent: "delete.backward" });
  return true;
};

const deleteForward: Command = (view) => {
  const { state } = view;
  const { main } = state.selection;
  const line = state.doc.lineAt(main.head);
  if (!main.empty || main.head !== line.to || line.to === state.doc.length) return false;
  const code = findCodeBlock(state);
  if (code && main.head === code.codeTo) return true;
  const below = state.doc.line(line.number + 1);
  const nextCode = findCodeBlock(state, below.to);
  if (nextCode && nextCode.first.number === below.number) {
    if (line.text !== "") return moveTo(view, nextCode.codeFrom);
    view.dispatch({ changes: { from: line.from, to: line.to + 1 }, userEvent: "delete.forward" });
    return true;
  }
  const callout = findCallout(state);
  if (!callout || state.doc.lineAt(callout.to).number < below.number) return false;
  view.dispatch({ changes: { from: line.to, to: below.from + quoteLength(below.text, callout.depth) }, userEvent: "delete.forward" });
  return true;
};

const enter: Command = (view) => {
  const { state } = view;
  const { main } = state.selection;
  const line = state.doc.lineAt(main.head);
  const callout = findCallout(state);
  const prefix = callout ? "> ".repeat(callout.depth) : "";
  const textFrom = line.from + quoteLength(line.text, callout?.depth ?? 0);

  // The end of a code block comes with its start, so what follows never turns into code.
  const fence = /^(`{3,}|~{3,})[^`]*$/.exec(state.sliceDoc(textFrom, line.to));
  const node = fence && findNode(state, textFrom, "FencedCode");
  if (fence && main.empty && main.head === line.to && node && state.doc.lineAt(node.from).number === line.number && !readCodeBlock(state, node)) {
    view.dispatch({ changes: { from: line.to, insert: `\n${prefix}\n${prefix}${fence[1]}` }, selection: { anchor: line.to + 1 + prefix.length }, scrollIntoView: true, userEvent: "input" });
    return true;
  }
  const code = findCodeBlock(state);
  if (code) {
    const inside = line.text.slice(quoteLength(line.text, code.depth));
    const insert = `\n${"> ".repeat(code.depth)}${/^[ \t]*/.exec(inside)![0]}`;
    view.dispatch(state.update(state.replaceSelection(insert), { scrollIntoView: true, userEvent: "input" }));
    return true;
  }
  if (!callout || !main.empty) return false;
  const isLast = state.doc.lineAt(callout.to).number === line.number;
  if (line.number !== callout.title.number && isLast && line.text.slice(textFrom - line.from).trim() === "") {
    // An empty line at its end leaves the callout.
    const inner = line.from + quoteLength(line.text, callout.depth - 1);
    const needsLine = callout.depth === 1;
    view.dispatch({ changes: { from: inner, to: line.to, insert: needsLine ? "\n" : "" }, selection: { anchor: inner + (needsLine ? 1 : 0) }, scrollIntoView: true, userEvent: "delete" });
    return true;
  }
  if (line.number !== callout.title.number) return false;
  const at = Math.max(main.head, callout.titleFrom);
  view.dispatch({ changes: { from: at, insert: `\n${prefix}` }, selection: { anchor: at + 1 + prefix.length }, scrollIntoView: true, userEvent: "input" });
  return true;
};

/** Up from the first line of a block at the very start, or down from the last at the very end, makes a line to go to. */
function leave(direction: -1 | 1): Command {
  return (view) => {
    const { state } = view;
    const { main } = state.selection;
    if (!main.empty) return false;
    const code = findCodeBlock(state);
    const callout = findCallout(state);
    const from = Math.min(code?.first.from ?? Infinity, callout?.from ?? Infinity);
    const to = Math.max(code?.last.to ?? -1, callout?.to ?? -1);
    const edge = direction < 0 ? from : to;
    if (edge !== (direction < 0 ? 0 : state.doc.length)) return false;
    const end = direction < 0 ? (code && from === code.first.from ? code.codeFrom : callout!.titleFrom) : code && to === code.last.to ? code.codeTo : to;
    const here = view.coordsAtPos(main.head);
    const there = view.coordsAtPos(end);
    if (!here || !there || Math.abs(here.top - there.top) > 4) return false;
    view.dispatch({ changes: { from: edge, insert: direction < 0 ? "\n\n" : "\n\n" }, selection: { anchor: direction < 0 ? 0 : edge + 2 }, scrollIntoView: true, userEvent: "input" });
    return true;
  };
}

/** The cursor never rests where typing would break a block: on the hidden ``` lines, or before the symbols of a callout. */
const keepOutOfSymbols = EditorState.transactionFilter.of((transaction) => {
  if (!transaction.selection || transaction.docChanged) return transaction;
  const { main } = transaction.newSelection;
  if (!main.empty) return transaction;
  const code = findCodeBlock(transaction.startState, main.head);
  if (!code) {
    const callout = findCallout(transaction.startState, main.head);
    if (!callout) return transaction;
    const line = transaction.startState.doc.lineAt(main.head);
    const textFrom = line.number === callout.title.number ? callout.titleFrom : line.from + quoteLength(line.text, callout.depth);
    return main.head < textFrom ? [transaction, { selection: { anchor: textFrom } }] : transaction;
  }
  const isOn = (line: Line) => main.head >= line.from && main.head <= line.to;
  const target = isOn(code.first) ? code.codeFrom : isOn(code.last) ? code.codeTo : null;
  return target === null ? transaction : [transaction, { selection: { anchor: target } }];
});

/** What is pasted in a callout stays in it. */
const pasteInCallout = EditorView.clipboardInputFilter.of((text, state) => {
  const prefix = linePrefix(state, state.selection.main.from);
  return prefix ? text.replace(/\r\n?|\n/g, `\n${prefix}`) : text;
});

export function blockEditing(): Extension {
  return [
    keepOutOfSymbols,
    pasteInCallout,
    keymap.of([
      { key: "Backspace", run: backspace },
      { key: "Delete", run: deleteForward },
      { key: "Enter", run: enter },
      { key: "ArrowUp", run: leave(-1) },
      { key: "ArrowDown", run: leave(1) },
    ]),
  ];
}
