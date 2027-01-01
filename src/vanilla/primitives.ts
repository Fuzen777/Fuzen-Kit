import { attachFieldFullText } from "../core/fieldFullText.js";
import { ICONS } from "../core/icons.js";
import { isReducedMotion, measureHorizontalOffsetIn } from "../core/motion.js";
import {
  DRAWN_CHECK_SVG,
  OVERLAY_EXIT_MS,
  SELECT_CHECK_SVG,
  SELECT_CHEVRON_SVG,
  SELECT_SEARCH_SVG,
  computeSelectMenuPosition,
  filterSelectOptions,
  findTypeaheadMatch,
  getButtonClassName,
  getEdgeEnabledIndex,
  getNextEnabledIndex,
  isIconOnlyButtonSize,
  isReducedMotionActive,
  resolveFixedPortalOffset,
  triggerElementShake,
  type ButtonSize,
  type ButtonStatus,
  type ButtonVariant,
  type ControlSize,
  type RadioCardOption,
  type SegmentedOption,
  type SelectOption,
} from "../core/primitives.js";

function makeEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

let nextPrimitiveId = 0;

/* -------------------------------------------------------------------------
   1. Button
   ------------------------------------------------------------------------- */
export interface VanillaButtonOptions {
  label?: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  active?: boolean;
  loading?: boolean;
  status?: ButtonStatus;
  confirmedLabel?: string;
  disabled?: boolean;
  tooltip?: string;
  ariaLabel?: string;
  type?: "button" | "submit" | "reset";
  className?: string;
  onClick?: (event: MouseEvent) => void;
}

export interface VanillaButtonHandle {
  element: HTMLButtonElement;
  update: (next: Partial<VanillaButtonOptions>) => void;
  destroy: () => void;
}

export function createButton(initial: VanillaButtonOptions = {}): VanillaButtonHandle {
  const opts: VanillaButtonOptions = { ...initial };
  const btn = makeEl("button");
  const content = makeEl("span", "fui-btn-content");
  const spinner = makeEl("span", "fui-btn-spinner");
  spinner.setAttribute("aria-hidden", "true");
  const confirmed = makeEl("span", "fui-btn-confirmed");
  confirmed.setAttribute("aria-hidden", "true");
  btn.append(content);

  const sync = () => {
    const resolvedStatus: ButtonStatus = opts.status ?? (opts.loading ? "loading" : "idle");
    const loading = resolvedStatus === "loading";
    const isConfirmed = resolvedStatus === "confirmed";
    const disabled = Boolean(opts.disabled);
    btn.type = opts.type ?? "button";
    btn.className = getButtonClassName({
      variant: opts.variant,
      size: opts.size,
      active: opts.active,
      loading,
      className: opts.className,
    });
    btn.disabled = disabled || loading;
    content.replaceChildren(...(opts.label ? [makeEl("span", "fui-truncate", opts.label)] : []));
    if (opts.active !== undefined) {
      btn.setAttribute("aria-pressed", String(opts.active));
    } else {
      btn.removeAttribute("aria-pressed");
    }
    if (opts.active) btn.dataset.active = "true";
    else delete btn.dataset.active;
    if (resolvedStatus !== "idle") btn.dataset.status = resolvedStatus;
    else delete btn.dataset.status;

    if (loading) {
      btn.dataset.loading = "true";
      btn.setAttribute("aria-busy", "true");
      if (!spinner.parentNode) btn.appendChild(spinner);
    } else {
      delete btn.dataset.loading;
      btn.removeAttribute("aria-busy");
      if (spinner.parentNode) spinner.remove();
    }

    if (isConfirmed) {
      confirmed.replaceChildren();
      const checkWrap = makeEl("span");
      checkWrap.style.display = "inline-flex";
      checkWrap.innerHTML = DRAWN_CHECK_SVG;
      confirmed.appendChild(checkWrap);
      if (opts.confirmedLabel !== undefined) {
        confirmed.appendChild(makeEl("span", undefined, opts.confirmedLabel));
      }
      if (!confirmed.parentNode) btn.appendChild(confirmed);
    } else if (confirmed.parentNode) {
      confirmed.remove();
    }
    if (opts.tooltip) btn.dataset.tooltip = opts.tooltip;
    else delete btn.dataset.tooltip;

    const resolvedAria =
      opts.ariaLabel ??
      (isIconOnlyButtonSize(opts.size) && opts.tooltip ? opts.tooltip.split("\n")[0] : undefined);
    if (resolvedAria) btn.setAttribute("aria-label", resolvedAria);
    else btn.removeAttribute("aria-label");
  };

  const handleClick = (event: MouseEvent) => {
    if (!btn.disabled) opts.onClick?.(event);
  };
  btn.addEventListener("click", handleClick);
  sync();

  return {
    element: btn,
    update(next) {
      Object.assign(opts, next);
      sync();
    },
    destroy() {
      btn.removeEventListener("click", handleClick);
      btn.remove();
    },
  };
}

