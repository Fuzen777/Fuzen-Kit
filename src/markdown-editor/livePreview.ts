import { syntaxTree } from "@codemirror/language";
import { RangeSet, StateEffect, StateField, type EditorState, type Extension, type Line, type Range } from "@codemirror/state";
import { Decoration, EditorView, WidgetType, type DecorationSet } from "@codemirror/view";
import { findTextColor } from "../markdown/colors.js";
import { drawDiagram } from "../markdown/diagrams.js";
import { toExternalLink } from "../markdown/links.js";
import { keepDiagramReadable, isDarkTheme } from "../markdown/MarkdownView.js";
import { parseCallout, renderMarkdown } from "../markdown/render.js";
import type { GetContext } from "./context.js";
import { readTable } from "./table.js";
import { findTableView, TableView } from "./tableView.js";
import { findTags } from "./tags.js";

const hidden = Decoration.replace({});

class BulletWidget extends WidgetType {
  override toDOM() {
    const bullet = document.createElement("span");
    bullet.className = "fui-mde-bullet";
    bullet.textContent = "•";
    bullet.setAttribute("aria-hidden", "true");
    return bullet;
  }
  override eq() {
    return true;
  }
}

/** The short name of a tag, in its place while the cursor is in it. */
class TagWidget extends WidgetType {
  constructor(
    readonly label: string,
    readonly color: string | null,
  ) {
    super();
  }
  override eq(other: TagWidget) {
    return other.label === this.label && other.color === this.color;
  }
  override toDOM() {
    const chip = document.createElement("span");
    chip.className = "fui-mde-tag";
    chip.textContent = this.label;
    if (this.color) {
      const known = findTextColor(this.color);
      if (known) {
        chip.classList.add("fui-text-color");
        chip.dataset.color = known.id;
      } else chip.style.color = this.color;
    }
    return chip;
  }
}

class RuleWidget extends WidgetType {
  override toDOM() {
    const rule = document.createElement("span");
    rule.className = "fui-mde-rule";
    return rule;
  }
  override eq() {
    return true;
  }
}

class TaskWidget extends WidgetType {
  constructor(
    readonly isChecked: boolean,
    readonly context: GetContext,
  ) {
    super();
  }
  override eq(other: TaskWidget) {
    return other.isChecked === this.isChecked;
  }
  override toDOM(view: EditorView) {
    const box = document.createElement("input");
    box.type = "checkbox";
    box.tabIndex = -1;
    box.className = "fui-mde-task";
    box.checked = this.isChecked;
    box.disabled = this.context().isDisabled;
    box.setAttribute("aria-label", "Done");
    box.addEventListener("mousedown", (event) => event.preventDefault());
    box.addEventListener("click", (event) => {
      event.preventDefault();
      const from = view.posAtDOM(box);
      view.dispatch({ changes: { from: from + 1, to: from + 2, insert: this.isChecked ? " " : "x" }, userEvent: "input.task" });
    });
    return box;
  }
  override ignoreEvent() {
    return true;
  }
}

/** A click goes to the text it was made from, except on what has a use of its own. */
function openSourceOnClick(element: HTMLElement, view: EditorView) {
  element.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest("a[href], [data-mention]") && (event.ctrlKey || event.metaKey)) return;
    if (target?.closest(".fui-callout-chevron")) return;
    event.preventDefault();
    const from = view.posAtDOM(element);
    view.dispatch({ selection: { anchor: from }, scrollIntoView: true });
    view.focus();
  });
}

class CalloutWidget extends WidgetType {
  constructor(
    readonly text: string,
    readonly context: GetContext,
  ) {
    super();
  }
  override eq(other: CalloutWidget) {
    return other.text === this.text;
  }
  override toDOM(view: EditorView) {
    const root = document.createElement("div");
    root.className = "fui-markdown fui-mde-callout";
    root.innerHTML = renderMarkdown(this.text, { mentions: this.context().mentions });
    openSourceOnClick(root, view);
    return root;
  }
  override ignoreEvent(event: Event) {
    return event.type === "mousedown";
  }
}

