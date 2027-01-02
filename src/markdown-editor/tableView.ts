import type { Text, TransactionSpec } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { renderInlineMarkdown } from "../markdown/render.js";
import type { ReactContextMenuEntry } from "../react/ContextMenu.js";
import type { GetContext } from "./context.js";
import { EDITOR_ICONS } from "./icons.js";
import { minimalChange } from "./lineEndings.js";
import * as tables from "./table.js";
import type { ColumnAlign, MarkdownTable } from "./table.js";

interface Cell {
  row: number;
  column: number;
}

type Axis = "row" | "column";

/** Room around the table for its controls, as in the styles. */
const FRAME_LEFT = 12;
const FRAME_RIGHT = 20;
/** How close to a line the pointer has to be for its + to show. */
const NEAR = 10;
const DRAG_STEP: Record<Axis, number> = { row: 30, column: 80 };
const MOST_ADDED = 20;

const PLUS = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';

/** Puts the cursor under a table. Text right under it would be one more row, so an empty line stays between them. */
export function goAfterTable(doc: Text, end: number, prefix = ""): TransactionSpec {
  if (prefix) {
    const empty = `\n${prefix}`;
    const after = doc.sliceString(end, end + empty.length * 2);
    const missing = after.startsWith(empty + empty) ? 0 : after.startsWith(empty) && (after.length === empty.length || after[empty.length] === "\n") ? 1 : 2;
    return { changes: missing > 0 ? { from: end + empty.length * (2 - missing), insert: empty.repeat(missing) } : [], selection: { anchor: end + empty.length * 2 }, scrollIntoView: true };
  }
  const missing = 2 - /^\n{0,2}/.exec(doc.sliceString(end, end + 2))![0].length;
  return { changes: missing > 0 ? { from: end + 2 - missing, insert: "\n".repeat(missing) } : [], selection: { anchor: end + 2 }, scrollIntoView: true };
}

const views = new WeakMap<HTMLElement, TableView>();

export const findTableView = (element: HTMLElement): TableView | undefined => views.get(element);

function make<Name extends keyof HTMLElementTagNameMap>(name: Name, className: string): HTMLElementTagNameMap[Name] {
  const element = document.createElement(name);
  element.className = className;
  return element;
}

function makeButton(className: string, label: string): HTMLButtonElement {
  const button = make("button", className);
  button.type = "button";
  button.tabIndex = -1;
  button.setAttribute("aria-label", label);
  button.dataset.tooltip = label;
  // The cell being edited keeps the keyboard, and saves itself once the button needs it.
  button.addEventListener("pointerdown", (event) => event.preventDefault());
  return button;
}

/** A table edited in place. It stays while its text changes, so moving between cells is never interrupted. */
export class TableView {
  readonly root = make("div", "fui-mde-table");
  private readonly scroller = make("div", "fui-markdown-table fui-scroll");
  private readonly element = document.createElement("table");
  private readonly ends: Record<Axis, HTMLButtonElement>;
  private readonly insertButton = makeButton("fui-mde-table-insert", "");
  private readonly insertLine = make("div", "fui-mde-table-line");
  private readonly handles: Record<Axis, HTMLButtonElement>;
  private table: MarkdownTable;
  private text: string;
  private pointer: { x: number; y: number } | null = null;
  private insertAt: { axis: Axis; index: number } | null = null;
  private hovered: Cell | null = null;
  private editing: (Cell & { input: HTMLInputElement }) | null = null;
  /** The cell to edit once a change to the table has been drawn. */
  private next: Cell | null = null;
  private drag: { axis: Axis; from: number; count: number } | null = null;
  private readonly observer: ResizeObserver | null;

