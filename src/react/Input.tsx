import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
  type InputHTMLAttributes,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type Ref,
  type TextareaHTMLAttributes,
} from "react";
import { attachFieldFullText, type FieldFullTextHandle } from "../core/fieldFullText.js";
import { triggerElementShake, type ControlSize } from "../core/primitives.js";
import { RemoveButton } from "./RemoveButton.js";
import { truncateText } from "./truncate.js";

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

const NON_CLEARABLE_TYPES = new Set(["password", "hidden", "file", "checkbox", "radio"]);

function mergeRefs<T>(external: Ref<T> | undefined, local: React.RefObject<T | null>) {
  return (node: T | null) => {
    local.current = node;
    if (typeof external === "function") external(node);
    else if (external && typeof external === "object") {
      (external as React.MutableRefObject<T | null>).current = node;
    }
  };
}

function AlertCircleIcon({ size = 11 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9.5" />
      <path d="M12 8v4.5" />
      <path d="M12 16h.01" />
    </svg>
  );
}

function ResizeGripIcon({ size = 10 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 10 10"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.25"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M9 3 3 9" />
      <path d="M9 6.5 6.5 9" />
    </svg>
  );
}

function clearNativeInputValue(input: HTMLInputElement) {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
  descriptor?.set?.call(input, "");
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "size" | "title"> {
  size?: ControlSize;
  invalid?: boolean;
  /** Increment/change this value on invalid submit to trigger the `±4 px` `390 ms` micro-shake. */
  shakeKey?: number | string;
  /** Show the hover-reveal inline clear button when non-empty. Defaults to `true` (off for password/hidden/file/checkbox/radio). */
  clearable?: boolean;
  /** Custom handler invoked when the inline clear button is clicked. */
  onClear?: () => void;
  /** Tooltip and `aria-label` for the inline clear button. */
  clearLabel?: string;
  leading?: ReactNode;
  trailing?: ReactNode;
  tooltip?: string;
  wrapperClassName?: string;
  ref?: Ref<HTMLInputElement>;
}

/**
 * Shared Sunken Well text input (`30 px` `md` / `26 px` `sm`) with inner shadow,
 * Soft Signature Tint Wash focus, hover-reveal inline clear button, and optional `shakeKey` feedback.
 * Text that doesn't fit fades at its end, and the field unfolds on hover to show all of it.
 */
export function Input({
  size = "md",
  invalid = false,
  shakeKey,
  clearable,
  onClear,
  clearLabel = "Clear",
  leading,
  trailing,
  tooltip,
  disabled = false,
  readOnly = false,
  type,
  value,
  defaultValue,
  onChange,
  className,
  wrapperClassName,
  ref,
  ...rest
}: InputProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const lastShakeRef = useRef<number | string | undefined>(shakeKey);
  const fullTextRef = useRef<FieldFullTextHandle | null>(null);
  const tooltipRef = useRef(tooltip);
  const [isCut, setIsCut] = useState(false);
  const isControlled = value !== undefined;
  const [uncontrolledHasValue, setUncontrolledHasValue] = useState(
    () => String(defaultValue ?? "").length > 0,
  );

  useEffect(() => {
    if (shakeKey === undefined || shakeKey === lastShakeRef.current) return;
    lastShakeRef.current = shakeKey;
    if (shakeKey === 0 || shakeKey === "") return;
    return triggerElementShake(wrapRef.current);
  }, [shakeKey]);

  useIsomorphicLayoutEffect(() => {
    if (!wrapRef.current || !inputRef.current) return;
    const fullText = attachFieldFullText(wrapRef.current, inputRef.current, {
      getHint: () => tooltipRef.current,
      onCutChange: setIsCut,
    });
    fullTextRef.current = fullText;
    return () => fullText.destroy();
  }, []);
  useIsomorphicLayoutEffect(() => {
    tooltipRef.current = tooltip;
  }, [tooltip]);
  useIsomorphicLayoutEffect(() => {
    fullTextRef.current?.refresh();
  }, [value, uncontrolledHasValue, rest.placeholder, type, size, leading, trailing]);

  const effectiveClearable =
    clearable ?? !NON_CLEARABLE_TYPES.has((type ?? "text").toLowerCase());
  const hasValue = isControlled ? String(value).length > 0 : uncontrolledHasValue;
  const showClear =
    effectiveClearable &&
    hasValue &&
    !disabled &&
    !readOnly &&
    (!isControlled || Boolean(onClear || onChange));

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    if (!isControlled) {
      setUncontrolledHasValue(event.currentTarget.value.length > 0);
    }
    onChange?.(event);
  };

  const handleClearClick = () => {
    const input = inputRef.current;
    if (onClear) {
      onClear();
      if (!isControlled) setUncontrolledHasValue(false);
    } else if (input) {
      clearNativeInputValue(input);
      if (!isControlled) setUncontrolledHasValue(false);
    }
    input?.focus();
  };

  return (
    <div
      ref={wrapRef}
      className={wrapperClassName ? `fui-input-wrap fui-remove-host ${wrapperClassName}` : "fui-input-wrap fui-remove-host"}
      data-size={size}
      data-invalid={invalid ? "true" : undefined}
      data-disabled={disabled ? "true" : undefined}
    >
      {leading && <span className="fui-input-slot fui-input-slot--leading">{leading}</span>}
      <input
        ref={mergeRefs(ref, inputRef)}
        type={type}
        disabled={disabled}
        readOnly={readOnly}
        value={value}
        defaultValue={defaultValue}
        onChange={handleChange}
        className={className ? `fui-input ${className}` : "fui-input"}
        aria-invalid={invalid || undefined}
        data-tooltip={(!isCut && tooltip) || undefined}
        {...rest}
      />
      {showClear && (
        <RemoveButton
          tabIndex={-1}
          className="fui-input-clear"
          label={clearLabel}
          onMouseDown={(event) => event.preventDefault()}
          onClick={handleClearClick}
        />
      )}
      {trailing && <span className="fui-input-slot fui-input-slot--trailing">{trailing}</span>}
    </div>
  );
}

