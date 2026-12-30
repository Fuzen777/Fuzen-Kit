import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { filterPaletteItems, groupPaletteItems, isCommandPaletteShortcut } from "../core/commandPalette.js";
import { ICONS } from "../core/icons.js";
import { acquireModalRecede, MODAL_EXIT_MS } from "../core/modal.js";
import { normalizeInAppBinding, captureInAppShortcut, formatInAppShortcutKeys } from "../core/shortcut.js";
import { Button } from "./Button.js";
import { SvgIcon } from "./ReleaseBody.js";
import { truncateText } from "./truncate.js";
import { useAnimatedPresence } from "./useAnimatedPresence.js";

/** Another thing to do with the selected row, shown in the action bar with its keys. */
export interface CommandPaletteAction {
  id: string;
  label: string;
  /** Such as `ctrl+c`. Ctrl+C is left to the search field while text is selected in it. */
  shortcut: string;
  onRun: () => void;
  /** Leaves the palette open (default `false`). */
  keepOpen?: boolean;
}

export interface CommandPaletteItem {
  id: string;
  /** What the action bar calls the row, and what the built-in search looks through. */
  label: string;
  /** More words the built-in search finds it by. */
  keywords?: string;
  group?: string;
  icon?: ReactNode;
  /** The row's own content, when it shows more than its label. */
  content?: ReactNode;
  /** Quiet details on the right. */
  meta?: ReactNode;
  /** The app's shortcut for this action, such as `ctrl+n`. */
  shortcut?: string;
  /** What Enter does, for the action bar (default `Open`). */
  runLabel?: string;
  onRun: () => void;
  actions?: readonly CommandPaletteAction[];
}

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  /** Items of a group must follow each other. */
  items: readonly CommandPaletteItem[];
  placeholder?: string;
  label?: string;
  emptyText?: ReactNode;
  clearLabel?: string;
  /** Set both when the app searches by itself: `items` are then shown as they come. */
  query?: string;
  onQueryChange?: (query: string) => void;
  portalTarget?: Element | null;
  className?: string;
}

function Keys({ shortcut }: { shortcut: string }) {
  return (
    <span className="fui-palette-keys">
      {formatInAppShortcutKeys(shortcut).map((key) => (
        <kbd key={key} className="fui-kbd">{key}</kbd>
      ))}
    </span>
  );
}

/**
 * Search field over everything the app can open or do, in groups, with an action bar that says what Enter does to the
 * selected row. Apps open it with Ctrl+K and F1 (`useCommandPaletteShortcut`).
 */
export function CommandPalette(props: CommandPaletteProps) {
  const { mounted, closing } = useAnimatedPresence(props.open, MODAL_EXIT_MS);
  const { portalTarget } = props;
  const target = portalTarget === undefined ? (typeof document === "undefined" ? null : document.body) : portalTarget;
  if (!mounted || !target) return null;
  return createPortal(<PalettePanel {...props} closing={closing} />, target);
}

