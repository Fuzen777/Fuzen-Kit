import { useId, type ReactNode } from "react";
import type { RadioCardOption } from "../core/primitives.js";

export interface ReactRadioCardOption<T extends string = string>
  extends Omit<RadioCardOption<T>, "description"> {
  description?: ReactNode;
}

export interface RadioCardGroupProps<T extends string = string> {
  options: readonly ReactRadioCardOption<T>[];
  value: T;
  onChange: (next: T) => void;
  name?: string;
  orientation?: "vertical" | "grid";
  disabled?: boolean;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  className?: string;
}

/**
 * Shared `3B` Selectable Radio Cards: `6 px` bordered cards with native `<input type="radio">`,
 * medium label, optional `12 px` explanation, and `8%` Signature wash + `46%` Signature border when checked.
 */
export function RadioCardGroup<T extends string = string>({
  options,
  value,
  onChange,
  name,
  orientation = "vertical",
  disabled = false,
  ariaLabel,
  ariaLabelledBy,
  className,
}: RadioCardGroupProps<T>) {
  const autoName = useId();
  const groupName = name ?? autoName;

  return (
    <div
      className={className ? `fui-radio-group ${className}` : "fui-radio-group"}
      role="radiogroup"
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      data-orientation={orientation}
    >
      {options.map((opt) => {
        const checked = opt.value === value;
        const optDisabled = disabled || Boolean(opt.disabled);
        return (
          <label
            key={opt.value}
            className="fui-radio-card"
            data-checked={checked ? "true" : undefined}
            data-disabled={optDisabled ? "true" : undefined}
          >
            <input
              type="radio"
              className="fui-radio-card-input"
              name={groupName}
              value={opt.value}
              checked={checked}
              disabled={optDisabled}
              onChange={() => {
                if (!optDisabled && opt.value !== value) {
                  onChange(opt.value);
                }
              }}
            />
            <span className="fui-radio-card-copy">
              <span className="fui-radio-card-title">{opt.label}</span>
              {opt.description && (
                <span className="fui-radio-card-desc">{opt.description}</span>
              )}
            </span>
          </label>
        );
      })}
    </div>
  );
}