export interface TextareaProps extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "title"> {
  size?: ControlSize;
  invalid?: boolean;
  /** Increment/change this value on invalid submit to trigger the `±4 px` `390 ms` micro-shake. */
  shakeKey?: number | string;
  /** Automatically grow height with content (default `true`). When paired with `resizable`, dragging sets a manual min-height floor. */
  autoGrow?: boolean;
  /** Show the custom diagonal resize grip in the bottom-right corner (default `true`). */
  resizable?: boolean;
  /**
   * The tallest it gets, by typing or with the grip, in pixels or as a CSS length such as `"50vh"`. It scrolls inside from there.
   * Without it, the field grows with its text and the page scrolls.
   */
  maxHeight?: number | string;
  tooltip?: string;
  wrapperClassName?: string;
  wrapperStyle?: CSSProperties;
  ref?: Ref<HTMLTextAreaElement>;
}

/** The field's `max-height` in pixels, or `Infinity` without one. */
function readMaxHeight(el: HTMLTextAreaElement): number {
  const { maxHeight } = getComputedStyle(el);
  return maxHeight.endsWith("px") ? parseFloat(maxHeight) : Infinity;
}

/**
 * Shared Sunken Well multiline textarea with Comfort Padding & Leading,
 * Soft Signature Tint Wash focus, Auto-Grow Height, and Custom Diagonal Resize Grip.
 */
