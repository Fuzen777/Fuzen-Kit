import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { isReducedMotion, measureHorizontalOffsetIn } from "../core/motion.js";
import {
  getEdgeEnabledIndex,
  getNextEnabledIndex,
  type ControlSize,
  type SegmentedOption,
} from "../core/primitives.js";
import { useMotionSpeed } from "./motionSpeed.js";
import { truncateText } from "./truncate.js";
import { MOTION_MS } from "../core/motionMs.js";

export interface SegmentedControlProps<T extends string = string> {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (next: T) => void;
  size?: ControlSize;
  fullWidth?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  className?: string;
}

/**
 * Shared `1C × 2B` Segmented Control: `Surface` frame, `1 px` `Border`, `2 px` inner padding,
 * thin vertical dividers between inactive adjacent segments (hidden next to active),
 * `18%` Signature Wash sliding pill (`450 ms --fui-ease-micro` with brief `scaleX 1.12` stretch),
 * and roving keyboard arrow navigation.
 */
export function SegmentedControl<T extends string = string>({
  options,
  value,
  onChange,
  size = "md",
  fullWidth = false,
  disabled = false,
  ariaLabel,
  ariaLabelledBy,
  className,
}: SegmentedControlProps<T>) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const btnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const prevMeasuredValueRef = useRef<T | null>(null);
  const lastRectRef = useRef<{ left: number; width: number } | null>(null);
  const motionSpeed = useMotionSpeed();
  const stretchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [pill, setPill] = useState<{
    left: number;
    width: number;
    ready: boolean;
    animate: boolean;
    stretching: boolean;
  }>({ left: 0, width: 0, ready: false, animate: false, stretching: false });

  const activeIdx = options.findIndex((opt) => opt.value === value);
  const firstEnabledIdx = getEdgeEnabledIndex(options, "first");
  const focusIdx = activeIdx >= 0 && !options[activeIdx].disabled ? activeIdx : firstEnabledIdx;

  useLayoutEffect(() => {
    btnRefs.current.length = options.length;
    const syncPill = (allowAnimate: boolean) => {
      const rootEl = rootRef.current;
      const activeBtn = activeIdx >= 0 ? btnRefs.current[activeIdx] : null;
      const rect = rootEl && activeBtn ? measureHorizontalOffsetIn(activeBtn, rootEl) : null;
      if (!rect) {
        if (stretchTimerRef.current !== null) {
          clearTimeout(stretchTimerRef.current);
          stretchTimerRef.current = null;
        }
        prevMeasuredValueRef.current = null;
        lastRectRef.current = null;
        setPill((prev) =>
          prev.ready ? { left: 0, width: 0, ready: false, animate: false, stretching: false } : prev,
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
      const shouldAnimate = allowAnimate && valueChanged && !isReducedMotion(rootEl);
      prevMeasuredValueRef.current = value;
      lastRectRef.current = rect;

      if (stretchTimerRef.current !== null) {
        clearTimeout(stretchTimerRef.current);
        stretchTimerRef.current = null;
      }

      if (!shouldAnimate) {
        setPill((prev) =>
          prev.ready &&
          !prev.animate &&
          !prev.stretching &&
          Math.abs(prev.left - rect.left) < 0.25 &&
          Math.abs(prev.width - rect.width) < 0.25
            ? prev
            : { left: rect.left, width: rect.width, ready: true, animate: false, stretching: false },
        );
      } else {
        setPill({
          left: rect.left,
          width: rect.width,
          ready: true,
          animate: true,
          stretching: true,
        });
        stretchTimerRef.current = setTimeout(() => {
          setPill((prev) => (prev.stretching ? { ...prev, stretching: false } : prev));
          stretchTimerRef.current = null;
        }, MOTION_MS.glide / 2 / motionSpeed);
      }
    };

    syncPill(true);

    const rootEl = rootRef.current;
    if (typeof ResizeObserver === "undefined" || !rootEl) {
      return;
    }
    const observer = new ResizeObserver(() => syncPill(false));
    observer.observe(rootEl);
    const activeBtn = activeIdx >= 0 ? btnRefs.current[activeIdx] : null;
    if (activeBtn) observer.observe(activeBtn);
    return () => {
      observer.disconnect();
    };
  }, [value, activeIdx, options, size, fullWidth, motionSpeed]);

  useEffect(() => {
    return () => {
      if (stretchTimerRef.current !== null) clearTimeout(stretchTimerRef.current);
    };
  }, []);

  const moveFocusAndSelect = (nextIdx: number) => {
    if (nextIdx < 0 || nextIdx >= options.length) return;
    const nextOpt = options[nextIdx];
    btnRefs.current[nextIdx]?.focus();
    if (nextOpt.value !== value) {
      onChange(nextOpt.value);
    }
  };

  const handleKeyDown = (index: number, event: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      event.preventDefault();
      moveFocusAndSelect(getNextEnabledIndex(options, index, 1));
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      event.preventDefault();
      moveFocusAndSelect(getNextEnabledIndex(options, index, -1));
    } else if (event.key === "Home") {
      event.preventDefault();
      moveFocusAndSelect(getEdgeEnabledIndex(options, "first"));
    } else if (event.key === "End") {
      event.preventDefault();
      moveFocusAndSelect(getEdgeEnabledIndex(options, "last"));
    }
  };

  const classes = className ? `fui-segmented ${className}` : "fui-segmented";

  return (
    <div
      ref={rootRef}
      className={classes}
      role="radiogroup"
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      data-size={size}
      data-full-width={fullWidth ? "true" : undefined}
      data-pill-ready={pill.ready ? "true" : undefined}
    >
      {pill.ready && (
        <span
          className="fui-segmented-pill"
          aria-hidden="true"
          data-animate={pill.animate ? "true" : "false"}
          data-stretch={pill.stretching ? "true" : undefined}
          style={{
            width: `${pill.width}px`,
            transform: `translateX(${pill.left}px)${pill.stretching ? " scaleX(1.12)" : ""}`,
          }}
        />
      )}
      {options.map((opt, idx) => {
        const checked = opt.value === value;
        const optDisabled = disabled || Boolean(opt.disabled);
        const hideDividerAfter =
          idx === options.length - 1 || idx === activeIdx || idx + 1 === activeIdx;

        return (
          <div key={opt.value} className="fui-segmented-item">
            <button
              ref={(el) => {
                btnRefs.current[idx] = el;
              }}
              type="button"
              role="radio"
              aria-checked={checked}
              tabIndex={optDisabled ? -1 : idx === focusIdx ? 0 : -1}
              disabled={optDisabled}
              className="fui-segmented-btn"
              data-tooltip={opt.tooltip || undefined}
              onClick={() => {
                if (!optDisabled && opt.value !== value) {
                  onChange(opt.value);
                }
              }}
              onKeyDown={(event) => handleKeyDown(idx, event)}
            >
              {truncateText(opt.label)}
            </button>
            {idx < options.length - 1 && (
              <span
                className="fui-segmented-divider"
                aria-hidden="true"
                data-hidden={hideDividerAfter ? "true" : undefined}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
