import type { InputHTMLAttributes, ReactNode, Ref, TextareaHTMLAttributes } from "react";
import type { ControlSize } from "../core/primitives.js";

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "size" | "title"> {
  size?: ControlSize;
  invalid?: boolean;
  leading?: ReactNode;
  trailing?: ReactNode;
  tooltip?: string;
  wrapperClassName?: string;
  ref?: Ref<HTMLInputElement>;
}

/**
 * Shared `1B` Recessed Well text input (`Page` fill + `1 px` `Border`, `30 px` `md` / `26 px` `sm`,
 * `Signature Fill` focus border + `1 px` outline ring).
 */
export function Input({
  size = "md",
  invalid = false,
  leading,
  trailing,
  tooltip,
  disabled = false,
  className,
  wrapperClassName,
  ref,
  ...rest
}: InputProps) {
  return (
    <div
      className={wrapperClassName ? `fui-input-wrap ${wrapperClassName}` : "fui-input-wrap"}
      data-size={size}
      data-invalid={invalid ? "true" : undefined}
      data-disabled={disabled ? "true" : undefined}
    >
      {leading && <span className="fui-input-slot fui-input-slot--leading">{leading}</span>}
      <input
        ref={ref}
        disabled={disabled}
        className={className ? `fui-input ${className}` : "fui-input"}
        aria-invalid={invalid || undefined}
        data-tooltip={tooltip || undefined}
        {...rest}
      />
      {trailing && <span className="fui-input-slot fui-input-slot--trailing">{trailing}</span>}
    </div>
  );
}

export interface TextareaProps extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "title"> {
  invalid?: boolean;
  tooltip?: string;
  ref?: Ref<HTMLTextAreaElement>;
}

/** Shared `1B` Recessed Well multiline textarea matching `Input` focus and invalid states. */
export function Textarea({
  invalid = false,
  tooltip,
  className,
  ref,
  ...rest
}: TextareaProps) {
  return (
    <textarea
      ref={ref}
      className={className ? `fui-textarea ${className}` : "fui-textarea"}
      aria-invalid={invalid || undefined}
      data-invalid={invalid ? "true" : undefined}
      data-tooltip={tooltip || undefined}
      {...rest}
    />
  );
}
