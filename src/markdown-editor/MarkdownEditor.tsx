import { defaultKeymap, history, historyKeymap, indentLess, indentMore } from "@codemirror/commands";
import { syntaxTree } from "@codemirror/language";
import { Annotation, Compartment, EditorState, Prec, Transaction } from "@codemirror/state";
import { EditorView, keymap, placeholder as placeholderText } from "@codemirror/view";
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode, type Ref } from "react";
import { createPortal } from "react-dom";
import { TEXT_COLORS, textColorTag, type TextColor } from "../markdown/colors.js";
import type { LoadMermaid } from "../markdown/diagrams.js";
import { toExternalLink } from "../markdown/links.js";
import { ContextMenu, type ReactContextMenuEntry } from "../react/ContextMenu.js";
import { readCell, writeCell, type EditorContext, type TableCellField } from "./context.js";
import { insertTable, isNewLine, listApplied, removePair, TABLE_TEMPLATE, type Edit } from "./edits.js";
import { EDITOR_ICONS } from "./icons.js";
import { markdownSupport } from "./language.js";
import { applyToOriginal, minimalChange, toEditorText } from "./lineEndings.js";
import { livePreview, setInUse } from "./livePreview.js";
import { findTableView, goAfterTable } from "./tableView.js";
import { findTags } from "./tags.js";
import { listHeadings, Toolbar, type ToolbarActions } from "./Toolbar.js";
import { CELL_TOOLS, EDITS, HOVER_TOOLS, LINE_TOOLS, readShortcut, setTextColor, toggleHighlight, toggleLines, TOOLS, type ToolId } from "./tools.js";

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
  /** What the hover toolbar holds besides text formatting. The rest is behind its … button. */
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

  const hasFixed = (toolbar === "fixed" || toolbar === "both") && !disabled;
  const hasHover = (toolbar === "hover" || toolbar === "both") && !disabled;
  const offered = useMemo(() => (singleLine ? TOOLS.filter(({ id }) => LINE_TOOLS.includes(id)) : TOOLS), [singleLine]);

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
    editor.dispatch(goAfterTable(editor.state.doc, start + TABLE_TEMPLATE.length));
    const element = [...editor.contentDOM.querySelectorAll<HTMLElement>(".fui-mde-table")].find((table) => editor.posAtDOM(table) === start);
    if (element) findTableView(element)?.edit({ row: 0, column: 0 });
    else editor.focus();
  };

  const run = (tool: ToolId, level = 2) => {
    if (singleLine && !LINE_TOOLS.includes(tool)) return;
    if (cell && !CELL_TOOLS.includes(tool)) return;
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
        editor.dispatch({ changes: { from: line.from, to: line.to } });
      }
      action();
    };
    const items = TOOLS.filter(({ group }) => group > 1).flatMap((tool): ReactContextMenuEntry[] => [
      ...(tool.id === "quote" ? [{ type: "separator" } as const] : []),
      {
        id: tool.id,
        label: tool.label,
        icon: tool.icon,
        ...(tool.id === "heading"
          ? { submenu: listHeadings({ applied: new Set(), run: (_, level) => insert(() => run("heading", level))() }) }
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
  const current = useRef({ onKey, onChange, onUpdate: (_isTyped: boolean) => {}, onTextFocus: () => {}, context: null as EditorContext | null });
  const context: EditorContext = {
    mentions: mentions?.pattern,
    loadMermaid,
    isDisabled: disabled,
    openMenu: (at, items, onClose) => {
      setIsInText(false);
      setMenu({ ...at, items, onClose });
    },
    onCell: (next) => {
      setCell(next);
      if (next) setIsInText(false);
    },
    onCellKey: onShortcut,
  };
  const onUpdate = (isTyped: boolean) => {
    const editor = view.current;
    if (!editor) return;
    setApplied(listApplied(editor.state));
    setCursor(editor.state.selection.main.head);
    setHighlighted(0);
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
    current.current = { onKey, onChange, onUpdate, onTextFocus: () => setIsInText(true), context };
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
              mousedown: (event) => {
                isPressing = event.button === 0;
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
    editor.scrollDOM.className += " fui-mde-scroller fui-scroll";
    if (autoFocus) editor.focus();

    const onRelease = () => {
      if (!isPressing) return;
      isPressing = false;
      current.current.onUpdate(false);
    };
    const onMove = () => editor.hasFocus && !isPressing && current.current.onUpdate(false);
    const onPress = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target && !root.current?.contains(target) && !target.closest(".fui-menu, .fui-popover, .fui-mde-bar")) pressedOutsideAt.current = performance.now();
    };
    const onModifier = (event: KeyboardEvent | FocusEvent) => root.current?.toggleAttribute("data-can-open", "ctrlKey" in event && (event.ctrlKey || event.metaKey));
    window.addEventListener("pointerup", onRelease);
    window.addEventListener("scroll", onMove, true);
    window.addEventListener("resize", onMove);
    window.addEventListener("pointerdown", onPress, true);
    window.addEventListener("keydown", onModifier, true);
    window.addEventListener("keyup", onModifier, true);
    window.addEventListener("blur", onModifier);
    return () => {
      window.removeEventListener("pointerup", onRelease);
      window.removeEventListener("scroll", onMove, true);
      window.removeEventListener("resize", onMove);
      window.removeEventListener("pointerdown", onPress, true);
      window.removeEventListener("keydown", onModifier, true);
      window.removeEventListener("keyup", onModifier, true);
      window.removeEventListener("blur", onModifier);
      editor.destroy();
      view.current = null;
    };
    // The editor is made once: what can change later goes through the compartments and `current`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [singleLine, compartments]);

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
    const read = () => document.activeElement === cell.input && setApplied(listApplied(readCell(cell)));
    read();
    document.addEventListener("selectionchange", read);
    return () => document.removeEventListener("selectionchange", read);
  }, [cell]);

  const showsHover = hasHover && isActive && selected !== null && isInText;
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
  const actions: ToolbarActions = {
    applied: isInText || cell ? applied : NOTHING_APPLIED,
    enabled: cell ? CELL_TOOLS : null,
    color,
    run,
    setColor: pickColor,
    highlight: () => apply(toggleHighlight),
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
  const showsFixed = hasFixed && (isActive || isPaletteOpen);
  const showsPlus = !singleLine && !disabled && isActive && newLine !== null && isInText && menu === null;
  const hoverShown = singleLine ? offered : offered.filter(({ id }) => hoverTools.includes(id));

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
          <Toolbar ref={fixedBar} className="fui-mde-fixed" tools={offered} actions={actions} widthOf={well} end={toolbarEnd?.(handle, { text: value, cursor })} />
        </div>
      ) : null}

      {showsHover ? createPortal(<Toolbar ref={hoverBar} className="fui-mde-hover" tools={hoverShown} more={offered.filter((tool) => !hoverShown.includes(tool))} actions={actions} />, document.body) : null}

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
