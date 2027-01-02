import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import {
  MENU_AIM_GRACE_MS,
  MENU_FIELD_INSET_PX,
  MENU_LIMIT,
  MENU_ROW_INSET_PX,
  MENU_TYPE_RESET_MS,
  attachNativeContextMenuGuard,
  computeContextMenuPosition,
  computeFieldSubmenuPosition,
  computeSubmenuPosition,
  createMenuAim,
  findClosestNames,
  findContextMenuItems,
  findItemByPrefix,
  groupContextMenuEntries,
  isContextMenuItem,
  rankByMatch,
  splitAtMatch,
  splitShortcutKeys,
  type ContextMenuDensity,
  type ContextMenuEntry,
  type ContextMenuItemEntry,
  type ContextMenuPoint,
} from "../core/contextMenu.js";
import { ICONS } from "../core/icons.js";
import { OVERLAY_EXIT_MS } from "../core/primitives.js";
import { useAnimatedPresence } from "./useAnimatedPresence.js";

export type ReactContextMenuEntry = ContextMenuEntry<ReactNode>;
export type ReactContextMenuItem = ContextMenuItemEntry<ReactNode>;

export interface ContextMenuProps {
  open: boolean;
  x: number;
  y: number;
  items: readonly ReactContextMenuEntry[];
  onClose: () => void;
  density?: ContextMenuDensity;
  /** A field over the menu that finds its actions, with those in submenus. A text replaces "Find an Action". */
  find?: boolean | string;
  reducedMotion?: boolean;
  ariaLabel?: string;
  portalTarget?: Element | null;
  className?: string;
}

export interface ContextMenuOpenOptions {
  density?: ContextMenuDensity;
  /** A field over the menu that finds its actions, with those in submenus. A text replaces "Find an Action". */
  find?: boolean | string;
  ariaLabel?: string;
}

export interface ContextMenuContextValue {
  openContextMenu: (
    eventOrPoint: MouseEvent | ReactMouseEvent | ContextMenuPoint,
    items: readonly ReactContextMenuEntry[],
    options?: ContextMenuOpenOptions,
  ) => void;
  closeContextMenu: () => void;
}

export interface ContextMenuProviderProps {
  children: ReactNode;
  density?: ContextMenuDensity;
  reducedMotion?: boolean;
  suppressNativeMenu?: boolean;
  allowEditableNativeMenu?: boolean;
  allowDevShiftClick?: boolean;
  portalTarget?: Element | null;
}

const ContextMenuContext = createContext<ContextMenuContextValue | null>(null);

function getViewportSize(): { width: number; height: number } {
  if (typeof document === "undefined") return { width: 1024, height: 768 };
  return {
    width: document.documentElement.clientWidth || window.innerWidth,
    height: document.documentElement.clientHeight || window.innerHeight,
  };
}

function hasSubmenu(item: ReactContextMenuItem): boolean {
  return Boolean(item.submenu && (item.submenu.length > 0 || item.submenuCreate));
}

/** The row that creates what was typed. */
const CREATE_ID = "fui-menu-create";
const PLUS =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
/** A row's height in each density, as in `styles.css`. */
const ROW_HEIGHT: Record<ContextMenuDensity, number> = { compact: 30, comfortable: 34 };

/** An item as drawn: a search result carries the names of the submenus it is in. */
interface MenuRow {
  item: ReactContextMenuItem;
  label: string;
  icon?: ReactNode;
}

const toRow = (item: ReactContextMenuItem): MenuRow => ({ item, label: item.label, icon: item.icon });

/** What the user flipped while the menu is open, until the app passes a new `checked`. */
type Flips = Readonly<Record<string, { from: boolean; to: boolean }>>;

function isItemOn(item: ReactContextMenuItem, flips: Flips): boolean {
  const flip = flips[item.id];
  const checked = item.checked ?? false;
  return flip && flip.from === checked ? flip.to : checked;
}

/** Items created while the menu is open, by the submenu they are in. */
type Created = Readonly<Record<string, readonly ReactContextMenuItem[]>>;

/** Puts created items first in their submenu, until the app passes them itself. */
function addCreated(entries: readonly ReactContextMenuEntry[], created: Created): readonly ReactContextMenuEntry[] {
  return entries.map((entry) => {
    if (!isContextMenuItem(entry) || !entry.submenu) return entry;
    const submenu = addCreated(entry.submenu, created);
    const known = new Set(submenu.filter(isContextMenuItem).map((item) => item.id));
    const added = (created[entry.id] ?? []).filter((item) => !known.has(item.id));
    return { ...entry, submenu: [...added, ...submenu] };
  });
}

