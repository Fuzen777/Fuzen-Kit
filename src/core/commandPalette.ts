import { VK_F1, type ShortcutKeyEventLike } from "./shortcut.js";

const VK_K = 75;

/**
 * Whether a key press opens the palette: `Ctrl+K` (by Windows virtual key, so layouts such as BÉPO's match) or `F1`.
 * An app with its own shortcut settings uses those instead, with these two as defaults.
 */
export function isCommandPaletteShortcut(event: ShortcutKeyEventLike): boolean {
  if (event.altKey || event.shiftKey || event.metaKey) return false;
  return event.ctrlKey ? event.keyCode === VK_K : event.keyCode === VK_F1;
}

export interface CommandPaletteSearchable {
  /** Text the search looks through. */
  searchText: string;
}

/** Keeps the items holding every typed word, in any order. */
export function filterPaletteItems<Item extends CommandPaletteSearchable>(items: readonly Item[], query: string): Item[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return items.filter((item) => {
    const text = item.searchText.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

/** Groups in the order they first appear, each with its items' positions in the whole list. */
export function groupPaletteItems<Item extends { group?: string }>(
  items: readonly Item[],
): { group: string; entries: { item: Item; index: number }[] }[] {
  const groups = new Map<string, { item: Item; index: number }[]>();
  items.forEach((item, index) => {
    const name = item.group ?? "";
    const entries = groups.get(name);
    if (entries) entries.push({ item, index });
    else groups.set(name, [{ item, index }]);
  });
  return [...groups].map(([group, entries]) => ({ group, entries }));
}
