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
  let hasMeasured = false;
  let stretchTimer: ReturnType<typeof setTimeout> | null = null;
  let buttons: HTMLButtonElement[] = [];

  const root = document.createElement("div");
  root.setAttribute("role", "tablist");

  const indicator = document.createElement("span");
  indicator.className = "fui-tabs-indicator";
  indicator.setAttribute("aria-hidden", "true");

  function syncIndicator(animate: boolean): void {
    const activeIdx = opts.items.findIndex((item) => item.id === currentValue);
    const activeBtn = activeIdx >= 0 ? buttons[activeIdx] : null;
    if (!activeBtn || activeBtn.offsetWidth <= 0) {
      delete root.dataset.ready;
      indicator.remove();
      return;
    }
    const shouldAnimate = animate && hasMeasured;
    hasMeasured = true;
    root.dataset.ready = "true";
    indicator.dataset.animate = shouldAnimate ? "true" : "false";
    indicator.style.width = `${activeBtn.offsetWidth}px`;
    indicator.style.transform = `translateX(${activeBtn.offsetLeft}px)${shouldAnimate ? " scaleX(1.12)" : ""}`;
    if (!indicator.parentNode) root.appendChild(indicator);
    if (shouldAnimate) {
      indicator.dataset.stretch = "true";
      if (stretchTimer !== null) clearTimeout(stretchTimer);
      stretchTimer = setTimeout(() => {
        delete indicator.dataset.stretch;
        indicator.style.transform = `translateX(${activeBtn.offsetLeft}px)`;
        stretchTimer = null;
      }, 110);
    } else {
      delete indicator.dataset.stretch;
    }
  }

  function render(animate = false): void {
    root.className = opts.className ? `fui-tabs ${opts.className}` : "fui-tabs";
    root.setAttribute("aria-label", opts.ariaLabel ?? "Tabs");

    const normalized = opts.items.map((item) => ({
      value: item.id,
      label: item.label,
      disabled: item.disabled,
    }));
    const activeIdx = opts.items.findIndex((item) => item.id === currentValue);
    const focusIdx =
      activeIdx >= 0 && !opts.items[activeIdx]?.disabled
        ? activeIdx
        : getEdgeEnabledIndex(normalized, "first");

    buttons = [];
    const frag = document.createDocumentFragment();
    opts.items.forEach((item, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "fui-tab";
      btn.setAttribute("role", "tab");
      const selected = item.id === currentValue;
      const disabled = Boolean(item.disabled);
      btn.setAttribute("aria-selected", String(selected));
      btn.disabled = disabled;
      btn.tabIndex = disabled ? -1 : idx === focusIdx ? 0 : -1;
      if (item.tooltip) btn.dataset.tooltip = item.tooltip;

      const labelSpan = document.createElement("span");
      labelSpan.className = "fui-tab-label";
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
        if (!disabled && item.id !== currentValue) {
          currentValue = item.id;
          render(true);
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
            render(true);
            opts.onChange(currentValue);
          }
          buttons[nextIdx]?.focus();
        }
      });

      buttons.push(btn);
      frag.appendChild(btn);
    });

    root.replaceChildren(frag);
    syncIndicator(animate);
  }

  render(false);

  return {
    el: root,
    getValue: () => currentValue,
    setValue(next) {
      if (next !== currentValue) {
        currentValue = next;
        render(true);
      }
    },
    update(next) {
      Object.assign(opts, next);
      if (next.value !== undefined) currentValue = next.value;
      render(false);
    },
    destroy() {
      if (stretchTimer !== null) clearTimeout(stretchTimer);
      root.remove();
    },
  };
}
