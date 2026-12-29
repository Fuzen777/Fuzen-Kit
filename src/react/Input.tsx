import { useEffect, useRef, type InputHTMLAttributes, type ReactNode, type Ref, type TextareaHTMLAttributes } from "react";
import { triggerElementShake, type ControlSize } from "../core/primitives.js";

function mergeRefs<T>(external: Ref<T> | undefined, local: React.RefObject<T | null>) {
  return (node: T | null) => {
    local.current = node;
    if (typeof external === "function") external(node);
    else if (external && typeof external === "object") {
      (external as React.MutableRefObject<T | null>).current = node;
    }
  };
}

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "size" | "title"> {
  size?: ControlSize;
  invalid?: boolean;
  /** Increment/change this value on invalid submit to trigger the `±4 px` `260 ms` micro-shake. */
  shakeKey?: number | string;
  leading?: ReactNode;
  trailing?: ReactNode;
  tooltip?: string;
  wrapperClassName?: string;
  ref?: Ref<HTMLInputElement>;
}

/**
 * Shared `1B` Recessed Well text input (`Page` fill + `1 px` `Border`, `30 px` `md` / `26 px` `sm`,
 * `Signature Fill` focus border + `1 px` outline ring, and optional `shakeKey` validation feedback).
 */
export function Input({
  size = "md",
  invalid = false,
  shakeKey,
  leading,
  trailing,
  tooltip,
  disabled = false,
  className,
  wrapperClassName,
  ref,
  ...rest
}: InputProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const lastShakeRef = useRef<number | string | undefined>(shakeKey);

  useEffect(() => {
    if (shakeKey === undefined || shakeKey === lastShakeRef.current) return;
    lastShakeRef.current = shakeKey;
    if (shakeKey === 0 || shakeKey === "") return;
    return triggerElementShake(wrapRef.current);
  }, [shakeKey]);

  return (
    <div
      ref={wrapRef}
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
  /** Increment/change this value on invalid submit to trigger the `±4 px` `260 ms` micro-shake. */
  shakeKey?: number | string;
  tooltip?: string;
  ref?: Ref<HTMLTextAreaElement>;
}

/** Shared `1B` Recessed Well multiline textarea matching `Input` focus and invalid states. */
export function Textarea({
  invalid = false,
  shakeKey,
  tooltip,
  className,
  ref,
  ...rest
}: TextareaProps) {
  const areaRef = useRef<HTMLTextAreaElement | null>(null);
  const lastShakeRef = useRef<number | string | undefined>(shakeKey);

  useEffect(() => {
    if (shakeKey === undefined || shakeKey === lastShakeRef.current) return;
    lastShakeRef.current = shakeKey;
    if (shakeKey === 0 || shakeKey === "") return;
    return triggerElementShake(areaRef.current);
  }, [shakeKey]);

  return (
    <textarea
      ref={mergeRefs(ref, areaRef)}
      className={className ? `fui-textarea ${className}` : "fui-textarea"}
      aria-invalid={invalid || undefined}
      data-invalid={invalid ? "true" : undefined}
      data-tooltip={tooltip || undefined}
      {...rest}
    />
  );
}