class DiagramWidget extends WidgetType {
  constructor(
    readonly source: string,
    readonly context: GetContext,
  ) {
    super();
  }
  override eq(other: DiagramWidget) {
    return other.source === this.source;
  }
  override toDOM(view: EditorView) {
    const root = document.createElement("div");
    root.className = "fui-diagram fui-scroll fui-mde-diagram";
    const code = document.createElement("pre");
    code.textContent = this.source;
    root.append(code);
    const { loadMermaid } = this.context();
    if (loadMermaid && this.source.trim()) {
      void drawDiagram(loadMermaid, this.source, isDarkTheme(document.documentElement)).then((result) => {
        if (!root.isConnected) return;
        if ("svg" in result) {
          root.innerHTML = result.svg;
          keepDiagramReadable(root.querySelector("svg"));
          view.requestMeasure();
          return;
        }
        const problem = document.createElement("p");
        problem.className = "fui-diagram-problem";
        problem.textContent = `This diagram can't be drawn: ${result.problem}`;
        root.prepend(problem);
        view.requestMeasure();
      });
    }
    openSourceOnClick(root, view);
    return root;
  }
  override ignoreEvent(event: Event) {
    return event.type === "mousedown";
  }
}

class TableWidget extends WidgetType {
  constructor(
    readonly text: string,
    readonly context: GetContext,
  ) {
    super();
  }
  override eq(other: TableWidget) {
    return other.text === this.text;
  }
  override toDOM(view: EditorView) {
    return new TableView(view, this.context, this.text, readTable(this.text)!).root;
  }
  override updateDOM(element: HTMLElement) {
    const table = findTableView(element);
    table?.update(this.text, readTable(this.text)!);
    return table !== undefined;
  }
  override destroy(element: HTMLElement) {
    findTableView(element)?.destroy();
  }
  override ignoreEvent() {
    return true;
  }
}

interface Preview {
  decorations: DecorationSet;
  /** Hidden text the cursor jumps over, because it stays hidden even beside it. */
  atomic: RangeSet<Decoration>;
}

const INLINE_MARKS: Record<string, { mark: string; className: string }> = {
  StrongEmphasis: { mark: "EmphasisMark", className: "fui-mde-bold" },
  Emphasis: { mark: "EmphasisMark", className: "fui-mde-italic" },
  Strikethrough: { mark: "StrikethroughMark", className: "fui-mde-strike" },
  InlineCode: { mark: "CodeMark", className: "fui-mde-code" },
};

/** Says whether the field is in use. Without it, the cursor is nowhere, so every symbol is hidden. */
export const setInUse = StateEffect.define<boolean>();

