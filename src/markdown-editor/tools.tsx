import type { ReactNode } from "react";
import { clearFormatting, setCallout, setTextColor, toggleCodeBlock, toggleHighlight, toggleInline, toggleLines, toggleLink, toggleQuote, toggleTag, type Edit } from "./edits.js";
import { EDITOR_ICONS } from "./icons.js";

export type ToolId =
  | "bold" | "italic" | "underline" | "strike" | "code" | "link" | "color" | "highlight" | "sub" | "sup" | "key" | "clear"
  | "heading" | "bullet" | "numbered" | "checklist" | "quote" | "codeblock" | "table" | "callout";

export interface Tool {
  id: ToolId;
  label: string;
  icon: ReactNode;
  /** Groups have a line between them. The first two are about the text itself, the others about whole lines. */
  group: 1 | 2 | 3 | 4;
  shortcut?: string;
}

export const TOOLS: readonly Tool[] = [
  { id: "bold", label: "Bold", group: 1, shortcut: "Ctrl+B", icon: EDITOR_ICONS.bold },
  { id: "italic", label: "Italic", group: 1, shortcut: "Ctrl+I", icon: EDITOR_ICONS.italic },
  { id: "underline", label: "Underline", group: 1, shortcut: "Ctrl+U", icon: EDITOR_ICONS.underline },
  { id: "strike", label: "Strikethrough", group: 1, shortcut: "Ctrl+Shift+X", icon: EDITOR_ICONS.strike },
  { id: "code", label: "Inline Code", group: 1, shortcut: "Ctrl+E", icon: EDITOR_ICONS.code },
  { id: "link", label: "Link", group: 1, shortcut: "Ctrl+K", icon: EDITOR_ICONS.link },
  { id: "color", label: "Text Color", group: 2, icon: null },
  { id: "highlight", label: "Highlight", group: 2, icon: EDITOR_ICONS.highlight },
  { id: "sub", label: "Subscript", group: 2, icon: EDITOR_ICONS.sub },
  { id: "sup", label: "Superscript", group: 2, icon: EDITOR_ICONS.sup },
  { id: "key", label: "Keyboard Key", group: 2, icon: EDITOR_ICONS.key },
  { id: "clear", label: "Clear Formatting", group: 2, icon: EDITOR_ICONS.clear },
  { id: "heading", label: "Heading", group: 3, icon: EDITOR_ICONS.heading },
  { id: "bullet", label: "Bullet List", group: 3, shortcut: "Ctrl+Shift+8", icon: EDITOR_ICONS.bullet },
  { id: "numbered", label: "Numbered List", group: 3, shortcut: "Ctrl+Shift+7", icon: EDITOR_ICONS.numbered },
  { id: "checklist", label: "Checklist", group: 3, shortcut: "Ctrl+L", icon: EDITOR_ICONS.checklist },
  { id: "quote", label: "Quote", group: 4, icon: EDITOR_ICONS.quote },
  { id: "codeblock", label: "Code Block", group: 4, icon: EDITOR_ICONS.codeblock },
  { id: "table", label: "Insert Table", group: 4, icon: EDITOR_ICONS.table },
  { id: "callout", label: "Callout", group: 4, icon: EDITOR_ICONS.callout },
];

/** About the text itself: what one line can hold, and a table cell. */
export const TEXT_TOOLS: readonly ToolId[] = TOOLS.filter(({ group }) => group <= 2).map(({ id }) => id);
/** The ones in the hover toolbar. The other text tools are behind its … button. */
export const HOVER_TOOLS: readonly ToolId[] = ["bold", "italic", "underline", "strike", "code", "link", "color", "clear"];

export const EDITS: Readonly<Record<Exclude<ToolId, "color" | "heading" | "table">, Edit>> = {
  bold: toggleInline("bold"),
  italic: toggleInline("italic"),
  underline: toggleTag("underline"),
  strike: toggleInline("strike"),
  code: toggleInline("code"),
  link: toggleLink,
  highlight: toggleHighlight,
  sub: toggleTag("sub"),
  sup: toggleTag("sup"),
  key: toggleTag("key"),
  clear: clearFormatting,
  bullet: toggleLines("bullet"),
  numbered: toggleLines("numbered"),
  checklist: toggleLines("checklist"),
  quote: toggleQuote,
  codeblock: toggleCodeBlock,
  callout: setCallout("note"),
};

export { setTextColor, toggleHighlight, toggleLines };

/** By the key's place on a Windows keyboard, so layouts such as BÉPO keep the same shortcuts. */
export function readShortcut(event: KeyboardEvent): { tool: ToolId; level?: number } | null {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.getModifierState?.("AltGraph")) return null;
  if (event.shiftKey) {
    const tool = ({ 88: "strike", 55: "numbered", 56: "bullet", 57: "checklist" } as const)[event.keyCode];
    return tool ? { tool } : null;
  }
  const level = event.keyCode - 48;
  if (level >= 1 && level <= 4) return { tool: "heading", level };
  const tool = ({ 66: "bold", 73: "italic", 85: "underline", 69: "code", 75: "link", 76: "checklist" } as const)[event.keyCode];
  return tool ? { tool } : null;
}
