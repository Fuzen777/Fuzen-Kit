import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import type { ReactContextMenuEntry } from "../react/ContextMenu.js";
import type { LoadMermaid } from "../markdown/diagrams.js";
import { markdownSupport } from "./language.js";

/** What the parts drawn inside the text need from the editor around them. Read when used, so it is always current. */
export interface EditorContext {
  mentions: RegExp | undefined;
  loadMermaid: LoadMermaid | undefined;
  isDisabled: boolean;
  /** `onClose` takes the keyboard back, unless something else was clicked. */
  openMenu: (at: { x: number; y: number }, items: readonly ReactContextMenuEntry[], onClose: () => void) => void;
  /** Code blocks start with their lines numbered. */
  lineNumbers: boolean;
  /** Opens the menu of callouts under `anchor`, for the callout at this position. */
  openCallouts: (anchor: HTMLElement, position: number) => void;
  /** A table cell has the keyboard, or has just lost it. */
  onCell: (cell: TableCellField | null) => void;
  /** Formatting shortcuts in a cell. True when it was one. */
  onCellKey: (event: KeyboardEvent) => boolean;
}

export type GetContext = () => EditorContext;

/** The field of the table cell being edited, which the toolbars format like the text. */
export interface TableCellField {
  input: HTMLInputElement;
}

/** A cell's text and selection, in the form the toolbars work on. */
export function readCell({ input }: TableCellField): EditorState {
  const state = EditorState.create({
    doc: input.value,
    selection: { anchor: input.selectionStart ?? 0, head: input.selectionEnd ?? 0 },
    extensions: [markdownSupport(true)],
  });
  ensureSyntaxTree(state, state.doc.length, 200);
  return state;
}

export function writeCell({ input }: TableCellField, state: EditorState) {
  const { from, to } = state.selection.main;
  input.value = state.doc.toString();
  input.focus();
  input.setSelectionRange(from, to);
}
