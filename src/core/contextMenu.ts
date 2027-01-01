export type ContextMenuDensity = "comfortable" | "compact";

export interface ContextMenuPoint {
  x: number;
  y: number;
}

export interface ContextMenuSize {
  width: number;
  height: number;
}

export interface ContextMenuRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface ContextMenuItemEntry<Icon = unknown> {
  type?: "item";
  id: string;
  label: string;
  icon?: Icon;
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  /** Marks what is on or current. `false` says the item can be on, `undefined` that it can't. */
  checked?: boolean;
  /** An on/off choice: picking it flips its check and leaves the menu open, so several can change in one go. */
  keepOpen?: boolean;
  /** What is set now, shown before a submenu's arrow (such as "In Progress"). */
  value?: string;
  /** React only: shown as an icon in the row above the first group. Needs an icon, and only counts in the main menu. */
  quick?: boolean;
  submenu?: readonly ContextMenuEntry<Icon>[];
  /** React only: a field over the submenu that narrows it. A text replaces its "Find in <Label>" placeholder. */
  submenuFind?: boolean | string;
  /** How many rows a submenu with a find field shows at once. The others scroll. 8 unless given, 0 for as many as fit. */
  submenuLimit?: number;
  /**
   * Offers to create what was typed in the submenu's find field, when nothing has that exact name. Gets the name,
   * and returns the new item to show it in the list. The menu stays open when that item has `keepOpen`.
   */
  submenuCreate?: (name: string) => ContextMenuItemEntry<Icon> | void;
  onSelect?: () => void;
}

export interface ContextMenuSeparatorEntry {
  type: "separator";
  id?: string;
}

export interface ContextMenuHeadingEntry {
  type: "heading";
  id?: string;
  label: string;
}

export type ContextMenuEntry<Icon = unknown> =
  | ContextMenuItemEntry<Icon>
  | ContextMenuSeparatorEntry
  | ContextMenuHeadingEntry;

export interface NativeContextMenuGuardOptions {
  root?: Document | HTMLElement;
  allowEditable?: boolean;
  allowDevShiftClick?: boolean;
}

/** The entries between two separators, drawn together in one well. */
export interface ContextMenuGroup<Icon = unknown> {
  heading?: string;
  items: readonly ContextMenuItemEntry<Icon>[];
}

export function isContextMenuItem<Icon>(
  entry: ContextMenuEntry<Icon>,
): entry is ContextMenuItemEntry<Icon> {
  return entry.type !== "separator" && entry.type !== "heading";
}

/** Splits entries at each separator and heading. Groups left without items are dropped. */
export function groupContextMenuEntries<Icon>(
  entries: readonly ContextMenuEntry<Icon>[],
): ContextMenuGroup<Icon>[] {
  const groups: { heading?: string; items: ContextMenuItemEntry<Icon>[] }[] = [{ items: [] }];
  for (const entry of entries) {
    if (isContextMenuItem(entry)) groups[groups.length - 1].items.push(entry);
    else groups.push({ heading: entry.type === "heading" ? entry.label : undefined, items: [] });
  }
  return groups.filter((group) => group.items.length > 0);
}

export interface ContextMenuMatch<Icon = unknown> {
  item: ContextMenuItemEntry<Icon>;
  /** The item's name after those of the submenus it is in. */
  label: string;
  icon?: Icon;
}

/** The actions whose name contains the text, with those in submenus. Submenus themselves are left out. */
export function findContextMenuItems<Icon>(
  entries: readonly ContextMenuEntry<Icon>[],
  text: string,
): ContextMenuMatch<Icon>[] {
  const wanted = text.trim().toLowerCase();
  const matches: ContextMenuMatch<Icon>[] = [];
  const visit = (level: readonly ContextMenuEntry<Icon>[], path: string, pathIcon?: Icon) => {
    for (const item of level) {
      if (!isContextMenuItem(item)) continue;
      const label = path ? `${path} › ${item.label}` : item.label;
      const icon = item.icon ?? pathIcon;
      if (item.submenu && item.submenu.length > 0) visit(item.submenu, label, icon);
      else if (label.toLowerCase().includes(wanted)) matches.push({ item, label, icon });
    }
  };
  visit(entries, "");
  return matches;
}

/** The exact name first, then names starting with the text, then the others, each in their own order. */
export function rankByMatch<Row extends { label: string }>(rows: readonly Row[], text: string): Row[] {
  const wanted = text.trim().toLowerCase();
  const rank = ({ label }: Row) => {
    const name = label.toLowerCase();
    return name === wanted ? 0 : name.startsWith(wanted) ? 1 : 2;
  };
  return [0, 1, 2].flatMap((wantedRank) => rows.filter((row) => rank(row) === wantedRank));
}

