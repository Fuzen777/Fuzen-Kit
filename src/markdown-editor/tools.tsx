import type { ReactNode } from "react";
import { insertCallout, setTextColor, toggleCodeBlock, toggleHighlight, toggleInline, toggleLines, toggleLink, toggleQuote, type Edit } from "./edits.js";
import { EDITOR_ICONS } from "./icons.js";

export type ToolId = "bold" | "italic" | "strike" | "code" | "link" | "color" | "heading" | "bullet" | "numbered" | "checklist" | "quote" | "codeblock" | "table" | "callout";

export interface Tool {
  id: ToolId;
  label: string;
  icon: ReactNode;
  /** Groups have a line between them. */
  group: 1 | 2 | 3;
  shortcut?: string;
}

export const TOOLS: readonly Tool[] = [
  { id: "bold", label: "Bold", group: 1, shortcut: "Ctrl+B", icon: EDITOR_ICONS.bold },
  { id: "italic", label: "Italic", group: 1, shortcut: "Ctrl+I", icon: EDITOR_ICONS.italic },
  { id: "strike", label: "Strikethrough", group: 1, shortcut: "Ctrl+Shift+X", icon: EDITOR_ICONS.strike },
  { id: "code", label: "Inline Code", group: 1, shortcut: "Ctrl+E", icon: EDITOR_ICONS.code },
  { id: "link", label: "Link", group: 1, shortcut: "Ctrl+K", icon: EDITOR_ICONS.link },
  { id: "color", label: "Text Color", group: 1, icon: null },
  { id: "heading", label: "Heading", group: 2, icon: EDITOR_ICONS.heading },
  { id: "bullet", label: "Bullet List", group: 2, icon: EDITOR_ICONS.bullet },
  { id: "numbered", label: "Numbered List", group: 2, icon: EDITOR_ICONS.numbered },
  { id: "checklist", label: "Checklist", group: 2, icon: EDITOR_ICONS.checklist },
  { id: "quote", label: "Quote", group: 3, icon: EDITOR_ICONS.quote },
  { id: "codeblock", label: "Code Block", group: 3, icon: EDITOR_ICONS.codeblock },
  { id: "table", label: "Insert Table", group: 3, icon: EDITOR_ICONS.table },
  { id: "callout", label: "Insert Callout", group: 3, icon: EDITOR_ICONS.callout },
];

/** What one line can hold, and a table cell. */
export const LINE_TOOLS: readonly ToolId[] = ["bold", "italic", "code", "link"];
export const CELL_TOOLS: readonly ToolId[] = ["bold", "italic", "strike", "code", "link", "color"];
export const HOVER_TOOLS: readonly ToolId[] = ["bold", "italic", "strike", "code", "link", "color", "bullet", "numbered", "checklist"];

export const EDITS: Readonly<Record<Exclude<ToolId, "color" | "heading" | "table">, Edit>> = {
  bold: toggleInline("bold"),
  italic: toggleInline("italic"),
  strike: toggleInline("strike"),
  code: toggleInline("code"),
  link: toggleLink,
  bullet: toggleLines("bullet"),
  numbered: toggleLines("numbered"),
  checklist: toggleLines("checklist"),
  quote: toggleQuote,
  codeblock: toggleCodeBlock,
  callout: insertCallout,
};

export { setTextColor, toggleHighlight, toggleLines };

/** By the key's place on a Windows keyboard, so layouts such as BÉPO keep the same shortcuts. */
export function readShortcut(event: KeyboardEvent): { tool: ToolId; level?: number } | null {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.getModifierState?.("AltGraph")) return null;
  if (event.shiftKey) return event.keyCode === 88 ? { tool: "strike" } : null;
  const level = event.keyCode - 48;
  if (level >= 1 && level <= 4) return { tool: "heading", level };
  const tool = ({ 66: "bold", 73: "italic", 69: "code", 75: "link" } as const)[event.keyCode];
  return tool ? { tool } : null;
}
