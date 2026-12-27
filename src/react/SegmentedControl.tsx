import { useRef, type KeyboardEvent } from "react";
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
 * `18%` Signature Wash active segment, and roving keyboard arrow navigation.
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
  const activeIdx = options.findIndex((opt) => opt.value === value);
  const firstEnabledIdx = getEdgeEnabledIndex(options, "first");
  const focusIdx = activeIdx >= 0 && !options[activeIdx].disabled ? activeIdx : firstEnabledIdx;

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
    >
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
