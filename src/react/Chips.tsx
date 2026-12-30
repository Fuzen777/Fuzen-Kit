import type { ButtonHTMLAttributes, MouseEvent, ReactNode } from "react";
import { ICONS } from "../core/icons.js";
import { SvgIcon } from "./ReleaseBody.js";

export type ChipSize = "xs" | "sm";

export interface FilterChipProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onChange" | "children"> {
  /** Whether the chip filter is currently active (`aria-pressed`). */
  pressed: boolean;
  /** Visible chip label (alternative to `children`). */
  label?: ReactNode;
  children?: ReactNode;
  /** `sm` = 26 px (default), `xs` = 22 px compact toolbar/sidebar chip. */
  size?: ChipSize;
  /** Optional leading icon element. */
  icon?: ReactNode;
  /** Optional leading color dot (CSS color string, e.g. `var(--fui-cat-feature)`). */
  dotColor?: string;
  /** Optional trailing tabular count pill. */
  count?: number | string;
  /** Custom `data-tooltip` hover text (never native `title`). */
  tooltip?: string;
  /** Fired with the toggled state when clicked. */
  onChange?: (nextPressed: boolean, event: MouseEvent<HTMLButtonElement>) => void;
}

/**
 * Compact toggleable filter chip (`4 px` radius, soft-fill rest, borderless
 * `18%` Signature Wash active state) for toolbars, sidebars, notification
 * filters, and changelog category filters.
 */
export function FilterChip({
  pressed,
  label,
  children,
  size = "sm",
  icon,
  dotColor,
  count,
  tooltip,
  disabled = false,
  className,
  onClick,
  onChange,
  type = "button",
  ...rest
}: FilterChipProps) {
  const classes = ["fui-filter-chip", className].filter(Boolean).join(" ");
  const content = label ?? children;

  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    onClick?.(event);
    if (!event.defaultPrevented && !disabled) {
      onChange?.(!pressed, event);
    }
  };

  return (
    <button
      {...rest}
      type={type}
      className={classes}
      data-size={size}
      aria-pressed={pressed}
      disabled={disabled}
      data-tooltip={tooltip}
      onClick={handleClick}
    >
      {dotColor ? (
        <span
          className="fui-filter-chip-dot"
          aria-hidden="true"
          style={{ background: dotColor }}
        />
      ) : null}
      {icon ? (
        <span className="fui-filter-chip-icon" aria-hidden="true">
          {icon}
        </span>
      ) : null}
      {content !== undefined && content !== null ? (
        <span className="fui-filter-chip-label fui-truncate">{content}</span>
      ) : null}
      {count !== undefined && count !== null ? (
        <span className="fui-filter-chip-count">{count}</span>
      ) : null}
    </button>
  );
}

export interface CheckChipProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onChange" | "children"> {
  /** Whether the chip is toggled on (`aria-pressed`). */
  checked: boolean;
  /** Visible chip label (alternative to `children`). */
  label?: ReactNode;
  children?: ReactNode;
  /** `sm` = 26 px (default), `xs` = 22 px compact modifier chip. */
  size?: ChipSize;
  /** Optional trailing tabular count. */
  count?: number | string;
  /** Custom `data-tooltip` hover text (never native `title`). */
  tooltip?: string;
  /** Fired with the toggled state when clicked. */
  onChange?: (nextChecked: boolean, event: MouseEvent<HTMLButtonElement>) => void;
}

/**
 * Toggled modifier / option chip with a `1C` rounded-square checkbox box
 * (`aria-pressed`), keyboard `:focus-visible` Signature ring, and reduced-motion support.
 */
export function CheckChip({
  checked,
  label,
  children,
  size = "sm",
  count,
  tooltip,
  disabled = false,
  className,
  onClick,
  onChange,
  type = "button",
  ...rest
}: CheckChipProps) {
  const classes = ["fui-check-chip", className].filter(Boolean).join(" ");
  const content = label ?? children;

  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    onClick?.(event);
    if (!event.defaultPrevented && !disabled) {
      onChange?.(!checked, event);
    }
  };

  return (
    <button
      {...rest}
      type={type}
      className={classes}
      data-size={size}
      aria-pressed={checked}
      disabled={disabled}
      data-tooltip={tooltip}
      onClick={handleClick}
    >
      <span className="fui-check-chip-box" data-checked={checked ? "true" : "false"} aria-hidden="true">
        <SvgIcon svg={ICONS.check} />
      </span>
      {content !== undefined && content !== null ? (
        <span className="fui-check-chip-label fui-truncate">{content}</span>
      ) : null}
      {count !== undefined && count !== null ? (
        <span className="fui-check-chip-count">{count}</span>
      ) : null}
    </button>
  );
}