/** A name with the letters that were typed marked. */
function MarkedName({ label, text }: { label: string; text: string }) {
  const parts = splitAtMatch(label, text);
  if (!parts) return label;
  return (
    <>
      {parts[0]}
      <span className="fui-menu-match">{parts[1]}</span>
      {parts[2]}
    </>
  );
}

interface MenuPlace {
  left: number;
  top?: number;
  bottom?: number;
  maxHeight?: number;
  side: string;
  /** The results are above the find field. */
  flipped?: boolean;
}

interface OpenSubmenu {
  id: string;
  /** Its row's top and bottom, with the panel's sides. */
  rect: { left: number; right: number; top: number; bottom: number; width: number; height: number };
  /** Goes up each time the keyboard goes into it. 0 while only the pointer opened it. */
  entered: number;
}

interface MenuLevelProps {
  entries: readonly ReactContextMenuEntry[];
  x: number;
  y: number;
  parentRect?: OpenSubmenu["rect"];
  entered?: number;
  find?: string;
  /** Rows shown at once, in a submenu with a find field. */
  limit?: number;
  density: ContextMenuDensity;
  reducedMotion: boolean;
  ariaLabel?: string;
  className?: string;
  flips: Flips;
  onPick: (item: ReactContextMenuItem) => void;
  onCreate: (parent: ReactContextMenuItem, name: string) => void;
  /** Creates what was typed here. */
  create?: (name: string) => void;
  onCloseAll: () => void;
  /** Back to the menu this submenu belongs to. */
  onLeave?: () => void;
  onPointerInside?: () => void;
  panels: React.RefObject<Set<HTMLElement>>;
  /** Given the panel, so the menu it belongs to knows where the pointer is heading. */
  outerRef?: React.RefObject<HTMLDivElement | null>;
  closing: boolean;
}

