import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import {
  DRAWN_CHECK_SVG,
  getButtonClassName,
  isIconOnlyButtonSize,
  type ButtonSize,
  type ButtonStatus,
  type ButtonVariant,
} from "../core/primitives.js";
import { SvgIcon } from "./ReleaseBody.js";
import { truncateText } from "./truncate.js";

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "title"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Applies the `1B` Borderless Signature Wash active toggle state (`aria-pressed`). */
  active?: boolean;
  /** Displays a centered spinner over the hidden label so width never shifts. */
  loading?: boolean;
  /**
   * Explicit async feedback state (width-locked): `"loading"` shows a spinner,
   * `"confirmed"` shows a drawn green SVG checkmark (+ optional `confirmedLabel`).
   * Overrides `loading` when specified.
   */
  status?: ButtonStatus;
  /** Optional short label shown alongside the drawn check when `status="confirmed"`. */
  confirmedLabel?: ReactNode;
  /** Custom `data-tooltip` text (auto-fills `aria-label` on icon-only sizes when omitted). */
  tooltip?: string;
  icon?: ReactNode;
  trailingIcon?: ReactNode;
  ref?: Ref<HTMLButtonElement>;
}

/**
 * Shared stock button (`DESIGN.md` unified `30 px` `md` / `26 px` `sm` / `20 px` `xs` heights,
 * Soft Fill `.fui-btn-secondary`, Boxless `.fui-btn-boxless` beside `primary`, `1B` active wash,
 * and width-locked `loading` → `confirmed` check transition).
 */
export function Button({
  variant = "secondary",
  size = "md",
  active,
  loading = false,
  status,
  confirmedLabel,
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
  const resolvedStatus: ButtonStatus = status ?? (loading ? "loading" : "idle");
  const isLoading = resolvedStatus === "loading";
  const isConfirmed = resolvedStatus === "confirmed";
  const resolvedAriaLabel =
    ariaLabel ?? (isIconOnlyButtonSize(size) && tooltip ? tooltip.split("\n")[0] : undefined);

  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || isLoading}
      className={getButtonClassName({ variant, size, active, loading: isLoading, className })}
      aria-label={resolvedAriaLabel}
      aria-busy={isLoading || undefined}
      aria-pressed={active !== undefined ? active : undefined}
      data-active={active ? "true" : undefined}
      data-loading={isLoading ? "true" : undefined}
      data-status={resolvedStatus !== "idle" ? resolvedStatus : undefined}
      data-tooltip={tooltip || undefined}
      {...rest}
    >
      <span className="fui-btn-content">
        {icon}
        {truncateText(children)}
        {trailingIcon}
      </span>
      {isLoading && <span className="fui-btn-spinner" aria-hidden="true" />}
      {isConfirmed && (
        <span className="fui-btn-confirmed" aria-hidden="true">
          <SvgIcon svg={DRAWN_CHECK_SVG} />
          {confirmedLabel !== undefined && <span>{confirmedLabel}</span>}
        </span>
      )}
    </button>
  );
}