/** Share of the pairs of letters two names have in common, from 0 to 1. */
function compareNames(first: string, second: string): number {
  const pairsOf = (name: string) =>
    new Set(Array.from({ length: Math.max(name.length - 1, 1) }, (_, index) => name.slice(index, index + 2)));
  const firstPairs = pairsOf(first);
  const secondPairs = pairsOf(second);
  const shared = [...firstPairs].filter((pair) => secondPairs.has(pair)).length;
  return (2 * shared) / (firstPairs.size + secondPairs.size);
}

/** Below this, a name isn't close enough to be what was meant. */
const CLOSE_ENOUGH = 0.3;
const MAX_CLOSEST = 3;

/** Up to three names that what was typed could be a mistake for, the closest first. */
export function findClosestNames<Row extends { label: string }>(rows: readonly Row[], text: string): Row[] {
  const wanted = text.trim().toLowerCase();
  return rows
    .map((row) => ({ row, score: compareNames(row.label.toLowerCase(), wanted) }))
    .filter(({ score }) => score >= CLOSE_ENOUGH)
    .sort((first, second) => second.score - first.score)
    .slice(0, MAX_CLOSEST)
    .map(({ row }) => row);
}

/** A name around the letters that were typed, or null when they aren't in it. Looks at its last part first. */
export function splitAtMatch(label: string, text: string): [before: string, match: string, after: string] | null {
  const wanted = text.trim().toLowerCase();
  const name = label.toLowerCase();
  // Some letters change length in lower case, which would mark the wrong ones.
  if (!wanted || name.length !== label.length) return null;
  const at = name.lastIndexOf(wanted);
  return at < 0 ? null : [label.slice(0, at), label.slice(at, at + wanted.length), label.slice(at + wanted.length)];
}

/** "Ctrl+Shift+C" as its keys. A last "+" is a key itself. */
export function splitShortcutKeys(shortcut: string): string[] {
  return shortcut.split(/\+(?=.)/).filter(Boolean);
}

/** The next enabled item, from `startIndex` on and around, whose name starts with the text. -1 without one. */
export function findItemByPrefix(
  items: readonly { label: string; disabled?: boolean }[],
  text: string,
  startIndex: number,
): number {
  const wanted = text.toLowerCase();
  for (let step = 0; step < items.length; step += 1) {
    const index = (Math.max(startIndex, 0) + step) % items.length;
    const item = items[index];
    if (!item.disabled && item.label.toLowerCase().startsWith(wanted)) return index;
  }
  return -1;
}

/** Letters typed within this time make one word. */
export const MENU_TYPE_RESET_MS = 700;
/** How long a row on the way to an open submenu waits before it takes over, once the pointer stops heading there. */
export const MENU_AIM_GRACE_MS = 260;
/** How far back the pointer's direction is read from. */
const AIM_TRAIL_MS = 90;

/** Follows the pointer to tell whether it is heading for an open submenu. */
export interface MenuAim {
  track: (point: ContextMenuPoint, time: number) => void;
  isHeadingFor: (point: ContextMenuPoint, submenu: Pick<ContextMenuRect, "left" | "right" | "top" | "bottom">) => boolean;
}

function isInsideTriangle(
  point: ContextMenuPoint,
  first: ContextMenuPoint,
  second: ContextMenuPoint,
  third: ContextMenuPoint,
): boolean {
  const side = (from: ContextMenuPoint, to: ContextMenuPoint) =>
    (point.x - to.x) * (from.y - to.y) - (from.x - to.x) * (point.y - to.y);
  const sides = [side(first, second), side(second, third), side(third, first)];
  return !(sides.some((value) => value < 0) && sides.some((value) => value > 0));
}

export function createMenuAim(): MenuAim {
  const trail: { point: ContextMenuPoint; time: number }[] = [];
  return {
    track(point, time) {
      trail.push({ point: { x: point.x, y: point.y }, time });
      while (trail.length > 1 && time - trail[0].time > AIM_TRAIL_MS) trail.shift();
    },
    isHeadingFor(point, submenu) {
      const from = trail[0]?.point;
      if (!from) return false;
      const isOnRight = submenu.left >= from.x;
      const edge = isOnRight ? submenu.left : submenu.right;
      // A step back from where the pointer was, so a straight move sideways counts too.
      const start = { x: from.x + (isOnRight ? -4 : 4), y: from.y };
      return isInsideTriangle(
        point,
        start,
        { x: edge, y: submenu.top - 8 },
        { x: edge, y: submenu.bottom + 8 },
      );
    },
  };
}

const NON_EDITABLE_INPUT_TYPES = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "hidden",
  "image",
  "radio",
  "range",
  "reset",
  "submit",
]);

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Computes a viewport-clamped position for a root context menu.
 * Keeps the pointer anchor `(x, y)` whenever it fits, sliding only when crossing an edge.
 */
