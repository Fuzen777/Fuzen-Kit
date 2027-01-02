import { useEffect, useRef, useState, type ButtonHTMLAttributes, type MouseEvent, type ReactNode } from "react";
import { ICONS } from "../core/icons.js";
import {
  DRAWN_CHECK_SVG,
  getButtonClassName,
  isIconOnlyButtonSize,
  type ButtonSize,
  type ButtonVariant,
} from "../core/primitives.js";
import { SvgIcon } from "./ReleaseBody.js";

export interface CopyFeedbackIconProps {
  copied: boolean;
  /** Optional idle icon override (defaults to `ICONS.copy`). */
  idleIcon?: ReactNode;
  className?: string;
}

/**
 * Icon that gives way to a drawn green check and comes back: one animation, played backward on the way back.
 */
export function CopyFeedbackIcon({ copied, idleIcon, className }: CopyFeedbackIconProps) {
  const classes = className ? `fui-icon-morph-slot ${className}` : "fui-icon-morph-slot";
  return (
    <span className={classes} data-copied={copied ? "true" : "false"} aria-hidden="true">
      <span className="fui-icon-morph-layer" data-shown={copied ? "false" : "true"}>
        {idleIcon ?? <SvgIcon svg={ICONS.copy} />}
      </span>
      <span
        className="fui-icon-morph-layer fui-icon-morph-layer--ok"
        data-shown={copied ? "true" : "false"}
      >
        <SvgIcon svg={DRAWN_CHECK_SVG} />
      </span>
    </span>
  );
}

export interface CopyButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "title" | "onCopy"> {
  /** Text written to `navigator.clipboard` when clicked (if `onCopy` is omitted). */
  value?: string;
  /** Custom copy handler; return `false` to skip the success checkmark flash. */
  onCopy?: () => void | boolean | Promise<void | boolean>;
  /** Controlled copied override. */
  copied?: boolean;
  /** How long the green check stays visible before reverting (default `1500 ms`). */
  resetMs?: number;
  label?: ReactNode;
  /** As short as `label`, since the button keeps the width of the longer one (default "Done"). */
  copiedLabel?: ReactNode;
  variant?: ButtonVariant;
  size?: ButtonSize;
  tooltip?: string;
  copiedTooltip?: string;
  iconOnly?: boolean;
}

/**
 * Shared copy button. The icon and the text give way to a green check and "Done", then come back the same way.
 * It keeps the width of its longer text, so what is beside it never moves.
 */
export function CopyButton({
  value,
  onCopy,
  copied: controlledCopied,
  resetMs = 1800,
  label = "Copy",
  copiedLabel = "Done",
  variant = "secondary",
  size = "sm",
  tooltip,
  copiedTooltip = "Copied",
  iconOnly = false,
  disabled = false,
  className,
  onClick,
  type = "button",
  "aria-label": ariaLabel,
  ...rest
}: CopyButtonProps) {
  const [internalCopied, setInternalCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isCopied = controlledCopied ?? internalCopied;

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current);
    };
  }, []);

  const flashCopied = () => {
    if (controlledCopied !== undefined) return;
    setInternalCopied(true);
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      setInternalCopied(false);
    }, resetMs);
  };

  const handleClick = async (event: MouseEvent<HTMLButtonElement>) => {
    onClick?.(event);
    if (event.defaultPrevented || disabled) return;
    try {
      if (onCopy) {
        const result = await onCopy();
        if (result !== false) flashCopied();
      } else if (value !== undefined) {
        if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(value);
        }
        flashCopied();
      }
    } catch {
      // Never flash green if clipboard write or handler rejects.
    }
  };

  const resolvedSize: ButtonSize = iconOnly && !isIconOnlyButtonSize(size) ? "icon-sm" : size;
  const resolvedTooltip = isCopied ? copiedTooltip : tooltip ?? (iconOnly ? "Copy" : undefined);
  const resolvedAria =
    ariaLabel ?? (iconOnly || isIconOnlyButtonSize(resolvedSize) ? (isCopied ? "Copied" : "Copy") : undefined);

  return (
    <button
      {...rest}
      type={type}
      disabled={disabled}
      className={getButtonClassName({
        variant,
        size: resolvedSize,
        className: className ? `fui-copy-btn ${className}` : "fui-copy-btn",
      })}
      data-copied={isCopied ? "true" : undefined}
      data-tooltip={resolvedTooltip}
      aria-label={resolvedAria}
      onClick={(event) => void handleClick(event)}
    >
      <CopyFeedbackIcon copied={isCopied} />
      {!iconOnly && !isIconOnlyButtonSize(resolvedSize) && (
        <span className="fui-copy-btn-labels">
          <span className="fui-copy-btn-label fui-truncate" data-shown={!isCopied} aria-hidden={isCopied || undefined}>
            {label}
          </span>
          <span
            className="fui-copy-btn-label fui-copy-btn-label--ok fui-truncate"
            data-shown={isCopied}
            aria-hidden={!isCopied || undefined}
          >
            {copiedLabel}
          </span>
        </span>
      )}
    </button>
  );
}