/* -------------------------------------------------------------------------
   2. SegmentedControl (1C × 2B)
   ------------------------------------------------------------------------- */
export interface VanillaSegmentedControlOptions<T extends string = string> {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (next: T) => void;
  size?: ControlSize;
  fullWidth?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
}

export interface VanillaSegmentedControlHandle<T extends string = string> {
  element: HTMLDivElement;
  getValue: () => T;
  setValue: (next: T) => void;
  update: (next: Partial<Omit<VanillaSegmentedControlOptions<T>, "onChange">>) => void;
  destroy: () => void;
}

export function createSegmentedControl<T extends string = string>(
  initial: VanillaSegmentedControlOptions<T>,
): VanillaSegmentedControlHandle<T> {
  const opts: VanillaSegmentedControlOptions<T> = { ...initial };
  let currentValue = initial.value;
  const root = makeEl("div");
  root.setAttribute("role", "radiogroup");
  const pill = makeEl("span", "fui-segmented-pill");
  pill.setAttribute("aria-hidden", "true");
  let buttons: HTMLButtonElement[] = [];
  let dividers: Array<HTMLSpanElement | null> = [];
  let lastMeasuredValue: T | null = null;
  let lastRect: { left: number; width: number } | null = null;
  let stretchTimer: ReturnType<typeof setTimeout> | null = null;

  const resizeObserver =
    typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => syncPill(false)) : null;

  const observeActive = (activeBtn: HTMLButtonElement | null) => {
    if (!resizeObserver) return;
    resizeObserver.disconnect();
    resizeObserver.observe(root);
    if (activeBtn) resizeObserver.observe(activeBtn);
  };

  const syncPill = (allowAnimate: boolean) => {
    const activeIdx = opts.options.findIndex((opt) => opt.value === currentValue);
    const activeBtn = activeIdx >= 0 ? buttons[activeIdx] : null;
    const rect = activeBtn ? measureHorizontalOffsetIn(activeBtn, root) : null;
    if (!rect) {
      if (stretchTimer !== null) {
        clearTimeout(stretchTimer);
        stretchTimer = null;
      }
      lastMeasuredValue = null;
      lastRect = null;
      delete root.dataset.pillReady;
      pill.remove();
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

    root.dataset.pillReady = "true";
    pill.dataset.animate = shouldAnimate ? "true" : "false";
    if (!pill.parentNode) root.insertBefore(pill, root.firstChild);
    pill.style.width = `${rect.width}px`;
    pill.style.transform = `translateX(${rect.left}px)${shouldAnimate ? " scaleX(1.12)" : ""}`;
    if (shouldAnimate) {
      pill.dataset.stretch = "true";
      stretchTimer = setTimeout(() => {
        delete pill.dataset.stretch;
        pill.style.transform = `translateX(${rect.left}px)`;
        stretchTimer = null;
      }, 110);
    } else {
      delete pill.dataset.stretch;
    }
  };

  const syncSelection = (animatePill: boolean) => {
    const activeIdx = opts.options.findIndex((opt) => opt.value === currentValue);
    const firstEnabledIdx = getEdgeEnabledIndex(opts.options, "first");
    const focusIdx =
      activeIdx >= 0 && !opts.options[activeIdx].disabled ? activeIdx : firstEnabledIdx;

    opts.options.forEach((opt, idx) => {
      const btn = buttons[idx];
      if (!btn) return;
      const checked = opt.value === currentValue;
      const optDisabled = Boolean(opts.disabled || opt.disabled);
      btn.setAttribute("aria-checked", String(checked));
      btn.disabled = optDisabled;
      btn.tabIndex = optDisabled ? -1 : idx === focusIdx ? 0 : -1;

      const divider = dividers[idx];
      if (divider) {
        if (idx === activeIdx || idx + 1 === activeIdx) {
          divider.dataset.hidden = "true";
        } else {
          delete divider.dataset.hidden;
        }
      }
    });

    observeActive(activeIdx >= 0 ? buttons[activeIdx] : null);
    syncPill(animatePill);
  };

  const renderStructure = () => {
    root.className = opts.className ? `fui-segmented ${opts.className}` : "fui-segmented";
    root.dataset.size = opts.size ?? "md";
    if (opts.fullWidth) root.dataset.fullWidth = "true";
    else delete root.dataset.fullWidth;
    if (opts.ariaLabel) root.setAttribute("aria-label", opts.ariaLabel);
    else root.removeAttribute("aria-label");

    for (const child of Array.from(root.querySelectorAll(".fui-segmented-item"))) {
      child.remove();
    }

    buttons = [];
    dividers = [];

    opts.options.forEach((opt, idx) => {
      const item = makeEl("div", "fui-segmented-item");
      const btn = makeEl("button", "fui-segmented-btn");
      btn.append(makeEl("span", "fui-truncate", opt.label));
      btn.type = "button";
      btn.setAttribute("role", "radio");
      if (opt.tooltip) btn.dataset.tooltip = opt.tooltip;

      btn.addEventListener("click", () => {
        const optDisabled = Boolean(opts.disabled || opt.disabled);
        if (!optDisabled && opt.value !== currentValue) {
          currentValue = opt.value;
          syncSelection(true);
          opts.onChange(currentValue);
        }
      });

      btn.addEventListener("keydown", (event) => {
        if (opts.disabled) return;
        let nextIdx = -1;
        if (event.key === "ArrowRight" || event.key === "ArrowDown") {
          event.preventDefault();
          nextIdx = getNextEnabledIndex(opts.options, idx, 1);
        } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
          event.preventDefault();
          nextIdx = getNextEnabledIndex(opts.options, idx, -1);
        } else if (event.key === "Home") {
          event.preventDefault();
          nextIdx = getEdgeEnabledIndex(opts.options, "first");
        } else if (event.key === "End") {
          event.preventDefault();
          nextIdx = getEdgeEnabledIndex(opts.options, "last");
        }
        if (nextIdx >= 0) {
          const nextOpt = opts.options[nextIdx];
          if (nextOpt.value !== currentValue) {
            currentValue = nextOpt.value;
            syncSelection(true);
            opts.onChange(currentValue);
          }
          buttons[nextIdx]?.focus();
        }
      });

      buttons.push(btn);
      item.appendChild(btn);

      if (idx < opts.options.length - 1) {
        const divider = makeEl("span", "fui-segmented-divider");
        divider.setAttribute("aria-hidden", "true");
        dividers.push(divider);
        item.appendChild(divider);
      } else {
        dividers.push(null);
      }

      root.appendChild(item);
    });

    syncSelection(false);
  };

  renderStructure();

  return {
    element: root,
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

/* -------------------------------------------------------------------------
   3. ToggleSwitch (2B)
   ------------------------------------------------------------------------- */
export interface VanillaToggleSwitchOptions {
  id?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  label?: string;
  description?: string;
  disabled?: boolean;
  ariaLabel?: string;
  tooltip?: string;
  /** Optional portal container (defaults to `document.body` when omitted or null). */
  portalTarget?: HTMLElement | null;
  className?: string;
}

export interface VanillaToggleSwitchHandle {
  element: HTMLElement;
  getChecked: () => boolean;
  setChecked: (next: boolean) => void;
  update: (next: Partial<Omit<VanillaToggleSwitchOptions, "onChange">>) => void;
  destroy: () => void;
}

export function createToggleSwitch(initial: VanillaToggleSwitchOptions): VanillaToggleSwitchHandle {
  const opts: VanillaToggleSwitchOptions = { ...initial };
  let checked = initial.checked;
  const labelId = `fui-switch-label-${++nextPrimitiveId}`;
  const descId = `fui-switch-desc-${++nextPrimitiveId}`;

  const switchBtn = makeEl("button", "fui-switch");
  switchBtn.type = "button";
  switchBtn.setAttribute("role", "switch");
  const thumb = makeEl("span", "fui-switch-thumb");
  thumb.setAttribute("aria-hidden", "true");
  switchBtn.appendChild(thumb);

  const hasCopy = opts.label !== undefined || opts.description !== undefined;
  const wrapper = makeEl("div", "fui-switch-field");
  const copy = makeEl("div", "fui-switch-copy");
  const labelEl = makeEl("span", "fui-switch-label");
  labelEl.id = labelId;
  const descEl = makeEl("span", "fui-switch-desc");
  descEl.id = descId;

  const toggle = () => {
    if (opts.disabled) return;
    checked = !checked;
    sync();
    opts.onChange(checked);
  };

  const sync = () => {
    if (opts.id) switchBtn.id = opts.id;
    else switchBtn.removeAttribute("id");
    switchBtn.setAttribute("aria-checked", String(checked));
    switchBtn.disabled = Boolean(opts.disabled);
    if (opts.tooltip) switchBtn.dataset.tooltip = opts.tooltip;
    else delete switchBtn.dataset.tooltip;
    if (opts.ariaLabel) switchBtn.setAttribute("aria-label", opts.ariaLabel);
    else switchBtn.removeAttribute("aria-label");

    if (hasCopy) {
      wrapper.className = opts.className ? `fui-switch-field ${opts.className}` : "fui-switch-field";
      if (opts.disabled) wrapper.dataset.disabled = "true";
      else delete wrapper.dataset.disabled;
      copy.replaceChildren();
      if (opts.label !== undefined) {
        labelEl.textContent = opts.label;
        copy.appendChild(labelEl);
        switchBtn.setAttribute("aria-labelledby", labelId);
      } else {
        switchBtn.removeAttribute("aria-labelledby");
      }
      if (opts.description !== undefined) {
        descEl.textContent = opts.description;
        copy.appendChild(descEl);
        switchBtn.setAttribute("aria-describedby", descId);
      } else {
        switchBtn.removeAttribute("aria-describedby");
      }
    } else {
      switchBtn.className = opts.className ? `fui-switch ${opts.className}` : "fui-switch";
    }
  };

  switchBtn.addEventListener("click", toggle);
  // As a click on the switch does, so Space then works on it.
  const toggleFromCopy = () => {
    if (!opts.disabled) switchBtn.focus({ preventScroll: true });
    toggle();
  };
  copy.addEventListener("click", toggleFromCopy);

  const root: HTMLElement = hasCopy ? wrapper : switchBtn;
  if (hasCopy) wrapper.append(copy, switchBtn);
  sync();

  return {
    element: root,
    getChecked: () => checked,
    setChecked(next) {
      checked = next;
      sync();
    },
    update(next) {
      Object.assign(opts, next);
      if (next.checked !== undefined) checked = next.checked;
      sync();
    },
    destroy() {
      switchBtn.removeEventListener("click", toggle);
      copy.removeEventListener("click", toggleFromCopy);
      root.remove();
    },
  };
}

/* -------------------------------------------------------------------------
   4. RadioCardGroup (3B)
   ------------------------------------------------------------------------- */
export interface VanillaRadioCardGroupOptions<T extends string = string> {
  options: readonly RadioCardOption<T>[];
  value: T;
  onChange: (next: T) => void;
  name?: string;
  orientation?: "vertical" | "grid";
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
}

export interface VanillaRadioCardGroupHandle<T extends string = string> {
  element: HTMLDivElement;
  getValue: () => T;
  setValue: (next: T) => void;
  update: (next: Partial<Omit<VanillaRadioCardGroupOptions<T>, "onChange">>) => void;
  destroy: () => void;
}

export function createRadioCardGroup<T extends string = string>(
  initial: VanillaRadioCardGroupOptions<T>,
): VanillaRadioCardGroupHandle<T> {
  const opts: VanillaRadioCardGroupOptions<T> = { ...initial };
  let currentValue = initial.value;
  const groupName = initial.name ?? `fui-radio-group-${++nextPrimitiveId}`;
  const root = makeEl("div");
  root.setAttribute("role", "radiogroup");

  const render = () => {
    root.className = opts.className ? `fui-radio-group ${opts.className}` : "fui-radio-group";
    root.dataset.orientation = opts.orientation ?? "vertical";
    if (opts.ariaLabel) root.setAttribute("aria-label", opts.ariaLabel);
    else root.removeAttribute("aria-label");

    root.replaceChildren();
    for (const opt of opts.options) {
      const checked = opt.value === currentValue;
      const optDisabled = Boolean(opts.disabled || opt.disabled);
      const card = makeEl("label", "fui-radio-card");
      if (checked) card.dataset.checked = "true";
      if (optDisabled) card.dataset.disabled = "true";

      const input = makeEl("input", "fui-radio-card-input");
      input.type = "radio";
      input.name = opts.name ?? groupName;
      input.value = opt.value;
      input.checked = checked;
      input.disabled = optDisabled;
      input.addEventListener("change", () => {
        if (!optDisabled && opt.value !== currentValue) {
          currentValue = opt.value;
          render();
          opts.onChange(currentValue);
        }
      });

      const copy = makeEl("span", "fui-radio-card-copy");
      copy.appendChild(makeEl("span", "fui-radio-card-title", opt.label));
      if (opt.description) {
        copy.appendChild(makeEl("span", "fui-radio-card-desc", opt.description));
      }

      card.append(input, copy);
      root.appendChild(card);
    }
  };

  render();

  return {
    element: root,
    getValue: () => currentValue,
    setValue(next) {
      currentValue = next;
      render();
    },
    update(next) {
      Object.assign(opts, next);
      if (next.value !== undefined) currentValue = next.value;
      render();
    },
    destroy() {
      root.remove();
    },
  };
}

/* -------------------------------------------------------------------------
   5. Input (Sunken Well With Inner Shadow)
   ------------------------------------------------------------------------- */
const NON_CLEARABLE_VANILLA_TYPES = new Set(["password", "hidden", "file", "checkbox", "radio"]);

export interface VanillaInputOptions {
  id?: string;
  type?: string;
  value?: string;
  placeholder?: string;
  size?: ControlSize;
  invalid?: boolean;
  disabled?: boolean;
  /** Show the hover-reveal inline clear button when non-empty. Defaults to `true` (off for password/hidden/file/checkbox/radio). */
  clearable?: boolean;
  /** Tooltip and `aria-label` for the inline clear button. */
  clearLabel?: string;
  ariaLabel?: string;
  tooltip?: string;
  className?: string;
  onInput?: (value: string, event: Event) => void;
  onChange?: (value: string, event: Event) => void;
  onClear?: () => void;
}

export interface VanillaInputHandle {
  element: HTMLDivElement;
  input: HTMLInputElement;
  getValue: () => string;
  setValue: (next: string) => void;
  shake: () => void;
  update: (next: Partial<Omit<VanillaInputOptions, "onInput" | "onChange">>) => void;
  destroy: () => void;
}

export function createInput(initial: VanillaInputOptions = {}): VanillaInputHandle {
  const opts: VanillaInputOptions = { ...initial };
  const wrap = makeEl("div", "fui-input-wrap fui-remove-host");
  const input = makeEl("input", "fui-input");
  const clearBtn = makeEl("button", "fui-remove fui-input-clear");
  clearBtn.type = "button";
  clearBtn.tabIndex = -1;
  clearBtn.innerHTML = ICONS.close;
  wrap.appendChild(input);
  let isCut = false;

  const syncTooltip = () => {
    if (opts.tooltip && !isCut) input.dataset.tooltip = opts.tooltip;
    else delete input.dataset.tooltip;
  };
  const fullText = attachFieldFullText(wrap, input, {
    getHint: () => opts.tooltip,
    onCutChange(cut) {
      isCut = cut;
      syncTooltip();
    },
  });

  const syncClear = () => {
    const typeLower = (opts.type ?? "text").toLowerCase();
    const clearable = opts.clearable ?? !NON_CLEARABLE_VANILLA_TYPES.has(typeLower);
    const label = opts.clearLabel ?? "Clear";
    clearBtn.dataset.tooltip = label;
    clearBtn.setAttribute("aria-label", label);
    const shouldShow = clearable && input.value.length > 0 && !opts.disabled;
    if (shouldShow && !clearBtn.isConnected) {
      wrap.appendChild(clearBtn);
    } else if (!shouldShow && clearBtn.isConnected) {
      clearBtn.remove();
    }
  };

  const sync = () => {
    wrap.className = opts.className ? `fui-input-wrap fui-remove-host ${opts.className}` : "fui-input-wrap fui-remove-host";
    wrap.dataset.size = opts.size ?? "md";
    if (opts.invalid) {
      wrap.dataset.invalid = "true";
      input.setAttribute("aria-invalid", "true");
    } else {
      delete wrap.dataset.invalid;
      input.removeAttribute("aria-invalid");
    }
    if (opts.disabled) wrap.dataset.disabled = "true";
    else delete wrap.dataset.disabled;

    if (opts.id) input.id = opts.id;
    else input.removeAttribute("id");
    input.type = opts.type ?? "text";
    if (opts.value !== undefined) input.value = opts.value;
    if (opts.placeholder !== undefined) input.placeholder = opts.placeholder;
    input.disabled = Boolean(opts.disabled);
    if (opts.ariaLabel) input.setAttribute("aria-label", opts.ariaLabel);
    else input.removeAttribute("aria-label");
    syncTooltip();
    syncClear();
    fullText.refresh();
  };

  const onInput = (event: Event) => {
    syncClear();
    opts.onInput?.(input.value, event);
  };
  const onChange = (event: Event) => {
    syncClear();
    opts.onChange?.(input.value, event);
  };
  const onClearMouseDown = (event: Event) => {
    event.preventDefault();
  };
  const onClearClick = () => {
    input.value = "";
    syncClear();
    fullText.refresh();
    if (opts.onClear) {
      opts.onClear();
    } else {
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
    input.focus();
  };

  input.addEventListener("input", onInput);
  input.addEventListener("change", onChange);
  clearBtn.addEventListener("mousedown", onClearMouseDown);
  clearBtn.addEventListener("click", onClearClick);
  sync();

  return {
    element: wrap,
    input,
    getValue: () => input.value,
    setValue(next) {
      input.value = next;
      syncClear();
      fullText.refresh();
    },
    shake() {
      triggerElementShake(wrap);
    },
    update(next) {
      Object.assign(opts, next);
      sync();
    },
    destroy() {
      fullText.destroy();
      input.removeEventListener("input", onInput);
      input.removeEventListener("change", onChange);
      clearBtn.removeEventListener("mousedown", onClearMouseDown);
      clearBtn.removeEventListener("click", onClearClick);
      wrap.remove();
    },
  };
}

/* -------------------------------------------------------------------------
   6. Select (1B Custom Popover)
   ------------------------------------------------------------------------- */
export interface VanillaSelectOptions<T extends string = string> {
  id?: string;
  options: readonly SelectOption<T>[];
  value: T | null | undefined;
  onChange: (next: T) => void;
  placeholder?: string;
  size?: ControlSize;
  searchable?: boolean;
  searchPlaceholder?: string;
  emptyMessage?: string;
  disabled?: boolean;
  invalid?: boolean;
  ariaLabel?: string;
  tooltip?: string;
  /** Optional portal container (defaults to `document.body` when omitted or null). */
  portalTarget?: HTMLElement | null;
  className?: string;
}

export interface VanillaSelectHandle<T extends string = string> {
  element: HTMLDivElement;
  getValue: () => T | null | undefined;
  setValue: (next: T | null | undefined) => void;
  open: () => void;
  close: () => void;
  shake: () => void;
  update: (next: Partial<Omit<VanillaSelectOptions<T>, "onChange">>) => void;
  destroy: () => void;
}

export function createSelect<T extends string = string>(
  initial: VanillaSelectOptions<T>,
): VanillaSelectHandle<T> {
  const opts: VanillaSelectOptions<T> = { ...initial };
  let currentValue: T | null | undefined = initial.value;
  let isOpen = false;
  let query = "";
  let activeIndex = -1;
  let typeaheadQuery = "";
  let typeaheadTimer: number | null = null;
  const listboxId = `fui-select-list-${++nextPrimitiveId}`;

  const root = makeEl("div");
  const trigger = makeEl("button", "fui-select-trigger");
  trigger.type = "button";
  trigger.setAttribute("role", "combobox");
  trigger.setAttribute("aria-haspopup", "listbox");
  const valueSpan = makeEl("span");
  const chevronWrap = makeEl("span", "fui-select-chevron");
  chevronWrap.innerHTML = SELECT_CHEVRON_SVG;
  trigger.append(valueSpan, chevronWrap);
  root.appendChild(trigger);

  let menuEl: HTMLDivElement | null = null;
  let searchInput: HTMLInputElement | null = null;
  let listEl: HTMLDivElement | null = null;
  let closeTimer: ReturnType<typeof setTimeout> | null = null;

  const removeMenuNow = () => {
    if (closeTimer !== null) {
      clearTimeout(closeTimer);
      closeTimer = null;
    }
    menuEl?.remove();
    menuEl = null;
    searchInput = null;
    listEl = null;
  };

  const getFiltered = () =>
    opts.searchable ? filterSelectOptions(opts.options, query) : opts.options;

  const syncTrigger = () => {
    root.className = opts.className ? `fui-select ${opts.className}` : "fui-select";
    if (opts.id) trigger.id = opts.id;
    else trigger.removeAttribute("id");
    trigger.dataset.size = opts.size ?? "md";
    trigger.disabled = Boolean(opts.disabled);
    trigger.setAttribute("aria-expanded", String(isOpen));
    if (isOpen) {
      trigger.dataset.open = "true";
      trigger.setAttribute("aria-controls", listboxId);
    } else {
      delete trigger.dataset.open;
      trigger.removeAttribute("aria-controls");
    }
    if (opts.invalid) {
      trigger.dataset.invalid = "true";
      trigger.setAttribute("aria-invalid", "true");
    } else {
      delete trigger.dataset.invalid;
      trigger.removeAttribute("aria-invalid");
    }
    if (opts.ariaLabel) trigger.setAttribute("aria-label", opts.ariaLabel);
    else trigger.removeAttribute("aria-label");
    if (opts.tooltip) trigger.dataset.tooltip = opts.tooltip;
    else delete trigger.dataset.tooltip;

    const picked = opts.options.find((o) => o.value === currentValue) ?? null;
    if (picked) {
      valueSpan.className = "fui-select-value";
      valueSpan.textContent = picked.label;
    } else {
      valueSpan.className = "fui-select-placeholder";
      valueSpan.textContent = opts.placeholder ?? "Select…";
    }
  };

  const positionMenu = () => {
    if (!menuEl) return;
    const rect = trigger.getBoundingClientRect();
    const preferred = Math.max(menuEl.scrollHeight, 80);
    const pos = computeSelectMenuPosition(rect, preferred, {
      width: window.innerWidth || document.documentElement.clientWidth || 1280,
      height: window.innerHeight || document.documentElement.clientHeight || 720,
    });
    const offset = resolveFixedPortalOffset(opts.portalTarget);
    menuEl.dataset.side = pos.side;
    menuEl.style.left = `${pos.left - offset.x}px`;
    menuEl.style.top = `${pos.top - offset.y}px`;
    menuEl.style.width = `${pos.width}px`;
    menuEl.style.maxHeight = `${pos.maxHeight}px`;
  };

  const renderOptions = () => {
    if (!listEl) return;
    const filtered = getFiltered();
    listEl.replaceChildren();
    if (filtered.length === 0) {
      listEl.appendChild(makeEl("div", "fui-select-empty", opts.emptyMessage ?? "No matching options"));
      return;
    }
    filtered.forEach((opt, idx) => {
      const btn = makeEl("button", "fui-select-option");
      btn.type = "button";
      btn.setAttribute("role", "option");
      const isSelected = opt.value === currentValue;
      btn.setAttribute("aria-selected", String(isSelected));
      btn.disabled = Boolean(opt.disabled);
      if (idx === activeIndex) btn.dataset.active = "true";

      const copy = makeEl("span", "fui-select-option-copy");
      copy.appendChild(makeEl("span", "fui-select-option-label", opt.label));
      if (opt.description) {
        copy.appendChild(makeEl("span", "fui-select-option-desc", opt.description));
      }
      btn.appendChild(copy);

      if (isSelected) {
        const check = makeEl("span", "fui-select-check");
        check.innerHTML = SELECT_CHECK_SVG;
        btn.appendChild(check);
      }

      btn.addEventListener("mouseenter", () => {
        if (!opt.disabled) {
          activeIndex = idx;
          renderOptions();
        }
      });
      btn.addEventListener("click", () => {
        if (!opt.disabled) {
          currentValue = opt.value;
          closeMenu(true);
          opts.onChange(opt.value);
        }
      });
      listEl?.appendChild(btn);
    });
  };

  const onOutsidePointer = (event: PointerEvent) => {
    const target = event.target as Node | null;
    if (!target) return;
    if (trigger.contains(target) || menuEl?.contains(target)) return;
    closeMenu(false);
  };

  const onGlobalKey = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      closeMenu(true);
    }
  };

  const onReposition = () => positionMenu();

  const closeMenu = (returnFocus = false, immediate = false) => {
    if (!isOpen) return;
    isOpen = false;
    query = "";
    document.removeEventListener("pointerdown", onOutsidePointer, true);
    document.removeEventListener("keydown", onGlobalKey);
    window.removeEventListener("resize", onReposition);
    window.removeEventListener("scroll", onReposition, true);

    if (immediate || isReducedMotionActive(trigger) || !menuEl) {
      removeMenuNow();
    } else {
      const closingEl = menuEl;
      closingEl.dataset.closing = "true";
      closingEl.setAttribute("aria-hidden", "true");
      listEl?.removeAttribute("role");
      if (closeTimer !== null) clearTimeout(closeTimer);
      closeTimer = setTimeout(() => {
        closeTimer = null;
        if (menuEl === closingEl) removeMenuNow();
      }, OVERLAY_EXIT_MS);
    }

    syncTrigger();
    if (returnFocus) trigger.focus();
  };

  const handleKeyDown = (event: KeyboardEvent, inSearch: boolean) => {
    if (opts.disabled) return;
    const filtered = getFiltered();
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!isOpen) openMenu();
      else {
        activeIndex = getNextEnabledIndex(filtered, activeIndex, 1);
        renderOptions();
      }
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!isOpen) openMenu();
      else {
        activeIndex = getNextEnabledIndex(filtered, activeIndex, -1);
        renderOptions();
      }
      return;
    }
    if (event.key === "Home" && isOpen && !inSearch) {
      event.preventDefault();
      activeIndex = getEdgeEnabledIndex(filtered, "first");
      renderOptions();
      return;
    }
    if (event.key === "End" && isOpen && !inSearch) {
      event.preventDefault();
      activeIndex = getEdgeEnabledIndex(filtered, "last");
      renderOptions();
      return;
    }
    if (event.key === "Enter" || (event.key === " " && !inSearch)) {
      event.preventDefault();
      if (!isOpen) openMenu();
      else if (activeIndex >= 0 && activeIndex < filtered.length) {
        const picked = filtered[activeIndex];
        if (!picked.disabled) {
          currentValue = picked.value;
          closeMenu(true);
          opts.onChange(picked.value);
        }
      }
      return;
    }
    if (event.key === "Tab" && isOpen) {
      closeMenu(false);
      return;
    }
    if (isOpen && !opts.searchable && !inSearch && event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      if (typeaheadTimer !== null) window.clearTimeout(typeaheadTimer);
      typeaheadQuery += event.key;
      typeaheadTimer = window.setTimeout(() => {
        typeaheadQuery = "";
        typeaheadTimer = null;
      }, 500);
      const match = findTypeaheadMatch(filtered, typeaheadQuery, activeIndex);
      if (match >= 0) {
        activeIndex = match;
        renderOptions();
      }
    }
  };

  const openMenu = () => {
    if (opts.disabled || isOpen) return;
    removeMenuNow();
    isOpen = true;
    query = "";
    const curIdx = opts.options.findIndex((o) => o.value === currentValue && !o.disabled);
    activeIndex = curIdx >= 0 ? curIdx : getEdgeEnabledIndex(opts.options, "first");

    menuEl = makeEl("div", "fui-select-menu");
    if (opts.searchable) {
      const searchWrap = makeEl("div", "fui-select-search-wrap");
      const iconWrap = makeEl("span", "fui-select-search-icon");
      iconWrap.innerHTML = SELECT_SEARCH_SVG;
      searchInput = makeEl("input", "fui-select-search");
      searchInput.type = "text";
      searchInput.placeholder = opts.searchPlaceholder ?? "Filter options…";
      searchInput.setAttribute("aria-label", searchInput.placeholder);
      searchInput.addEventListener("input", () => {
        query = searchInput?.value ?? "";
        activeIndex = getEdgeEnabledIndex(getFiltered(), "first");
        renderOptions();
        positionMenu();
      });
      searchInput.addEventListener("keydown", (event) => handleKeyDown(event, true));
      searchWrap.append(iconWrap, searchInput);
      menuEl.appendChild(searchWrap);
    }

    listEl = makeEl("div", "fui-select-list");
    listEl.id = listboxId;
    listEl.setAttribute("role", "listbox");
    if (opts.ariaLabel) listEl.setAttribute("aria-label", opts.ariaLabel);
    menuEl.appendChild(listEl);

    (opts.portalTarget ?? document.body).appendChild(menuEl);
    renderOptions();
    positionMenu();
    syncTrigger();

    document.addEventListener("pointerdown", onOutsidePointer, true);
    document.addEventListener("keydown", onGlobalKey);
    window.addEventListener("resize", onReposition);
    window.addEventListener("scroll", onReposition, true);
    searchInput?.focus();
  };

  trigger.addEventListener("click", () => {
    if (isOpen) closeMenu(false);
    else openMenu();
  });
  trigger.addEventListener("keydown", (event) => handleKeyDown(event, false));

  syncTrigger();

  return {
    element: root,
    getValue: () => currentValue,
    setValue(next) {
      currentValue = next;
      syncTrigger();
      if (isOpen) renderOptions();
    },
    open: openMenu,
    close: () => closeMenu(false),
    shake: () => triggerElementShake(trigger),
    update(next) {
      Object.assign(opts, next);
      if ("value" in next) currentValue = next.value;
      syncTrigger();
      if (isOpen && menuEl) {
        const target = opts.portalTarget ?? document.body;
        if (menuEl.parentNode !== target) {
          target.appendChild(menuEl);
        }
        renderOptions();
        positionMenu();
      }
    },
    destroy() {
      if (typeaheadTimer !== null) window.clearTimeout(typeaheadTimer);
      closeMenu(false, true);
      removeMenuNow();
      root.remove();
    },
  };
}

