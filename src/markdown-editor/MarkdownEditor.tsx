import { defaultKeymap, history, historyKeymap, indentLess, indentMore } from "@codemirror/commands";
import { syntaxTree } from "@codemirror/language";
import { Annotation, Compartment, EditorState, Prec, Transaction } from "@codemirror/state";
import { EditorView, keymap, placeholder as placeholderText } from "@codemirror/view";
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type MouseEvent, type ReactNode, type Ref } from "react";
import { createPortal } from "react-dom";
import { TEXT_COLORS, textColorTag, type TextColor } from "../markdown/colors.js";
import { CodeBar, useHoveredBlock } from "../markdown/CodeBar.js";
import type { LoadMermaid } from "../markdown/diagrams.js";
import { CODE_LANGUAGES, findCodeLanguage } from "../markdown/highlight.js";
import { toExternalLink } from "../markdown/links.js";
import { ContextMenu, type ReactContextMenuEntry } from "../react/ContextMenu.js";
import { Select } from "../react/Select.js";
import { readCell, writeCell, type EditorContext, type TableCellField } from "./context.js";
import { blockEditing, findCallout, findCodeBlock, linePrefix, quoteLength, readCode } from "./blocks.js";
import { CalloutMenu, listCallouts } from "./CalloutMenu.js";
import { insertTable, isNewLine, linkSelection, listApplied, removePair, setCallout, setCodeLanguage, TABLE_TEMPLATE, toggleCalloutFold, unwrapCallout, type Edit } from "./edits.js";
import { EDITOR_ICONS } from "./icons.js";
import { markdownSupport } from "./language.js";
import { applyToOriginal, minimalChange, toEditorText } from "./lineEndings.js";
import { livePreview, setCodeLook, setInUse, setPressing } from "./livePreview.js";
import { findTableView, goAfterTable } from "./tableView.js";
import { findTags } from "./tags.js";
import { listHeadings, Toolbar, type ToolbarActions } from "./Toolbar.js";
import { EDITS, HOVER_TOOLS, readShortcut, TEXT_TOOLS, setTextColor, toggleHighlight, toggleLines, TOOLS, type ToolId } from "./tools.js";

export type MarkdownToolbar = "fixed" | "hover" | "both" | "none";

export interface MentionOption {
  id: string;
  label: ReactNode;
  detail?: ReactNode;
  /** Options of the same group follow each other, under its name. */
  group?: string;
}

export interface EditorMentions {
  /** Finds mentions in the text. Its first group is the item's ID. Keep it outside the component. */
  pattern: RegExp;
  /** What to offer once `@` is typed, best first. */
  suggest?: (query: string) => readonly MentionOption[];
}

/** For an app's own buttons: changes the text, and keeps the cursor and Undo right. */
export interface MarkdownEditorHandle {
  focus: () => void;
  /** Receives the text and what is selected, and returns both after the change. */
  change: (edit: (text: string, from: number, to: number) => { text: string; from: number; to: number }) => void;
}

export interface MarkdownEditorProps {
  value: string;
  onChange: (next: string) => void;
  /** `fixed` floats over the lower edge while the field is in use, `hover` shows over selected text. Default `hover`. */
  toolbar?: MarkdownToolbar;
  /** What the hover toolbar shows. The other ways to format text are behind its … button. */
  hoverTools?: readonly ToolId[];
  /** Buttons of the app's own, at the end of the fixed toolbar. `cursor` is where the cursor is in the text. */
  toolbarEnd?: (editor: MarkdownEditorHandle, state: { text: string; cursor: number }) => ReactNode;
  /** One line of text with inline formatting. Enter leaves the field, and line breaks become spaces. */
  singleLine?: boolean;
  /** Lines shown before it scrolls. Default 5. */
  rows?: number;
  /** Grows with its text, without a limit. */
  autoHeight?: boolean;
  minHeight?: string;
  maxHeight?: string;
  placeholder?: string;
  ariaLabel?: string;
  disabled?: boolean;
  invalid?: boolean;
  autoFocus?: boolean;
  mentions?: EditorMentions;
  onOpenMention?: (id: string) => void;
  onHoverMention?: (mention: { id: string; element: HTMLElement } | null) => void;
  /** Opens a web or mail address, on Ctrl+Click. Without it, a new browser window does. */
  onOpenLink?: (href: string) => void;
  /** Starts with the lines of code blocks numbered. Each block's bar can change it. */
  lineNumbers?: boolean;
  /** Draws `mermaid` code blocks, such as `() => import("mermaid")`. */
  loadMermaid?: LoadMermaid;
  /** Ctrl+Enter. */
  onSubmit?: () => void;
  /** Escape, once no list or menu is open. Without it, Escape goes on to what is around the field. */
  onEscape?: () => void;
  onFocus?: () => void;
  /** Once the field, its toolbars and its menus are all left. */
  onBlur?: () => void;
  className?: string;
  ref?: Ref<MarkdownEditorHandle>;
}

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

interface Menu {
  x: number;
  y: number;
  items: readonly ReactContextMenuEntry[];
  find?: string;
  onClose?: () => void;
}

