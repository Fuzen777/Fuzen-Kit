import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import {
  getButtonClassName,
  isIconOnlyButtonSize,
  type ButtonSize,
  type ButtonVariant,
} from "../core/primitives.js";

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "title"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Applies the `1B` Borderless Signature Wash active toggle state (`aria-pressed`). */
  active?: boolean;
  /** Displays a centered spinner over the hidden label so width never shifts. */
  loading?: boolean;
  /** Custom `data-tooltip` text (auto-fills `aria-label` on icon-only sizes when omitted). */
  tooltip?: string;
  icon?: ReactNode;
  trailingIcon?: ReactNode;
  ref?: Ref<HTMLButtonElement>;
}

/**
 * Shared stock button (`DESIGN.md` unified `30 px` `md` / `26 px` `sm` / `20 px` `xs` heights,
 * Soft Fill `.fui-btn-secondary`, Boxless `.fui-btn-boxless` beside `primary`, `1B` active wash).
 */
export function Button({
  variant = "secondary",
  size = "md",
  active,
  loading = false,
  tooltip,
  icon,
  trailingIcon,
  type = "button",
  disabled = false,
  className,
  children,
  "aria-label": ariaLabel,
  ref,
  ...rest
}: ButtonProps) {
  const resolvedAriaLabel =
    ariaLabel ?? (isIconOnlyButtonSize(size) && tooltip ? tooltip.split("\n")[0] : undefined);

  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={getButtonClassName({ variant, size, active, loading, className })}
      aria-label={resolvedAriaLabel}
      aria-busy={loading || undefined}
      aria-pressed={active !== undefined ? active : undefined}
      data-active={active ? "true" : undefined}
      data-loading={loading ? "true" : undefined}
      data-tooltip={tooltip || undefined}
      {...rest}
    >
      <span className="fui-btn-content">
        {icon}
        {children}
        {trailingIcon}
      </span>
      {loading && <span className="fui-btn-spinner" aria-hidden="true" />}
    </button>
  );
}
