import {
  diffAnimatedNumberChars,
  resolveNumberDirection,
} from "../core/motion.js";

export interface VanillaAnimatedNumberOptions {
  value: number | string;
  format?: (value: number) => string;
  className?: string;
  ariaLabel?: string;
}

export interface VanillaAnimatedNumberHandle {
  el: HTMLSpanElement;
  update(value: number | string, opts?: { format?: (value: number) => string; ariaLabel?: string }): void;
  destroy(): void;
}

function formatValue(value: number | string, format?: (value: number) => string): string {
  if (typeof value === "number") {
    return format ? format(value) : String(value);
  }
  return value;
}

/**
 * Vanilla DOM `AnimatedNumber` with decimal/right-anchored tabular digit drum rolls.
 */
export function createAnimatedNumber(
  opts: VanillaAnimatedNumberOptions,
): VanillaAnimatedNumberHandle {
  const el = document.createElement("span");
  el.className = opts.className
    ? `fui-animated-number ${opts.className}`
    : "fui-animated-number";

  let currentFormat = opts.format;
  let currentValue: number | string | null = null;
  let currentText: string | null = null;
  let slotEls = new Map<string, HTMLSpanElement>();

  function render(nextValue: number | string, ariaLabel?: string): void {
    const nextText = formatValue(nextValue, currentFormat);
    const direction = resolveNumberDirection(currentValue, nextValue);
    const slots = diffAnimatedNumberChars(currentText, nextText);
    const nextMap = new Map<string, HTMLSpanElement>();

    el.setAttribute("aria-label", ariaLabel ?? nextText);
    el.dataset.dir = direction;

    const fragment = document.createDocumentFragment();
    for (const slot of slots) {
      const existing = slotEls.get(slot.columnKey);
      let span: HTMLSpanElement;
      if (existing && !slot.changed && existing.textContent === slot.char) {
        span = existing;
        span.classList.remove("fui-animated-digit--roll");
        delete span.dataset.changed;
        delete span.dataset.dir;
      } else {
        span = document.createElement("span");
        span.className = slot.isDigit
          ? slot.changed
            ? "fui-animated-digit fui-animated-digit--roll"
            : "fui-animated-digit"
          : "fui-animated-sep";
        span.dataset.column = slot.columnKey;
        if (slot.changed) {
          span.dataset.changed = "true";
          span.dataset.dir = direction;
        }
        span.setAttribute("aria-hidden", "true");
        span.textContent = slot.char;
      }
      nextMap.set(slot.columnKey, span);
      fragment.appendChild(span);
    }

    el.replaceChildren(fragment);
    slotEls = nextMap;
    currentValue = nextValue;
    currentText = nextText;
  }

  render(opts.value, opts.ariaLabel);

  return {
    el,
    update(value, updateOpts) {
      if (updateOpts?.format !== undefined) {
        currentFormat = updateOpts.format;
      }
      const nextText = formatValue(value, currentFormat);
      if (nextText === currentText) {
        if (updateOpts?.ariaLabel !== undefined) {
          el.setAttribute("aria-label", updateOpts.ariaLabel);
        }
        currentValue = value;
        return;
      }
      render(value, updateOpts?.ariaLabel);
    },
    destroy() {
      el.remove();
      slotEls.clear();
    },
  };
}

export interface VanillaStatusTextSwapOptions {
  text: string;
  className?: string;
  ariaLive?: "off" | "polite" | "assertive";
}

export interface VanillaStatusTextSwapHandle {
  el: HTMLSpanElement;
  setText(text: string): void;
  destroy(): void;
}

/**
 * Vanilla DOM `StatusTextSwap` with `2.5 px` vertical cross-blur (`195 ms`).
 */
export function createStatusTextSwap(
  opts: VanillaStatusTextSwapOptions,
): VanillaStatusTextSwapHandle {
  const el = document.createElement("span");
  el.className = opts.className ? `fui-status-swap ${opts.className}` : "fui-status-swap";
  el.setAttribute("aria-live", opts.ariaLive ?? "polite");

  let currentText = opts.text;
  let inner = document.createElement("span");
  inner.className = "fui-status-swap-text fui-truncate";
  inner.textContent = opts.text;
  el.appendChild(inner);

  return {
    el,
    setText(nextText: string) {
      if (nextText === currentText) return;
      currentText = nextText;
      const nextInner = document.createElement("span");
      nextInner.className = "fui-status-swap-text fui-status-swap-text--enter fui-truncate";
      nextInner.textContent = nextText;
      inner.replaceWith(nextInner);
      inner = nextInner;
    },
    destroy() {
      el.remove();
    },
  };
}