interface MentionQuery {
  from: number;
  to: number;
  query: string;
  at: Box;
}

/** The editor as React sees it: drawn again each time its state changes. */
class EditorStore {
  private view: EditorView | null = null;
  private readonly listeners = new Set<() => void>();

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  read = (): EditorState | null => this.view?.state ?? null;

  connect(view: EditorView | null) {
    this.view = view;
    this.notify();
  }
  notify() {
    for (const listener of this.listeners) listener();
  }

  /** The code block a frame was drawn for. */
  codeBlockOf(frame: HTMLElement | null) {
    if (!this.view || !frame?.isConnected) return null;
    const { state } = this.view;
    return findCodeBlock(state, state.doc.lineAt(this.view.posAtDOM(frame)).to);
  }
}

/** Stays the same for the whole life of an editor, and always uses its latest render. */
class EditorHandle implements MarkdownEditorHandle {
  private apply: (edit: Edit) => void = () => {};
  focus = () => {};

  connect(focus: () => void, apply: (edit: Edit) => void) {
    this.focus = focus;
    this.apply = apply;
  }

  change: MarkdownEditorHandle["change"] = (edit) =>
    this.apply((state) => {
      const before = state.doc.toString();
      const { text, from, to } = edit(before, state.selection.main.from, state.selection.main.to);
      return { changes: minimalChange(before, text) ?? [], selection: { anchor: from, head: to }, scrollIntoView: true, userEvent: "input" };
    });
}

const LINE_HEIGHT = 23;
const NOTHING_APPLIED: ReadonlySet<string> = new Set();
const CODE = ".fui-mde-codeframe";
const EDGE_GAP = 8;
/** Kept clear above, since the title bar's own window takes the clicks over Maximize. */
const TITLE_BAR = 44;
/** A change that comes from `value`, not from the user. */
const fromOutside = Annotation.define<boolean>();

/** The color last used, for every editor of the app. */
let lastColor: TextColor = TEXT_COLORS[0];

/** The space at the end of what scrolls around the field, which a sticky toolbar stays above. */
function readPaddingAround(field: HTMLElement): number {
  for (let parent = field.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
    const { overflowY, paddingBottom } = getComputedStyle(parent);
    if (overflowY === "auto" || overflowY === "scroll") return parseFloat(paddingBottom) || 0;
  }
  return 0;
}

/** Keeps a field on one line while the user edits it. Text saved with several lines is left as it is. */
const oneLine = EditorState.transactionFilter.of((transaction) => {
  if (!transaction.docChanged || transaction.annotation(fromOutside) || transaction.newDoc.lines <= transaction.startState.doc.lines) return transaction;
  const folds = [...transaction.newDoc.toString().matchAll(/[ \t]*\n\s*/g)].map((match) => ({ from: match.index, to: match.index + match[0].length, insert: " " }));
  return [transaction, { changes: folds, sequential: true }];
});

/** Backspace beside a hidden tag takes the tag and its end away together, never half of them. */
function deleteTagBeside(side: "before" | "after") {
  return (view: EditorView): boolean => {
    const { main } = view.state.selection;
    if (!main.empty) return false;
    const pair = findTags(view.state).pairs.find((tag) => (side === "before" ? tag.openTo === main.head : tag.closeFrom === main.head));
    if (!pair) return false;
    view.dispatch({ changes: removePair(pair), userEvent: "delete" });
    return true;
  };
}

function isInList(state: EditorState): boolean {
  return /^(?:[ \t]*>)*[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]/.test(state.doc.lineAt(state.selection.main.head).text);
}

function locate(view: EditorView, from: number, to: number): Box | null {
  const start = view.coordsAtPos(from, 1);
  const end = view.coordsAtPos(to, -1);
  if (!start || !end) return null;
  const field = view.scrollDOM.getBoundingClientRect();
  if (end.bottom < field.top || start.top > field.bottom) return null;
  const isOneLine = Math.abs(start.top - end.top) < 2;
  return {
    left: isOneLine ? start.left : field.left,
    right: isOneLine ? end.right : field.right,
    top: Math.max(start.top, field.top),
    bottom: Math.min(end.bottom, field.bottom),
  };
}