function PalettePanel({
  open,
  closing,
  onClose,
  items,
  placeholder = "Search…",
  label = "Command Palette",
  emptyText = "Nothing matches.",
  clearLabel = "Clear Search",
  query,
  onQueryChange,
  className,
}: CommandPaletteProps & { closing: boolean }) {
  const [ownQuery, setOwnQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const listId = useId();
  const typed = query ?? ownQuery;
  const shown =
    query === undefined
      ? filterPaletteItems(items.map((item) => ({ item, searchText: `${item.label} ${item.keywords ?? ""}` })), typed).map(({ item }) => item)
      : items;
  const current = Math.min(selectedIndex, Math.max(0, shown.length - 1));
  const selected = shown[current] as CommandPaletteItem | undefined;
  const rowId = (index: number) => `${listId}-${index}`;

  useEffect(() => {
    if (!open) return;
    const releaseRecede = acquireModalRecede();
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const input = inputRef.current;
    input?.focus({ preventScroll: true });
    return () => {
      releaseRecede();
      // What the palette just opened may already hold the focus.
      const active = document.activeElement;
      if (previouslyFocused?.isConnected && (!active || active === document.body || active === input)) {
        previouslyFocused.focus({ preventScroll: true });
      }
    };
  }, [open]);

  const changeQuery = (next: string) => {
    if (query === undefined) setOwnQuery(next);
    onQueryChange?.(next);
    setSelectedIndex(0);
    if (listRef.current) listRef.current.scrollTop = 0;
  };
  const select = (index: number) => {
    setSelectedIndex(index);
    listRef.current?.querySelector(`[data-index="${index}"]`)?.scrollIntoView?.({ block: "nearest" });
  };
  const run = (item: CommandPaletteItem) => {
    onClose();
    item.onRun();
  };
  const runAction = (action: CommandPaletteAction) => {
    if (!action.keepOpen) onClose();
    action.onRun();
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key === "Tab") {
      // The field keeps the focus: every row and action is reached from it.
      event.preventDefault();
      return;
    }
    if (!selected) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      select((current + (event.key === "ArrowDown" ? 1 : shown.length - 1)) % shown.length);
      return;
    }
    if (event.key === "PageDown" || event.key === "PageUp") {
      event.preventDefault();
      select(Math.min(Math.max(current + (event.key === "PageDown" ? 8 : -8), 0), shown.length - 1));
      return;
    }
    if (event.key === "Enter" && !event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey) {
      event.preventDefault();
      run(selected);
      return;
    }
    const pressed = captureInAppShortcut(event.nativeEvent);
    const action = pressed ? selected.actions?.find(({ shortcut }) => normalizeInAppBinding(shortcut) === pressed) : undefined;
    if (!action) return;
    const input = inputRef.current;
    const hasSelectedText = input !== null && input.selectionStart !== input.selectionEnd;
    if (pressed === "ctrl+c" && hasSelectedText) return;
    event.preventDefault();
    event.stopPropagation();
    runAction(action);
  };

  return (
    <div
      className="fui-backdrop fui-palette-backdrop"
      data-closing={closing ? "true" : undefined}
      onPointerDown={(event) => {
        if (!closing && event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal={closing ? undefined : "true"}
        aria-label={label}
        className={className ? `fui-palette ${className}` : "fui-palette"}
        data-closing={closing ? "true" : undefined}
        onKeyDown={onKeyDown}
      >
        <div className="fui-palette-field">
          <SvgIcon svg={ICONS.search} />
          <input
            ref={inputRef}
            type="text"
            className="fui-palette-input"
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={selected ? rowId(current) : undefined}
            aria-label={label}
            autoComplete="off"
            spellCheck={false}
            placeholder={placeholder}
            value={typed}
            onChange={(event) => changeQuery(event.target.value)}
          />
          {typed ? (
            <Button
              variant="ghost"
              size="icon-sm"
              tooltip={clearLabel}
              tabIndex={-1}
              onClick={() => {
                changeQuery("");
                inputRef.current?.focus();
              }}
            >
              <SvgIcon svg={ICONS.close} />
            </Button>
          ) : null}
        </div>

        <div ref={listRef} id={listId} role="listbox" aria-label={label} className="fui-palette-list fui-scroll" data-fui-density="compact">
          {shown.length === 0 ? <p className="fui-palette-empty">{emptyText}</p> : null}
          {groupPaletteItems(shown).map(({ group, entries }) => (
            <div key={group} role="group" aria-label={group || undefined}>
              {group ? <div className="fui-palette-group" aria-hidden="true">{group}</div> : null}
              {entries.map(({ item, index }) => (
                <div
                  key={item.id}
                  id={rowId(index)}
                  data-index={index}
                  role="option"
                  aria-selected={index === current}
                  data-interactive="true"
                  className="fui-list-row fui-palette-row"
                  // Moving, not entering: rows scrolling under a still pointer must not steal the selection.
                  onPointerMove={() => {
                    if (index !== current) setSelectedIndex(index);
                  }}
                  onPointerDown={(event) => event.preventDefault()}
                  onClick={() => run(item)}
                >
                  {item.icon ? <span className="fui-palette-icon" aria-hidden="true">{item.icon}</span> : null}
                  <span className="fui-palette-label fui-truncate">{item.content ?? item.label}</span>
                  {item.meta ? <span className="fui-palette-meta">{truncateText(item.meta)}</span> : null}
                  {item.shortcut ? <Keys shortcut={item.shortcut} /> : null}
                </div>
              ))}
            </div>
          ))}
        </div>

        <div className="fui-palette-foot">
          <span className="fui-palette-target">{selected?.label}</span>
          {selected ? (
            <>
              {selected.actions?.map((action) => (
                <button key={action.id} type="button" tabIndex={-1} className="fui-palette-action" onPointerDown={(event) => event.preventDefault()} onClick={() => runAction(action)}>
                  <Keys shortcut={action.shortcut} />
                  {action.label}
                </button>
              ))}
              <button type="button" tabIndex={-1} className="fui-palette-action" data-main="true" onPointerDown={(event) => event.preventDefault()} onClick={() => run(selected)}>
                <Keys shortcut="enter" />
                {selected.runLabel ?? "Open"}
              </button>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** Calls `onOpen` on Ctrl+K and F1. For an app without shortcut settings of its own. */
export function useCommandPaletteShortcut(onOpen: () => void, enabled = true) {
  const onOpenRef = useRef(onOpen);
  useEffect(() => {
    onOpenRef.current = onOpen;
  }, [onOpen]);
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || !isCommandPaletteShortcut(event)) return;
      event.preventDefault();
      onOpenRef.current();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enabled]);
}
