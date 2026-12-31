import {
  NUMBER_STEPPER_HOLD_DELAY_MS,
  clampStepperValue,
  formatStepperButtonTooltip,
  getHoldRepeatInterval,
  getWheelDirection,
  isWithinScrollCooldown,
  stepNumberValue,
  subscribeScrollCooldown,
  type NumberStepperModifiers,
  type NumberStepperSize,
} from "../core/numberStepper.js";

export interface VanillaNumberStepperOptions {
  id?: string;
  value: number;
  onChange: (next: number) => void;
  min?: number;
  max?: number;
  step?: number;
  size?: NumberStepperSize;
  unit?: string;
  zeroLabel?: string;
  enableMultipliers?: boolean;
  enableWheel?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  className?: string;
}

export interface VanillaNumberStepperHandle {
  element: HTMLSpanElement;
  getValue: () => number;
  setValue: (next: number) => void;
  updateOptions: (next: Partial<Omit<VanillaNumberStepperOptions, "onChange">>) => void;
  destroy: () => void;
}

/**
 * Framework-agnostic `4B` Always-Visible Split `NumberStepper` sharing `.fui-stepper-*` tokens
 * and `numberStepper.ts` core math with `@fuzen/ui/react`.
 */
export function createNumberStepper(
  initial: VanillaNumberStepperOptions,
): VanillaNumberStepperHandle {
  const opts: VanillaNumberStepperOptions = { ...initial };
  let currentValue = initial.value;
  let focused = false;
  let draft = String(initial.value);
  let mods: NumberStepperModifiers = { shift: false, ctrl: false };
  let holdDelay: number | null = null;
  let holdRepeat: number | null = null;
  let repeatStartedAt = 0;
  let skipNextClick = false;
  let unsubscribeScroll: (() => void) | null = null;

  const wrap = document.createElement("span");
  wrap.className = opts.className ? `fui-stepper-wrap ${opts.className}` : "fui-stepper-wrap";

  const box = document.createElement("div");
  box.className = "fui-stepper";

  const decBtn = document.createElement("button");
  decBtn.type = "button";
  decBtn.className = "fui-stepper-btn fui-stepper-btn--dec";
  decBtn.textContent = "−";

  const input = document.createElement("input");
  input.type = "text";
  input.inputMode = "decimal";
  input.setAttribute("role", "spinbutton");
  input.className = "fui-stepper-input";

  const incBtn = document.createElement("button");
  incBtn.type = "button";
  incBtn.className = "fui-stepper-btn fui-stepper-btn--inc";
  incBtn.textContent = "+";

  const unitSpan = document.createElement("span");
  unitSpan.className = "fui-stepper-unit";

  box.append(decBtn, input, incBtn);
  wrap.append(box);

  const clearHold = () => {
    if (holdDelay !== null) {
      window.clearTimeout(holdDelay);
      holdDelay = null;
    }
    if (holdRepeat !== null) {
      window.clearTimeout(holdRepeat);
      holdRepeat = null;
    }
  };

  const syncDom = () => {
    const step = opts.step ?? 1;
    const disabled = Boolean(opts.disabled);
    const size: NumberStepperSize = opts.size ?? "md";
    const enableMultipliers = Boolean(opts.enableMultipliers);
    const showZeroText = Boolean(opts.zeroLabel) && currentValue === 0 && !focused;

    wrap.className = opts.className ? `fui-stepper-wrap ${opts.className}` : "fui-stepper-wrap";
    box.dataset.size = size;
    if (disabled) box.dataset.disabled = "true";
    else delete box.dataset.disabled;

    if (opts.id) input.id = opts.id;
    else input.removeAttribute("id");
    if (opts.ariaLabel) input.setAttribute("aria-label", opts.ariaLabel);
    else input.removeAttribute("aria-label");
    if (opts.ariaLabelledBy) input.setAttribute("aria-labelledby", opts.ariaLabelledBy);
    else input.removeAttribute("aria-labelledby");
    if (opts.min !== undefined) input.setAttribute("aria-valuemin", String(opts.min));
    else input.removeAttribute("aria-valuemin");
    if (opts.max !== undefined) input.setAttribute("aria-valuemax", String(opts.max));
    else input.removeAttribute("aria-valuemax");
    input.setAttribute("aria-valuenow", String(currentValue));
    input.setAttribute(
      "aria-valuetext",
      showZeroText
        ? (opts.zeroLabel ?? "")
        : opts.unit
          ? `${currentValue} ${opts.unit}`
          : String(currentValue),
    );
    input.disabled = disabled;
    input.value = showZeroText ? (opts.zeroLabel ?? "") : focused ? draft : String(currentValue);
    if (showZeroText) input.dataset.zeroLabel = "true";
    else delete input.dataset.zeroLabel;

    const decTooltip = formatStepperButtonTooltip("dec", {
      enableMultipliers,
      step,
      modifiers: enableMultipliers ? mods : undefined,
    });
    const incTooltip = formatStepperButtonTooltip("inc", {
      enableMultipliers,
      step,
      modifiers: enableMultipliers ? mods : undefined,
    });

    decBtn.disabled = disabled || (opts.min !== undefined && currentValue <= opts.min);
    decBtn.setAttribute("aria-label", decTooltip.split("\n")[0]);
    decBtn.dataset.tooltip = decTooltip;

    incBtn.disabled = disabled || (opts.max !== undefined && currentValue >= opts.max);
    incBtn.setAttribute("aria-label", incTooltip.split("\n")[0]);
    incBtn.dataset.tooltip = incTooltip;

    if (opts.unit && !showZeroText) {
      unitSpan.textContent = opts.unit;
      if (!unitSpan.parentNode) wrap.appendChild(unitSpan);
    } else if (unitSpan.parentNode) {
      unitSpan.remove();
    }
  };

  const applyStep = (direction: -1 | 1, activeMods: NumberStepperModifiers) => {
    const next = stepNumberValue(currentValue, direction, {
      min: opts.min,
      max: opts.max,
      step: opts.step ?? 1,
      enableMultipliers: opts.enableMultipliers,
      modifiers: activeMods,
    });
    if (next !== currentValue) {
      currentValue = next;
      draft = String(next);
      syncDom();
      opts.onChange(next);
    }
  };

  const commitDraft = () => {
    const parsed = Number.parseFloat(draft.trim());
    if (Number.isFinite(parsed)) {
      const clamped = clampStepperValue(parsed, opts.min, opts.max, opts.step ?? 1);
      const changed = clamped !== currentValue;
      currentValue = clamped;
      draft = String(clamped);
      syncDom();
      if (changed) opts.onChange(clamped);
    } else {
      draft = String(currentValue);
      syncDom();
    }
  };

  const startHold = (direction: -1 | 1, event: PointerEvent) => {
    if (opts.disabled || event.button !== 0) return;
    clearHold();
    skipNextClick = true;
    mods = { shift: event.shiftKey, ctrl: event.ctrlKey || event.metaKey };
    syncDom();
    applyStep(direction, mods);

    const scheduleRepeat = () => {
      const interval = getHoldRepeatInterval(Date.now() - repeatStartedAt);
      holdRepeat = window.setTimeout(() => {
        const atLimit =
          (direction === -1 && opts.min !== undefined && currentValue <= opts.min) ||
          (direction === 1 && opts.max !== undefined && currentValue >= opts.max);
        if (atLimit) {
          clearHold();
          return;
        }
        applyStep(direction, mods);
        scheduleRepeat();
      }, interval);
    };

    holdDelay = window.setTimeout(() => {
      repeatStartedAt = Date.now();
      scheduleRepeat();
    }, NUMBER_STEPPER_HOLD_DELAY_MS);
  };

  const handleClick = (direction: -1 | 1, event: MouseEvent) => {
    if (opts.disabled) return;
    if (skipNextClick) {
      skipNextClick = false;
      return;
    }
    applyStep(direction, { shift: event.shiftKey, ctrl: event.ctrlKey || event.metaKey });
  };

  const onWheel = (event: WheelEvent) => {
    if (!opts.enableWheel || opts.disabled) return;
    const direction = getWheelDirection(event);
    if (direction === 0 || isWithinScrollCooldown()) return;
    event.preventDefault();
    event.stopPropagation();
    applyStep(direction, {
      shift: event.shiftKey,
      ctrl: event.ctrlKey || event.metaKey,
    });
  };

  const syncWheelListener = () => {
    box.removeEventListener("wheel", onWheel);
    unsubscribeScroll?.();
    unsubscribeScroll = null;
    if (opts.enableWheel && !opts.disabled) {
      unsubscribeScroll = subscribeScrollCooldown();
      box.addEventListener("wheel", onWheel, { passive: false });
    }
  };

  const onGlobalKey = (event: KeyboardEvent) => {
    if (!opts.enableMultipliers) return;
    const next = { shift: event.shiftKey, ctrl: event.ctrlKey || event.metaKey };
    if (next.shift !== mods.shift || next.ctrl !== mods.ctrl) {
      mods = next;
      syncDom();
    }
  };

  const onWindowBlur = () => {
    clearHold();
    if (mods.shift || mods.ctrl) {
      mods = { shift: false, ctrl: false };
      syncDom();
    }
  };

  decBtn.addEventListener("pointerdown", (e) => startHold(-1, e));
  decBtn.addEventListener("pointerup", clearHold);
  decBtn.addEventListener("pointercancel", clearHold);
  decBtn.addEventListener("pointerleave", clearHold);
  decBtn.addEventListener("blur", clearHold);
  decBtn.addEventListener("click", (e) => handleClick(-1, e));

  incBtn.addEventListener("pointerdown", (e) => startHold(1, e));
  incBtn.addEventListener("pointerup", clearHold);
  incBtn.addEventListener("pointercancel", clearHold);
  incBtn.addEventListener("pointerleave", clearHold);
  incBtn.addEventListener("blur", clearHold);
  incBtn.addEventListener("click", (e) => handleClick(1, e));

  input.addEventListener("focus", () => {
    focused = true;
    draft = String(currentValue);
    syncDom();
    window.requestAnimationFrame(() => input.select());
  });
  input.addEventListener("blur", () => {
    focused = false;
    commitDraft();
  });
  input.addEventListener("input", () => {
    draft = input.value;
  });
  input.addEventListener("keydown", (event) => {
    if (event.key === "ArrowUp") {
      event.preventDefault();
      applyStep(1, { shift: event.shiftKey, ctrl: event.ctrlKey || event.metaKey });
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      applyStep(-1, { shift: event.shiftKey, ctrl: event.ctrlKey || event.metaKey });
    } else if (event.key === "Enter") {
      event.preventDefault();
      commitDraft();
      input.blur();
    } else if (event.key === "Escape") {
      event.preventDefault();
      draft = String(currentValue);
      input.blur();
    }
  });

  window.addEventListener("keydown", onGlobalKey);
  window.addEventListener("keyup", onGlobalKey);
  window.addEventListener("blur", onWindowBlur);

  syncDom();
  syncWheelListener();

  return {
    element: wrap,
    getValue: () => currentValue,
    setValue(next) {
      currentValue = clampStepperValue(next, opts.min, opts.max, opts.step ?? 1);
      draft = String(currentValue);
      syncDom();
    },
    updateOptions(next) {
      Object.assign(opts, next);
      if (next.value !== undefined) {
        currentValue = next.value;
        draft = String(next.value);
      }
      syncDom();
      syncWheelListener();
    },
    destroy() {
      clearHold();
      box.removeEventListener("wheel", onWheel);
      unsubscribeScroll?.();
      unsubscribeScroll = null;
      window.removeEventListener("keydown", onGlobalKey);
      window.removeEventListener("keyup", onGlobalKey);
      window.removeEventListener("blur", onWindowBlur);
      wrap.remove();
    },
  };
}