function findStartingItem({ doc, selection }: EditorState): Line | null {
  const line = doc.lineAt(selection.main.head);
  if (line.number === 1 || !/^(?:[-*+]|1[.)]) ?$/.test(line.text)) return null;
  return /^\s*$|^\s*(?:[-*+>|#]|\d+[.)]\s|`{3}|~{3})/.test(doc.line(line.number - 1).text) ? null : line;
}

function build(state: EditorState, context: GetContext, isInUse: boolean): Preview {
  const ranges: Range<Decoration>[] = [];
  const atomic: Range<Decoration>[] = [];
  /** Code, addresses and everything drawn as a whole, where a mention is only text. */
  const closed: { from: number; to: number }[] = [];
  const { doc } = state;
  const touches = (from: number, to: number) => isInUse && state.selection.ranges.some((range) => range.to >= from && range.from <= to);
  const touchesLines = (from: number, to: number) => touches(doc.lineAt(from).from, doc.lineAt(to).to);
  const isWhole = (from: number, to: number) => from === doc.lineAt(from).from && to === doc.lineAt(to).to;
  const addLines = (from: number, to: number, className: string) => {
    for (let number = doc.lineAt(from).number; number <= doc.lineAt(to).number; number += 1) ranges.push(Decoration.line({ class: className }).range(doc.line(number).from));
  };
  const addBlock = (widget: WidgetType, from: number, to: number) => {
    closed.push({ from, to });
    ranges.push(Decoration.replace({ widget, block: true }).range(from, to));
  };
  const addLink = (from: number, to: number, href: string) => {
    const address = toExternalLink(href);
    if (to > from) ranges.push(Decoration.mark({ class: "fui-mde-link", attributes: address ? { "data-href": address, "data-tooltip": `${address}\nCtrl+Click to Open` } : {} }).range(from, to));
  };
  const withSpace = (to: number) => (state.sliceDoc(to, to + 1) === " " ? to + 1 : to);
  /** Hides a marker with the space after it. */
  const hideMarker = (from: number, to: number) => ranges.push(hidden.range(from, withSpace(to)));
  const hideAlways = (from: number, to: number) => {
    if (to <= from) return;
    ranges.push(hidden.range(from, to));
    atomic.push(hidden.range(from, to));
  };

  /** A list begun right under a line of text only counts as one from its first letter. Until then, it is drawn as what it is about to be. */
  const starting = findStartingItem(state);
  if (starting && isInUse && starting.text.endsWith(" ")) {
    ranges.push(Decoration.line({ class: "fui-mde-item", attributes: { style: "--fui-mde-depth: 1" } }).range(starting.from));
    ranges.push(Decoration.mark({ class: "fui-mde-marker" }).range(starting.from, starting.to));
  }

  syntaxTree(state).iterate({
    enter: (ref) => {
      const { name, from, to } = ref;
      if (name === "Table") {
        if (!touches(from, to) && isWhole(from, to)) {
          const text = state.sliceDoc(from, to);
          if (readTable(text)) {
            addBlock(new TableWidget(text, context), from, to);
            return false;
          }
        }
        addLines(from, to, "fui-mde-source");
        return undefined;
      }

      if (name === "FencedCode") {
        const first = doc.lineAt(from);
        const last = doc.lineAt(to);
        const isOpen = touches(first.from, last.to);
        const isClosed = last.number > first.number && /^[\s>]*(?:`{3,}|~{3,})\s*$/.test(last.text);
        if (!isOpen && isWhole(from, to) && context().loadMermaid && /^\s*(?:`{3,}|~{3,})\s*mermaid(?:\s|$)/i.test(first.text)) {
          addBlock(new DiagramWidget(state.sliceDoc(Math.min(first.to + 1, to), isClosed ? last.from - 1 : to), context), from, to);
          return false;
        }
        closed.push({ from, to });
        addLines(from, to, "fui-mde-codeblock");
        ranges.push(Decoration.line({ class: "fui-mde-codeblock-first" }).range(first.from), Decoration.line({ class: "fui-mde-codeblock-last" }).range(last.from));
        if (!isOpen && isWhole(from, to) && isClosed) {
          for (const line of [first, last]) ranges.push(Decoration.line({ class: "fui-mde-fence" }).range(line.from), hidden.range(line.from, line.to));
        }
        return false;
      }
      if (name === "CodeBlock") {
        closed.push({ from, to });
        addLines(from, to, "fui-mde-source");
        return false;
      }

      if (name === "Blockquote") {
        const text = state.sliceDoc(from, to);
        if (!touches(from, to) && isWhole(from, to) && parseCallout(text.replace(/^[ \t]*>[ \t]?/gm, ""))) {
          addBlock(new CalloutWidget(text, context), from, to);
          return false;
        }
        if (ref.node.parent?.name !== "Blockquote") addLines(from, to, "fui-mde-quote");
        return undefined;
      }
      if (name === "QuoteMark") {
        if (!touchesLines(from, to)) hideMarker(from, to);
        return undefined;
      }

      const heading = /^(ATX|Setext)Heading(\d)$/.exec(name);
      if (heading) {
        // A dash under a line is the start of a list more often than what makes that line a heading.
        if (heading[1] === "Setext" && isInUse && starting !== null && to >= starting.from) return undefined;
        addLines(from, from, `fui-mde-h${heading[2]}`);
        if (!touchesLines(from, to)) {
          for (const mark of ref.node.getChildren("HeaderMark")) {
            if (heading[1] === "ATX" && mark.from === from) hideMarker(mark.from, mark.to);
          }
        }
        return undefined;
      }

      if (name === "HorizontalRule") {
        if (!touchesLines(from, to)) ranges.push(Decoration.replace({ widget: new RuleWidget() }).range(from, to));
        return false;
      }

      const inline = INLINE_MARKS[name];
      if (inline) {
        if (name === "InlineCode") closed.push({ from, to });
        const marks = ref.node.getChildren(inline.mark);
        const isOpen = touches(from, to);
        const [inside, outside] = isOpen || marks.length < 2 ? [from, to] : [marks[0].to, marks[marks.length - 1].from];
        if (outside > inside) ranges.push(Decoration.mark({ class: inline.className }).range(inside, outside));
        if (!isOpen) for (const mark of marks) ranges.push(hidden.range(mark.from, mark.to));
        return undefined;
      }

      if (name === "Link") {
        const marks = ref.node.getChildren("LinkMark");
        const url = ref.node.getChild("URL");
        if (!url || marks.length < 2) return undefined;
        closed.push({ from: marks[1].from, to });
        addLink(marks[0].to, marks[1].from, state.sliceDoc(url.from, url.to));
        if (!touches(from, to)) ranges.push(hidden.range(from, marks[0].to), hidden.range(marks[1].from, to));
        return undefined;
      }
      if (name === "Image") {
        closed.push({ from, to });
        ranges.push(Decoration.mark({ class: "fui-mde-muted" }).range(from, to));
        return false;
      }
      if (name === "Autolink" || (name === "URL" && !/^(?:Link|Image|LinkReference)$/.test(ref.node.parent?.name ?? ""))) {
        closed.push({ from, to });
        const hasAngles = name === "Autolink" && to - from > 2;
        const [start, end] = hasAngles ? [from + 1, to - 1] : [from, to];
        addLink(start, end, state.sliceDoc(start, end));
        if (hasAngles && !touches(from, to)) ranges.push(hidden.range(from, start), hidden.range(end, to));
        return false;
      }

      if (name === "TaskMarker") {
        ranges.push(Decoration.replace({ widget: new TaskWidget(/x/i.test(state.sliceDoc(from, to)), context) }).range(from, withSpace(to)));
        return undefined;
      }
      if (name === "ListMark") {
        const item = ref.node.parent;
        const line = doc.lineAt(from);
        const end = withSpace(to);
        // A lone dash may still become something else, so it only moves once its space is typed.
        if (end === to && touchesLines(from, to)) return undefined;
        let depth = 0;
        for (let parent = item; parent; parent = parent.parent) if (parent.name === "ListItem") depth += 1;
        const isTask = item?.getChild("Task") !== null && item !== null;
        const isBullet = !isTask && /^[-*+]$/.test(state.sliceDoc(from, to)) && !touchesLines(from, to);
        ranges.push(Decoration.line({ class: "fui-mde-item", attributes: { style: `--fui-mde-depth: ${depth}`, ...((isTask || isBullet) && { "data-marker": "drawn" }) } }).range(line.from));
        // Its depth shows as room on the left, so the spaces that make it aren't needed.
        if (state.sliceDoc(line.from, from).trim() === "") hideAlways(line.from, from);
        if (isTask) hideAlways(from, end);
        else if (isBullet) ranges.push(Decoration.replace({ widget: new BulletWidget() }).range(from, end));
        else ranges.push(Decoration.mark({ class: "fui-mde-marker" }).range(from, end));
        return undefined;
      }
      if (name === "Escape" && !touches(from, to)) ranges.push(hidden.range(from, from + 1));
      return undefined;
    },
  });

  const isClosed = (from: number, to: number) => closed.some((range) => from < range.to && to > range.from);
  const { pairs, others } = findTags(state);
  for (const { from, to } of others) if (to > from && !isClosed(from, to)) ranges.push(Decoration.mark({ class: "fui-markdown-tag" }).range(from, to));
  for (const pair of pairs) {
    if (isClosed(pair.openFrom, pair.closeTo)) continue;
    if (pair.closeFrom > pair.openTo) {
      const known = pair.color ? findTextColor(pair.color) : undefined;
      ranges.push(
        Decoration.mark(
          pair.tag !== "span"
            ? { tagName: pair.tag, class: "fui-mde-html" }
            : known
              ? { class: "fui-text-color", attributes: { "data-color": known.id } }
              : { attributes: { style: `color: ${pair.color}` } },
        ).range(pair.openTo, pair.closeFrom),
      );
    }
    const isNear = touches(pair.openFrom, pair.closeTo);
    const open = (isNear ? Decoration.replace({ widget: new TagWidget(pair.label, pair.color) }) : hidden).range(pair.openFrom, pair.openTo);
    const close = hidden.range(pair.closeFrom, pair.closeTo);
    ranges.push(open, close);
    atomic.push(open, close);
  }

  const { mentions } = context();
  if (mentions) {
    const text = doc.toString();
    for (const match of text.matchAll(new RegExp(mentions.source, [...new Set([...mentions.flags, "g"])].join("")))) {
      const to = match.index + match[0].length;
      if (match[0] && !isClosed(match.index, to) && !touches(match.index, to)) {
        ranges.push(Decoration.mark({ class: "fui-mention", attributes: { "data-mention": match[1] ?? match[0] } }).range(match.index, to));
      }
    }
  }
  return { decorations: Decoration.set(ranges, true), atomic: RangeSet.of(atomic, true) };
}

/** Shows Markdown as it will look, and its symbols only around the cursor. */
export function livePreview(context: GetContext): Extension {
  const inUse = StateField.define<boolean>({
    create: () => false,
    update: (value, transaction) => transaction.effects.reduce((next, effect) => (effect.is(setInUse) ? effect.value : next), value),
  });
  const field = StateField.define<Preview>({
    create: (state) => build(state, context, false),
    update: (value, transaction) => {
      const isSame = transaction.startState.field(inUse) === transaction.state.field(inUse) && !transaction.docChanged && !transaction.selection && !transaction.reconfigured && syntaxTree(transaction.startState) === syntaxTree(transaction.state);
      return isSame ? value : build(transaction.state, context, transaction.state.field(inUse));
    },
    provide: (self) => [EditorView.decorations.from(self, (value) => value.decorations), EditorView.atomicRanges.of((view) => view.state.field(self).atomic)],
  });
  return [inUse, field];
}
