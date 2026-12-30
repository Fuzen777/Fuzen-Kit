import { ICONS } from "../core/icons.js";

export type VanillaChipSize = "xs" | "sm";

export interface VanillaFilterChipOptions {
  label: string;
  pressed: boolean;
  size?: VanillaChipSize;
  /** Optional inline SVG string or DOM node. */
  icon?: string | Node;
  /** Optional leading CSS color dot. */
  dotColor?: string;
  /** Optional trailing tabular count. */
  count?: number | string | null;
  tooltip?: string;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
  onChange?: (nextPressed: boolean, event: MouseEvent) => void;
}

export interface VanillaFilterChipHandle {
  element: HTMLButtonElement;
  update: (next: Partial<VanillaFilterChipOptions>) => void;
  setPressed: (pressed: boolean) => void;
  destroy: () => void;
}

function appendIconContent(container: HTMLElement, icon: string | Node): void {
  if (typeof icon === "string") {
    container.innerHTML = icon;
  } else {
    container.appendChild(icon.cloneNode(true));
  }
}

/**
 * Framework-agnostic `FilterChip` matching the React `FilterChip` primitive.
 */
export function createFilterChip(options: VanillaFilterChipOptions): VanillaFilterChipHandle {
  let state: VanillaFilterChipOptions = { ...options };
  const button = document.createElement("button");
  button.type = "button";

  const render = () => {
    button.className = ["fui-filter-chip", state.className].filter(Boolean).join(" ");
    button.dataset.size = state.size ?? "sm";
    button.setAttribute("aria-pressed", String(state.pressed));
    button.disabled = Boolean(state.disabled);

    if (state.tooltip) button.dataset.tooltip = state.tooltip;
    else delete button.dataset.tooltip;

    if (state.ariaLabel) button.setAttribute("aria-label", state.ariaLabel);
    else button.removeAttribute("aria-label");

    button.replaceChildren();

    if (state.dotColor) {
      const dot = document.createElement("span");
      dot.className = "fui-filter-chip-dot";
      dot.setAttribute("aria-hidden", "true");
      dot.style.background = state.dotColor;
      button.appendChild(dot);
    }

    if (state.icon) {
      const iconWrap = document.createElement("span");
      iconWrap.className = "fui-filter-chip-icon";
      iconWrap.setAttribute("aria-hidden", "true");
      appendIconContent(iconWrap, state.icon);
      button.appendChild(iconWrap);
    }

    const labelEl = document.createElement("span");
    labelEl.className = "fui-filter-chip-label fui-truncate";
    labelEl.textContent = state.label;
    button.appendChild(labelEl);

    if (state.count !== undefined && state.count !== null) {
      const countEl = document.createElement("span");
      countEl.className = "fui-filter-chip-count";
      countEl.textContent = String(state.count);
      button.appendChild(countEl);
    }
  };

  const onClick = (event: MouseEvent) => {
    if (state.disabled) return;
    state.onChange?.(!state.pressed, event);
  };

  button.addEventListener("click", onClick);
  render();

  return {
    element: button,
    update(next) {
      state = { ...state, ...next };
      render();
    },
    setPressed(pressed) {
      state = { ...state, pressed };
      button.setAttribute("aria-pressed", String(pressed));
    },
    destroy() {
      button.removeEventListener("click", onClick);
      button.remove();
    },
  };
}

export interface VanillaCheckChipOptions {
  label: string;
  checked: boolean;
  size?: VanillaChipSize;
  count?: number | string | null;
  tooltip?: string;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
  onChange?: (nextChecked: boolean, event: MouseEvent) => void;
}

export interface VanillaCheckChipHandle {
  element: HTMLButtonElement;
  update: (next: Partial<VanillaCheckChipOptions>) => void;
  setChecked: (checked: boolean) => void;
  destroy: () => void;
}

/**
 * Framework-agnostic `CheckChip` (`1C` checkbox box + label, `aria-pressed`).
 */
export function createCheckChip(options: VanillaCheckChipOptions): VanillaCheckChipHandle {
  let state: VanillaCheckChipOptions = { ...options };
  const button = document.createElement("button");
  button.type = "button";

  const render = () => {
    button.className = ["fui-check-chip", state.className].filter(Boolean).join(" ");
    button.dataset.size = state.size ?? "sm";
    button.setAttribute("aria-pressed", String(state.checked));
    button.disabled = Boolean(state.disabled);

    if (state.tooltip) button.dataset.tooltip = state.tooltip;
    else delete button.dataset.tooltip;

    if (state.ariaLabel) button.setAttribute("aria-label", state.ariaLabel);
    else button.removeAttribute("aria-label");

    button.replaceChildren();

    const box = document.createElement("span");
    box.className = "fui-check-chip-box";
    box.dataset.checked = state.checked ? "true" : "false";
    box.setAttribute("aria-hidden", "true");
    box.innerHTML = ICONS.check;
    button.appendChild(box);

    const labelEl = document.createElement("span");
    labelEl.className = "fui-check-chip-label fui-truncate";
    labelEl.textContent = state.label;
    button.appendChild(labelEl);

    if (state.count !== undefined && state.count !== null) {
      const countEl = document.createElement("span");
      countEl.className = "fui-check-chip-count";
      countEl.textContent = String(state.count);
      button.appendChild(countEl);
    }
  };

  const onClick = (event: MouseEvent) => {
    if (state.disabled) return;
    state.onChange?.(!state.checked, event);
  };

  button.addEventListener("click", onClick);
  render();

  return {
    element: button,
    update(next) {
      state = { ...state, ...next };
      render();
    },
    setChecked(checked) {
      state = { ...state, checked };
      button.setAttribute("aria-pressed", String(checked));
      const box = button.querySelector<HTMLElement>(".fui-check-chip-box");
      if (box) box.dataset.checked = checked ? "true" : "false";
    },
    destroy() {
      button.removeEventListener("click", onClick);
      button.remove();
    },
  };
}
