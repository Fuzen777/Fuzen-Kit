import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FocusEvent,
  type ReactNode,
} from "react";
import type { ButtonSize, ButtonVariant } from "../core/primitives.js";
import { Button } from "./Button.js";

export interface InlineConfirmButtonProps {
  /** Idle label (alternatively pass `children`). */
  label?: ReactNode;
  children?: ReactNode;
  /** Label shown while armed in the `danger` state (default `"Confirm"`). */
  confirmLabel?: ReactNode;
  /** Resting button variant before arming (default `"ghost"`). */
  variant?: ButtonVariant;
  size?: ButtonSize;
  disabled?: boolean;
  loading?: boolean;
  tooltip?: string;
  confirmTooltip?: string;
  icon?: ReactNode;
  confirmIcon?: ReactNode;
  /**
   * Optional auto-revert duration in ms. Omitted by default per `DESIGN.md` so the button
   * stays armed until the user clicks elsewhere, presses Escape, or moves focus away.
   */
  autoRevertMs?: number;
  onConfirm: () => void | Promise<void>;
  onArmedChange?: (armed: boolean) => void;
  className?: string;
  "aria-label"?: string;
}

/**
 * Shared `DESIGN.md › Feedback › Destructive Actions` small-scope inline confirmation button.
 * First click arms into `danger` Confirm; clicking outside, pressing `Escape`, or losing focus
 * disarms cleanly (with optional `autoRevertMs`).
 */
export function InlineConfirmButton({
  label,
  children,
  confirmLabel = "Confirm",
  variant = "ghost",
  size = "sm",
  disabled = false,
  loading = false,
  tooltip,
  confirmTooltip,
  icon,
  confirmIcon,
  autoRevertMs,
  onConfirm,
  onArmedChange,
  className,
  "aria-label": ariaLabel,
}: InlineConfirmButtonProps) {
  const [armedState, setArmedState] = useState(false);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onArmedChangeRef = useRef(onArmedChange);
  useEffect(() => {
    onArmedChangeRef.current = onArmedChange;
  }, [onArmedChange]);

  const armed = armedState && !disabled && !loading;

  const setArmed = useCallback((next: boolean) => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setArmedState(next);
    onArmedChangeRef.current?.(next);
  }, []);

  useEffect(() => {
    if (!armed) return;

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && buttonRef.current?.contains(target)) return;
      setArmed(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setArmed(false);
      }
    };

    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);

    if (autoRevertMs !== undefined && autoRevertMs > 0) {
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        setArmed(false);
      }, autoRevertMs);
    }

    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [armed, autoRevertMs, setArmed]);

  const handleClick = () => {
    if (disabled || loading) return;
    if (!armed) {
      setArmed(true);
      return;
    }
    setArmed(false);
    void onConfirm();
  };

  const handleBlur = (event: FocusEvent<HTMLButtonElement>) => {
    if (!armed) return;
    const next = event.relatedTarget as Node | null;
    if (next && buttonRef.current?.contains(next)) return;
    setArmed(false);
  };

  const idleContent = label ?? children;

  return (
    <Button
      ref={buttonRef}
      variant={armed ? "danger" : variant}
      size={size}
      disabled={disabled}
      loading={loading}
      tooltip={armed ? (confirmTooltip ?? tooltip) : tooltip}
      icon={armed ? (confirmIcon ?? icon) : icon}
      aria-label={ariaLabel}
      data-armed={armed ? "true" : undefined}
      className={className}
      onClick={handleClick}
      onBlur={handleBlur}
    >
      {armed ? confirmLabel : idleContent}
    </Button>
  );
}
