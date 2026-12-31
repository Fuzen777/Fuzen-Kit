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
  CHIP_EXIT_MS,
  OVERLAY_EXIT_MS,
  addUniqueComboValue,
  canCreateCustomComboValue,
  computeSelectMenuPosition,
  filterComboBoxOptions,
  findComboBoxGhostMatch,
  getEdgeEnabledIndex,
  getNextEnabledIndex,
  isReducedMotionActive,
  resolveComboBoxDisplayLabel,
  triggerElementShake,
  type ComboBoxChipPlacement,
  type ComboBoxOption,
  type ControlSize,
  type SelectMenuPosition,
} from "../core/primitives.js";
import { useMotionSpeed } from "./motionSpeed.js";
import { useAnimatedPresence } from "./useAnimatedPresence.js";

export interface ComboBoxProps<T extends string = string> {
  id?: string;
  options: readonly ComboBoxOption<T>[];
  value: T | null | undefined;
  onChange: (next: T) => void;
  onClear?: () => void;
  placeholder?: string;
  size?: ControlSize;
  allowCustom?: boolean;
  customActionLabel?: string;
  clearable?: boolean;
  emptyMessage?: string;
  disabled?: boolean;
  invalid?: boolean;
  /** Increment/change this value on invalid submit to trigger the `±4 px` `260 ms` micro-shake. */
  shakeKey?: number | string;
  autoFocus?: boolean;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  tooltip?: string;
  className?: string;
}

export interface MultiComboBoxProps {
  id?: string;
  options: readonly ComboBoxOption<string>[];
  values: readonly string[];
  onChange: (next: string[]) => void;
  chipPlacement?: ComboBoxChipPlacement;
  placeholder?: string;
  size?: ControlSize;
  allowCustom?: boolean;
  customActionLabel?: string;
  clearable?: boolean;
  emptyMessage?: string;
  disabled?: boolean;
  invalid?: boolean;
  /** Increment/change this value on invalid submit to trigger the `±4 px` `260 ms` micro-shake. */
  shakeKey?: number | string;
  autoFocus?: boolean;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  tooltip?: string;
  className?: string;
}

function ChevronGlyph() {
  return (
    <svg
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
  );
}

function ClearGlyph({ size = 11 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </svg>
  );
}

function CheckGlyph() {
  return (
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
  );
}

function PlusGlyph() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 5v14" />
      <path d="M5 12h14" />
    </svg>
  );
}

const DEFAULT_POS: SelectMenuPosition = {
  left: 0,
  top: 0,
  width: 200,
  maxHeight: 280,
  side: "below",
};

function isCaretAtEnd(input: HTMLInputElement): boolean {
  return input.selectionStart === input.value.length && input.selectionEnd === input.value.length;
}

/**
 * Shared single-value `ComboBox`: `1D` Soft Inset Pill Chevron inside `1B` Recessed Well,
 * `2D` inline ghost autocomplete (`Tab` / `→`), calm `1B` Snug Chrome Match listbox portal
 * with optional subtitles, group headings, and opt-in custom free-text creation.
 */