/* -------------------------------------------------------------------------
   7. StickySaveBar (2A)
   ------------------------------------------------------------------------- */
export interface VanillaStickySaveBarOptions {
  dirty: boolean;
  onSave: () => void | Promise<void>;
  onDiscard: () => void;
  saving?: boolean;
  disabled?: boolean;
  message?: string;
  saveLabel?: string;
  discardLabel?: string;
  className?: string;
}

export interface VanillaStickySaveBarHandle {
  element: HTMLDivElement;
  update: (next: Partial<Omit<VanillaStickySaveBarOptions, "onSave" | "onDiscard">>) => void;
  destroy: () => void;
}

export function createStickySaveBar(
  initial: VanillaStickySaveBarOptions,
): VanillaStickySaveBarHandle {
  const opts: VanillaStickySaveBarOptions = { ...initial };
  const bar = makeEl("div", "fui-save-bar");
  bar.setAttribute("role", "region");
  bar.setAttribute("aria-label", "Unsaved Changes");

  const status = makeEl("div", "fui-save-bar-status");
  const actions = makeEl("div", "fui-save-bar-actions");

  const discardBtn = createButton({
    variant: "boxless",
    size: "sm",
    label: opts.discardLabel ?? "Discard",
    onClick: () => opts.onDiscard(),
  });
  const saveBtn = createButton({
    variant: "primary",
    size: "sm",
    label: opts.saveLabel ?? "Save Changes",
    onClick: () => void opts.onSave(),
  });

  actions.append(discardBtn.element, saveBtn.element);
  bar.append(status, actions);

  const sync = () => {
    bar.className = opts.className ? `fui-save-bar ${opts.className}` : "fui-save-bar";
    const visible = Boolean(opts.dirty || opts.saving);
    bar.hidden = !visible;
    status.textContent = opts.message ?? "You have unsaved changes.";
    discardBtn.update({
      label: opts.discardLabel ?? "Discard",
      disabled: Boolean(opts.saving || opts.disabled),
    });
    saveBtn.update({
      label: opts.saveLabel ?? "Save Changes",
      loading: Boolean(opts.saving),
      disabled: Boolean(opts.disabled),
    });
  };

  sync();

  return {
    element: bar,
    update(next) {
      Object.assign(opts, next);
      sync();
    },
    destroy() {
      discardBtn.destroy();
      saveBtn.destroy();
      bar.remove();
    },
  };
}
