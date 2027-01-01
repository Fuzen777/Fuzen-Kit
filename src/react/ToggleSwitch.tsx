import { useId, useRef, type ReactNode } from "react";

export interface ToggleSwitchProps {
  id?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  label?: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  tooltip?: string;
  className?: string;
}

/**
 * Shared `2B` Signature Pill Switch (`34 × 20 px`) for roomy immediate Settings rows.
 * For crowded lists and multi-select forms, use native `<input type="checkbox">` with `accent-color`.
 */
export function ToggleSwitch({
  id,
  checked,
  onChange,
  label,
  description,
  disabled = false,
  ariaLabel,
  ariaLabelledBy,
  tooltip,
  className,
}: ToggleSwitchProps) {
  const autoLabelId = useId();
  const autoDescId = useId();
  const switchRef = useRef<HTMLButtonElement | null>(null);
  const hasCopy = label !== undefined || description !== undefined;

  const toggle = () => {
    if (!disabled) onChange(!checked);
  };

  // As a click on the switch does, so Space then works on it.
  const toggleFromCopy = () => {
    switchRef.current?.focus({ preventScroll: true });
    toggle();
  };

  const switchButton = (
    <button
      ref={switchRef}
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy ?? (label !== undefined ? autoLabelId : undefined)}
      aria-describedby={description !== undefined ? autoDescId : undefined}
      disabled={disabled}
      className={hasCopy ? "fui-switch" : className ? `fui-switch ${className}` : "fui-switch"}
      data-tooltip={tooltip || undefined}
      onClick={toggle}
    >
      <span className="fui-switch-thumb" aria-hidden="true" />
    </button>
  );

  if (!hasCopy) {
    return switchButton;
  }

  return (
    <div
      className={className ? `fui-switch-field ${className}` : "fui-switch-field"}
      data-disabled={disabled ? "true" : undefined}
    >
      <div className="fui-switch-copy" onClick={toggleFromCopy}>
        {label !== undefined && (
          <span id={autoLabelId} className="fui-switch-label">
            {label}
          </span>
        )}
        {description !== undefined && (
          <span id={autoDescId} className="fui-switch-desc">
            {description}
          </span>
        )}
      </div>
      {switchButton}
    </div>
  );
}