export function ComboBox<T extends string = string>({
  id,
  options,
  value,
  onChange,
  onClear,
  placeholder = "Type or select…",
  size = "md",
  allowCustom = false,
  customActionLabel = "Use custom",
  clearable = true,
  emptyMessage = "No matching options",
  disabled = false,
  invalid = false,
  shakeKey,
  autoFocus = false,
  ariaLabel,
  ariaLabelledBy,
  tooltip,
  className,
}: ComboBoxProps<T>) {
  const listboxId = useId();
  const wellRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const [open, setOpen] = useState(false);
  const [editingText, setEditingText] = useState<string | null>(null);
  const [isFiltering, setIsFiltering] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [pos, setPos] = useState<SelectMenuPosition>(DEFAULT_POS);
  const presence = useAnimatedPresence(open, OVERLAY_EXIT_MS, { scopeRef: wellRef });
  const lastShakeRef = useRef<number | string | undefined>(shakeKey);

  useEffect(() => {
    if (shakeKey === undefined || shakeKey === lastShakeRef.current) return;
    lastShakeRef.current = shakeKey;
    if (shakeKey === 0 || shakeKey === "") return;
    return triggerElementShake(wellRef.current);
  }, [shakeKey]);

  const displayLabel = useMemo(() => resolveComboBoxDisplayLabel(options, value), [options, value]);
  const inputValue = editingText ?? displayLabel;

  const filtered = useMemo(
    () => filterComboBoxOptions(options, inputValue, isFiltering),
    [options, inputValue, isFiltering],
  );

  const ghostMatch = useMemo(
    () => findComboBoxGhostMatch(options, inputValue, isFiltering),
    [options, inputValue, isFiltering],
  );

  const canCreate = useMemo(
    () => canCreateCustomComboValue(options, inputValue, allowCustom),
    [options, inputValue, allowCustom],
  );

  const commitTextOnExit = useCallback(
    (text: string | null) => {
      if (text === null) return;
      if (!allowCustom) return;
      const trimmed = text.trim();
      if (!trimmed) {
        if (clearable && value) {
          if (onClear) onClear();
          else onChange("" as T);
        }
        return;
      }
      const exact = options.find(
        (opt) =>
          !opt.disabled &&
          (opt.label.toLowerCase() === trimmed.toLowerCase() ||
            opt.value.toLowerCase() === trimmed.toLowerCase()),
      );
      if (exact) {
        if (exact.value !== value) onChange(exact.value);
      } else if (trimmed !== value) {
        onChange(trimmed as T);
      }
    },
    [allowCustom, clearable, onChange, onClear, options, value],
  );

  const closeMenu = useCallback(
    (mode: "commit" | "revert" | "silent" = "commit") => {
      if (mode === "commit") {
        commitTextOnExit(editingText);
      }
      setOpen(false);
      setEditingText(null);
      setIsFiltering(false);
      setActiveIndex(-1);
    },
    [commitTextOnExit, editingText],
  );

  const openFullMenu = useCallback(() => {
    if (disabled) return;
    setIsFiltering(false);
    const currentIdx = options.findIndex((opt) => opt.value === value && !opt.disabled);
    setActiveIndex(currentIdx >= 0 ? currentIdx : getEdgeEnabledIndex(options, "first"));
    setOpen(true);
  }, [disabled, options, value]);

  const selectOption = useCallback(
    (opt: ComboBoxOption<T>) => {
      if (opt.disabled) return;
      onChange(opt.value);
      setEditingText(null);
      setIsFiltering(false);
      setOpen(false);
      setActiveIndex(-1);
      inputRef.current?.focus();
    },
    [onChange],
  );

  const commitCustomValue = useCallback(() => {
    if (!canCreate) return;
    const trimmed = inputValue.trim();
    onChange(trimmed as T);
    setEditingText(null);
    setIsFiltering(false);
    setOpen(false);
    setActiveIndex(-1);
    inputRef.current?.focus();
  }, [canCreate, inputValue, onChange]);

  const updatePosition = useCallback(() => {
    const anchor = wellRef.current;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const menuEl = menuRef.current;
    const preferredHeight = menuEl
      ? Math.max(menuEl.scrollHeight, 80)
      : Math.min(filtered.length * 38 + 20, 280);
    setPos(
      computeSelectMenuPosition(rect, preferredHeight, {
        width: window.innerWidth || document.documentElement.clientWidth || 1280,
        height: window.innerHeight || document.documentElement.clientHeight || 720,
      }),
    );
  }, [filtered.length]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, filtered.length, canCreate, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (wellRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      closeMenu("commit");
    };
    const onReposition = () => updatePosition();
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("resize", onReposition);
    window.addEventListener("scroll", onReposition, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("resize", onReposition);
      window.removeEventListener("scroll", onReposition, true);
    };
  }, [closeMenu, open, updatePosition]);

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (disabled) return;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!open) {
        openFullMenu();
      } else {
        setActiveIndex((prev) => getNextEnabledIndex(filtered, prev, 1));
      }
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) {
        openFullMenu();
      } else {
        setActiveIndex((prev) => getNextEnabledIndex(filtered, prev, -1));
      }
      return;
    }

    if (
      (event.key === "Tab" || (event.key === "ArrowRight" && isCaretAtEnd(event.currentTarget))) &&
      ghostMatch
    ) {
      event.preventDefault();
      const accepted = ghostMatch.option.label;
      setEditingText(accepted);
      setIsFiltering(true);
      const nextFiltered = filterComboBoxOptions(options, accepted, true);
      const hitIdx = nextFiltered.findIndex((o) => o.value === ghostMatch.option.value);
      setActiveIndex(hitIdx >= 0 ? hitIdx : getEdgeEnabledIndex(nextFiltered, "first"));
      return;
    }

    if (event.key === "Tab" && open) {
      closeMenu("commit");
      return;
    }

    if (event.key === "Escape") {
      if (open || editingText !== null) {
        event.preventDefault();
        closeMenu("revert");
      }
      return;
    }

    if (event.key === "Enter") {
      event.preventDefault();
      if (!open) {
        openFullMenu();
        return;
      }
      if (activeIndex >= 0 && activeIndex < filtered.length && !filtered[activeIndex].disabled) {
        selectOption(filtered[activeIndex]);
      } else if (canCreate) {
        commitCustomValue();
      } else {
        closeMenu("commit");
      }
    }
  };

  const activeDescendant =
    open && activeIndex >= 0 && activeIndex < filtered.length
      ? `${listboxId}-opt-${activeIndex}`
      : undefined;

  let lastGroup: string | undefined;

  const menuNode = presence.mounted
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
          <div
            id={listboxId}
            role={presence.closing ? undefined : "listbox"}
            aria-label={ariaLabel}
            className="fui-select-list"
          >
            {filtered.length === 0 ? (
              !canCreate && <div className="fui-select-empty">{emptyMessage}</div>
            ) : (
              filtered.map((opt, idx) => {
                const isSelected = opt.value === value;
                const isActive = idx === activeIndex;
                const showGroup = Boolean(opt.group) && opt.group !== lastGroup;
                const showDivider = showGroup && lastGroup !== undefined;
                if (opt.group) lastGroup = opt.group;

                return (
                  <div key={opt.value}>
                    {showDivider && <div className="fui-combobox-divider" />}
                    {showGroup && <div className="fui-combobox-group">{opt.group}</div>}
                    <button
                      id={`${listboxId}-opt-${idx}`}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      disabled={opt.disabled}
                      data-active={isActive ? "true" : undefined}
                      className="fui-select-option"
                      onMouseDown={(event) => event.preventDefault()}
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
                      {isSelected && <CheckGlyph />}
                    </button>
                  </div>
                );
              })
            )}
          </div>

          {canCreate && (
            <>
              {filtered.length > 0 && <div className="fui-combobox-divider" />}
              <button
                type="button"
                className="fui-combobox-create"
                data-active={filtered.length === 0 ? "true" : undefined}
                onMouseDown={(event) => event.preventDefault()}
                onClick={commitCustomValue}
              >
                <span className="fui-combobox-create-main">
                  <span className="fui-combobox-create-plus" aria-hidden="true">
                    <PlusGlyph />
                  </span>
                  <span>{customActionLabel}</span>
                  <span className="fui-combobox-create-value">“{inputValue.trim()}”</span>
                </span>
                <span className="fui-combobox-kbd">Enter</span>
              </button>
            </>
          )}
        </div>,
        document.body,
      )
    : null;

  return (
    <div className={className ? `fui-combobox ${className}` : "fui-combobox"}>
      <div
        ref={wellRef}
        className="fui-combobox-well"
        data-size={size}
        data-open={open ? "true" : undefined}
        data-invalid={invalid ? "true" : undefined}
        data-disabled={disabled ? "true" : undefined}
        data-tooltip={tooltip || undefined}
      >
        <div className="fui-combobox-input-area">
          {ghostMatch && (
            <div className="fui-combobox-ghost" aria-hidden="true">
              <span className="fui-combobox-ghost-typed">{inputValue}</span>
              <span className="fui-combobox-ghost-rest">{ghostMatch.rest}</span>
              <span className="fui-combobox-ghost-tab">Tab</span>
            </div>
          )}
          <input
            ref={inputRef}
            id={id}
            type="text"
            role="combobox"
            autoComplete="off"
            autoFocus={autoFocus}
            disabled={disabled}
            placeholder={placeholder}
            value={inputValue}
            aria-expanded={open}
            aria-haspopup="listbox"
            aria-autocomplete="both"
            aria-controls={open ? listboxId : undefined}
            aria-activedescendant={activeDescendant}
            aria-label={ariaLabel}
            aria-labelledby={ariaLabelledBy}
            aria-invalid={invalid || undefined}
            className="fui-combobox-input"
            onFocus={() => {
              if (!open) openFullMenu();
            }}
            onBlur={(event) => {
              const related = event.relatedTarget as Node | null;
              if (related && (wellRef.current?.contains(related) || menuRef.current?.contains(related))) {
                return;
              }
              closeMenu("commit");
            }}
            onChange={(event) => {
              const nextText = event.target.value;
              setEditingText(nextText);
              setIsFiltering(true);
              if (!open) setOpen(true);
              const nextFiltered = filterComboBoxOptions(options, nextText, true);
              setActiveIndex(getEdgeEnabledIndex(nextFiltered, "first"));
            }}
            onKeyDown={handleKeyDown}
          />
        </div>

        {clearable && inputValue.length > 0 && !disabled && (
          <button
            type="button"
            tabIndex={-1}
            className="fui-combobox-clear"
            aria-label="Clear Value"
            data-tooltip="Clear Value"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              setEditingText(null);
              setIsFiltering(false);
              if (onClear) onClear();
              else onChange("" as T);
              setActiveIndex(getEdgeEnabledIndex(options, "first"));
              setOpen(true);
              inputRef.current?.focus();
            }}
          >
            <ClearGlyph />
          </button>
        )}

        <button
          type="button"
          tabIndex={-1}
          disabled={disabled}
          className="fui-combobox-toggle"
          aria-label={open ? "Close Presets" : "Show Presets"}
          data-tooltip={open ? "Close Presets" : "Show Presets"}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            if (open) {
              closeMenu("commit");
            } else {
              openFullMenu();
              inputRef.current?.focus();
            }
          }}
        >
          <span className="fui-combobox-chevron" aria-hidden="true">
            <ChevronGlyph />
          </span>
        </button>
      </div>
      {menuNode}
    </div>
  );
}

