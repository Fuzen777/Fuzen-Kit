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
  /** Before the label, `14px` at most. */
  icon?: ReactNode;
  badge?: ReactNode;
  disabled?: boolean;
  tooltip?: string;
}

export interface TabsProps<T extends string = string> {
  items: readonly TabItem<T>[];
  value: T;
  onChange: (id: T) => void;
  ariaLabel?: string;
  /** Tabs of equal width that fill the bar. Without it, each one is as wide as its text. */
  fullWidth?: boolean;
  className?: string;
}

interface PillRect {
  left: number;
  top: number;
  width: number;
}

const HIDDEN_PILL = { left: 0, top: 0, width: 0, ready: false, stretching: false, animate: false };

function isSameRect(first: PillRect, second: PillRect): boolean {
  return (
    Math.abs(first.left - second.left) < 0.25 &&
    Math.abs(first.top - second.top) < 0.25 &&
    Math.abs(first.width - second.width) < 0.25
  );
}

/**
 * Tab bar over a full-width line. The current tab has a pill in the app's color, which glides to the next one with a
 * `450 ms --fui-ease-micro` stretch (`scaleX 1.12` during travel), and is there at once when the bar first shows.
 */
export function Tabs<T extends string = string>({
  items,
  value,
  onChange,
  ariaLabel = "Tabs",
  fullWidth = false,
  className,
}: TabsProps<T>) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const prevMeasuredValueRef = useRef<T | null>(null);
  const lastRectRef = useRef<PillRect | null>(null);
  const motionSpeed = useMotionSpeed();
  const stretchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [indicator, setIndicator] = useState<PillRect & { ready: boolean; stretching: boolean; animate: boolean }>(HIDDEN_PILL);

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
      const sides = listEl && activeBtn ? measureHorizontalOffsetIn(activeBtn, listEl) : null;
      // The top too, for an app that lets its tabs wrap.
      const rect = sides && activeBtn ? { ...sides, top: activeBtn.offsetTop } : null;
      if (!rect) {
        if (stretchTimerRef.current !== null) {
          clearTimeout(stretchTimerRef.current);
          stretchTimerRef.current = null;
        }
        prevMeasuredValueRef.current = null;
        lastRectRef.current = null;
        setIndicator((prev) => (prev.ready ? HIDDEN_PILL : prev));
        return;
      }

      const valueChanged =
        prevMeasuredValueRef.current !== null && prevMeasuredValueRef.current !== value;
      // Nothing moved: a resize check, or the app drew itself again. What is gliding goes on.
      if (!(allowAnimate && valueChanged) && lastRectRef.current !== null && isSameRect(lastRectRef.current, rect)) {
        return;
      }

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
          isSameRect(prev, rect)
            ? prev
            : { ...rect, ready: true, stretching: false, animate: false },
        );
      } else {
        setIndicator({ ...rect, ready: true, stretching: true, animate: true });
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
      data-full-width={fullWidth ? "true" : undefined}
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
            {item.icon !== undefined && item.icon !== null && (
              <span className="fui-tab-icon" aria-hidden="true">{item.icon}</span>
            )}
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
            transform: `translate(${indicator.left}px, ${indicator.top}px)${indicator.stretching ? " scaleX(1.12)" : ""}`,
          }}
        />
      )}
    </div>
  );
}

export interface TabContentProps<T extends string = string> {
  /** The same tabs as the bar's: their order says which side the content comes from. */
  items: readonly TabItem<T>[];
  /** The current tab. */
  value: T;
  children: ReactNode;
  className?: string;
}

const CONTENT_TRAVEL_PX = 18;

/**
 * The content of the current tab, for under a `Tabs` bar. It slides in from the side of its tab (`360 ms`) when the tab
 * changes, and shows at once the first time and with Reduced Motion. Its parts aren't mounted again for it.
 */
export function TabContent<T extends string = string>({ items, value, children, className }: TabContentProps<T>) {
  const contentRef = useRef<HTMLDivElement | null>(null);
  const index = items.findIndex((item) => item.id === value);
  const shownRef = useRef({ value, index });

  useLayoutEffect(() => {
    const content = contentRef.current;
    const before = shownRef.current;
    shownRef.current = { value, index };
    if (before.value === value || !content || typeof content.animate !== "function" || isReducedMotion(content)) return;
    const from = index < before.index ? -CONTENT_TRAVEL_PX : CONTENT_TRAVEL_PX;
    const easing = getComputedStyle(content).getPropertyValue("--fui-ease-surface").trim() || "ease-out";
    content.dataset.sliding = "true";
    const slide = content.animate(
      [{ opacity: 0, transform: `translateX(${from}px)` }, { opacity: 1, transform: "none" }],
      { duration: MOTION_MS.surface, easing },
    );
    const finish = () => delete content.dataset.sliding;
    slide.onfinish = finish;
    return () => {
      slide.cancel();
      finish();
    };
  }, [value, index]);

  const label = items[index]?.label;
  return (
    <div
      role="tabpanel"
      aria-label={typeof label === "string" ? label : undefined}
      className={className ? `fui-tab-content ${className}` : "fui-tab-content"}
    >
      <div ref={contentRef} className="fui-tab-content-inner">{children}</div>
    </div>
  );
}