function readMentionQuery(view: EditorView): MentionQuery | null {
  const { state } = view;
  const { main } = state.selection;
  if (!main.empty) return null;
  const line = state.doc.lineAt(main.head);
  const match = /(?:^|[\s([{"'.,;:])@([A-Za-z0-9_-]*)$/.exec(line.text.slice(0, main.head - line.from));
  if (!match || /Code/.test(syntaxTree(state).resolveInner(main.head, -1).name)) return null;
  const from = main.head - match[1].length - 1;
  const at = locate(view, from, main.head);
  return at && { from, to: main.head, query: match[1], at };
}

/**
 * Markdown edited as it will look: symbols only show around the cursor, tables are edited in place, and only what
 * is changed is rewritten.
 */
export function MarkdownEditor({
  value,
  onChange,
  toolbar = "hover",
  hoverTools = HOVER_TOOLS,
  toolbarEnd,
  singleLine = false,
  rows = 5,
  autoHeight = false,
  minHeight,
  maxHeight,
  placeholder = "",
  ariaLabel,
  disabled = false,
  invalid = false,
  autoFocus = false,
  mentions,
  onOpenMention,
  onHoverMention,
  onOpenLink,
  loadMermaid,
  lineNumbers = false,
  onSubmit,
  onEscape,
  onFocus,
  onBlur,
  className,
  ref,
}: MarkdownEditorProps) {
  const root = useRef<HTMLDivElement>(null);
  const well = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const fixedBar = useRef<HTMLDivElement>(null);
  const hoverBar = useRef<HTMLDivElement>(null);
  const mentionList = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const hovered = useRef<HTMLElement | null>(null);
  /** The text as the app holds it, with its own line endings. */
  const original = useRef(value);
  const pressedOutsideAt = useRef(0);

  const [store] = useState(() => new EditorStore());
  const editorState = useSyncExternalStore(store.subscribe, store.read, () => null);
  const [isActive, setIsActive] = useState(false);
  const [applied, setApplied] = useState<ReadonlySet<string>>(new Set());
  const [cursor, setCursor] = useState(0);
  const [selected, setSelected] = useState<Box | null>(null);
  const [newLine, setNewLine] = useState<{ left: number; top: number; isEdge: boolean } | null>(null);
  const [cell, setCell] = useState<TableCellField | null>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [color, setColor] = useState(lastColor);
  const [query, setQuery] = useState<MentionQuery | null>(null);
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);
  const [highlighted, setHighlighted] = useState(0);
  /** The cursor is in the text, not in a table's cell. A menu or a toolbar doesn't change it. */
  const [isInText, setIsInText] = useState(false);
  const [isPaletteOpen, setIsPaletteOpen] = useState(false);
  /** What the menu of callouts is open under. */
  const [calloutAnchor, setCalloutAnchor] = useState<HTMLElement | null>(null);
  const codeBar = useRef<HTMLDivElement>(null);
  const [hoveredCode, setHoveredCode] = useHoveredBlock(host, codeBar, CODE);
  const [cursorCode, setCursorCode] = useState<HTMLElement | null>(null);
  /** Where the block that is pointed at starts, to find it again once it is drawn anew. */
  const hoveredCodeAt = useRef(0);

  const hasFixed = (toolbar === "fixed" || toolbar === "both") && !disabled;
  const hasHover = (toolbar === "hover" || toolbar === "both") && !disabled;
  const offered = useMemo(() => (singleLine ? TOOLS.filter(({ id }) => TEXT_TOOLS.includes(id)) : TOOLS), [singleLine]);

  const suggestions = useMemo(() => (query && query.from !== dismissedAt ? (mentions?.suggest?.(query.query) ?? []) : []), [query, dismissedAt, mentions]);
  const highlightedIndex = Math.min(highlighted, suggestions.length - 1);

  const [compartments] = useState(() => ({ editable: new Compartment(), placeholder: new Compartment(), label: new Compartment(), margins: new Compartment() }));

  /** After a menu or the palette, unless it closed because something else was clicked. */
  const returnToText = useCallback(() => {
    if (performance.now() - pressedOutsideAt.current > 150) view.current?.focus();
  }, []);

  const closeMenu = () => {
    setMenu(null);
    if (!menu?.onClose) returnToText();
    else if (performance.now() - pressedOutsideAt.current > 150) menu.onClose();
  };

  const apply = (edit: Edit) => {
    const editor = view.current;
    if (!editor || disabled) return;
    if (cell) {
      const state = readCell(cell);
      const change = edit(state);
      if (!change) return;
      writeCell(cell, state.update(change).state);
      setApplied(listApplied(readCell(cell)));
      return;
    }
    const change = edit(editor.state);
    if (change) editor.dispatch(change);
    editor.focus();
  };

  const addTable = () => {
    const editor = view.current;
    const change = editor && insertTable(editor.state);
    if (!editor || !change) return;
    editor.dispatch(change);
    const start = editor.state.selection.main.anchor;
    const prefix = linePrefix(editor.state);
    editor.dispatch(goAfterTable(editor.state.doc, start + TABLE_TEMPLATE.replaceAll("\n", `\n${prefix}`).length, prefix));
    const element = [...editor.contentDOM.querySelectorAll<HTMLElement>(".fui-mde-table")].find((table) => editor.posAtDOM(table) === start - prefix.length);
    if (element) findTableView(element)?.edit({ row: 0, column: 0 });
    else editor.focus();
  };

  const run = (tool: ToolId, level = 2) => {
    if ((singleLine || cell) && !TEXT_TOOLS.includes(tool)) return;
    // Formatting would only add symbols to code.
    if (!cell && tool !== "codeblock" && view.current && findCodeBlock(view.current.state)) return;
    if (tool === "table") addTable();
    else if (tool === "heading") apply(toggleLines("heading", level));
    else if (tool === "color") apply(setTextColor(textColorTag(color)));
    else apply(EDITS[tool]);
  };

  const openMenu = (at: { x: number; y: number }, items: readonly ReactContextMenuEntry[], find?: string) => setMenu({ ...at, items, find });

  const openInsertMenu = (at: { x: number; y: number }, hasSlash: boolean) => {
    const insert = (action: () => void) => () => {
      const editor = view.current;
      if (!editor) return;
      if (hasSlash && isNewLine(editor.state, "/")) {
        const line = editor.state.doc.lineAt(editor.state.selection.main.head);
        editor.dispatch({ changes: { from: line.from + quoteLength(line.text, findCallout(editor.state)?.depth ?? 0), to: line.to } });
      }
      action();
    };
    const items = TOOLS.filter(({ id }) => !TEXT_TOOLS.includes(id)).flatMap((tool): ReactContextMenuEntry[] => [
      ...(tool.id === "quote" ? [{ type: "separator" } as const] : []),
      {
        id: tool.id,
        label: tool.label,
        icon: tool.icon,
        ...(tool.id === "heading"
          ? { submenu: listHeadings({ applied: new Set(), run: (_, level) => insert(() => run("heading", level))() }) }
          : tool.id === "callout"
            ? { submenu: listCallouts((kind) => insert(() => apply(setCallout(kind)))()) }
            : { onSelect: insert(() => run(tool.id)) }),
      },
    ]);
    openMenu(at, items, "Find Something to Insert");
  };

  const pickMention = (option: MentionOption) => {
    const editor = view.current;
    if (!editor || !query) return;
    // Typing goes on while the list is being drawn, so the end is where the cursor is now.
    const to = Math.max(query.to, editor.state.selection.main.head);
    const after = editor.state.sliceDoc(to, to + 1);
    const text = `@${option.id}${after === "" || !/[\s.,;:!?)\]]/.test(after) ? " " : ""}`;
    editor.dispatch({ changes: { from: query.from, to, insert: text }, selection: { anchor: query.from + text.length }, scrollIntoView: true, userEvent: "input.complete" });
    setQuery(null);
    editor.focus();
  };

  const [handle] = useState(() => new EditorHandle());
  useLayoutEffect(() => {
    handle.connect(() => view.current?.focus(), apply);
  });
  useImperativeHandle(ref, () => handle, [handle]);

  const enterToolbar = (): boolean => {
    const button = (hoverBar.current ?? fixedBar.current)?.querySelector<HTMLButtonElement>("button:not(:disabled)");
    button?.focus();
    return button !== undefined && button !== null;
  };

  const onKey = (event: KeyboardEvent): boolean => {
    if (suggestions.length > 0) {
      const move = { ArrowDown: 1, ArrowUp: -1 }[event.key];
      if (move) setHighlighted((highlightedIndex + move + suggestions.length) % suggestions.length);
      else if (event.key === "Enter" || event.key === "Tab") pickMention(suggestions[highlightedIndex]);
      else if (event.key === "Escape") setDismissedAt(query?.from ?? null);
      if (move || ["Enter", "Tab", "Escape"].includes(event.key)) {
        event.preventDefault();
        event.stopPropagation();
        return true;
      }
    }
    if (event.key === "Escape" && onEscape) {
      event.preventDefault();
      event.stopPropagation();
      onEscape();
      return true;
    }
    if (event.key === "Enter" && !event.isComposing) {
      if ((event.ctrlKey || event.metaKey) && onSubmit) {
        event.preventDefault();
        event.stopPropagation();
        onSubmit();
        return true;
      }
      if (singleLine) {
        event.preventDefault();
        view.current?.contentDOM.blur();
        return true;
      }
    }
    return onShortcut(event);
  };

  const onShortcut = (event: KeyboardEvent): boolean => {
    if (event.altKey && event.keyCode === 121 && enterToolbar()) {
      event.preventDefault();
      event.stopPropagation();
      return true;
    }
    const shortcut = readShortcut(event);
    if (!shortcut || disabled) return false;
    event.preventDefault();
    event.stopPropagation();
    run(shortcut.tool, shortcut.level);
    return true;
  };

  /** What the editor outside React calls, always as of the last render. */
  const current = useRef({ onKey, onChange, onDrawn: (_editor: EditorView) => {}, onUpdate: (_isTyped: boolean) => {}, onTextFocus: () => {}, context: null as EditorContext | null });
  const context: EditorContext = {
    mentions: mentions?.pattern,
    loadMermaid,
    isDisabled: disabled,
    openMenu: (at, items, onClose) => {
      setIsInText(false);
      setMenu({ ...at, items, onClose });
    },
    openCallouts: (anchor, position) => {
      const editor = view.current;
      if (!editor) return;
      // The menu works on the callout the cursor is in.
      editor.dispatch({ selection: { anchor: editor.state.doc.lineAt(position).to } });
      editor.focus();
      setCalloutAnchor(anchor);
    },
    lineNumbers,
    onCell: (next) => {
      setCell(next);
      if (next) setIsInText(false);
    },
    onCellKey: onShortcut,
  };
  /** Finds the frames of code blocks again, since a change draws them anew. At once, so their bar never blinks. */
  const onDrawn = (editor: EditorView) => {
    const { state } = editor;
    const frameOf = (code: ReturnType<typeof findCodeBlock>) => {
      if (!code) return null;
      const { node } = editor.domAtPos(code.codeFrom);
      return (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>(CODE) ?? null;
    };
    setCursorCode(frameOf(findCodeBlock(state)));
    if (hoveredCode?.isConnected) hoveredCodeAt.current = editor.posAtDOM(hoveredCode);
    else if (hoveredCode) setHoveredCode(frameOf(findCodeBlock(state, state.doc.lineAt(Math.min(hoveredCodeAt.current, state.doc.length)).to)));
  };
  const onUpdate = (isTyped: boolean) => {
    const editor = view.current;
    if (!editor) return;
    setApplied(listApplied(editor.state));
    setCursor(editor.state.selection.main.head);
    editor.requestMeasure({
      key: current,
      read: () => {
        const { main } = editor.state.selection;
        const outer = root.current?.getBoundingClientRect();
        const caret = main.empty && !singleLine && isNewLine(editor.state) ? locate(editor, main.head, main.head) : null;
        const isEdge = editor.state.doc.length === 0 && placeholder !== "";
        return {
          selected: main.empty ? null : locate(editor, main.from, main.to),
          newLine: caret && outer ? { left: caret.left - outer.left + 8, top: caret.top - outer.top + (caret.bottom - caret.top) / 2, isEdge } : null,
          query: mentions?.suggest ? readMentionQuery(editor) : null,
          slash: isTyped && !singleLine && isNewLine(editor.state, "/") ? locate(editor, main.head, main.head) : null,
        };
      },
      write: (next) => {
        setSelected(next.selected);
        setNewLine(next.newLine);
        setQuery(next.query);
        if (!next.query) setDismissedAt(null);
        if (next.slash) openInsertMenu({ x: next.slash.left, y: next.slash.bottom + 4 }, true);
      },
    });
  };
  useLayoutEffect(() => {
    current.current = { onKey, onChange, onDrawn, onUpdate, onTextFocus: () => setIsInText(true), context };
  });

  useEffect(() => {
    const parent = host.current;
    if (!parent) return;
    const getContext = () => current.current.context!;
    let isPressing = false;
    const editor = new EditorView({
      parent,
      state: EditorState.create({
        doc: toEditorText(original.current),
        extensions: [
          Prec.highest(
            EditorView.domEventHandlers({
              keydown: (event) => current.current.onKey(event),
              focus: () => current.current.onTextFocus(),
              paste: (event, target) => {
                const change = linkSelection(target.state, event.clipboardData?.getData("text/plain") ?? "");
                if (!change || target.state.readOnly) return false;
                event.preventDefault();
                target.dispatch(change);
                return true;
              },
              mousedown: (event, target) => {
                isPressing = event.button === 0;
                if (isPressing) target.dispatch({ effects: setPressing.of(true) });
                // Opening a link must not move the cursor into it.
                return (event.ctrlKey || event.metaKey) && event.target instanceof Element && event.target.closest("a[href], [data-href], [data-mention]") !== null;
              },
            }),
          ),
          Prec.high(
            keymap.of([
              { key: "Backspace", run: deleteTagBeside("before") },
              { key: "Delete", run: deleteTagBeside("after") },
              { key: "Tab", run: (target) => isInList(target.state) && indentMore(target), shift: (target) => isInList(target.state) && indentLess(target) },
            ]),
          ),
          singleLine ? [] : Prec.high(blockEditing()),
          history(),
          keymap.of([...defaultKeymap, ...historyKeymap]),
          markdownSupport(singleLine),
          singleLine ? oneLine : [],
          EditorView.lineWrapping,
          livePreview(getContext),
          compartments.editable.of([]),
          compartments.placeholder.of([]),
          compartments.label.of([]),
          compartments.margins.of([]),
          EditorView.updateListener.of((update) => {
            if (update.transactions.length > 0) {
              current.current.onDrawn(update.view);
              store.notify();
            }
            if (update.docChanged) setHighlighted(0);
            if (update.docChanged && !update.transactions.some((transaction) => transaction.annotation(fromOutside))) {
              original.current = applyToOriginal(original.current, update.changes);
              current.current.onChange(original.current);
            }
            const isTyped = update.docChanged && update.transactions.some((transaction) => transaction.isUserEvent("input.type"));
            if (!isPressing && (update.docChanged || update.selectionSet || update.focusChanged || update.geometryChanged)) current.current.onUpdate(isTyped);
          }),
        ],
      }),
    });
    view.current = editor;
    store.connect(editor);
    editor.scrollDOM.className += " fui-mde-scroller fui-scroll";
    if (autoFocus) editor.focus();

    const onRelease = () => {
      if (!isPressing) return;
      isPressing = false;
      editor.dispatch({ effects: setPressing.of(false) });
      current.current.onUpdate(false);
    };
    const onMove = () => editor.hasFocus && !isPressing && current.current.onUpdate(false);
    const onPress = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target && !root.current?.contains(target) && !target.closest(".fui-menu, .fui-popover, .fui-mde-bar, .fui-code-bar, .fui-select-menu")) pressedOutsideAt.current = performance.now();
    };
    const onModifier = (event: KeyboardEvent | FocusEvent) => root.current?.toggleAttribute("data-can-open", "ctrlKey" in event && (event.ctrlKey || event.metaKey));
    // After the editor's own end of a selection, which reads where the text is.
    window.addEventListener("mouseup", onRelease);
    window.addEventListener("dragend", onRelease);
    window.addEventListener("blur", onRelease);
    window.addEventListener("scroll", onMove, true);
    window.addEventListener("resize", onMove);
    window.addEventListener("pointerdown", onPress, true);
    window.addEventListener("keydown", onModifier, true);
    window.addEventListener("keyup", onModifier, true);
    window.addEventListener("blur", onModifier);
    return () => {
      window.removeEventListener("mouseup", onRelease);
      window.removeEventListener("dragend", onRelease);
      window.removeEventListener("blur", onRelease);
      window.removeEventListener("scroll", onMove, true);
      window.removeEventListener("resize", onMove);
      window.removeEventListener("pointerdown", onPress, true);
      window.removeEventListener("keydown", onModifier, true);
      window.removeEventListener("keyup", onModifier, true);
      window.removeEventListener("blur", onModifier);
      editor.destroy();
      view.current = null;
      store.connect(null);
    };
    // The editor is made once: what can change later goes through the compartments and `current`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [singleLine, compartments, store]);

  useEffect(() => {
    const editor = view.current;
    if (!editor || value === original.current) return;
    original.current = value;
    const change = minimalChange(editor.state.doc.toString(), toEditorText(value));
    if (change) editor.dispatch({ changes: change, annotations: [fromOutside.of(true), Transaction.addToHistory.of(false)] });
  }, [value]);

  useEffect(() => {
    view.current?.dispatch({
      effects: [
        compartments.editable.reconfigure([EditorView.editable.of(!disabled), EditorState.readOnly.of(disabled)]),
        compartments.placeholder.reconfigure(placeholder ? placeholderText(placeholder) : []),
        compartments.label.reconfigure(EditorView.contentAttributes.of({ ...(ariaLabel && { "aria-label": ariaLabel }), ...(invalid && { "aria-invalid": "true" }) })),
        // The line being written stays clear of the toolbar over the lower edge.
        compartments.margins.reconfigure(hasFixed ? EditorView.scrollMargins.of(({ dom }) => ({ bottom: autoHeight ? 48 + readPaddingAround(dom) : 24 })) : []),
      ],
    });
  }, [disabled, placeholder, ariaLabel, invalid, hasFixed, autoHeight, compartments]);

  useLayoutEffect(() => {
    view.current?.dispatch({ effects: setInUse.of(isActive && isInText) });
  }, [isActive, isInText]);

  useEffect(() => {
    if (!cell) return;
    const read = () => {
      const { input } = cell;
      if (document.activeElement !== input) return;
      setApplied(listApplied(readCell(cell)));
      const { left, right, top, bottom } = input.getBoundingClientRect();
      setSelected(input.selectionStart === input.selectionEnd ? null : { left, right, top, bottom });
    };
    read();
    document.addEventListener("selectionchange", read);
    return () => document.removeEventListener("selectionchange", read);
  }, [cell]);

  const showsHover = hasHover && isActive && selected !== null && (cell !== null || (isInText && !applied.has("codeblock")));
  useLayoutEffect(() => {
    const bar = hoverBar.current;
    if (!showsHover || !bar || !selected) return;
    const centered = (selected.left + selected.right - bar.offsetWidth) / 2;
    const above = selected.top - bar.offsetHeight - 6;
    bar.style.left = `${Math.max(EDGE_GAP, Math.min(centered, window.innerWidth - bar.offsetWidth - EDGE_GAP))}px`;
    bar.style.top = `${above >= TITLE_BAR ? above : selected.bottom + 6}px`;
  }, [showsHover, selected]);

  const showsMentions = suggestions.length > 0 && isActive && query !== null;
  useLayoutEffect(() => {
    const list = mentionList.current;
    if (!showsMentions || !list || !query) return;
    const below = query.at.bottom + 4;
    const fits = below + list.offsetHeight <= window.innerHeight - EDGE_GAP;
    list.style.left = `${Math.max(EDGE_GAP, Math.min(query.at.left, window.innerWidth - list.offsetWidth - EDGE_GAP))}px`;
    list.style.top = `${fits ? below : Math.max(EDGE_GAP, query.at.top - list.offsetHeight - 4)}px`;
    list.querySelector("[aria-selected='true']")?.scrollIntoView({ block: "nearest" });
  }, [showsMentions, query, suggestions, highlightedIndex]);

  /** Focus moves through the page's body on its way to a menu, so leaving is only decided once it has settled. */
  const leaving = useRef(0);
  const handleFocus = () => {
    window.clearTimeout(leaving.current);
    if (isActive) return;
    setIsActive(true);
    onFocus?.();
  };
  const handleBlur = () => {
    window.clearTimeout(leaving.current);
    leaving.current = window.setTimeout(() => {
      // Another window took the focus: nothing was left.
      if (!document.hasFocus()) return;
      setIsActive(false);
      setIsInText(false);
      setMenu(null);
      onBlur?.();
    });
  };
  useEffect(() => () => window.clearTimeout(leaving.current), []);
  // A cell that is redrawn while it has the keyboard loses it without a word, so what comes after is watched too.
  const leave = useRef(handleBlur);
  useLayoutEffect(() => {
    leave.current = handleBlur;
  });
  useEffect(() => {
    if (!isActive) return;
    const isOutside = (event: Event) => event.target instanceof Node && !root.current?.contains(event.target);
    // Heard before React, whose own focus event takes it back when it is one of the editor's menus.
    const onFocusIn = (event: FocusEvent) => isOutside(event) && leave.current();
    const onPress = (event: PointerEvent) => document.activeElement === document.body && isOutside(event) && leave.current();
    document.addEventListener("focusin", onFocusIn, true);
    document.addEventListener("pointerdown", onPress, true);
    return () => {
      document.removeEventListener("focusin", onFocusIn, true);
      document.removeEventListener("pointerdown", onPress, true);
    };
  }, [isActive]);

  const handleClick = (event: MouseEvent) => {
    const target = event.target instanceof Element ? event.target : null;
    const link = target?.closest("a[href], [data-href], [data-mention]");
    if (!link || !root.current?.contains(link)) return;
    if (link.matches("a[href]")) event.preventDefault();
    if (!(event.ctrlKey || event.metaKey) && event.button !== 1) return;
    event.preventDefault();
    event.stopPropagation();
    const id = link.getAttribute("data-mention");
    if (id !== null) {
      onHoverMention?.(null);
      onOpenMention?.(id);
      return;
    }
    const address = toExternalLink(link.getAttribute("data-href") ?? link.getAttribute("href") ?? "");
    if (!address) return;
    if (onOpenLink) onOpenLink(address);
    else window.open(address, "_blank", "noopener,noreferrer");
  };

  const hoverMention = (target: EventTarget | null) => {
    const mention = target instanceof Element && root.current?.contains(target) ? target.closest<HTMLElement>("[data-mention]") : null;
    if (mention === hovered.current) return;
    hovered.current = mention;
    onHoverMention?.(mention ? { id: mention.dataset.mention ?? "", element: mention } : null);
  };

  const pickColor = (next: TextColor | null) => {
    if (next) {
      lastColor = next;
      setColor(next);
    }
    apply(setTextColor(next && textColorTag(next)));
  };
  const isInCode = !cell && applied.has("codeblock");
  const actions: ToolbarActions = {
    applied: isInText || cell ? applied : NOTHING_APPLIED,
    enabled: cell ? TEXT_TOOLS : isInCode ? ["codeblock"] : null,
    color,
    run,
    setColor: pickColor,
    highlight: () => apply(toggleHighlight),
    toggleCallouts: (anchor) => setCalloutAnchor((current) => (current === anchor ? null : anchor)),
    setCallout: (kind) => apply(setCallout(kind)),
    openMenu,
    leave: () => view.current?.focus(),
    onPalette: (isOpen) => {
      setIsPaletteOpen(isOpen);
      if (!isOpen) window.setTimeout(returnToText);
    },
  };

  const smallest = minHeight ?? (singleLine ? "28px" : `${rows * LINE_HEIGHT + (hasFixed ? 36 : 20)}px`);
  const largest = autoHeight ? undefined : (maxHeight ?? (isActive || singleLine ? "45vh" : `max(${smallest}, ${rows * LINE_HEIGHT + 38}px)`));
  const style = { "--fui-mde-min": smallest, ...(largest && { "--fui-mde-max": largest }) } as CSSProperties;
  const showsFixed = hasFixed && (isActive || isPaletteOpen || calloutAnchor !== null);
  const showsPlus = !singleLine && !disabled && isActive && newLine !== null && isInText && menu === null;
  const hoverShown = offered.filter(({ id }) => hoverTools.includes(id));
  const hoverMore = offered.filter((tool) => TEXT_TOOLS.includes(tool.id) && !hoverShown.includes(tool));
  // Beside the hover toolbar, the fixed one only has what is about whole lines.
  const fixedShown = hasHover ? offered.filter(({ id }) => !TEXT_TOOLS.includes(id)) : offered;

  const closeCallouts = () => {
    setCalloutAnchor(null);
    window.setTimeout(returnToText);
  };
  const thenClose = (edit: Edit) => () => {
    apply(edit);
    closeCallouts();
  };
  const calloutHere = calloutAnchor && editorState ? findCallout(editorState) : null;

  const codeFrame = disabled ? hoveredCode : (hoveredCode ?? (isActive && isInText ? cursorCode : null));
  const codeHere = store.codeBlockOf(codeFrame);
  const toggleLook = (look: "numbered" | "scrolling", attribute: string) => {
    if (codeHere && codeFrame) view.current?.dispatch({ effects: setCodeLook.of({ from: codeHere.first.from, look, isOn: !codeFrame.hasAttribute(attribute) }) });
  };
  const written = codeHere?.language ?? "";
  const language = findCodeLanguage(written)?.id ?? written;

  return (
    <div
      ref={root}
      className={className ? `fui-mde ${className}` : "fui-mde"}
      data-toolbar={hasFixed ? "fixed" : undefined}
      data-active={isActive || undefined}
      data-single-line={singleLine || undefined}
      style={style}
      onFocus={handleFocus}
      onBlur={handleBlur}
      onClickCapture={handleClick}
      onAuxClickCapture={handleClick}
      onMouseOver={onHoverMention && ((event) => hoverMention(event.target))}
      onMouseOut={onHoverMention && ((event) => hoverMention(event.relatedTarget))}
    >
      <div ref={well} className="fui-textarea-wrap fui-mde-well" data-disabled={disabled || undefined} data-invalid={invalid || undefined}>
        <div ref={host} className="fui-mde-host" />
      </div>

      {showsPlus ? (
        <button
          type="button"
          className="fui-mde-insert"
          data-edge={newLine.isEdge || undefined}
          tabIndex={-1}
          style={newLine.isEdge ? { top: newLine.top } : { top: newLine.top, left: newLine.left }}
          onMouseDown={(event) => event.preventDefault()}
          onClick={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            openInsertMenu({ x: box.left, y: box.bottom + 4 }, false);
          }}
        >
          {EDITOR_ICONS.plus}
          Insert
        </button>
      ) : null}

      {showsFixed ? (
        <div className="fui-mde-dock">
          <Toolbar ref={fixedBar} className="fui-mde-fixed" tools={fixedShown} actions={actions} widthOf={well} end={toolbarEnd?.(handle, { text: value, cursor })} />
        </div>
      ) : null}

      {showsHover ? createPortal(<Toolbar ref={hoverBar} className="fui-mde-hover" tools={hoverShown} more={hoverMore} actions={actions} />, document.body) : null}

      {codeFrame && codeHere ? (
        <CodeBar
          ref={codeBar}
          block={codeFrame}
          language={
            <Select
              size="sm"
              ariaLabel="Language"
              className="fui-code-bar-language"
              searchable
              disabled={disabled}
              value={language}
              options={[
                { value: "", label: "Plain Text" },
                ...(language === "" || findCodeLanguage(language) ? [] : [{ value: language, label: language }]),
                ...CODE_LANGUAGES.map(({ id, label }) => ({ value: id, label })),
              ]}
              onChange={(next) => {
                const editor = view.current;
                const change = editor && setCodeLanguage(next, codeHere.codeFrom)(editor.state);
                if (change) editor.dispatch(change);
                // After the list, which takes the keyboard back as it closes.
                if (isActive) window.setTimeout(() => editor?.focus());
              }}
            />
          }
          code={() => (editorState ? readCode(editorState, codeHere) : "")}
          numbers={codeHere.last.number - codeHere.first.number > 2 ? { isOn: codeFrame.hasAttribute("data-numbers"), toggle: () => toggleLook("numbered", "data-numbers") } : undefined}
          scrolling={{ isOn: codeFrame.hasAttribute("data-scrolls"), toggle: () => toggleLook("scrolling", "data-scrolls") }}
          onLeave={() => view.current?.focus()}
        />
      ) : null}

      {calloutAnchor ? (
        <CalloutMenu
          anchor={calloutAnchor}
          actions={{
            kind: calloutHere?.kind.toLowerCase() ?? null,
            isFolding: calloutHere ? calloutHere.fold !== "" : false,
            pick: (kind, isFolded) => thenClose(setCallout(kind, isFolded))(),
            toggleFold: () => apply(toggleCalloutFold),
            remove: thenClose(unwrapCallout),
          }}
          onClose={closeCallouts}
        />
      ) : null}

      {showsMentions
        ? createPortal(
            <div ref={mentionList} className="fui-mde-mentions fui-scroll" role="listbox" aria-label="Mentions">
              {suggestions.map((option, index) => (
                <div key={option.id}>
                  {option.group && option.group !== suggestions[index - 1]?.group ? <p className="fui-mde-mention-group">{option.group}</p> : null}
                  <div role="option" aria-selected={index === highlightedIndex} className="fui-mde-mention-option" onMouseDown={(event) => event.preventDefault()} onMouseMove={() => index !== highlightedIndex && setHighlighted(index)} onClick={() => pickMention(option)}>
                    <span className="fui-mde-mention-label">{option.label}</span>
                    {option.detail ? <span className="fui-mde-mention-detail">{option.detail}</span> : null}
                  </div>
                </div>
              ))}
            </div>,
            document.body,
          )
        : null}

      <ContextMenu open={menu !== null} x={menu?.x ?? 0} y={menu?.y ?? 0} items={menu?.items ?? []} find={menu?.find} ariaLabel="Editor Menu" onClose={closeMenu} />
    </div>
  );
}