  constructor(
    private readonly view: EditorView,
    private readonly context: GetContext,
    readonly prefix: string,
    text: string,
    table: MarkdownTable,
  ) {
    this.text = text;
    this.table = table;
    this.root.contentEditable = "false";
    views.set(this.root, this);
    this.scroller.append(this.element);
    this.ends = { row: this.makeEnd("row"), column: this.makeEnd("column") };
    this.handles = { row: this.makeHandle("row"), column: this.makeHandle("column") };
    this.insertButton.innerHTML = PLUS;
    this.insertButton.addEventListener("click", () => {
      const target = this.insertAt;
      if (target) this.add(target.axis, target.index);
    });
    this.root.append(this.scroller, this.ends.row, this.ends.column, this.handles.row, this.handles.column, this.insertLine, this.insertButton);
    // A press would give the keyboard to the text, whose cursor may be in this table and open it as Markdown.
    this.root.addEventListener("mousedown", (event) => {
      if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
    });
    this.root.addEventListener("pointermove", (event) => this.track(event));
    this.root.addEventListener("pointerleave", () => {
      if (this.drag) return;
      this.pointer = null;
      this.place();
    });
    this.scroller.addEventListener("scroll", () => this.place());
    this.element.addEventListener("click", (event) => {
      const cell = this.cellOf(event.target);
      const isLink = event.target instanceof Element && event.target.closest("a[href], [data-mention]") && (event.ctrlKey || event.metaKey);
      if (cell && !isLink && !(event.target instanceof HTMLInputElement)) this.edit(cell);
    });
    this.element.addEventListener("contextmenu", (event) => {
      const cell = this.cellOf(event.target);
      if (!cell || event.target instanceof HTMLInputElement || event.shiftKey || this.isDisabled) return;
      event.preventDefault();
      event.stopPropagation();
      this.openMenu({ x: event.clientX, y: event.clientY }, cell, [...this.rowItems(cell), ...this.columnItems(cell)]);
    });
    this.draw();
    this.observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => this.place());
    this.observer?.observe(this.element);
  }

  destroy() {
    if (this.editing) this.context().onCell(null);
    this.editing = null;
    this.observer?.disconnect();
  }

  update(text: string, table: MarkdownTable) {
    this.text = text;
    this.table = table;
    this.draw();
  }

  private get isDisabled() {
    return this.context().isDisabled;
  }

  private get rowCount() {
    return this.table.rows.length + 1;
  }

  private get columnCount() {
    return tables.countColumns(this.table);
  }

  private cellOf(target: EventTarget | null): Cell | null {
    const cell = target instanceof Element ? target.closest<HTMLElement>("th, td") : null;
    return cell ? { row: Number(cell.dataset.row), column: Number(cell.dataset.column) } : null;
  }

  private cellElement({ row, column }: Cell): HTMLElement | null {
    return this.element.rows[row]?.cells[column] ?? null;
  }

  private draw() {
    this.editing = null;
    const rows = Array.from({ length: this.rowCount }, (_, row) => {
      const line = document.createElement("tr");
      for (let column = 0; column < this.columnCount; column += 1) {
        const cell = document.createElement(row === 0 ? "th" : "td");
        cell.dataset.row = String(row);
        cell.dataset.column = String(column);
        cell.style.textAlign = tables.alignOf(this.table, column) ?? "";
        cell.innerHTML = renderInlineMarkdown(tables.cellText(this.table, row, column), { mentions: this.context().mentions });
        line.append(cell);
      }
      return line;
    });
    const head = document.createElement("thead");
    const body = document.createElement("tbody");
    head.append(rows[0]);
    body.append(...rows.slice(1));
    this.element.replaceChildren(head, body);
    const next = this.next;
    this.next = null;
    if (next) this.edit(next);
    this.place();
  }

  /** As it is in the text, with what stands before each line in a callout. */
  private write(text: string): string {
    return this.prefix ? text.split("\n").map((line) => this.prefix + line).join("\n") : text;
  }

  /** Writes the table back. Only the part that differs changes in the text. */
  private commit(table: MarkdownTable, next: Cell | null = null) {
    const change = minimalChange(this.write(this.text), this.write(tables.writeTable(table)));
    if (!change) {
      if (next) this.edit(next);
      return;
    }
    const start = this.view.posAtDOM(this.root);
    this.next = next;
    this.view.dispatch({ changes: { from: start + change.from, to: start + change.to, insert: change.insert }, userEvent: "input.table" });
  }

  /** Puts the keyboard in a cell, with the cursor at its end. */
  edit(cell: Cell) {
    if (this.isDisabled) return;
    const element = this.cellElement(cell);
    if (!element || (this.editing?.row === cell.row && this.editing.column === cell.column)) return;
    if (this.editing && this.finish(cell)) return;
    const target = this.cellElement(cell)!;
    const input = make("input", "fui-mde-table-input");
    input.type = "text";
    input.value = tables.cellText(this.table, cell.row, cell.column);
    input.setAttribute("aria-label", cell.row === 0 ? `Header of Column ${cell.column + 1}` : `Row ${cell.row}, Column ${cell.column + 1}`);
    input.addEventListener("keydown", (event) => this.onKey(event));
    input.addEventListener("blur", () => {
      if (this.editing?.input === input) this.finish();
    });
    this.editing = { ...cell, input };
    target.replaceChildren(input);
    input.focus({ preventScroll: true });
    input.setSelectionRange(input.value.length, input.value.length);
    target.scrollIntoView({ block: "nearest", inline: "nearest" });
    this.context().onCell({ input });
    this.place();
  }

  /** Closes the cell being edited. True when that changed the table, which then opens `next` by itself. */
  private finish(next: Cell | null = null): boolean {
    const editing = this.editing;
    if (!editing) return false;
    this.editing = null;
    this.context().onCell(null);
    const before = tables.cellText(this.table, editing.row, editing.column);
    if (editing.input.value.trim() !== before) {
      this.commit(tables.setCell(this.table, editing.row, editing.column, editing.input.value), next);
      return true;
    }
    const cell = this.cellElement(editing);
    if (cell) cell.innerHTML = renderInlineMarkdown(before, { mentions: this.context().mentions });
    return false;
  }

  private onKey(event: KeyboardEvent) {
    event.stopPropagation();
    const editing = this.editing;
    if (!editing || event.isComposing || this.context().onCellKey(event)) return;
    const { row, column } = editing;
    if (event.key === "Escape") {
      event.preventDefault();
      this.finish();
      this.leave();
    } else if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      this.saveThen((table) => tables.insertRows(table, row + 1), { row: row + 1, column });
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (row + 1 < this.rowCount) this.edit({ row: row + 1, column });
      else {
        this.finish();
        this.leave();
      }
    } else if (event.key === "Tab") {
      const next = row * this.columnCount + column + (event.shiftKey ? -1 : 1);
      event.preventDefault();
      if (next < 0) this.leave(true);
      else if (next < this.rowCount * this.columnCount) this.edit({ row: Math.floor(next / this.columnCount), column: next % this.columnCount });
      else this.saveThen((table) => tables.insertRows(table, this.rowCount), { row: this.rowCount, column: 0 });
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const to = row + (event.key === "ArrowDown" ? 1 : -1);
      event.preventDefault();
      if (to >= 0 && to < this.rowCount) this.edit({ row: to, column });
      else {
        this.finish();
        this.leave(to < 0);
      }
    }
  }

  /** The text of the open cell, then a change to the table, as one change. */
  private saveThen(change: (table: MarkdownTable) => MarkdownTable, next: Cell | null) {
    const editing = this.editing;
    let table = this.table;
    if (editing) {
      this.editing = null;
      this.context().onCell(null);
      if (editing.input.value.trim() !== tables.cellText(table, editing.row, editing.column)) table = tables.setCell(table, editing.row, editing.column, editing.input.value);
    }
    this.commit(change(table), next);
  }

  /** Back to the text, after the table or before it. Adds a line when there is none to go to. */
  private leave(before = false) {
    const start = this.view.posAtDOM(this.root);
    const end = start + this.write(this.text).length;
    const { doc } = this.view.state;
    if (before) {
      const needsLine = start === 0;
      this.view.dispatch({ changes: needsLine ? { from: 0, insert: "\n\n" } : [], selection: { anchor: needsLine ? 0 : start - 1 }, scrollIntoView: true });
    } else {
      this.view.dispatch(goAfterTable(doc, end, this.prefix));
    }
    this.view.focus();
  }

  private add(axis: Axis, index: number, count = 1) {
    if (this.isDisabled) return;
    this.pointer = null;
    this.saveThen(
      (table) => (axis === "row" ? tables.insertRows(table, index, count) : tables.insertColumns(table, index, count)),
      axis === "row" ? { row: index, column: 0 } : { row: 0, column: index },
    );
  }

  private showSource() {
    const start = this.view.posAtDOM(this.root);
    this.finish();
    this.view.dispatch({ selection: { anchor: start }, scrollIntoView: true });
    this.view.focus();
  }

  private rowItems({ row, column }: Cell): ReactContextMenuEntry[] {
    const last = this.rowCount - 1;
    return [
      { type: "heading", label: "Row" },
      { id: "row-above", label: "Insert Above", icon: EDITOR_ICONS.up, disabled: row === 0, onSelect: () => this.add("row", row) },
      { id: "row-below", label: "Insert Below", icon: EDITOR_ICONS.down, onSelect: () => this.add("row", row + 1) },
      { id: "row-up", label: "Move Up", disabled: row <= 1, onSelect: () => this.saveThen((table) => tables.moveRow(table, row, row - 1), { row: row - 1, column }) },
      { id: "row-down", label: "Move Down", disabled: row === 0 || row === last, onSelect: () => this.saveThen((table) => tables.moveRow(table, row, row + 1), { row: row + 1, column }) },
      { id: "row-delete", label: "Delete Row", icon: EDITOR_ICONS.bin, danger: true, disabled: row === 0, onSelect: () => this.saveThen((table) => tables.deleteRow(table, row), { row: Math.min(row, last - 1), column }) },
    ];
  }

  private columnItems({ row, column }: Cell): ReactContextMenuEntry[] {
    const last = this.columnCount - 1;
    const current = tables.alignOf(this.table, column);
    const aligns: readonly (readonly [string, ColumnAlign])[] = [["Left", "left"], ["Center", "center"], ["Right", "right"]];
    const isCurrent = (align: ColumnAlign) => (current ?? "left") === align;
    return [
      { type: "heading", label: "Column" },
      { id: "column-left", label: "Insert Left", icon: EDITOR_ICONS.left, onSelect: () => this.add("column", column) },
      { id: "column-right", label: "Insert Right", icon: EDITOR_ICONS.right, onSelect: () => this.add("column", column + 1) },
      { id: "column-move-left", label: "Move Left", disabled: column === 0, onSelect: () => this.saveThen((table) => tables.moveColumn(table, column, column - 1), { row, column: column - 1 }) },
      { id: "column-move-right", label: "Move Right", disabled: column === last, onSelect: () => this.saveThen((table) => tables.moveColumn(table, column, column + 1), { row, column: column + 1 }) },
      {
        id: "column-align",
        label: "Align",
        icon: EDITOR_ICONS.align,
        value: aligns.find(([, align]) => isCurrent(align))?.[0],
        submenu: aligns.map(([label, align]) => ({ id: `align-${align}`, label, checked: isCurrent(align), onSelect: () => this.saveThen((table) => tables.setAlign(table, column, align), { row, column }) })),
      },
      { id: "column-delete", label: "Delete Column", icon: EDITOR_ICONS.bin, danger: true, disabled: last === 0, onSelect: () => this.saveThen((table) => tables.deleteColumn(table, column), { row, column: Math.min(column, last - 1) }) },
    ];
  }

  /** Once it closes, the keyboard is back in the cell it was opened from. */
  private openMenu(at: { x: number; y: number }, cell: Cell, items: readonly ReactContextMenuEntry[]) {
    const source: ReactContextMenuEntry[] = [{ type: "separator" }, { id: "source", label: "Edit Markdown", icon: EDITOR_ICONS.code, onSelect: () => this.showSource() }];
    this.finish();
    this.context().openMenu(at, [...items, ...source], () => this.edit(cell));
  }

  private makeHandle(axis: Axis): HTMLButtonElement {
    const button = makeButton("fui-mde-table-handle", axis === "row" ? "Row Actions" : "Column Actions");
    button.dataset.axis = axis;
    const open = (event: Event) => {
      event.preventDefault();
      event.stopPropagation();
      const cell = this.hovered;
      if (!cell) return;
      const box = button.getBoundingClientRect();
      const target = { row: Math.max(0, cell.row), column: Math.max(0, cell.column) };
      this.openMenu({ x: box.left, y: box.bottom + 4 }, target, axis === "row" ? this.rowItems(target) : this.columnItems(target));
    };
    button.addEventListener("click", open);
    button.addEventListener("contextmenu", open);
    return button;
  }

  private makeEnd(axis: Axis): HTMLButtonElement {
    const label = axis === "row" ? "Add Row" : "Add Column";
    const button = makeButton("fui-mde-table-end", label);
    button.dataset.axis = axis;
    button.dataset.tooltip = `${label}\nDrag to Add Several`;
    button.innerHTML = PLUS;
    const along = (event: PointerEvent) => (axis === "row" ? event.clientY : event.clientX);
    const stop = () => {
      this.drag = null;
      button.innerHTML = PLUS;
      this.place();
    };
    button.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      button.setPointerCapture(event.pointerId);
      this.drag = { axis, from: along(event), count: 1 };
    });
    button.addEventListener("pointermove", (event) => {
      if (!this.drag) return;
      const count = Math.min(MOST_ADDED, Math.max(1, 1 + Math.floor((along(event) - this.drag.from) / DRAG_STEP[axis])));
      if (count === this.drag.count) return;
      this.drag.count = count;
      if (count > 1) button.textContent = `+${count}`;
      else button.innerHTML = PLUS;
    });
    button.addEventListener("pointercancel", stop);
    button.addEventListener("click", () => {
      const count = this.drag?.count ?? 1;
      stop();
      this.add(axis, axis === "row" ? this.rowCount : this.columnCount, count);
    });
    return button;
  }

  private track(event: PointerEvent) {
    if (this.drag || (event.target instanceof Node && this.insertButton.contains(event.target))) return;
    const box = this.root.getBoundingClientRect();
    this.pointer = { x: event.clientX - box.left, y: event.clientY - box.top };
    this.place();
  }

  /** Puts the controls around the table, and shows those near the pointer. */
  private place() {
    const rows = [...this.element.rows];
    if (!this.root.isConnected || rows.length === 0) return;
    const outer = this.root.getBoundingClientRect();
    const cells = [...rows[0].cells].map((cell) => cell.getBoundingClientRect());
    const boxes = rows.map((row) => row.getBoundingClientRect());
    const x = [...cells.map((box) => box.left), cells[cells.length - 1].right].map((value) => value - outer.left);
    const y = [...boxes.map((box) => box.top), boxes[boxes.length - 1].bottom].map((value) => value - outer.top);
    const [top, bottom] = [y[0], y[y.length - 1]];
    const left = Math.max(x[0], FRAME_LEFT);
    const right = Math.min(x[x.length - 1], outer.width - FRAME_RIGHT);
    const below = this.scroller.getBoundingClientRect().bottom - outer.top;
    const { pointer } = this;
    const isIdle = pointer === null || this.isDisabled;

    const spanAt = (lines: readonly number[], position: number) => lines.findIndex((line, index) => index < lines.length - 1 && position >= line && position < lines[index + 1]);
    const nearest = (lines: readonly number[], position: number) => lines.findIndex((line) => Math.abs(line - position) <= NEAR);
    this.hovered = null;
    this.insertAt = null;
    if (!isIdle) {
      const cell = { row: spanAt(y, pointer.y), column: spanAt(x, pointer.x) };
      this.hovered = cell;
      if (!this.drag) {
        const row = Math.abs(pointer.x - left) <= NEAR ? nearest(y, pointer.y) : -1;
        const column = Math.abs(pointer.y - top) <= NEAR ? nearest(x, pointer.x) : -1;
        // Nothing goes above the headers in Markdown, and the end has its own +.
        if (row > 0 && row < this.rowCount) this.insertAt = { axis: "row", index: row };
        else if (column >= 0 && column < this.columnCount && x[column] >= left - 1 && x[column] <= right + 1) this.insertAt = { axis: "column", index: column };
      }
    }

    const show = (element: HTMLElement, isShown: boolean) => element.toggleAttribute("data-shown", isShown);
    const set = (element: HTMLElement, box: { left: number; top: number; width?: number; height?: number }) => {
      for (const [name, value] of Object.entries(box)) element.style.setProperty(name, `${Math.round(value)}px`);
    };
    set(this.ends.row, { left, top: below + 3, width: right - left, height: 16 });
    set(this.ends.column, { left: right + 3, top, width: 16, height: bottom - top });
    show(this.ends.row, !this.isDisabled && (this.drag?.axis === "row" || (!this.drag && !isIdle && pointer.y >= y[y.length - 2])));
    show(this.ends.column, !this.isDisabled && (this.drag?.axis === "column" || (!this.drag && !isIdle && pointer.x >= Math.min(x[x.length - 2], right - 40))));

    const hovered = this.drag ? null : this.hovered;
    const hasRow = hovered !== null && hovered.row >= 0 && this.insertAt?.axis !== "row";
    const hasColumn = hovered !== null && hovered.column >= 0 && this.insertAt?.axis !== "column";
    show(this.handles.row, hasRow);
    show(this.handles.column, hasColumn);
    if (hasRow) set(this.handles.row, { left: left - 5, top: (y[hovered.row] + y[hovered.row + 1]) / 2 - 9 });
    if (hasColumn) set(this.handles.column, { top: top - 5, left: (Math.max(x[hovered.column], left) + Math.min(x[hovered.column + 1], right)) / 2 - 9 });

    show(this.insertButton, this.insertAt !== null);
    show(this.insertLine, this.insertAt !== null);
    if (this.insertAt) {
      const { axis, index } = this.insertAt;
      const at = axis === "row" ? y[index] : x[index];
      const label = axis === "row" ? "Insert Row Here" : "Insert Column Here";
      this.insertButton.setAttribute("aria-label", label);
      this.insertButton.dataset.tooltip = label;
      set(this.insertButton, axis === "row" ? { left: left - 9, top: at - 9 } : { left: at - 9, top: top - 9 });
      set(this.insertLine, axis === "row" ? { left, top: at - 1, width: right - left, height: 2 } : { left: at - 1, top, width: 2, height: bottom - top });
    }
  }
}
