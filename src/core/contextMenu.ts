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
