export type ColumnAlign = "left" | "center" | "right" | null;

/** One line of a table, cut at its `|`. Put back together, it is the same text, spaces included. */
interface TableLine {
  start: string;
  cells: readonly string[];
  end: string;
}

export interface MarkdownTable {
  header: TableLine;
  rule: TableLine;
  rows: readonly TableLine[];
}

function readLine(text: string): TableLine {
  const start = /^\s*\|?/.exec(text)![0];
  const cells: string[] = [];
  let cell = "";
  for (let at = start.length; at < text.length; at += 1) {
    if (text[at] === "\\" && at + 1 < text.length) {
      cell += text[at] + text[at + 1];
      at += 1;
    } else if (text[at] === "|") {
      cells.push(cell);
      cell = "";
    } else cell += text[at];
  }
  const closes = cells.length > 0 && cell.trim() === "";
  return { start, cells: closes ? cells : [...cells, cell], end: closes ? `|${cell}` : "" };
}

const writeLine = ({ start, cells, end }: TableLine) => start + cells.join("|") + end;

/** A table, or null when the text isn't one. Keeps every space, so what isn't edited stays as it was written. */
export function readTable(text: string): MarkdownTable | null {
  const [first, second, ...others] = text.split("\n");
  if (second === undefined) return null;
  const header = readLine(first);
  const rule = readLine(second);
  if (rule.cells.length !== header.cells.length || !rule.cells.every((cell) => /^\s*:?-+:?\s*$/.test(cell))) return null;
  return { header, rule, rows: others.map(readLine) };
}

export function writeTable({ header, rule, rows }: MarkdownTable): string {
  return [header, rule, ...rows].map(writeLine).join("\n");
}

export const countColumns = (table: MarkdownTable) => table.header.cells.length;

export function alignOf(table: MarkdownTable, column: number): ColumnAlign {
  const rule = table.rule.cells[column].trim();
  if (rule.startsWith(":") && rule.endsWith(":") && rule.length > 1) return "center";
  return rule.startsWith(":") ? "left" : rule.endsWith(":") ? "right" : null;
}

/** Row 0 holds the headers. */
export function cellText(table: MarkdownTable, row: number, column: number): string {
  const line = row === 0 ? table.header : table.rows[row - 1];
  return (line.cells[column] ?? "").trim().replace(/\\\|/g, "|");
}

function mapLines(table: MarkdownTable, change: (line: TableLine, kind: "header" | "rule" | "row", index: number) => TableLine): MarkdownTable {
  return {
    header: change(table.header, "header", 0),
    rule: change(table.rule, "rule", 0),
    rows: table.rows.map((line, index) => change(line, "row", index + 1)),
  };
}

const EMPTY_CELL = "  ";

/** A line may have fewer cells than the headers, which is the same as empty ones. */
function fill(line: TableLine, count: number): TableLine {
  if (line.cells.length >= count) return line;
  return { ...line, cells: [...line.cells, ...Array.from({ length: count - line.cells.length }, () => EMPTY_CELL)] };
}

/** Writes into a cell, and keeps its column lined up when it was. */
function writeCell(before: string, text: string): string {
  const clean = text.replace(/\s*\n\s*/g, " ").trim().replace(/\\\||\|/g, "\\|");
  if (before.trim() === "") return before.length > clean.length + 2 ? ` ${clean}`.padEnd(before.length) : ` ${clean} `;
  const start = /^\s*/.exec(before)![0];
  const end = /\s*$/.exec(before)![0];
  return start + (end.length > 1 ? clean.padEnd(before.length - start.length - 1) + " " : clean + end);
}

export function setCell(table: MarkdownTable, row: number, column: number, text: string): MarkdownTable {
  return mapLines(table, (line, kind, index) => {
    if (kind === "rule" || index !== row) return line;
    const { cells, ...rest } = fill(line, column + 1);
    return { ...rest, cells: cells.map((cell, at) => (at === column ? writeCell(cell, text) : cell)) };
  });
}

function insertAt<Item>(list: readonly Item[], index: number, items: readonly Item[]): Item[] {
  return [...list.slice(0, index), ...items, ...list.slice(index)];
}

function swap<Item>(list: readonly Item[], first: number, second: number): Item[] {
  const next = [...list];
  [next[first], next[second]] = [next[second], next[first]];
  return next;
}

/** `row` is 1 or more: Markdown has nothing above the headers. */
export function insertRows(table: MarkdownTable, row: number, count = 1): MarkdownTable {
  const empty = { ...table.header, cells: table.header.cells.map(() => EMPTY_CELL) };
  return { ...table, rows: insertAt(table.rows, row - 1, Array.from({ length: count }, () => empty)) };
}

export function insertColumns(table: MarkdownTable, column: number, count = 1): MarkdownTable {
  return mapLines(table, (line, kind) => {
    const filled = fill(line, column);
    return { ...filled, cells: insertAt(filled.cells, column, Array.from({ length: count }, () => (kind === "rule" ? " --- " : EMPTY_CELL))) };
  });
}

export function deleteRow(table: MarkdownTable, row: number): MarkdownTable {
  return { ...table, rows: table.rows.filter((_, index) => index !== row - 1) };
}

export function deleteColumn(table: MarkdownTable, column: number): MarkdownTable {
  return mapLines(table, (line) => ({ ...line, cells: line.cells.filter((_, index) => index !== column) }));
}

export function moveRow(table: MarkdownTable, row: number, to: number): MarkdownTable {
  return { ...table, rows: swap(table.rows, row - 1, to - 1) };
}

export function moveColumn(table: MarkdownTable, column: number, to: number): MarkdownTable {
  return mapLines(table, (line) => {
    const filled = fill(line, Math.max(column, to) + 1);
    return { ...filled, cells: swap(filled.cells, column, to) };
  });
}

export function setAlign(table: MarkdownTable, column: number, align: ColumnAlign): MarkdownTable {
  const write = (cell: string) => {
    const dashes = "-".repeat(Math.max(3, cell.replace(/[^-]/g, "").length));
    const rule = `${align === "left" || align === "center" ? ":" : ""}${dashes}${align === "right" || align === "center" ? ":" : ""}`;
    return cell.replace(/:?-+:?/, rule);
  };
  return { ...table, rule: { ...table.rule, cells: table.rule.cells.map((cell, index) => (index === column ? write(cell) : cell)) } };
}