export function computeContextMenuPosition(
  pointer: ContextMenuPoint,
  menuSize: ContextMenuSize,
  viewport: ContextMenuSize,
  edgePx = 8,
): { left: number; top: number } {
  const maxLeft = Math.max(edgePx, viewport.width - menuSize.width - edgePx);
  const maxTop = Math.max(edgePx, viewport.height - menuSize.height - edgePx);
  return {
    left: clamp(pointer.x, edgePx, maxLeft),
    top: clamp(pointer.y, edgePx, maxTop),
  };
}

/** Panel border and padding, then the well's: what lies over the first row of a submenu. */
export const MENU_ROW_INSET_PX = 10;
/** The same without the well, for a submenu that starts with its find field. */
export const MENU_FIELD_INSET_PX = 6;

/**
 * Computes a viewport-clamped position for a nested submenu.
 * Prefers the right side of its parent and flips left when it would overflow. `insetPx` is what
 * the submenu has over its first row, so that row lines up with the one that opened it.
 */
export function computeSubmenuPosition(
  parentRect: ContextMenuRect,
  submenuSize: ContextMenuSize,
  viewport: ContextMenuSize,
  edgePx = 8,
  overlapPx = 4,
  insetPx = 4,
): { left: number; top: number; side: "right" | "left" } {
  const rightCandidate = parentRect.right - overlapPx;
  const fitsRight = rightCandidate + submenuSize.width + edgePx <= viewport.width;
  const leftCandidate = parentRect.left - submenuSize.width + overlapPx;
  const side: "right" | "left" = fitsRight ? "right" : "left";
  const maxLeft = Math.max(edgePx, viewport.width - submenuSize.width - edgePx);
  const maxTop = Math.max(edgePx, viewport.height - submenuSize.height - edgePx);

  return {
    left: clamp(side === "right" ? rightCandidate : leftCandidate, edgePx, maxLeft),
    top: clamp(parentRect.top - insetPx, edgePx, maxTop),
    side,
  };
}

/** Rows a submenu with a find field shows at once. */
export const MENU_LIMIT = 8;

export interface FieldSubmenuPlace {
  left: number;
  side: "right" | "left";
  /** From the top of the window, or from its bottom when the results are above the field. */
  top?: number;
  bottom?: number;
  maxHeight: number;
  flipped: boolean;
}

/**
 * Places a submenu that starts with a find field: the field stays level with its row, with the results
 * below it, or above it when only that side has the room. `size` is the tallest it can get, so typing
 * never moves it.
 */
export function computeFieldSubmenuPosition(
  parentRect: ContextMenuRect,
  size: ContextMenuSize,
  viewport: ContextMenuSize,
  edgePx = 8,
  overlapPx = 4,
  insetPx = MENU_FIELD_INSET_PX,
): FieldSubmenuPlace {
  const { left, side } = computeSubmenuPosition(parentRect, size, viewport, edgePx, overlapPx, insetPx);
  const top = Math.max(edgePx, parentRect.top - insetPx);
  const bottom = Math.max(edgePx, viewport.height - parentRect.bottom - insetPx);
  const roomBelow = viewport.height - edgePx - top;
  const roomAbove = viewport.height - edgePx - bottom;
  return size.height > roomBelow && roomAbove > roomBelow
    ? { left, side, bottom, maxHeight: roomAbove, flipped: true }
    : { left, side, top, maxHeight: roomBelow, flipped: false };
}

/**
 * Returns `true` when `target` is inside an editable control or explicitly opts in
 * to the platform's native context menu via `data-fui-allow-native-context-menu`.
 */
export function isEditableContextTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest("[data-fui-allow-native-context-menu]")) return true;
  if (target.closest("textarea")) return true;

  const contentEditable = target.closest("[contenteditable]");
  if (contentEditable) {
    const attr = contentEditable.getAttribute("contenteditable");
    if (attr === "" || attr === "true" || attr === "plaintext-only") return true;
  }

  const input = target.closest("input");
  if (input) {
    const type = (input.getAttribute("type") ?? "text").toLowerCase();
    return !NON_EDITABLE_INPUT_TYPES.has(type);
  }

  return false;
}

/**
 * Suppresses the browser/WebView native right-click menu outside editable text controls.
 * Returns a cleanup function that detaches the listener.
 */
export function attachNativeContextMenuGuard(
  options: NativeContextMenuGuardOptions = {},
): () => void {
  const root = options.root ?? (typeof document !== "undefined" ? document : null);
  if (!root) return () => {};

  const allowEditable = options.allowEditable ?? true;
  const allowDevShiftClick = options.allowDevShiftClick ?? false;

  const onContextMenu = (event: Event) => {
    const mouseEvent = event as MouseEvent;
    if (mouseEvent.defaultPrevented) return;
    if (allowDevShiftClick && mouseEvent.shiftKey) return;
    if (allowEditable && isEditableContextTarget(mouseEvent.target)) return;
    mouseEvent.preventDefault();
  };

  root.addEventListener("contextmenu", onContextMenu);
  return () => {
    root.removeEventListener("contextmenu", onContextMenu);
  };
}
