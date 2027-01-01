import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import {
  OVERLAY_EXIT_MS,
  computeSelectMenuPosition,
  filterSelectOptions,
  findTypeaheadMatch,
  getEdgeEnabledIndex,
  getNextEnabledIndex,
  resolveFixedPortalOffset,
  triggerElementShake,
  type ControlSize,
  type SelectMenuPosition,
  type SelectOption,
} from "../core/primitives.js";
import { useAnimatedPresence } from "./useAnimatedPresence.js";

export interface SelectProps<T extends string = string> {
  id?: string;
  options: readonly SelectOption<T>[];
  value: T | null | undefined;
  onChange: (next: T) => void;
  placeholder?: string;
  size?: ControlSize;
  searchable?: boolean;
  searchPlaceholder?: string;
  emptyMessage?: string;
  disabled?: boolean;
  invalid?: boolean;
  /** Increment/change this value on invalid submit to trigger the `±4 px` `390 ms` micro-shake. */
  shakeKey?: number | string;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  tooltip?: string;
  /** Optional portal container (defaults to `document.body` when omitted or null). */
  portalTarget?: HTMLElement | null;
  className?: string;
}

/**
 * Shared `1B` Custom Popover Select: Recessed Well trigger with rotating chevron opening a
 * viewport-clamped `1B` Snug Chrome Match listbox portal. Selected row uses `18%` Signature wash,
 * `Signature Text`, and trailing checkmark. Supports optional option `description` and `searchable`.
 */
