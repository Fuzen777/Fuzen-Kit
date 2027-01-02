import { syntaxTree } from "@codemirror/language";
import { RangeSet, StateEffect, StateField, type EditorState, type Extension, type Line, type Range } from "@codemirror/state";
import { BlockWrapper, Decoration, EditorView, WidgetType, type DecorationSet } from "@codemirror/view";
import { resolveCalloutKind } from "../core/callout.js";
import { ICONS } from "../core/icons.js";
import { findTextColor } from "../markdown/colors.js";
import { drawDiagram } from "../markdown/diagrams.js";
import { toExternalLink } from "../markdown/links.js";
import { keepDiagramReadable, isDarkTheme } from "../markdown/MarkdownView.js";
import { tokenizeCode } from "../markdown/highlight.js";
import { nameCallout } from "../markdown/render.js";
import { codeOffset, findCallout, quoteDepth, quoteLength, readCalloutBlock, readCode, readCodeBlock, type CalloutBlock } from "./blocks.js";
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

/** The icon of a callout, which opens the menu of kinds, with its name while it has no title of its own. */
class CalloutIconWidget extends WidgetType {
  constructor(
    readonly kind: string,
    readonly hasTitle: boolean,
    readonly context: GetContext,
  ) {
    super();
  }
  override eq(other: CalloutIconWidget) {
    return other.kind === this.kind && other.hasTitle === this.hasTitle;
  }
  override toDOM(view: EditorView) {
    const root = document.createElement("span");
    root.className = "fui-mde-callout-start";
    const button = document.createElement("button");
    button.type = "button";
    button.tabIndex = -1;
    button.className = "fui-mde-callout-icon";
    button.disabled = this.context().isDisabled;
    button.setAttribute("aria-label", `Change the Callout: ${resolveCalloutKind(this.kind).title}`);
    button.dataset.tooltip = "Change the Callout";
    button.innerHTML = resolveCalloutKind(this.kind).icon;
    button.addEventListener("mousedown", (event) => event.preventDefault());
    button.addEventListener("click", (event) => {
      event.preventDefault();
      this.context().openCallouts(button, view.posAtDOM(root));
    });
    root.append(button);
    if (!this.hasTitle) {
      const name = document.createElement("span");
      name.className = "fui-mde-callout-name";
      name.textContent = nameCallout(this.kind);
      root.append(name);
    }
    return root;
  }
  override ignoreEvent(event: Event) {
    return event.target instanceof Element && event.target.closest("button") !== null;
  }
}

/** Opens or closes a callout that folds, without changing the text. */
class FoldWidget extends WidgetType {
  constructor(
    readonly isShut: boolean,
    readonly from: number,
  ) {
    super();
  }
  override eq(other: FoldWidget) {
    return other.isShut === this.isShut && other.from === this.from;
  }
  override toDOM(view: EditorView) {
    const button = document.createElement("button");
    button.type = "button";
    button.tabIndex = -1;
    button.className = "fui-mde-callout-fold";
    button.setAttribute("aria-label", this.isShut ? "Unfold" : "Fold");
    button.setAttribute("aria-expanded", String(!this.isShut));
    button.innerHTML = ICONS.chevronRight;
    button.addEventListener("mousedown", (event) => event.preventDefault());
    button.addEventListener("click", (event) => {
      event.preventDefault();
      const title = view.state.doc.lineAt(this.from);
      const callout = findCallout(view.state);
      // The cursor can't stay in what is being folded.
      const isInside = !this.isShut && callout !== null && callout.from >= this.from && view.state.selection.main.head > title.to;
      view.dispatch({ effects: setShut.of({ from: this.from, isShut: !this.isShut }), ...(isInside && { selection: { anchor: title.to } }) });
    });
    return button;
  }
  override ignoreEvent() {
    return true;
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
    /** What each line has before it, in a callout. */
    readonly prefix: string,
    readonly context: GetContext,
  ) {
    super();
  }
  override eq(other: TableWidget) {
    return other.text === this.text && other.prefix === this.prefix;
  }
  override toDOM(view: EditorView) {
    return new TableView(view, this.context, this.prefix, this.text, readTable(this.text)!).root;
  }
  override updateDOM(element: HTMLElement) {
    const table = findTableView(element);
    if (table?.prefix !== this.prefix) return false;
    table.update(this.text, readTable(this.text)!);
    return true;
  }
  override destroy(element: HTMLElement) {
    findTableView(element)?.destroy();
  }
  override ignoreEvent() {
    return true;
  }
}

/** What the user set for one callout or code block, by where it starts. Nothing of it is written in the text. */
interface Looks {
  /** Callouts shut or opened by hand. */
  shut: ReadonlyMap<number, boolean>;
  numbered: ReadonlyMap<number, boolean>;
  scrolling: ReadonlyMap<number, boolean>;
}

