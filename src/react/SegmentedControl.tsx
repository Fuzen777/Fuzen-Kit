import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import {
  getEdgeEnabledIndex,
  getNextEnabledIndex,
  type ControlSize,
  type SegmentedOption,
} from "../core/primitives.js";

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
 * `18%` Signature Wash sliding pill (`225 ms --fui-ease-micro` with brief `scaleX 1.12` stretch),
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
  const btnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const hasMeasuredRef = useRef(false);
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
    const activeBtn = activeIdx >= 0 ? btnRefs.current[activeIdx] : null;
    const itemEl = activeBtn?.parentElement;
    if (!activeBtn || !itemEl || activeBtn.offsetWidth <= 0) {
      setPill((prev) => (prev.ready ? { ...prev, ready: false, width: 0 } : prev));
      return;
    }
    const left = itemEl.offsetLeft + activeBtn.offsetLeft;
    const width = activeBtn.offsetWidth;
    const shouldAnimate = hasMeasuredRef.current;
    hasMeasuredRef.current = true;
    setPill({ left, width, ready: true, animate: shouldAnimate, stretching: shouldAnimate });
    if (shouldAnimate) {
      if (stretchTimerRef.current !== null) clearTimeout(stretchTimerRef.current);
      stretchTimerRef.current = setTimeout(() => {
        setPill((prev) => (prev.stretching ? { ...prev, stretching: false } : prev));
        stretchTimerRef.current = null;
      }, 110);
    }
  }, [activeIdx, options.length, size, fullWidth]);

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
              {opt.label}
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
