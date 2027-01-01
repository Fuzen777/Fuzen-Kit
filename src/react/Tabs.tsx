import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { isReducedMotion, measureHorizontalOffsetIn } from "../core/motion.js";
import { getEdgeEnabledIndex, getNextEnabledIndex } from "../core/primitives.js";
import { useMotionSpeed } from "./motionSpeed.js";
import { MOTION_MS } from "../core/motionMs.js";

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
 * Underline tab bar with a `450 ms --fui-ease-micro` stretched sliding indicator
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
  const prevMeasuredValueRef = useRef<T | null>(null);
  const lastRectRef = useRef<{ left: number; width: number } | null>(null);
  const motionSpeed = useMotionSpeed();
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
    tabRefs.current.length = items.length;
    const syncIndicator = (allowAnimate: boolean) => {
      const listEl = listRef.current;
      const activeBtn = activeIdx >= 0 ? tabRefs.current[activeIdx] : null;
      const rect = listEl && activeBtn ? measureHorizontalOffsetIn(activeBtn, listEl) : null;
      if (!rect) {
        if (stretchTimerRef.current !== null) {
          clearTimeout(stretchTimerRef.current);
          stretchTimerRef.current = null;
        }
        prevMeasuredValueRef.current = null;
        lastRectRef.current = null;
        setIndicator((prev) =>
          prev.ready ? { left: 0, width: 0, ready: false, stretching: false, animate: false } : prev,
        );
        return;
      }

      // ResizeObserver fires immediately upon observe(); ignore unchanged rects so active slide/stretch completes.
      if (
        !allowAnimate &&
        lastRectRef.current !== null &&
        Math.abs(lastRectRef.current.left - rect.left) < 0.25 &&
        Math.abs(lastRectRef.current.width - rect.width) < 0.25
      ) {
        return;
      }

      const valueChanged =
        prevMeasuredValueRef.current !== null && prevMeasuredValueRef.current !== value;
      const shouldAnimate = allowAnimate && valueChanged && !isReducedMotion(listEl);
      prevMeasuredValueRef.current = value;
      lastRectRef.current = rect;

      if (stretchTimerRef.current !== null) {
        clearTimeout(stretchTimerRef.current);
        stretchTimerRef.current = null;
      }

      if (!shouldAnimate) {
        setIndicator((prev) =>
          prev.ready &&
          !prev.animate &&
          !prev.stretching &&
          Math.abs(prev.left - rect.left) < 0.25 &&
          Math.abs(prev.width - rect.width) < 0.25
            ? prev
            : { left: rect.left, width: rect.width, ready: true, stretching: false, animate: false },
        );
      } else {
        setIndicator({
          left: rect.left,
          width: rect.width,
          ready: true,
          stretching: true,
          animate: true,
        });
        stretchTimerRef.current = setTimeout(() => {
          setIndicator((prev) => (prev.stretching ? { ...prev, stretching: false } : prev));
          stretchTimerRef.current = null;
        }, MOTION_MS.glide / 2 / motionSpeed);
      }
    };

    syncIndicator(true);

    const listEl = listRef.current;
    if (typeof ResizeObserver === "undefined" || !listEl) {
      return;
    }
    const observer = new ResizeObserver(() => syncIndicator(false));
    observer.observe(listEl);
    const activeBtn = activeIdx >= 0 ? tabRefs.current[activeIdx] : null;
    if (activeBtn) observer.observe(activeBtn);
    return () => {
      observer.disconnect();
    };
  }, [value, activeIdx, items, motionSpeed]);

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
            <span className="fui-tab-label fui-truncate">{item.label}</span>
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