interface Preview {
  decorations: DecorationSet;
  /** The frames around code blocks and callouts. */
  frames: RangeSet<BlockWrapper>;
  callouts: readonly CalloutBlock[];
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

const setShut = StateEffect.define<{ from: number; isShut: boolean }>();
export const setCodeLook = StateEffect.define<{ from: number; look: "numbered" | "scrolling"; isOn: boolean }>();

function findStartingItem({ doc, selection }: EditorState): Line | null {
  const line = doc.lineAt(selection.main.head);
  if (line.number === 1 || !/^(?:[-*+]|1[.)]) ?$/.test(line.text)) return null;
  return /^\s*$|^\s*(?:[-*+>|#]|\d+[.)]\s|`{3}|~{3})/.test(doc.line(line.number - 1).text) ? null : line;
}

function build(state: EditorState, context: GetContext, isInUse: boolean, looks: Looks): Preview {
  const ranges: Range<Decoration>[] = [];
  const atomic: Range<Decoration>[] = [];
  /** Code, addresses and everything drawn as a whole, where a mention is only text. */
  const closed: { from: number; to: number }[] = [];
  const frames: Range<BlockWrapper>[] = [];
  const callouts: CalloutBlock[] = [];
  /** The text of callouts that are folded. */
  const shut: { from: number; to: number }[] = [];
  const { doc } = state;
  const touches = (from: number, to: number) => isInUse && state.selection.ranges.some((range) => range.to >= from && range.from <= to);
  const touchesLines = (from: number, to: number) => touches(doc.lineAt(from).from, doc.lineAt(to).to);
  /** The start of a line's own text, after the quotes around it. */
  const textStart = (line: Line, depth: number) => line.from + quoteLength(line.text, depth);
  /** Whether nothing else is on the lines of a node, and all of them have the same quotes before them. */
  const readWhole = (from: number, to: number, depth: number): { prefix: string; text: string } | null => {
    const first = doc.lineAt(from);
    if (from !== textStart(first, depth) || to !== doc.lineAt(to).to) return null;
    const prefix = first.text.slice(0, from - first.from);
    const lines = state.sliceDoc(first.from, to).split("\n");
    return lines.every((line) => line.startsWith(prefix) && quoteLength(line, depth) === prefix.length) ? { prefix, text: lines.map((line) => line.slice(prefix.length)).join("\n") } : null;
  };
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
      if (shut.some((range) => from >= range.from && to <= range.to)) return false;
      if (name === "Table") {
        const whole = touches(from, to) ? null : readWhole(from, to, quoteDepth(ref.node));
        if (whole && readTable(whole.text)) {
          addBlock(new TableWidget(whole.text, whole.prefix, context), from - whole.prefix.length, to);
          return false;
        }
        addLines(from, to, "fui-mde-source");
        return undefined;
      }

      if (name === "FencedCode") {
        closed.push({ from, to });
        const block = readCodeBlock(state, ref.node);
        // Still being typed: the ``` are needed, and there is no end to draw a frame to.
        if (!block) {
          addLines(from, to, "fui-mde-source");
          return false;
        }
        const code = readCode(state, block);
        if (!touches(block.first.from, block.last.to) && context().loadMermaid && /^mermaid$/i.test(block.language)) {
          addBlock(new DiagramWidget(code, context), block.first.from, block.last.to);
          return false;
        }
        const lines = block.last.number - block.first.number - 1;
        frames.push(
          BlockWrapper.create({
            tagName: "div",
            attributes: {
              class: "fui-code fui-mde-codeframe fui-scroll",
              ...(lines > 99 && { "data-digits": String(Math.min(5, String(lines).length)) }),
              ...(lines > 1 && (looks.numbered.get(block.first.from) ?? context().lineNumbers) && { "data-numbers": "true" }),
              ...(looks.scrolling.get(block.first.from) && { "data-scrolls": "true" }),
            },
          }).range(block.first.from, block.last.to),
        );
        // The ``` are the room above and under the code. Typing one just now, the cursor is still on it.
        for (const fence of [block.first, block.last]) {
          ranges.push(Decoration.line({ class: touches(fence.from, fence.to) ? "fui-mde-source" : "fui-mde-fence" }).range(fence.from));
          if (!touches(fence.from, fence.to) && fence.to > fence.from) ranges.push(hidden.range(fence.from, fence.to));
        }
        atomic.push(hidden.range(Math.max(0, block.first.from - 1), block.codeFrom), hidden.range(block.codeTo, Math.min(doc.length, block.last.to + 1)));
        const tokens = tokenizeCode(code, block.language);
        let index = 0;
        let codeAt = 0;
        for (let number = 1; number <= lines; number += 1) {
          const line = doc.line(block.first.number + number);
          const start = line.from + codeOffset(line.text, block);
          ranges.push(Decoration.line({ class: "fui-code-line", attributes: { "data-line": String(number) } }).range(line.from));
          hideAlways(line.from, start);
          const end = codeAt + line.to - start;
          while (index < tokens.length && tokens[index].from < end) {
            const token = tokens[index];
            const [tokenFrom, tokenTo] = [Math.max(token.from, codeAt), Math.min(token.to, end)];
            if (tokenTo > tokenFrom) ranges.push(Decoration.mark({ class: `fui-code-${token.kind}` }).range(start + tokenFrom - codeAt, start + tokenTo - codeAt));
            if (token.to > end) break;
            index += 1;
          }
          codeAt = end + 1;
        }
        return false;
      }
      if (name === "CodeBlock") {
        closed.push({ from, to });
        addLines(from, to, "fui-mde-source");
        return false;
      }

      if (name === "Blockquote") {
        const callout = readCalloutBlock(state, ref.node);
        if (!callout) {
          const { parent } = ref.node;
          if (parent?.name !== "Blockquote" || readCalloutBlock(state, parent)) addLines(from, to, "fui-mde-quote");
          return undefined;
        }
        callouts.push(callout);
        const { title, depth, kind, fold, markFrom, titleFrom } = callout;
        const end = doc.lineAt(to);
        const hasBody = end.number > title.number;
        const isShut = hasBody && fold !== "" && (looks.shut.get(title.from) ?? (fold === "-" && !touches(title.from, end.to)));
        frames.push(
          BlockWrapper.create({
            tagName: "div",
            attributes: { class: "fui-callout fui-mde-callout", "data-tone": resolveCalloutKind(kind).tone, ...(!hasBody && { "data-inline": "true" }) },
            rank: Math.max(1, 60 - depth),
          }).range(title.from, Math.max(end.to, title.from + 1)),
        );
        ranges.push(Decoration.line({ class: "fui-callout-title" }).range(title.from));
        const mark = Decoration.replace({ widget: new CalloutIconWidget(kind, titleFrom < title.to, context) }).range(title.from, titleFrom);
        ranges.push(mark);
        atomic.push(mark, ...(title.from > 0 ? [hidden.range(title.from - 1, titleFrom)] : []));
        closed.push({ from: markFrom, to: titleFrom });
        if (fold && hasBody) ranges.push(Decoration.widget({ widget: new FoldWidget(isShut, title.from), side: 1 }).range(title.to));
        if (isShut) {
          const body = doc.line(title.number + 1);
          ranges.push(Decoration.replace({ block: true }).range(body.from, end.to));
          atomic.push(hidden.range(title.to, end.to));
          closed.push({ from: body.from, to: end.to });
          shut.push({ from: body.from, to: end.to });
        }
        return undefined;
      }
      if (name === "QuoteMark") {
        const line = doc.lineAt(from);
        const callout = [...callouts].reverse().find((around) => around.from <= from && doc.lineAt(around.to).to >= to);
        const level = line.text.slice(0, from - line.from).split(">").length - 1;
        if (callout && level < callout.depth) {
          // Its title's marks went with the icon.
          if (line.number !== callout.title.number) {
            hideAlways(from, withSpace(to));
            // The cursor goes from the end of a line to the text of the next, never before its symbols.
            atomic.push(hidden.range(line.from - 1, withSpace(to)));
          }
        } else if (!touchesLines(from, to)) hideMarker(from, to);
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
        const start = textStart(line, quoteDepth(ref.node));
        if (state.sliceDoc(start, from).trim() === "") hideAlways(start, from);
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
  return { decorations: Decoration.set(ranges, true), frames: BlockWrapper.set(frames, true), callouts, atomic: RangeSet.of(atomic, true) };
}

/** Shows Markdown as it will look, and its symbols only around the cursor. */
export function livePreview(context: GetContext): Extension {
  const inUse = StateField.define<boolean>({
    create: () => false,
    update: (value, transaction) => transaction.effects.reduce((next, effect) => (effect.is(setInUse) ? effect.value : next), value),
  });
  const looks = StateField.define<Looks>({
    create: () => ({ shut: new Map(), numbered: new Map(), scrolling: new Map() }),
    update: (value, transaction) => {
      let next = value;
      if (transaction.docChanged) {
        const move = (map: ReadonlyMap<number, boolean>) => new Map([...map].map(([from, isOn]) => [transaction.changes.mapPos(from, 1), isOn] as const));
        next = { shut: move(next.shut), numbered: move(next.numbered), scrolling: move(next.scrolling) };
      }
      for (const effect of transaction.effects) {
        if (effect.is(setShut)) next = { ...next, shut: new Map(next.shut).set(effect.value.from, effect.value.isShut) };
        if (effect.is(setCodeLook)) next = { ...next, [effect.value.look]: new Map(next[effect.value.look]).set(effect.value.from, effect.value.isOn) };
      }
      return next;
    },
  });
  const field = StateField.define<Preview>({
    create: (state) => build(state, context, false, state.field(looks)),
    update: (value, transaction) => {
      const { startState, state } = transaction;
      const isSame = startState.field(inUse) === state.field(inUse) && startState.field(looks) === state.field(looks) && !transaction.docChanged && !transaction.selection && !transaction.reconfigured && syntaxTree(startState) === syntaxTree(state);
      return isSame ? value : build(state, context, state.field(inUse), state.field(looks));
    },
    provide: (self) => [
      EditorView.decorations.from(self, (value) => value.decorations),
      EditorView.blockWrappers.from(self, (value) => value.frames),
      EditorView.atomicRanges.of((view) => view.state.field(self).atomic),
    ],
  });
  return [inUse, looks, field];
}