export function Textarea({
  size = "md",
  invalid = false,
  shakeKey,
  autoGrow = true,
  resizable = true,
  maxHeight,
  tooltip,
  disabled = false,
  className,
  style,
  wrapperClassName,
  wrapperStyle,
  onChange,
  value,
  ref,
  ...rest
}: TextareaProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const areaRef = useRef<HTMLTextAreaElement | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const lastShakeRef = useRef<number | string | undefined>(shakeKey);
  const [manualHeight, setManualHeight] = useState<number | null>(null);

  useEffect(() => {
    if (shakeKey === undefined || shakeKey === lastShakeRef.current) return;
    lastShakeRef.current = shakeKey;
    if (shakeKey === 0 || shakeKey === "") return;
    return triggerElementShake(wrapRef.current);
  }, [shakeKey]);

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
      dragCleanupRef.current = null;
    };
  }, []);

  const syncHeight = (el: HTMLTextAreaElement | null) => {
    if (!el) return;
    if (autoGrow) {
      el.style.height = "auto";
      const desired = Math.max(manualHeight ?? 0, el.scrollHeight);
      if (desired > 0) {
        // Measured, because the maximum may depend on the window.
        const ceiling = readMaxHeight(el);
        el.style.height = `${Math.min(desired, ceiling)}px`;
        el.style.overflowY = desired > ceiling ? "auto" : "hidden";
      } else {
        el.style.height = manualHeight !== null ? `${manualHeight}px` : "";
        el.style.overflowY = "hidden";
      }
    } else {
      el.style.height = manualHeight !== null ? `${manualHeight}px` : "";
      el.style.overflowY = "";
    }
  };

  useIsomorphicLayoutEffect(() => {
    syncHeight(areaRef.current);
  }, [value, autoGrow, manualHeight, maxHeight, size]);

  useIsomorphicLayoutEffect(() => {
    if (maxHeight === undefined) return;
    const handleResize = () => syncHeight(areaRef.current);
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [autoGrow, manualHeight, maxHeight]);

  const handleGripPointerDown = (event: ReactPointerEvent<HTMLSpanElement>) => {
    const el = areaRef.current;
    if (!el || disabled) return;
    event.preventDefault();
    dragCleanupRef.current?.();

    const startY = event.clientY;
    const startHeight = el.getBoundingClientRect().height;
    const ceiling = readMaxHeight(el);
    const tallest = Number.isFinite(ceiling) ? ceiling : 480;
    const onMove = (moveEvent: PointerEvent) => {
      const next = Math.max(54, Math.min(tallest, Math.round(startHeight + (moveEvent.clientY - startY))));
      setManualHeight(next);
    };
    const cleanup = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", cleanup);
      if (dragCleanupRef.current === cleanup) {
        dragCleanupRef.current = null;
      }
    };
    dragCleanupRef.current = cleanup;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", cleanup);
  };

  const handleChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    if (autoGrow) {
      syncHeight(event.currentTarget);
    }
    onChange?.(event);
  };

  // Hoist width constraints onto the wrapper so `<Textarea style={{ width: 280 }} />` behaves consistently.
  const hoistedWidth: CSSProperties = {};
  const innerStyle: CSSProperties = {};
  if (style) {
    for (const [key, val] of Object.entries(style)) {
      if (key === "width" || key === "maxWidth" || key === "minWidth") {
        (hoistedWidth as Record<string, unknown>)[key] = val;
      } else {
        (innerStyle as Record<string, unknown>)[key] = val;
      }
    }
  }
  if (maxHeight !== undefined) innerStyle.maxHeight = maxHeight;
  const resolvedWrapperStyle =
    Object.keys(hoistedWidth).length > 0 || wrapperStyle
      ? { ...hoistedWidth, ...wrapperStyle }
      : undefined;
  const resolvedInnerStyle = Object.keys(innerStyle).length > 0 ? innerStyle : undefined;

  return (
    <div
      ref={wrapRef}
      className={wrapperClassName ? `fui-textarea-wrap ${wrapperClassName}` : "fui-textarea-wrap"}
      data-size={size}
      data-invalid={invalid ? "true" : undefined}
      data-disabled={disabled ? "true" : undefined}
      data-auto-grow={autoGrow ? "true" : "false"}
      data-resizable={resizable ? "true" : "false"}
      style={resolvedWrapperStyle}
    >
      <textarea
        ref={mergeRefs(ref, areaRef)}
        disabled={disabled}
        value={value}
        onChange={handleChange}
        className={className ? `fui-textarea fui-scroll ${className}` : "fui-textarea fui-scroll"}
        style={resolvedInnerStyle}
        aria-invalid={invalid || undefined}
        data-invalid={invalid ? "true" : undefined}
        data-tooltip={tooltip || undefined}
        {...rest}
      />
      {resizable && !disabled && (
        <span
          className="fui-textarea-grip"
          data-tooltip="Drag to Resize"
          onPointerDown={handleGripPointerDown}
          aria-hidden="true"
        >
          <ResizeGripIcon />
        </span>
      )}
    </div>
  );
}

export interface FieldProps {
  label: ReactNode;
  htmlFor?: string;
  hint?: ReactNode;
  /** Validation message rendered as an inline pill badge beside the label so vertical height never shifts. */
  error?: ReactNode;
  /** Optional quiet trailing tag beside the label when no error badge is shown. */
  labelTag?: ReactNode;
  size?: ControlSize;
  className?: string;
  children: ReactNode;
}

/**
 * Shared form field wrapper displaying validation errors as an Inline Label Error Badge
 * beside the label, keeping helper text steady and preventing vertical layout shift.
 */
export function Field({
  label,
  htmlFor,
  hint,
  error,
  labelTag,
  size = "md",
  className,
  children,
}: FieldProps) {
  const hasError = Boolean(error);

  return (
    <div className={className ? `fui-field ${className}` : "fui-field"} data-size={size}>
      <div className="fui-field-label-row">
        {htmlFor ? (
          <label htmlFor={htmlFor} className="fui-field-label">
            {label}
          </label>
        ) : (
          <span className="fui-field-label">{label}</span>
        )}
        <span className="fui-field-label-meta">
          {hasError ? (
            <span className="fui-field-error-badge" role="alert">
              <AlertCircleIcon />
              {truncateText(error)}
            </span>
          ) : (
            labelTag && <span className="fui-field-label-tag">{labelTag}</span>
          )}
        </span>
      </div>
      {children}
      {hint && <span className="fui-field-hint">{hint}</span>}
    </div>
  );
}
