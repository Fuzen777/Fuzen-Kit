import { ICONS } from "../core/icons.js";
import {
  DRAWN_CHECK_SVG,
  getButtonClassName,
  isIconOnlyButtonSize,
  type ButtonSize,
  type ButtonVariant,
} from "../core/primitives.js";

export interface VanillaCopyButtonOptions {
  value?: string;
  onCopy?: () => void | boolean | Promise<void | boolean>;
  label?: string;
  copiedLabel?: string;
  resetMs?: number;
  variant?: ButtonVariant;
  size?: ButtonSize;
  tooltip?: string;
  copiedTooltip?: string;
  iconOnly?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
}

export interface VanillaCopyButtonHandle {
  element: HTMLButtonElement;
  setCopied: (copied: boolean) => void;
  update: (next: Partial<VanillaCopyButtonOptions>) => void;
  destroy: () => void;
}

/**
 * Framework-agnostic copy button, with the same animation both ways as the React one.
 */
export function createCopyButton(initial: VanillaCopyButtonOptions = {}): VanillaCopyButtonHandle {
  const opts: VanillaCopyButtonOptions = { ...initial };
  let copied = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const btn = document.createElement("button");
  btn.type = "button";

  const iconSlot = document.createElement("span");
  iconSlot.className = "fui-icon-morph-slot";
  iconSlot.setAttribute("aria-hidden", "true");

  const copyLayer = document.createElement("span");
  copyLayer.className = "fui-icon-morph-layer";
  copyLayer.innerHTML = ICONS.copy;

  const okLayer = document.createElement("span");
  okLayer.className = "fui-icon-morph-layer fui-icon-morph-layer--ok";
  okLayer.innerHTML = DRAWN_CHECK_SVG;

  iconSlot.append(copyLayer, okLayer);

  const labelsEl = document.createElement("span");
  labelsEl.className = "fui-copy-btn-labels";
  const labelEl = document.createElement("span");
  labelEl.className = "fui-copy-btn-label fui-truncate";
  const copiedLabelEl = document.createElement("span");
  copiedLabelEl.className = "fui-copy-btn-label fui-copy-btn-label--ok fui-truncate";
  labelsEl.append(labelEl, copiedLabelEl);
  btn.append(iconSlot);

  const showLabel = (el: HTMLElement, text: string, shown: boolean) => {
    el.textContent = text;
    el.dataset.shown = String(shown);
    if (shown) el.removeAttribute("aria-hidden");
    else el.setAttribute("aria-hidden", "true");
  };

  const sync = () => {
    const iconOnly = Boolean(opts.iconOnly);
    const baseSize: ButtonSize = opts.size ?? "sm";
    const resolvedSize: ButtonSize = iconOnly && !isIconOnlyButtonSize(baseSize) ? "icon-sm" : baseSize;
    btn.disabled = Boolean(opts.disabled);
    btn.className = getButtonClassName({
      variant: opts.variant ?? "secondary",
      size: resolvedSize,
      className: opts.className ? `fui-copy-btn ${opts.className}` : "fui-copy-btn",
    });

    if (copied) btn.dataset.copied = "true";
    else delete btn.dataset.copied;

    iconSlot.dataset.copied = String(copied);
    copyLayer.dataset.shown = String(!copied);
    okLayer.dataset.shown = String(copied);

    const tip = copied ? opts.copiedTooltip ?? "Copied" : opts.tooltip ?? (iconOnly ? "Copy" : undefined);
    if (tip) btn.dataset.tooltip = tip;
    else delete btn.dataset.tooltip;

    const aria =
      opts.ariaLabel ??
      (iconOnly || isIconOnlyButtonSize(resolvedSize) ? (copied ? "Copied" : "Copy") : undefined);
    if (aria) btn.setAttribute("aria-label", aria);
    else btn.removeAttribute("aria-label");

    // Left in place while they animate: an element that is put back starts over.
    showLabel(labelEl, opts.label ?? "Copy", !copied);
    showLabel(copiedLabelEl, opts.copiedLabel ?? "Copied", copied);
    if (iconOnly || isIconOnlyButtonSize(resolvedSize)) labelsEl.remove();
    else if (!labelsEl.isConnected || labelsEl.parentNode !== btn) btn.appendChild(labelsEl);
  };

  const flashCopied = () => {
    copied = true;
    sync();
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      copied = false;
      sync();
    }, opts.resetMs ?? 1500);
  };

  const onClick = async () => {
    if (btn.disabled) return;
    try {
      if (opts.onCopy) {
        const result = await opts.onCopy();
        if (result !== false) flashCopied();
      } else if (opts.value !== undefined) {
        if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(opts.value);
        }
        flashCopied();
      }
    } catch {
      // Never flash green if clipboard write or handler rejects.
    }
  };

  btn.addEventListener("click", () => {
    void onClick();
  });
  sync();

  return {
    element: btn,
    setCopied(next) {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      copied = next;
      sync();
    },
    update(next) {
      Object.assign(opts, next);
      sync();
    },
    destroy() {
      if (timer !== null) clearTimeout(timer);
      btn.remove();
    },
  };
}