export function Select<T extends string = string>({
  id,
  options,
  value,
  onChange,
  placeholder = "Select…",
  size = "md",
  searchable = false,
  searchPlaceholder = "Filter options…",
  emptyMessage = "No matching options",
  disabled = false,
  invalid = false,
  shakeKey,
  ariaLabel,
  ariaLabelledBy,
  tooltip,
  portalTarget,
  className,
}: SelectProps<T>) {
  const listboxId = useId();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const typeaheadRef = useRef({ query: "", timer: null as number | null });

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(-1);
  const [pos, setPos] = useState<SelectMenuPosition>({
    left: 0,
    top: 0,
    width: 180,
    maxHeight: 280,
    side: "below",
  });
  const presence = useAnimatedPresence(open, OVERLAY_EXIT_MS, { scopeRef: triggerRef });
  const lastShakeRef = useRef<number | string | undefined>(shakeKey);

  useEffect(() => {
    if (shakeKey === undefined || shakeKey === lastShakeRef.current) return;
    lastShakeRef.current = shakeKey;
    if (shakeKey === 0 || shakeKey === "") return;
    return triggerElementShake(triggerRef.current);
  }, [shakeKey]);

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) ?? null,
    [options, value],
  );

  const filtered = useMemo(
    () => (searchable ? filterSelectOptions(options, query) : options),
    [options, query, searchable],
  );

  const closeMenu = useCallback((returnFocus = false) => {
    setOpen(false);
    setQuery("");
    if (returnFocus) {
      triggerRef.current?.focus();
    }
  }, []);

  const openMenu = useCallback(() => {
    if (disabled) return;
    setQuery("");
    const currentIdx = options.findIndex((opt) => opt.value === value && !opt.disabled);
    setActiveIndex(currentIdx >= 0 ? currentIdx : getEdgeEnabledIndex(options, "first"));
    setOpen(true);
  }, [disabled, options, value]);

  const selectOption = useCallback(
    (opt: SelectOption<T>) => {
      if (opt.disabled) return;
      onChange(opt.value);
      closeMenu(true);
    },
    [closeMenu, onChange],
  );

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const menuEl = menuRef.current;
    const preferredHeight = menuEl ? Math.max(menuEl.scrollHeight, 80) : Math.min(options.length * 36 + 16, 280);
    const nextPos = computeSelectMenuPosition(rect, preferredHeight, {
      width: window.innerWidth || document.documentElement.clientWidth || 1280,
      height: window.innerHeight || document.documentElement.clientHeight || 720,
    });
    const offset = resolveFixedPortalOffset(portalTarget);
    setPos({
      ...nextPos,
      left: nextPos.left - offset.x,
      top: nextPos.top - offset.y,
    });
  }, [options.length, portalTarget]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    if (searchable) {
      searchRef.current?.focus();
    }
  }, [open, searchable, filtered.length, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      closeMenu(false);
    };
    const onReposition = () => updatePosition();
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeMenu(true);
      }
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onReposition);
    window.addEventListener("scroll", onReposition, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onReposition);
      window.removeEventListener("scroll", onReposition, true);
    };
  }, [closeMenu, open, updatePosition]);

  useEffect(() => {
    const tracker = typeaheadRef.current;
    return () => {
      if (tracker.timer !== null) window.clearTimeout(tracker.timer);
    };
  }, []);

  const handleTypeahead = (char: string) => {
    const tracker = typeaheadRef.current;
    if (tracker.timer !== null) window.clearTimeout(tracker.timer);
    tracker.query += char;
    tracker.timer = window.setTimeout(() => {
      tracker.query = "";
      tracker.timer = null;
    }, 500);
    const matchIdx = findTypeaheadMatch(filtered, tracker.query, activeIndex);
    if (matchIdx >= 0) {
      setActiveIndex(matchIdx);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement | HTMLInputElement>, inSearch: boolean) => {
    if (disabled) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!open) {
        openMenu();
      } else {
        setActiveIndex((prev) => getNextEnabledIndex(filtered, prev, 1));
      }
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) {
        openMenu();
      } else {
        setActiveIndex((prev) => getNextEnabledIndex(filtered, prev, -1));
      }
      return;
    }
    if (event.key === "Home" && open && !inSearch) {
      event.preventDefault();
      setActiveIndex(getEdgeEnabledIndex(filtered, "first"));
      return;
    }
    if (event.key === "End" && open && !inSearch) {
      event.preventDefault();
      setActiveIndex(getEdgeEnabledIndex(filtered, "last"));
      return;
    }
    if (event.key === "Enter" || (event.key === " " && !inSearch)) {
      event.preventDefault();
      if (!open) {
        openMenu();
      } else if (activeIndex >= 0 && activeIndex < filtered.length) {
        selectOption(filtered[activeIndex]);
      }
      return;
    }
    if (event.key === "Tab" && open) {
      closeMenu(false);
      return;
    }
    if (open && !searchable && !inSearch && event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      handleTypeahead(event.key);
    }
  };

  const resolvedPortalTarget =
    portalTarget ?? (typeof document !== "undefined" ? document.body : null);

  const menuNode = presence.mounted && resolvedPortalTarget
    ? createPortal(
        <div
          ref={menuRef}
          className="fui-select-menu"
          data-side={pos.side}
          data-closing={presence.closing ? "true" : undefined}
          aria-hidden={presence.closing ? "true" : undefined}
          style={{
            left: `${pos.left}px`,
            top: `${pos.top}px`,
            width: `${pos.width}px`,
            maxHeight: `${pos.maxHeight}px`,
          }}
        >
          {searchable && (
            <div className="fui-select-search-wrap">
              <svg
                className="fui-select-search-icon"
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.3-4.3" />
              </svg>
              <input
                ref={searchRef}
                type="text"
                className="fui-select-search"
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder}
                value={query}
                onChange={(event) => {
                  const nextQuery = event.target.value;
                  setQuery(nextQuery);
                  const nextFiltered = filterSelectOptions(options, nextQuery);
                  setActiveIndex(getEdgeEnabledIndex(nextFiltered, "first"));
                }}
                onKeyDown={(event) => handleKeyDown(event, true)}
              />
            </div>
          )}

          <div
            id={listboxId}
            role={presence.closing ? undefined : "listbox"}
            aria-label={ariaLabel}
            className="fui-select-list"
          >
            {filtered.length === 0 ? (
              <div className="fui-select-empty">{emptyMessage}</div>
            ) : (
              filtered.map((opt, idx) => {
                const isSelected = opt.value === value;
                const isActive = idx === activeIndex;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    disabled={opt.disabled}
                    data-active={isActive ? "true" : undefined}
                    className="fui-select-option"
                    onMouseEnter={() => {
                      if (!opt.disabled) setActiveIndex(idx);
                    }}
                    onClick={() => selectOption(opt)}
                  >
                    <span className="fui-select-option-copy">
                      <span className="fui-select-option-label">{opt.label}</span>
                      {opt.description && (
                        <span className="fui-select-option-desc">{opt.description}</span>
                      )}
                    </span>
                    {isSelected && (
                      <svg
                        className="fui-select-check"
                        width="14"
                        height="14"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.25"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M20 6 9 17l-5-5" />
                      </svg>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>,
        resolvedPortalTarget,
      )
    : null;

  return (
    <div className={className ? `fui-select ${className}` : "fui-select"}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-invalid={invalid || undefined}
        disabled={disabled}
        className="fui-select-trigger"
        data-size={size}
        data-open={open ? "true" : undefined}
        data-invalid={invalid ? "true" : undefined}
        data-tooltip={tooltip || undefined}
        onClick={() => {
          if (open) closeMenu(false);
          else openMenu();
        }}
        onKeyDown={(event) => handleKeyDown(event, false)}
      >
        <span className={selectedOption ? "fui-select-value" : "fui-select-placeholder"}>
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <svg
          className="fui-select-chevron"
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {menuNode}
    </div>
  );
}
