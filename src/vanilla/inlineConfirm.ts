import type { ButtonSize, ButtonVariant } from "../core/primitives.js";
import { createButton, type VanillaButtonHandle } from "./primitives.js";

export interface VanillaInlineConfirmOptions {
  label: string;
  confirmLabel?: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  disabled?: boolean;
  loading?: boolean;
  tooltip?: string;
  confirmTooltip?: string;
  autoRevertMs?: number;
  ariaLabel?: string;
  className?: string;
  onConfirm: () => void | Promise<void>;
  onArmedChange?: (armed: boolean) => void;
}

export interface VanillaInlineConfirmHandle {
  element: HTMLButtonElement;
  isArmed: () => boolean;
  disarm: () => void;
  update: (next: Partial<VanillaInlineConfirmOptions>) => void;
  destroy: () => void;
}

/**
 * Framework-agnostic `DESIGN.md` inline destructive confirmation button.
 * First click arms into `danger` Confirm; outside click, `Escape`, or blur disarms cleanly.
 */
export function createInlineConfirmButton(
  initial: VanillaInlineConfirmOptions,
): VanillaInlineConfirmHandle {
  const opts: VanillaInlineConfirmOptions = {
    confirmLabel: "Confirm",
    variant: "ghost",
    size: "sm",
    ...initial,
  };
  let armed = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let listenersAttached = false;

  const btn: VanillaButtonHandle = createButton({
    label: opts.label,
    variant: opts.variant,
    size: opts.size,
    disabled: opts.disabled,
    loading: opts.loading,
    tooltip: opts.tooltip,
    ariaLabel: opts.ariaLabel,
    className: opts.className,
    onClick: () => {
      if (opts.disabled || opts.loading) return;
      if (!armed) {
        setArmed(true);
        return;
      }
      setArmed(false);
      void opts.onConfirm();
    },
  });

  const onOutsidePointer = (event: PointerEvent) => {
    const target = event.target as Node | null;
    if (target && btn.element.contains(target)) return;
    setArmed(false);
  };

  const onGlobalKey = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setArmed(false);
    }
  };

  const onBlur = (event: FocusEvent) => {
    if (!armed) return;
    const next = event.relatedTarget as Node | null;
    if (next && btn.element.contains(next)) return;
    setArmed(false);
  };

  const detachListeners = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    if (listenersAttached) {
      document.removeEventListener("pointerdown", onOutsidePointer, true);
      document.removeEventListener("keydown", onGlobalKey, true);
      listenersAttached = false;
    }
  };

  const sync = () => {
    btn.update({
      label: armed ? (opts.confirmLabel ?? "Confirm") : opts.label,
      variant: armed ? "danger" : (opts.variant ?? "ghost"),
      size: opts.size ?? "sm",
      disabled: opts.disabled,
      loading: opts.loading,
      tooltip: armed ? (opts.confirmTooltip ?? opts.tooltip) : opts.tooltip,
      ariaLabel: opts.ariaLabel,
      className: opts.className,
    });
    if (armed) btn.element.dataset.armed = "true";
    else delete btn.element.dataset.armed;
  };

  const setArmed = (next: boolean) => {
    const effective = next && !opts.disabled && !opts.loading;
    if (armed === effective) return;
    armed = effective;
    detachListeners();
    if (armed) {
      document.addEventListener("pointerdown", onOutsidePointer, true);
      document.addEventListener("keydown", onGlobalKey, true);
      listenersAttached = true;
      if (opts.autoRevertMs !== undefined && opts.autoRevertMs > 0) {
        timer = setTimeout(() => {
          timer = null;
          setArmed(false);
        }, opts.autoRevertMs);
      }
    }
    sync();
    opts.onArmedChange?.(armed);
  };

  btn.element.addEventListener("blur", onBlur);
  sync();

  return {
    element: btn.element,
    isArmed: () => armed,
    disarm: () => setArmed(false),
    update(next) {
      Object.assign(opts, next);
      if (armed && (opts.disabled || opts.loading)) {
        setArmed(false);
      } else {
        sync();
      }
    },
    destroy() {
      detachListeners();
      btn.element.removeEventListener("blur", onBlur);
      btn.destroy();
    },
  };
}
