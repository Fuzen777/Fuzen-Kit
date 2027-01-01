import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import type { SyntaxNode } from "@lezer/common";
import { findTextColor } from "../markdown/colors.js";
import { readColorStyle } from "../markdown/html.js";

/** An allowed tag around some text, such as a text color. */
export interface TagPair {
  tag: string;
  /** Its color as written, for a text color. */
  color: string | null;
  /** What the editor shows in place of the tag while the cursor is in it. */
  label: string;
  openFrom: number;
  openTo: number;
  closeFrom: number;
  closeTo: number;
}

const LABELS: Record<string, string> = { mark: "Highlight", kbd: "Key", u: "Underline", sub: "Subscript", sup: "Superscript" };
const TAG = /^<(\/?)([a-z][a-z0-9-]*)([^>]*)>$/i;
const BLOCKS = /^(?:Paragraph|ATXHeading\d|SetextHeading\d|TableCell|TableHeader|Task|Document)$/;

/** The same rules as the finished text: a closing tag goes with the one it closes, in the same paragraph. */
export function findTags(state: EditorState): { pairs: TagPair[]; others: { from: number; to: number }[] } {
  const pairs: TagPair[] = [];
  const others: { from: number; to: number }[] = [];
  const open = new Map<string, { from: number; to: number; color: string | null; label: string | null }[]>();
  let block = -1;

  const blockOf = (node: SyntaxNode): number => {
    let current: SyntaxNode | null = node;
    while (current && !BLOCKS.test(current.name)) current = current.parent;
    return current?.from ?? 0;
  };

  syntaxTree(state).iterate({
    enter: (ref) => {
      if (/^(?:HTMLBlock|Comment|CommentBlock|ProcessingInstruction|ProcessingInstructionBlock)$/.test(ref.name)) {
        others.push({ from: ref.from, to: ref.to });
        return false;
      }
      if (ref.name !== "HTMLTag") return undefined;
      const inside = blockOf(ref.node);
      if (inside !== block) {
        for (const list of open.values()) others.push(...list);
        open.clear();
        block = inside;
      }
      const match = TAG.exec(state.sliceDoc(ref.from, ref.to));
      const range = { from: ref.from, to: ref.to };
      if (!match) {
        others.push(range);
        return false;
      }
      const tag = match[2].toLowerCase();
      if (match[1]) {
        const start = open.get(tag)?.pop();
        if (start?.label) pairs.push({ tag, color: start.color, label: start.label, openFrom: start.from, openTo: start.to, closeFrom: ref.from, closeTo: ref.to });
        else others.push(...(start ? [start] : []), range);
        return false;
      }
      const color = tag === "span" ? readColorStyle(match[3]) : null;
      const label = tag === "span" ? color && (findTextColor(color)?.name ?? "Color") : (LABELS[tag] ?? null);
      if (tag === "br") others.push(range);
      else open.set(tag, [...(open.get(tag) ?? []), { ...range, color, label }]);
      return false;
    },
  });
  for (const list of open.values()) others.push(...list);
  return { pairs, others };
}

/** The innermost tag of this kind around the selection. */
export function findTagAround(pairs: readonly TagPair[], tag: string, from: number, to: number): TagPair | undefined {
  return pairs.filter((pair) => pair.tag === tag && pair.openFrom <= from && pair.closeTo >= to).sort((a, b) => b.openFrom - a.openFrom)[0];
}