function MenuLevel({
  entries,
  x,
  y,
  parentRect,
  entered = 0,
  find,
  limit,
  density,
  reducedMotion,
  ariaLabel,
  className,
  flips,
  onPick,
  onCreate,
  create,
  onCloseAll,
  onLeave,
  onPointerInside,
  panels,
  outerRef,
  closing,
}: MenuLevelProps) {
  const isRoot = !parentRect;
  const hasCreate = create !== undefined;
  const baseId = useId();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const submenuRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const tallest = useRef(0);
  const [place, setPlace] = useState<MenuPlace>({
    left: x,
    top: y,
    side: isRoot ? "below" : "right",
  });
  const [activeId, setActiveId] = useState<string | null>(null);
  const [submenu, setSubmenu] = useState<OpenSubmenu | null>(null);
  const [query, setQuery] = useState("");

  const [aim] = useState(createMenuAim);
  const waiting = useRef<{ row: MenuRow; timer: ReturnType<typeof setTimeout> } | null>(null);
  const typed = useRef({ text: "", time: 0 });
  const pointer = useRef<ContextMenuPoint | null>(null);
  /**
   * Where the pointer was when a key was pressed, or when the menu opened under it: rows that come under a
   * pointer that doesn't move don't count, so they never take the keyboard from a field.
   */
  const restingPointer = useRef<ContextMenuPoint | null>(isRoot ? { x, y } : null);
  /** What was on when a list with a field opened, which comes first. Kept, so nothing jumps after a click. */
  const [firstIds] = useState<ReadonlySet<string>>(
    () =>
      new Set(
        isRoot || find === undefined
          ? []
          : entries.filter(isContextMenuItem).filter((item) => isItemOn(item, flips)).map((item) => item.id),
      ),
  );

  const quickItems = useMemo(
    () => (isRoot ? entries.filter(isContextMenuItem).filter((item) => item.quick && item.icon && !hasSubmenu(item)) : []),
    [entries, isRoot],
  );
  const isSearching = find !== undefined && query.trim() !== "";
  const found = useMemo<MenuRow[]>(() => {
    if (!isSearching) return [];
    if (isRoot) return rankByMatch(findContextMenuItems(entries, query), query);
    const wanted = query.trim().toLowerCase();
    const items = entries.filter(isContextMenuItem).filter((item) => item.label.toLowerCase().includes(wanted));
    return rankByMatch(items.map(toRow), query);
  }, [entries, isRoot, isSearching, query]);
  const closest = useMemo<MenuRow[]>(() => {
    if (!isSearching || found.length > 0) return [];
    return findClosestNames(isRoot ? findContextMenuItems(entries, "") : entries.filter(isContextMenuItem).map(toRow), query);
  }, [entries, found, isRoot, isSearching, query]);
  const groups = useMemo<{ heading?: string; rows: MenuRow[] }[]>(() => {
    if (isSearching) return [{ rows: found.length > 0 ? found : closest }];
    return groupContextMenuEntries(entries)
      .map((group) => {
        const items = group.items.filter((item) => !quickItems.includes(item));
        const isFirst = (item: ReactContextMenuItem) => firstIds.has(item.id);
        return {
          heading: group.heading,
          rows: [...items.filter(isFirst), ...items.filter((item) => !isFirst(item))].map(toRow),
        };
      })
      .filter((group) => group.rows.length > 0);
  }, [closest, entries, firstIds, found, isSearching, quickItems]);
  const rows = groups.flatMap((group) => group.rows);
  const typedName = query.trim();
  const offersCreate =
    create !== undefined &&
    isSearching &&
    !entries.some((entry) => isContextMenuItem(entry) && entry.label.toLowerCase() === typedName.toLowerCase());
  const hasIcons = rows.some((row) => row.icon !== undefined);
  const shownQuick = isSearching ? [] : quickItems;
  // While typing, what Enter picks is highlighted from the start. A close name is only a guess, so Create goes before it.
  const firstRowId = rows.find((row) => !row.item.disabled)?.item.id ?? null;
  const readyId = !isSearching ? null : offersCreate && (found.length === 0 || firstRowId === null) ? CREATE_ID : firstRowId;
  const currentId = activeId ?? readyId;
  const submenuItem = submenu ? rows.find((row) => row.item.id === submenu.id)?.item : undefined;

  const stopWaiting = useCallback(() => {
    if (waiting.current) clearTimeout(waiting.current.timer);
    waiting.current = null;
  }, []);
  useEffect(() => stopWaiting, [stopWaiting]);

  useEffect(() => {
    const node = panelRef.current;
    const all = panels.current;
    if (!node) return;
    all.add(node);
    if (outerRef) outerRef.current = node;
    return () => {
      all.delete(node);
    };
  }, [outerRef, panels]);

  // Placed at its full height and left there, so narrowing it with the field never moves it.
  useLayoutEffect(() => {
    const node = panelRef.current;
    if (!node) return;
    // Not its rectangle: the opening animation is already shifting that one.
    const box = node.getBoundingClientRect();
    const size = { width: node.offsetWidth || box.width, height: node.offsetHeight || box.height };
    if (parentRect && limit !== undefined) {
      const withCreate = size.height + (hasCreate ? ROW_HEIGHT[density] : 0);
      tallest.current = Math.max(tallest.current, withCreate);
      setPlace(computeFieldSubmenuPosition(parentRect, { ...size, height: tallest.current }, getViewportSize()));
    } else if (parentRect) {
      const inset = find === undefined ? MENU_ROW_INSET_PX : MENU_FIELD_INSET_PX;
      setPlace(computeSubmenuPosition(parentRect, size, getViewportSize(), 8, 4, inset));
    } else {
      const next = computeContextMenuPosition({ x, y }, size, getViewportSize());
      setPlace({ ...next, side: next.top < y ? "above" : "below" });
    }
  }, [x, y, parentRect, find, limit, hasCreate, entries.length, density]);

  // Also outside the menu, which gets shorter and taller again under a pointer that rests.
  useEffect(() => {
    const follow = (event: MouseEvent) => {
      pointer.current = { x: event.clientX, y: event.clientY };
    };
    document.addEventListener("mousemove", follow, true);
    return () => document.removeEventListener("mousemove", follow, true);
  }, []);

  const focusLevel = useCallback(() => {
    const target = inputRef.current ?? panelRef.current;
    if (target && document.activeElement !== target) target.focus({ preventScroll: true });
  }, []);

  // A field is ready to type in as soon as its menu opens, also when the pointer opened it.
  const takesKeyboard = isRoot || find !== undefined;
  useEffect(() => {
    if (takesKeyboard && !closing) focusLevel();
  }, [takesKeyboard, closing, focusLevel]);

  // The keyboard came in: its first item is ready.
  const [seenEntered, setSeenEntered] = useState(0);
  if (entered !== seenEntered) {
    setSeenEntered(entered);
    if (entered > 0) setActiveId(firstRowId);
  }
  useEffect(() => {
    if (entered > 0) focusLevel();
  }, [entered, focusLevel]);

  const rowId = (id: string) => `${baseId}-${id}`;
  const rowNode = (id: string) => document.getElementById(rowId(id));

  const openSubmenuOf = (item: ReactContextMenuItem, withKeyboard: boolean) => {
    const row = rowNode(item.id)?.getBoundingClientRect();
    const panel = panelRef.current?.getBoundingClientRect();
    if (!row || !panel) return;
    setSubmenu((current) => {
      if (current?.id === item.id) return withKeyboard ? { ...current, entered: current.entered + 1 } : current;
      return {
        id: item.id,
        rect: {
          left: panel.left,
          right: panel.right,
          width: panel.width,
          top: row.top,
          bottom: row.bottom,
          height: row.height,
        },
        entered: withKeyboard ? 1 : 0,
      };
    });
  };

  const settleOn = (row: MenuRow) => {
    stopWaiting();
    // The submenu that had the keyboard goes: back here first, before another field takes it.
    if (submenu && submenu.id !== row.item.id) focusLevel();
    setActiveId(row.item.id);
    if (hasSubmenu(row.item)) openSubmenuOf(row.item, false);
    else setSubmenu(null);
  };

  const isHeadingForSubmenu = (event: ReactMouseEvent): boolean => {
    const box = submenuRef.current?.getBoundingClientRect();
    return box !== undefined && aim.isHeadingFor({ x: event.clientX, y: event.clientY }, box);
  };

  const waitOn = (row: MenuRow) => {
    stopWaiting();
    waiting.current = { row, timer: setTimeout(() => settleOn(row), MENU_AIM_GRACE_MS) };
  };

  /** The pointer may not have moved since the menu opened under it. */
  const restPointer = () => {
    restingPointer.current = pointer.current ?? restingPointer.current;
  };

  const isResting = (event: ReactMouseEvent): boolean => {
    const resting = restingPointer.current;
    return resting !== null && resting.x === event.clientX && resting.y === event.clientY;
  };

  const handlePointerMove = (event: ReactMouseEvent) => {
    const point = { x: event.clientX, y: event.clientY };
    restingPointer.current = null;
    aim.track(point, event.timeStamp);
    // Still on its way: the row under the pointer keeps waiting, however slow the move is.
    if (waiting.current && isHeadingForSubmenu(event)) waitOn(waiting.current.row);
  };

  const enterRow = (row: MenuRow, event: ReactMouseEvent) => {
    if (row.item.disabled || isResting(event)) return;
    if (submenu && submenu.id !== row.item.id && isHeadingForSubmenu(event)) waitOn(row);
    else settleOn(row);
  };

  const choose = (item: ReactContextMenuItem) => {
    onPick(item);
    if (item.keepOpen && query) changeQuery("");
  };

  const createTyped = () => {
    create?.(typedName);
    changeQuery("");
  };

  const pick = (item: ReactContextMenuItem) => {
    if (item.disabled) return;
    if (hasSubmenu(item)) {
      stopWaiting();
      setActiveId(item.id);
      openSubmenuOf(item, false);
    } else choose(item);
  };

  const changeQuery = (text: string) => {
    restPointer();
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    setQuery(text);
    setSubmenu(null);
    setActiveId(null);
    if (text && inputRef.current) focusLevel();
  };

  const moveTo = (id: string | undefined) => {
    if (id === undefined) return;
    restPointer();
    setActiveId(id);
    setSubmenu(null);
    rowNode(id)?.scrollIntoView?.({ block: "nearest" });
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (closing) return;
    const results = rows.filter((row) => !row.item.disabled).map((row) => row.item.id);
    // In the order they are drawn.
    const enabledRows = !offersCreate ? results : place.flipped ? [CREATE_ID, ...results] : [...results, CREATE_ID];
    const enabledQuick = shownQuick.filter((item) => !item.disabled).map((item) => item.id);
    const isInField = event.target === inputRef.current;
    const rowIndex = currentId === null ? -1 : enabledRows.indexOf(currentId);
    const quickIndex = currentId === null ? -1 : enabledQuick.indexOf(currentId);
    const active =
      rows.find((row) => row.item.id === currentId)?.item ?? shownQuick.find((item) => item.id === currentId);
    const handled = () => {
      event.preventDefault();
      event.stopPropagation();
    };

    switch (event.key) {
      case "Escape":
        handled();
        if (query) changeQuery("");
        else if (onLeave) onLeave();
        else onCloseAll();
        return;
      case "Tab":
        handled();
        onCloseAll();
        return;
      case "ArrowDown":
        handled();
        moveTo(enabledRows[(rowIndex + 1) % enabledRows.length] ?? enabledQuick[0]);
        return;
      case "ArrowUp":
        handled();
        if (rowIndex === 0 && enabledQuick.length > 0) moveTo(enabledQuick[0]);
        else moveTo(enabledRows[rowIndex <= 0 ? enabledRows.length - 1 : rowIndex - 1]);
        return;
      case "Home":
      case "End":
        if (isInField && query) return;
        handled();
        moveTo(event.key === "Home" ? enabledRows[0] : enabledRows[enabledRows.length - 1]);
        return;
      case "ArrowRight":
        if (quickIndex >= 0) {
          handled();
          moveTo(enabledQuick[(quickIndex + 1) % enabledQuick.length]);
        } else if (active && !active.disabled && hasSubmenu(active)) {
          handled();
          openSubmenuOf(active, true);
        }
        return;
      case "ArrowLeft":
        if (quickIndex >= 0) {
          handled();
          moveTo(enabledQuick[(quickIndex + enabledQuick.length - 1) % enabledQuick.length]);
        } else if (onLeave && !(isInField && query)) {
          handled();
          onLeave();
        }
        return;
    }

    const isActivation = event.key === "Enter" || (event.key === " " && !isInField);
    if (isActivation) {
      if (currentId === CREATE_ID && offersCreate) {
        handled();
        createTyped();
        return;
      }
      if (!active || active.disabled) return;
      handled();
      if (hasSubmenu(active)) openSubmenuOf(active, true);
      else choose(active);
      return;
    }

    if (isInField || event.key.length !== 1 || event.ctrlKey || event.altKey || event.metaKey) return;
    if (find !== undefined) {
      handled();
      changeQuery(query + event.key);
      return;
    }
    handled();
    const now = event.timeStamp;
    const isNewWord = now - typed.current.time > MENU_TYPE_RESET_MS;
    const text = (isNewWord ? "" : typed.current.text) + event.key;
    typed.current = { text, time: now };
    const from = rows.findIndex((row) => row.item.id === activeId);
    const match = findItemByPrefix(
      rows.map((row) => ({ label: row.label, disabled: row.item.disabled })),
      text,
      text.length === 1 ? from + 1 : from,
    );
    if (match >= 0) moveTo(rows[match].item.id);
  };

  const isOn = (item: ReactContextMenuItem) => isItemOn(item, flips);

  const renderRow = ({ item, label, icon }: MenuRow) => {
    const isParent = hasSubmenu(item);
    const isOpen = isParent && submenu?.id === item.id;
    const isChoice = !isParent && (item.keepOpen || item.checked !== undefined);
    const on = isOn(item);
    return (
      <button
        key={item.id}
        id={rowId(item.id)}
        type="button"
        tabIndex={-1}
        role={isChoice ? (item.keepOpen ? "menuitemcheckbox" : "menuitemradio") : "menuitem"}
        aria-checked={isChoice ? on : undefined}
        disabled={item.disabled}
        aria-haspopup={isParent ? "menu" : undefined}
        aria-expanded={isParent ? isOpen : undefined}
        data-active={currentId === item.id || isOpen ? "true" : undefined}
        data-danger={item.danger ? "true" : undefined}
        data-checked={on ? "true" : undefined}
        className="fui-menu-item"
        onMouseEnter={(event) => enterRow({ item, label, icon }, event)}
        onClick={(event) => {
          event.stopPropagation();
          pick(item);
        }}
      >
        {hasIcons && (
          <span className="fui-menu-icon" aria-hidden="true">
            {icon}
          </span>
        )}
        <span className="fui-menu-label fui-truncate">
          {isSearching ? <MarkedName label={label} text={query} /> : label}
        </span>
        {isParent && item.value && <span className="fui-menu-value fui-truncate">{item.value}</span>}
        {on && (
          <span className="fui-menu-check" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICONS.check }} />
        )}
        {item.shortcut && (
          <span className="fui-menu-keys" aria-hidden="true">
            {splitShortcutKeys(item.shortcut).map((key, index) => (
              <kbd key={index} className="fui-kbd">
                {key}
              </kbd>
            ))}
          </span>
        )}
        {isParent && (
          <span
            className="fui-menu-chevron"
            aria-hidden="true"
            dangerouslySetInnerHTML={{ __html: ICONS.chevronRight }}
          />
        )}
      </button>
    );
  };

  const activeNodeId = currentId !== null ? rowId(currentId) : undefined;
  // One group scrolls inside its well, so the well keeps its edges. Several scroll together.
  const scrollsInWell = limit !== undefined && groups.length <= 1;
  const submenuFind = submenuItem?.submenuFind;
  const wantedLimit = submenuItem?.submenuLimit ?? MENU_LIMIT;
  const submenuLimit = submenuFind && wantedLimit > 0 && Number.isFinite(wantedLimit) ? wantedLimit : undefined;

  return (
    <>
      <div
        ref={panelRef}
        role={closing ? undefined : "menu"}
        tabIndex={-1}
        aria-label={ariaLabel}
        aria-activedescendant={find === undefined ? activeNodeId : undefined}
        aria-hidden={closing ? "true" : undefined}
        data-level={isRoot ? "root" : "submenu"}
        data-side={place.side}
        data-rail={hasIcons ? "true" : undefined}
        data-limited={limit === undefined ? undefined : scrollsInWell ? "well" : "list"}
        data-flipped={place.flipped ? "true" : undefined}
        data-closing={closing ? "true" : undefined}
        data-fui-menu-density={density}
        data-fui-reduced-motion={reducedMotion ? "true" : undefined}
        className={className ? `fui-menu ${className}` : "fui-menu"}
        style={
          {
            left: place.left,
            top: place.top,
            bottom: place.bottom,
            maxHeight: place.maxHeight,
            "--fui-menu-limit": limit,
          } as CSSProperties
        }
        onKeyDown={handleKeyDown}
        onContextMenu={(event) => event.preventDefault()}
        onMouseDown={(event) => {
          // The keyboard stays with the menu or its field, not with the button that was pressed.
          if (event.target !== inputRef.current) event.preventDefault();
        }}
        onMouseEnter={() => {
          onPointerInside?.();
          // A submenu with a field keeps the keyboard until the pointer is on another row.
          if (!closing && !submenuItem?.submenuFind) focusLevel();
        }}
        onMouseMove={handlePointerMove}
        onMouseLeave={(event) => {
          // On the menu's very corner, Edge can say that a pointer left without moving.
          if (isResting(event)) return;
          stopWaiting();
          setActiveId(null);
        }}
      >
        {find !== undefined && (
          <label className="fui-menu-find">
            <span aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICONS.search }} />
            <input
              ref={inputRef}
              value={query}
              placeholder={find}
              aria-label={find}
              aria-activedescendant={activeNodeId}
              spellCheck={false}
              onChange={(event) => changeQuery(event.target.value)}
            />
          </label>
        )}
        {shownQuick.length > 0 && (
          <div className="fui-menu-quick">
            {shownQuick.map((item) => {
              const isChoice = item.keepOpen || item.checked !== undefined;
              const on = isOn(item);
              return (
                <button
                  key={item.id}
                  id={rowId(item.id)}
                  type="button"
                  tabIndex={-1}
                  role={isChoice ? "menuitemcheckbox" : "menuitem"}
                  aria-checked={isChoice ? on : undefined}
                  aria-label={item.label}
                  data-tooltip={item.label}
                  disabled={item.disabled}
                  data-active={activeId === item.id ? "true" : undefined}
                  data-danger={item.danger ? "true" : undefined}
                  data-checked={on ? "true" : undefined}
                  className="fui-menu-quick-item"
                  onMouseEnter={(event) => enterRow(toRow(item), event)}
                  onClick={(event) => {
                    event.stopPropagation();
                    pick(item);
                  }}
                >
                  {item.icon}
                </button>
              );
            })}
          </div>
        )}
        <div ref={scrollsInWell ? undefined : scrollRef} className="fui-menu-list" role="presentation">
          {(groups.length > 0 ? groups : [{ rows: [] }]).map((group: { heading?: string; rows: MenuRow[] }, index) => (
            <div key={index} className="fui-menu-group" role="group" aria-label={group.heading}>
              {group.heading !== undefined && (
                <div className="fui-menu-heading fui-truncate" aria-hidden="true">
                  {group.heading}
                </div>
              )}
              {isSearching && found.length === 0 && closest.length > 0 && (
                <div className="fui-menu-none">No match. Closest:</div>
              )}
              {scrollsInWell ? (
                group.rows.length > 0 && (
                  <div ref={scrollRef} className="fui-menu-results fui-scroll" role="presentation">
                    {group.rows.map(renderRow)}
                  </div>
                )
              ) : (
                group.rows.map(renderRow)
              )}
              {group.rows.length === 0 && !offersCreate && (
                <div className="fui-menu-none">{isSearching ? "No Match" : "Nothing Here Yet"}</div>
              )}
              {offersCreate && (
                <button
                  id={rowId(CREATE_ID)}
                  type="button"
                  tabIndex={-1}
                  role="menuitem"
                  data-active={currentId === CREATE_ID ? "true" : undefined}
                  className="fui-menu-item"
                  onMouseEnter={() => setActiveId(CREATE_ID)}
                  onClick={(event) => {
                    event.stopPropagation();
                    createTyped();
                  }}
                >
                  <span className="fui-menu-create" aria-hidden="true" dangerouslySetInnerHTML={{ __html: PLUS }} />
                  <span className="fui-menu-label fui-truncate">Create “{typedName}”</span>
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      {submenu && submenuItem?.submenu && (
        <MenuLevel
          key={submenu.id}
          entries={submenuItem.submenu}
          x={submenu.rect.right}
          y={submenu.rect.top}
          parentRect={submenu.rect}
          entered={submenu.entered}
          find={submenuFind ? (typeof submenuFind === "string" ? submenuFind : `Find in ${submenuItem.label}`) : undefined}
          limit={submenuLimit}
          density={density}
          reducedMotion={reducedMotion}
          ariaLabel={submenuItem.label}
          className={className}
          flips={flips}
          onPick={onPick}
          onCreate={onCreate}
          create={submenuFind && submenuItem.submenuCreate ? (name) => onCreate(submenuItem, name) : undefined}
          onCloseAll={onCloseAll}
          onLeave={() => {
            // In a narrow window the submenu covers its own row, which would open it again.
            restPointer();
            setSubmenu(null);
            setActiveId(submenu.id);
            focusLevel();
          }}
          onPointerInside={() => {
            stopWaiting();
            onPointerInside?.();
          }}
          panels={panels}
          outerRef={submenuRef}
          closing={closing}
        />
      )}
    </>
  );
}

/**
 * Floating context menu following the workspace `DESIGN.md`: groups in wells on frosted glass, submenus
 * that stay open while the pointer heads for them, and full keyboard use. A find field, quick actions
 * and find fields in submenus are opt-in.
 */
export function ContextMenu({
  open,
  x,
  y,
  items,
  onClose,
  density = "compact",
  find,
  reducedMotion = false,
  ariaLabel,
  portalTarget,
  className,
}: ContextMenuProps) {
  const panels = useRef<Set<HTMLElement>>(new Set());
  const presence = useAnimatedPresence(open, OVERLAY_EXIT_MS, { reducedMotion });
  const [flips, setFlips] = useState<Flips>({});
  const [created, setCreated] = useState<Created>({});
  const [lastMenu, setLastMenu] = useState<{
    x: number;
    y: number;
    items: readonly ReactContextMenuEntry[];
  }>(() => ({ x, y, items }));
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) {
      setFlips({});
      setCreated({});
    }
  }
  if (open && (lastMenu.x !== x || lastMenu.y !== y || lastMenu.items !== items)) {
    setLastMenu({ x, y, items });
  }

  useEffect(() => {
    if (!open) return;

    const isInsideMenu = (target: EventTarget | null) => {
      if (!(target instanceof Node)) return false;
      for (const el of panels.current) {
        if (el.contains(target)) return true;
      }
      return false;
    };

    const onPointerDown = (event: PointerEvent) => {
      if (!isInsideMenu(event.target)) {
        onClose();
      }
    };
    const onScroll = (event: Event) => {
      if (!isInsideMenu(event.target)) {
        onClose();
      }
    };
    const onBlur = () => onClose();
    const onResize = () => onClose();

    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("blur", onBlur);
    window.addEventListener("resize", onResize);

    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("resize", onResize);
    };
  }, [open, onClose]);

  const shownItems = open ? items : lastMenu.items;
  const entries = useMemo(() => addCreated(shownItems, created), [shownItems, created]);

  if (!presence.mounted) return null;

  const target =
    portalTarget === undefined
      ? typeof document !== "undefined"
        ? document.body
        : null
      : portalTarget;

  if (!target) return null;

  const snapshot = open ? { x, y } : lastMenu;

  const pick = (item: ReactContextMenuItem) => {
    if (item.keepOpen) {
      const from = item.checked ?? false;
      setFlips((current) => {
        const flip = current[item.id];
        const isOn = flip && flip.from === from ? flip.to : from;
        return { ...current, [item.id]: { from, to: !isOn } };
      });
    } else onClose();
    item.onSelect?.();
  };

  const createIn = (parent: ReactContextMenuItem, name: string) => {
    const item = parent.submenuCreate?.(name);
    if (item) setCreated((current) => ({ ...current, [parent.id]: [item, ...(current[parent.id] ?? [])] }));
    if (!item?.keepOpen) onClose();
  };

  return createPortal(
    <MenuLevel
      key={`${snapshot.x}:${snapshot.y}`}
      entries={entries}
      x={snapshot.x}
      y={snapshot.y}
      find={find ? (typeof find === "string" ? find : "Find an Action") : undefined}
      density={density}
      reducedMotion={reducedMotion}
      ariaLabel={ariaLabel}
      className={className}
      flips={flips}
      onPick={pick}
      onCreate={createIn}
      onCloseAll={onClose}
      panels={panels}
      closing={presence.closing || !open}
    />,
    target,
  );
}