/**
 * Shared multi-value `MultiComboBox`: `1D` Soft Inset Pill Chevron, `2D` inline ghost autocomplete,
 * `3C` Clean 30 px Input + Signature-Tinted Chip Tray Below by default, plus opt-in `3A`
 * (`chipPlacement="inline"`) wrapping chips inside the well with `Backspace` removal.
 */
export function MultiComboBox({
  id,
  options,
  values,
  onChange,
  chipPlacement = "below",
  placeholder = "Filter or add tags…",
  size = "md",
  allowCustom = false,
  customActionLabel = "Create tag",
  clearable = true,
  emptyMessage = "No matching options",
  disabled = false,
  invalid = false,
  shakeKey,
  autoFocus = false,
  ariaLabel,
  ariaLabelledBy,
  tooltip,
  className,
}: MultiComboBoxProps) {
  const listboxId = useId();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const keepClosedRef = useRef(false);
  const wellRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(-1);
  const [pos, setPos] = useState<SelectMenuPosition>(DEFAULT_POS);
  const presence = useAnimatedPresence(open, OVERLAY_EXIT_MS, { scopeRef: wellRef });
  const lastShakeRef = useRef<number | string | undefined>(shakeKey);
  const [leavingChips, setLeavingChips] = useState<readonly string[]>([]);
  const [initialChips, setInitialChips] = useState<ReadonlySet<string>>(() => new Set(values));
  const prevValuesRef = useRef<readonly string[]>(values);
  const motionSpeed = useMotionSpeed();
  const chipTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  // Prune removed pre-selected chips during render so re-adding them later animates in cleanly.
  if (initialChips.size > 0) {
    const activeSet = new Set(values);
    let hasRemovedInitial = false;
    for (const val of initialChips) {
      if (!activeSet.has(val)) {
        hasRemovedInitial = true;
        break;
      }
    }
    if (hasRemovedInitial) {
      const nextInitial = new Set<string>();
      for (const val of initialChips) {
        if (activeSet.has(val)) nextInitial.add(val);
      }
      setInitialChips(nextInitial);
    }
  }

  useEffect(() => {
    if (shakeKey === undefined || shakeKey === lastShakeRef.current) return;
    lastShakeRef.current = shakeKey;
    if (shakeKey === 0 || shakeKey === "") return;
    return triggerElementShake(wellRef.current);
  }, [shakeKey]);

  useEffect(() => {
    const prev = prevValuesRef.current;
    prevValuesRef.current = values;
    const reduced = isReducedMotionActive(wellRef.current);
    const currentSet = new Set(values);

    // Cancel exit timer for any re-added value
    for (const val of values) {
      const existing = chipTimersRef.current.get(val);
      if (existing !== undefined) {
        clearTimeout(existing);
        chipTimersRef.current.delete(val);
      }
    }

    const removed = reduced ? [] : prev.filter((val) => !currentSet.has(val));
    if (removed.length > 0) {
      setLeavingChips((old) => {
        const next = new Set(old.filter((val) => !currentSet.has(val)));
        for (const val of removed) next.add(val);
        return [...next];
      });
      for (const val of removed) {
        if (chipTimersRef.current.has(val)) continue;
        const timer = setTimeout(() => {
          chipTimersRef.current.delete(val);
          setLeavingChips((old) => old.filter((item) => item !== val));
        }, CHIP_EXIT_MS / motionSpeed);
        chipTimersRef.current.set(val, timer);
      }
    } else {
      setLeavingChips((old) => {
        const filteredOld = reduced ? [] : old.filter((val) => !currentSet.has(val));
        return filteredOld.length === old.length ? old : filteredOld;
      });
    }
  }, [values, motionSpeed]);

  useEffect(() => {
    const timers = chipTimersRef.current;
    return () => {
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
    };
  }, []);

  const selectedLookup = useMemo(() => new Set(values), [values]);

  const filtered = useMemo(
    () => filterComboBoxOptions(options, query, query.trim().length > 0),
    [options, query],
  );

  const ghostMatch = useMemo(
    () => findComboBoxGhostMatch(options, query, query.trim().length > 0, values),
    [options, query, values],
  );

  const canCreate = useMemo(
    () => canCreateCustomComboValue(options, query, allowCustom, values),
    [options, query, allowCustom, values],
  );

  const toggleValue = useCallback(
    (val: string) => {
      if (selectedLookup.has(val)) {
        onChange(values.filter((item) => item !== val));
      } else {
        onChange([...values, val]);
      }
      setQuery("");
      setActiveIndex(getEdgeEnabledIndex(options, "first"));
      inputRef.current?.focus();
    },
    [onChange, options, selectedLookup, values],
  );

  const addCustomTag = useCallback(() => {
    if (!canCreate) return;
    const next = addUniqueComboValue(values, query);
    if (next.length !== values.length) {
      onChange(next);
    }
    setQuery("");
    setActiveIndex(getEdgeEnabledIndex(options, "first"));
    inputRef.current?.focus();
  }, [canCreate, onChange, options, query, values]);

  const closeMenu = useCallback(
    (clearQueryOnClose: boolean) => {
      setOpen(false);
      setActiveIndex(-1);
      if (clearQueryOnClose || !allowCustom) {
        setQuery("");
      }
    },
    [allowCustom],
  );

  const openMenu = useCallback(() => {
    if (disabled) return;
    setActiveIndex(getEdgeEnabledIndex(filtered, "first"));
    setOpen(true);
  }, [disabled, filtered]);

  const updatePosition = useCallback(() => {
    const anchor = wellRef.current;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const menuEl = menuRef.current;
    const preferredHeight = menuEl
      ? Math.max(menuEl.scrollHeight, 80)
      : Math.min(filtered.length * 38 + 20, 280);
    setPos(
      computeSelectMenuPosition(rect, preferredHeight, {
        width: window.innerWidth || document.documentElement.clientWidth || 1280,
        height: window.innerHeight || document.documentElement.clientHeight || 720,
      }),
    );
  }, [filtered.length]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, filtered.length, canCreate, values.length, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (wellRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      closeMenu(false);
    };
    const onReposition = () => updatePosition();
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("resize", onReposition);
    window.addEventListener("scroll", onReposition, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("resize", onReposition);
      window.removeEventListener("scroll", onReposition, true);
    };
  }, [closeMenu, open, updatePosition]);

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (disabled) return;

    if (event.key === "Backspace" && chipPlacement === "inline" && query === "" && values.length > 0) {
      event.preventDefault();
      onChange(values.slice(0, -1));
      return;
    }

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

    if (
      (event.key === "Tab" || (event.key === "ArrowRight" && isCaretAtEnd(event.currentTarget))) &&
      ghostMatch
    ) {
      event.preventDefault();
      const accepted = ghostMatch.option.label;
      setQuery(accepted);
      const nextFiltered = filterComboBoxOptions(options, accepted, true);
      const hitIdx = nextFiltered.findIndex((o) => o.value === ghostMatch.option.value);
      setActiveIndex(hitIdx >= 0 ? hitIdx : getEdgeEnabledIndex(nextFiltered, "first"));
      return;
    }

    if (event.key === "Tab" && open) {
      closeMenu(false);
      return;
    }

    if (event.key === "Escape") {
      if (open || query.length > 0) {
        event.preventDefault();
        closeMenu(true);
      }
      return;
    }

    if (event.key === "Enter") {
      event.preventDefault();
      if (!open) {
        openMenu();
        return;
      }
      if (activeIndex >= 0 && activeIndex < filtered.length && !filtered[activeIndex].disabled) {
        toggleValue(filtered[activeIndex].value);
      } else if (canCreate) {
        addCustomTag();
      }
    }
  };

  const removeChip = (val: string) => onChange(values.filter((item) => item !== val));

  /** With the keyboard, the focus would be lost with the chip. A click never moves it, so the list stays as it was. */
  const removeFocusedChip = (button: HTMLButtonElement, val: string) => {
    const buttons = [...(rootRef.current?.querySelectorAll<HTMLButtonElement>(".fui-combobox-chip-remove:enabled") ?? [])];
    const index = buttons.indexOf(button);
    const next = buttons[index + 1] ?? buttons[index - 1];
    removeChip(val);
    if (next) {
      next.focus();
      return;
    }
    keepClosedRef.current = true;
    inputRef.current?.focus();
    keepClosedRef.current = false;
  };

  const renderChip = (val: string, leaving = false) => {
    const label = resolveComboBoxDisplayLabel(options, val);
    const isInitial = !leaving && initialChips.has(val);
    return (
      <span
        key={leaving ? `leaving-${val}` : val}
        className="fui-chip-slot"
        data-leaving={leaving ? "true" : undefined}
        data-initial={isInitial ? "true" : undefined}
        aria-hidden={leaving ? "true" : undefined}
      >
        <span className="fui-chip-slot-inner">
          <span
            className="fui-combobox-chip"
            onMouseDown={(event) => {
              // Else the middle button starts scrolling the page.
              if (event.button === 1) event.preventDefault();
            }}
            onAuxClick={(event) => {
              if (event.button !== 1 || disabled || leaving) return;
              event.preventDefault();
              event.stopPropagation();
              removeChip(val);
            }}
          >
            <span className="fui-combobox-chip-text fui-truncate">{label}</span>
            {!disabled && (
              <button
                type="button"
                className="fui-combobox-chip-remove"
                aria-label={`Remove ${label}`}
                data-tooltip={`Remove ${label}\nOr middle-click it`}
                disabled={leaving}
                onMouseDown={(event) => event.preventDefault()}
                onClick={(event) => {
                  event.stopPropagation();
                  if (event.detail === 0) removeFocusedChip(event.currentTarget, val);
                  else removeChip(val);
                }}
              >
                <ClearGlyph size={10} />
              </button>
            )}
          </span>
        </span>
      </span>
    );
  };

  const displayValues: readonly { value: string; leaving: boolean }[] = [
    ...values.map((value) => ({ value, leaving: false })),
    ...leavingChips
      .filter((value) => !selectedLookup.has(value))
      .map((value) => ({ value, leaving: true })),
  ];

  const activeDescendant =
    open && activeIndex >= 0 && activeIndex < filtered.length
      ? `${listboxId}-opt-${activeIndex}`
      : undefined;

  let lastGroup: string | undefined;

  const menuNode = presence.mounted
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
          <div
            id={listboxId}
            role={presence.closing ? undefined : "listbox"}
            aria-multiselectable={presence.closing ? undefined : "true"}
            aria-label={ariaLabel}
            className="fui-select-list"
          >
            {filtered.length === 0 ? (
              !canCreate && <div className="fui-select-empty">{emptyMessage}</div>
            ) : (
              filtered.map((opt, idx) => {
                const isSelected = selectedLookup.has(opt.value);
                const isActive = idx === activeIndex;
                const showGroup = Boolean(opt.group) && opt.group !== lastGroup;
                const showDivider = showGroup && lastGroup !== undefined;
                if (opt.group) lastGroup = opt.group;

                return (
                  <div key={opt.value}>
                    {showDivider && <div className="fui-combobox-divider" />}
                    {showGroup && <div className="fui-combobox-group">{opt.group}</div>}
                    <button
                      id={`${listboxId}-opt-${idx}`}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      disabled={opt.disabled}
                      data-active={isActive ? "true" : undefined}
                      className="fui-select-option"
                      onMouseDown={(event) => event.preventDefault()}
                      onMouseEnter={() => {
                        if (!opt.disabled) setActiveIndex(idx);
                      }}
                      onClick={() => {
                        if (!opt.disabled) toggleValue(opt.value);
                      }}
                    >
                      <span className="fui-combobox-option-left">
                        <input
                          type="checkbox"
                          className="fui-combobox-checkbox"
                          checked={isSelected}
                          tabIndex={-1}
                          readOnly
                          aria-hidden="true"
                        />
                        <span className="fui-select-option-copy">
                          <span className="fui-select-option-label">{opt.label}</span>
                          {opt.description && (
                            <span className="fui-select-option-desc">{opt.description}</span>
                          )}
                        </span>
                      </span>
                    </button>
                  </div>
                );
              })
            )}
          </div>

          {canCreate && (
            <>
              {filtered.length > 0 && <div className="fui-combobox-divider" />}
              <button
                type="button"
                className="fui-combobox-create"
                data-active={filtered.length === 0 ? "true" : undefined}
                onMouseDown={(event) => event.preventDefault()}
                onClick={addCustomTag}
              >
                <span className="fui-combobox-create-main">
                  <span className="fui-combobox-create-plus" aria-hidden="true">
                    <PlusGlyph />
                  </span>
                  <span>{customActionLabel}</span>
                  <span className="fui-combobox-create-value">“{query.trim()}”</span>
                </span>
                <span className="fui-combobox-kbd">Enter</span>
              </button>
            </>
          )}
        </div>,
        document.body,
      )
    : null;

  const inputElement = (
    <input
      ref={inputRef}
      id={id}
      type="text"
      role="combobox"
      autoComplete="off"
      autoFocus={autoFocus}
      disabled={disabled}
      placeholder={chipPlacement === "inline" && values.length > 0 ? "Add…" : placeholder}
      value={query}
      aria-expanded={open}
      aria-haspopup="listbox"
      aria-autocomplete="both"
      aria-controls={open ? listboxId : undefined}
      aria-activedescendant={activeDescendant}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      aria-invalid={invalid || undefined}
      className={chipPlacement === "inline" ? "fui-combobox-chip-input" : "fui-combobox-input"}
      onFocus={() => {
        if (!open && !keepClosedRef.current) openMenu();
      }}
      onBlur={(event) => {
        const related = event.relatedTarget as Node | null;
        if (related && (wellRef.current?.contains(related) || menuRef.current?.contains(related))) {
          return;
        }
        closeMenu(false);
      }}
      onChange={(event) => {
        const nextQuery = event.target.value;
        setQuery(nextQuery);
        if (!open) setOpen(true);
        const nextFiltered = filterComboBoxOptions(options, nextQuery, nextQuery.trim().length > 0);
        setActiveIndex(getEdgeEnabledIndex(nextFiltered, "first"));
      }}
      onKeyDown={handleKeyDown}
    />
  );

  return (
    <div ref={rootRef} className={className ? `fui-combobox ${className}` : "fui-combobox"}>
      <div
        ref={wellRef}
        className="fui-combobox-well"
        data-size={size}
        data-open={open ? "true" : undefined}
        data-invalid={invalid ? "true" : undefined}
        data-disabled={disabled ? "true" : undefined}
        data-tooltip={tooltip || undefined}
        onClick={() => {
          if (!disabled) inputRef.current?.focus();
        }}
      >
        {chipPlacement === "inline" ? (
          <div className="fui-combobox-chip-well">
            {displayValues.map((item) => renderChip(item.value, item.leaving))}
            <div className="fui-combobox-chip-input-wrap">
              {ghostMatch && (
                <div className="fui-combobox-ghost" aria-hidden="true">
                  <span className="fui-combobox-ghost-typed">{query}</span>
                  <span className="fui-combobox-ghost-rest">{ghostMatch.rest}</span>
                  <span className="fui-combobox-ghost-tab">Tab</span>
                </div>
              )}
              {inputElement}
            </div>
          </div>
        ) : (
          <div className="fui-combobox-input-area">
            {ghostMatch && (
              <div className="fui-combobox-ghost" aria-hidden="true">
                <span className="fui-combobox-ghost-typed">{query}</span>
                <span className="fui-combobox-ghost-rest">{ghostMatch.rest}</span>
                <span className="fui-combobox-ghost-tab">Tab</span>
              </div>
            )}
            {inputElement}
          </div>
        )}

        {clearable && (values.length > 0 || query.length > 0) && !disabled && (
          <button
            type="button"
            tabIndex={-1}
            className="fui-combobox-clear"
            aria-label="Clear All"
            data-tooltip="Clear All"
            onMouseDown={(event) => event.preventDefault()}
            onClick={(event) => {
              event.stopPropagation();
              setQuery("");
              if (values.length > 0) onChange([]);
              inputRef.current?.focus();
            }}
          >
            <ClearGlyph />
          </button>
        )}

        <button
          type="button"
          tabIndex={-1}
          disabled={disabled}
          className="fui-combobox-toggle"
          aria-label={open ? "Close Options" : "Show Options"}
          data-tooltip={open ? "Close Options" : "Show Options"}
          onMouseDown={(event) => event.preventDefault()}
          onClick={(event) => {
            event.stopPropagation();
            if (open) {
              closeMenu(false);
            } else {
              openMenu();
              inputRef.current?.focus();
            }
          }}
        >
          <span className="fui-combobox-chevron" aria-hidden="true">
            <ChevronGlyph />
          </span>
        </button>
      </div>

      {chipPlacement === "below" && displayValues.length > 0 && (
        <div className="fui-combobox-chip-tray" aria-label="Selected Values">
          {displayValues.map((item) => renderChip(item.value, item.leaving))}
        </div>
      )}

      {menuNode}
    </div>
  );
}
