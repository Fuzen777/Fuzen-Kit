import { isReducedMotion, measureHorizontalOffsetIn } from "../core/motion.js";
import { getEdgeEnabledIndex, getNextEnabledIndex } from "../core/primitives.js";

export interface VanillaTabItem<T extends string = string> {
  id: T;
  label: string;
  badge?: string | Node;
  disabled?: boolean;
  tooltip?: string;
}

export interface VanillaTabsOptions<T extends string = string> {
  items: readonly VanillaTabItem<T>[];
  value: T;
  onChange: (id: T) => void;
  ariaLabel?: string;
  className?: string;
}

export interface VanillaTabsHandle<T extends string = string> {
  el: HTMLDivElement;
  getValue(): T;
  setValue(next: T): void;
  update(next: Partial<Omit<VanillaTabsOptions<T>, "onChange">>): void;
  destroy(): void;
}

export function createTabs<T extends string = string>(
  initial: VanillaTabsOptions<T>,
): VanillaTabsHandle<T> {
  const opts: VanillaTabsOptions<T> = { ...initial };
  let currentValue = initial.value;
  let lastMeasuredValue: T | null = null;
  let lastRect: { left: number; width: number } | null = null;
  let stretchTimer: ReturnType<typeof setTimeout> | null = null;
  let buttons: HTMLButtonElement[] = [];

  const root = document.createElement("div");
  root.setAttribute("role", "tablist");

  const indicator = document.createElement("span");
  indicator.className = "fui-tabs-indicator";
  indicator.setAttribute("aria-hidden", "true");

  const resizeObserver =
    typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(() => syncIndicator(false))
      : null;

  function normalizedItems() {
    return opts.items.map((item) => ({
      value: item.id,
      label: item.label,
      disabled: item.disabled,
    }));
  }

  function observeActive(activeBtn: HTMLButtonElement | null): void {
    if (!resizeObserver) return;
    resizeObserver.disconnect();
    resizeObserver.observe(root);
    if (activeBtn) resizeObserver.observe(activeBtn);
  }

  function syncIndicator(allowAnimate: boolean): void {
    const activeIdx = opts.items.findIndex((item) => item.id === currentValue);
    const activeBtn = activeIdx >= 0 ? buttons[activeIdx] : null;
    const rect = activeBtn ? measureHorizontalOffsetIn(activeBtn, root) : null;
    if (!rect) {
      if (stretchTimer !== null) {
        clearTimeout(stretchTimer);
        stretchTimer = null;
      }
      lastMeasuredValue = null;
      lastRect = null;
      delete root.dataset.ready;
      indicator.remove();
      return;
    }

    // ResizeObserver fires immediately upon observe(); ignore unchanged rects so active slide/stretch completes.
    if (
      !allowAnimate &&
      lastRect !== null &&
      Math.abs(lastRect.left - rect.left) < 0.25 &&
      Math.abs(lastRect.width - rect.width) < 0.25
    ) {
      return;
    }

    const valueChanged = lastMeasuredValue !== null && lastMeasuredValue !== currentValue;
    const shouldAnimate = allowAnimate && valueChanged && !isReducedMotion(root);
    lastMeasuredValue = currentValue;
    lastRect = rect;

    if (stretchTimer !== null) {
      clearTimeout(stretchTimer);
      stretchTimer = null;
    }

    root.dataset.ready = "true";
    indicator.dataset.animate = shouldAnimate ? "true" : "false";
    if (!indicator.parentNode) root.appendChild(indicator);
    indicator.style.width = `${rect.width}px`;
    indicator.style.transform = `translateX(${rect.left}px)${shouldAnimate ? " scaleX(1.12)" : ""}`;
    if (shouldAnimate) {
      indicator.dataset.stretch = "true";
      stretchTimer = setTimeout(() => {
        delete indicator.dataset.stretch;
        indicator.style.transform = `translateX(${rect.left}px)`;
        stretchTimer = null;
      }, 110);
    } else {
      delete indicator.dataset.stretch;
    }
  }

  function syncSelection(animate: boolean): void {
    const normalized = normalizedItems();
    const activeIdx = opts.items.findIndex((item) => item.id === currentValue);
    const focusIdx =
      activeIdx >= 0 && !opts.items[activeIdx]?.disabled
        ? activeIdx
        : getEdgeEnabledIndex(normalized, "first");

    opts.items.forEach((item, idx) => {
      const btn = buttons[idx];
      if (!btn) return;
      const selected = item.id === currentValue;
      const disabled = Boolean(item.disabled);
      btn.setAttribute("aria-selected", String(selected));
      btn.disabled = disabled;
      btn.tabIndex = disabled ? -1 : idx === focusIdx ? 0 : -1;
    });

    observeActive(activeIdx >= 0 ? buttons[activeIdx] : null);
    syncIndicator(animate);
  }

  function renderStructure(): void {
    root.className = opts.className ? `fui-tabs ${opts.className}` : "fui-tabs";
    root.setAttribute("aria-label", opts.ariaLabel ?? "Tabs");

    for (const child of Array.from(root.querySelectorAll(".fui-tab"))) {
      child.remove();
    }

    buttons = [];
    const normalized = normalizedItems();
    opts.items.forEach((item, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "fui-tab";
      btn.setAttribute("role", "tab");
      if (item.tooltip) btn.dataset.tooltip = item.tooltip;

      const labelSpan = document.createElement("span");
      labelSpan.className = "fui-tab-label fui-truncate";
      labelSpan.textContent = item.label;
      btn.appendChild(labelSpan);

      if (item.badge !== undefined) {
        const badge = document.createElement("span");
        badge.className = "fui-tab-badge";
        if (typeof item.badge === "string") badge.textContent = item.badge;
        else badge.appendChild(item.badge);
        btn.appendChild(badge);
      }

      btn.addEventListener("click", () => {
        if (!item.disabled && item.id !== currentValue) {
          currentValue = item.id;
          syncSelection(true);
          opts.onChange(currentValue);
        }
      });

      btn.addEventListener("keydown", (event) => {
        let nextIdx = -1;
        if (event.key === "ArrowRight") {
          event.preventDefault();
          nextIdx = getNextEnabledIndex(normalized, idx, 1);
        } else if (event.key === "ArrowLeft") {
          event.preventDefault();
          nextIdx = getNextEnabledIndex(normalized, idx, -1);
        } else if (event.key === "Home") {
          event.preventDefault();
          nextIdx = getEdgeEnabledIndex(normalized, "first");
        } else if (event.key === "End") {
          event.preventDefault();
          nextIdx = getEdgeEnabledIndex(normalized, "last");
        }
        if (nextIdx >= 0) {
          const nextItem = opts.items[nextIdx]!;
          if (nextItem.id !== currentValue) {
            currentValue = nextItem.id;
            syncSelection(true);
            opts.onChange(currentValue);
          }
          buttons[nextIdx]?.focus();
        }
      });

      buttons.push(btn);
      if (indicator.parentNode === root) {
        root.insertBefore(btn, indicator);
      } else {
        root.appendChild(btn);
      }
    });

    syncSelection(false);
  }

  renderStructure();

  return {
    el: root,
    getValue: () => currentValue,
    setValue(next) {
      if (next !== currentValue) {
        currentValue = next;
        syncSelection(true);
      }
    },
    update(next) {
      Object.assign(opts, next);
      if (next.value !== undefined) currentValue = next.value;
      renderStructure();
    },
    destroy() {
      if (stretchTimer !== null) clearTimeout(stretchTimer);
      resizeObserver?.disconnect();
      root.remove();
    },
  };
}