interface ActiveMenuState {
  id: number;
  x: number;
  y: number;
  items: readonly ReactContextMenuEntry[];
  density: ContextMenuDensity;
  find?: boolean | string;
  ariaLabel?: string;
  /** Kept once closed, so the menu can play its closing animation. */
  open: boolean;
}

/**
 * Provides a single app-wide floating context menu and optional native right-click suppression.
 */
export function ContextMenuProvider({
  children,
  density = "compact",
  reducedMotion = false,
  suppressNativeMenu = false,
  allowEditableNativeMenu = true,
  allowDevShiftClick = false,
  portalTarget,
}: ContextMenuProviderProps) {
  const [menu, setMenu] = useState<ActiveMenuState | null>(null);
  const seqRef = useRef(0);

  useEffect(() => {
    if (!suppressNativeMenu) return;
    return attachNativeContextMenuGuard({
      allowEditable: allowEditableNativeMenu,
      allowDevShiftClick,
    });
  }, [suppressNativeMenu, allowEditableNativeMenu, allowDevShiftClick]);

  const closeContextMenu = useCallback(() => {
    setMenu((current) => (current?.open ? { ...current, open: false } : current));
  }, []);

  const openContextMenu = useCallback(
    (
      eventOrPoint: MouseEvent | ReactMouseEvent | ContextMenuPoint,
      items: readonly ReactContextMenuEntry[],
      options?: ContextMenuOpenOptions,
    ) => {
      let x: number;
      let y: number;
      if ("clientX" in eventOrPoint && "clientY" in eventOrPoint) {
        eventOrPoint.preventDefault();
        eventOrPoint.stopPropagation();
        x = eventOrPoint.clientX;
        y = eventOrPoint.clientY;
      } else {
        x = eventOrPoint.x;
        y = eventOrPoint.y;
      }
      seqRef.current += 1;
      setMenu({
        id: seqRef.current,
        x,
        y,
        items,
        density: options?.density ?? density,
        find: options?.find,
        ariaLabel: options?.ariaLabel,
        open: true,
      });
    },
    [density],
  );

  const value = useMemo<ContextMenuContextValue>(
    () => ({ openContextMenu, closeContextMenu }),
    [openContextMenu, closeContextMenu],
  );

  return (
    <ContextMenuContext.Provider value={value}>
      {children}
      <ContextMenu
        key={menu?.id ?? "closed"}
        open={menu?.open ?? false}
        x={menu?.x ?? 0}
        y={menu?.y ?? 0}
        items={menu?.items ?? []}
        density={menu?.density ?? density}
        find={menu?.find}
        reducedMotion={reducedMotion}
        ariaLabel={menu?.ariaLabel}
        portalTarget={portalTarget}
        onClose={closeContextMenu}
      />
    </ContextMenuContext.Provider>
  );
}

/** Opens and closes the app's single shared `ContextMenuProvider` menu. */
export function useContextMenu(): ContextMenuContextValue {
  const ctx = useContext(ContextMenuContext);
  if (!ctx) {
    throw new Error("useContextMenu must be used within a ContextMenuProvider.");
  }
  return ctx;
}
