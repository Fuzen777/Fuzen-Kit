import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { getEdgeEnabledIndex, getNextEnabledIndex } from "../core/primitives.js";

export interface TabItem<T extends string = string> {
  id: T;
  label: ReactNode;
  badge?: ReactNode;
  disabled?: boolean;
  tooltip?: string;
}

export interface TabsProps<T extends string = string> {
  items: readonly TabItem<T>[];
  value: T;
  onChange: (id: T) => void;
  ariaLabel?: string;
  className?: string;
}

/**
 * Underline tab bar with a `225 ms --fui-ease-micro` stretched sliding indicator
 * (`scaleX 1.12` during travel), suppressing the initial-mount slide from `x=0`.
 */
export function Tabs<T extends string = string>({
  items,
  value,
  onChange,
  ariaLabel = "Tabs",
  className,
}: TabsProps<T>) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const hasMeasuredRef = useRef(false);
  const stretchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [indicator, setIndicator] = useState<{
    left: number;
    width: number;
    ready: boolean;
    stretching: boolean;
    animate: boolean;
  }>({ left: 0, width: 0, ready: false, stretching: false, animate: false });

  const normalizedItems = items.map((item) => ({
    value: item.id,
    label: typeof item.label === "string" ? item.label : item.id,
    disabled: item.disabled,
  }));
  const activeIdx = items.findIndex((item) => item.id === value);
  const focusIdx =
    activeIdx >= 0 && !items[activeIdx]?.disabled
      ? activeIdx
      : getEdgeEnabledIndex(normalizedItems, "first");

  useLayoutEffect(() => {
    const activeBtn = activeIdx >= 0 ? tabRefs.current[activeIdx] : null;
    if (!activeBtn) {
      setIndicator((prev) => (prev.ready ? { ...prev, ready: false, width: 0 } : prev));
      return;
    }
    const width = activeBtn.offsetWidth;
    const left = activeBtn.offsetLeft;
    if (width <= 0) {
      return;
    }
    const shouldAnimate = hasMeasuredRef.current;
    hasMeasuredRef.current = true;
    setIndicator({ left, width, ready: true, stretching: shouldAnimate, animate: shouldAnimate });
    if (shouldAnimate) {
      if (stretchTimerRef.current !== null) clearTimeout(stretchTimerRef.current);
      stretchTimerRef.current = setTimeout(() => {
        setIndicator((prev) => (prev.stretching ? { ...prev, stretching: false } : prev));
        stretchTimerRef.current = null;
      }, 110);
    }
  }, [activeIdx, items.length]);

  useEffect(() => {
    return () => {
      if (stretchTimerRef.current !== null) clearTimeout(stretchTimerRef.current);
    };
  }, []);

  const moveFocusAndSelect = (nextIdx: number) => {
    if (nextIdx < 0 || nextIdx >= items.length) return;
    const nextItem = items[nextIdx]!;
    tabRefs.current[nextIdx]?.focus();
    if (nextItem.id !== value) onChange(nextItem.id);
  };

  const handleKeyDown = (index: number, event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "ArrowRight") {
      event.preventDefault();
      moveFocusAndSelect(getNextEnabledIndex(normalizedItems, index, 1));
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      moveFocusAndSelect(getNextEnabledIndex(normalizedItems, index, -1));
    } else if (event.key === "Home") {
      event.preventDefault();
      moveFocusAndSelect(getEdgeEnabledIndex(normalizedItems, "first"));
    } else if (event.key === "End") {
      event.preventDefault();
      moveFocusAndSelect(getEdgeEnabledIndex(normalizedItems, "last"));
    }
  };

  return (
    <div
      ref={listRef}
      role="tablist"
      aria-label={ariaLabel}
      className={className ? `fui-tabs ${className}` : "fui-tabs"}
      data-ready={indicator.ready ? "true" : undefined}
    >
      {items.map((item, idx) => {
        const selected = item.id === value;
        const disabled = Boolean(item.disabled);
        return (
          <button
            key={item.id}
            ref={(el) => {
              tabRefs.current[idx] = el;
            }}
            type="button"
            role="tab"
            aria-selected={selected}
            disabled={disabled}
            tabIndex={disabled ? -1 : idx === focusIdx ? 0 : -1}
            data-tooltip={item.tooltip || undefined}
            className="fui-tab"
            onClick={() => {
              if (!disabled && item.id !== value) onChange(item.id);
            }}
            onKeyDown={(event) => handleKeyDown(idx, event)}
          >
            <span className="fui-tab-label">{item.label}</span>
            {item.badge !== undefined && item.badge !== null && (
              <span className="fui-tab-badge">{item.badge}</span>
            )}
          </button>
        );
      })}
      {indicator.ready && (
        <span
          className="fui-tabs-indicator"
          aria-hidden="true"
          data-animate={indicator.animate ? "true" : "false"}
          data-stretch={indicator.stretching ? "true" : undefined}
          style={{
            width: `${indicator.width}px`,
            transform: `translateX(${indicator.left}px)${indicator.stretching ? " scaleX(1.12)" : ""}`,
          }}
        />
      )}
    </div>
  );
}
