import {
  SLIDER_BUBBLE_LINGER_MS,
  SLIDER_SCROLL_COOLDOWN_MS,
  clampSliderValue,
  computeSliderFillMetrics,
  getSliderPercent,
  isSliderReducedMotion,
  isWithinScrollCooldown,
  stepSliderSpring,
  stepSliderValue,
  subscribeScrollCooldown,
  valueFromSliderRatio,
  type SliderSize,
  type SliderTone,
  type SliderVariant,
} from "../core/slider.js";
import { getWheelDirection } from "../core/numberStepper.js";

export interface VanillaSliderOptions {
  id?: string;
  value: number;
  onChange: (next: number) => void;
  onCommit?: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  defaultValue?: number;
  origin?: number;
  variant?: SliderVariant;
  tone?: SliderTone;
  size?: SliderSize;
  label?: string;
  formatValue?: (value: number) => string;
  showReadout?: boolean;
  bubbleOnHover?: boolean;
  enableWheel?: boolean;
  enableMultipliers?: boolean;
  enableReset?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  className?: string;
}

export interface VanillaSliderHandle {
  element: HTMLDivElement;
  getValue: () => number;
  setValue: (next: number) => void;
  updateOptions: (next: Partial<Omit<VanillaSliderOptions, "onChange" | "onCommit">>) => void;
  destroy: () => void;
}

const defaultFormatValue = (value: number): string => String(value);

/**
 * Framework-agnostic stock `Slider` sharing `.fui-slider*` tokens and `slider.ts`
 * physics spring / scroll-guard helpers with `@fuzen/ui/react`.
 */
export function createSlider(initial: VanillaSliderOptions): VanillaSliderHandle {
  const opts: VanillaSliderOptions = { ...initial };
  const getMin = () => opts.min ?? 0;
  const getMax = () => opts.max ?? 100;
  const getStep = () => opts.step ?? 1;
  const getVariant = (): SliderVariant => opts.variant ?? "field";
  const getTone = (): SliderTone => opts.tone ?? "neutral";
  const getSize = (): SliderSize => opts.size ?? "md";
  const getFormat = () => opts.formatValue ?? defaultFormatValue;

  let currentValue = clampSliderValue(initial.value, getMin(), getMax(), getStep());
  let focused = false;
  let hovered = false;
  let dragging = false;
  let pointerChanged = false;
  let bubbleLinger = false;
  let lingerTimer: number | null = null;
  let unsubscribeScroll: (() => void) | null = null;
  let wheelAttached = false;

  const initialPct = getSliderPercent(currentValue, getMin(), getMax());
  let springPos = initialPct;
  let springVel = 0;
  let springTarget = initialPct;
  let springRaf: number | null = null;
  let springLastTime = 0;

  const root = document.createElement("div");
  const control = document.createElement("div");
  control.className = "fui-slider-control";
  control.setAttribute("role", "slider");

  const track = document.createElement("div");
  track.className = "fui-slider-track";

  const fillClip = document.createElement("div");
  fillClip.className = "fui-slider-fill-clip";
  const fill = document.createElement("div");
  fill.className = "fui-slider-fill";
  fillClip.appendChild(fill);

  const negClip = document.createElement("div");
  negClip.className = "fui-slider-fill-clip--neg";
  const negFill = document.createElement("div");
  negFill.className = "fui-slider-fill fui-slider-fill--neg";
  negClip.appendChild(negFill);

  const posClip = document.createElement("div");
  posClip.className = "fui-slider-fill-clip--pos";
  const posFill = document.createElement("div");
  posFill.className = "fui-slider-fill fui-slider-fill--pos";
  posClip.appendChild(posFill);

  const originTick = document.createElement("span");
  originTick.className = "fui-slider-origin-tick";
  originTick.setAttribute("aria-hidden", "true");

  const defaultPip = document.createElement("span");
  defaultPip.className = "fui-slider-default-pip";
  defaultPip.setAttribute("aria-hidden", "true");

  const overlay = document.createElement("div");
  overlay.className = "fui-slider-overlay";
  const overlayLabel = document.createElement("span");
  overlayLabel.className = "fui-slider-label fui-truncate";
  const overlayValue = document.createElement("span");
  overlayValue.className = "fui-slider-value";
  overlay.append(overlayLabel, overlayValue);

  const carrier = document.createElement("div");
  carrier.className = "fui-slider-carrier";
  const bubble = document.createElement("span");
  bubble.className = "fui-slider-bubble";
  bubble.setAttribute("aria-hidden", "true");
  const thumb = document.createElement("div");
  thumb.className = "fui-slider-thumb";
  thumb.setAttribute("aria-hidden", "true");
  carrier.append(bubble, thumb);

  const readout = document.createElement("output");
  readout.className = "fui-slider-output";

  control.appendChild(track);
  root.appendChild(control);

  const applyCssVars = (pct: number) => {
    const next = computeSliderFillMetrics(pct, getMin(), getMax(), opts.origin);
    root.style.setProperty("--fui-slider-p", next.percent.toFixed(3));
    if (next.isBipolar) {
      root.style.setProperty("--fui-slider-neg", next.negativePercent.toFixed(3));
      root.style.setProperty("--fui-slider-pos", next.positivePercent.toFixed(3));
      negFill.dataset.empty = next.negativePercent <= 0.05 ? "true" : "false";
      posFill.dataset.empty = next.positivePercent <= 0.05 ? "true" : "false";
    } else {
      fill.dataset.empty = next.percent <= 0.05 ? "true" : "false";
    }
  };

  const stopSpring = () => {
    if (springRaf !== null && typeof window !== "undefined") {
      window.cancelAnimationFrame(springRaf);
      springRaf = null;
    }
  };

  const startSpring = () => {
    if (
      springRaf !== null ||
      typeof window === "undefined" ||
      typeof window.requestAnimationFrame !== "function"
    ) {
      return;
    }
    springLastTime = performance.now();
    const tick = (now: number) => {
      const dtSeconds = (now - springLastTime) / 1000;
      springLastTime = now;
      const res = stepSliderSpring({ position: springPos, velocity: springVel }, springTarget, dtSeconds, dragging);
      springPos = res.position;
      springVel = res.velocity;
      applyCssVars(springPos);
      if (res.settled) {
        springRaf = null;
        return;
      }
      springRaf = window.requestAnimationFrame(tick);
    };
    springRaf = window.requestAnimationFrame(tick);
  };

  const syncBubble = () => {
    const hoverOpen = (opts.bubbleOnHover ?? true) && hovered;
    bubble.dataset.open = getVariant() === "ring" && (hoverOpen || dragging || bubbleLinger) ? "true" : "false";
  };

  const flashBubble = () => {
    if (getVariant() !== "ring" || typeof window === "undefined") return;
    bubbleLinger = true;
    syncBubble();
    if (lingerTimer !== null) {
      window.clearTimeout(lingerTimer);
    }
    lingerTimer = window.setTimeout(() => {
      bubbleLinger = false;
      lingerTimer = null;
      syncBubble();
    }, SLIDER_BUBBLE_LINGER_MS);
  };

  const syncDom = () => {
    const min = getMin();
    const max = getMax();
    const step = getStep();
    const variant = getVariant();
    const disabled = Boolean(opts.disabled);
    const enableReset = opts.enableReset ?? true;
    const hasReset = enableReset && opts.defaultValue !== undefined && Number.isFinite(opts.defaultValue);
    const clampedDefault = hasReset ? clampSliderValue(opts.defaultValue!, min, max, step) : undefined;
    const format = getFormat();
    const formatted = format(currentValue);
    const targetPct = getSliderPercent(currentValue, min, max);
    const metrics = computeSliderFillMetrics(targetPct, min, max, opts.origin);

    root.className = opts.className ? `fui-slider ${opts.className}` : "fui-slider";
    root.dataset.variant = variant;
    root.dataset.tone = getTone();
    root.dataset.size = getSize();
    if (disabled) root.dataset.disabled = "true";
    else delete root.dataset.disabled;
    if (focused) root.dataset.focused = "true";
    else delete root.dataset.focused;
    if (dragging) root.dataset.dragging = "true";
    else delete root.dataset.dragging;

    control.tabIndex = disabled ? -1 : 0;
    if (opts.id) control.id = opts.id;
    else control.removeAttribute("id");
    const effectiveAria = opts.ariaLabel ?? (opts.ariaLabelledBy ? undefined : opts.label);
    if (effectiveAria) control.setAttribute("aria-label", effectiveAria);
    else control.removeAttribute("aria-label");
    if (opts.ariaLabelledBy) control.setAttribute("aria-labelledby", opts.ariaLabelledBy);
    else control.removeAttribute("aria-labelledby");
    control.setAttribute("aria-valuemin", String(min));
    control.setAttribute("aria-valuemax", String(max));
    control.setAttribute("aria-valuenow", String(currentValue));
    control.setAttribute("aria-valuetext", formatted);
    if (disabled) control.setAttribute("aria-disabled", "true");
    else control.removeAttribute("aria-disabled");

    // Mount track interior
    track.textContent = "";
    if (metrics.isBipolar) {
      negClip.style.width = `${metrics.originPercent}%`;
      posClip.style.left = `${metrics.originPercent}%`;
      posClip.style.width = `${100 - metrics.originPercent}%`;
      originTick.style.left = `${metrics.originPercent}%`;
      track.append(negClip, posClip, originTick);
    } else {
      track.appendChild(fillClip);
    }

    if (clampedDefault !== undefined) {
      defaultPip.style.left = `${getSliderPercent(clampedDefault, min, max)}%`;
      defaultPip.dataset.tooltip = `Default: ${format(clampedDefault)} (Double-click to reset)`;
      track.appendChild(defaultPip);
      thumb.dataset.tooltip = "Double-click to reset to default";
    } else {
      delete thumb.dataset.tooltip;
    }

    if (variant === "field") {
      overlayLabel.textContent = opts.label ?? "";
      overlayValue.textContent = formatted;
      track.appendChild(overlay);
      if (carrier.parentNode) carrier.remove();
      if (readout.parentNode) readout.remove();
    } else {
      bubble.textContent = formatted;
      if (carrier.parentNode !== control) control.appendChild(carrier);
      if (opts.showReadout) {
        readout.textContent = formatted;
        if (opts.id) readout.htmlFor = opts.id;
        else readout.removeAttribute("for");
        if (readout.parentNode !== root) root.appendChild(readout);
      } else if (readout.parentNode) {
        readout.remove();
      }
      syncBubble();
    }

    springTarget = targetPct;
    if (
      isSliderReducedMotion(root) ||
      typeof window === "undefined" ||
      typeof window.requestAnimationFrame !== "function"
    ) {
      stopSpring();
      springPos = targetPct;
      springVel = 0;
      applyCssVars(targetPct);
    } else if (Math.abs(targetPct - springPos) > 0.04 || Math.abs(springVel) > 0.08) {
      startSpring();
    } else {
      applyCssVars(targetPct);
    }
  };

  const emitChange = (raw: number, commitAfter: boolean): boolean => {
    const next = clampSliderValue(raw, getMin(), getMax(), getStep());
    if (next === currentValue) return false;
    currentValue = next;
    syncDom();
    opts.onChange(next);
    if (commitAfter) opts.onCommit?.(next);
    return true;
  };

  const valueFromClientX = (clientX: number): number => {
    const rect = track.getBoundingClientRect();
    if (rect.width <= 0) return currentValue;
    return valueFromSliderRatio((clientX - rect.left) / rect.width, getMin(), getMax(), getStep());
  };

  const handleWheel = (event: WheelEvent) => {
    if (opts.disabled || !(opts.enableWheel ?? true)) return;
    if (isWithinScrollCooldown(SLIDER_SCROLL_COOLDOWN_MS)) return;
    const direction = getWheelDirection(event);
    if (direction === 0) return;
    event.preventDefault();
    event.stopPropagation();
    const next = stepSliderValue(currentValue, direction, {
      min: getMin(),
      max: getMax(),
      step: getStep(),
      enableMultipliers: opts.enableMultipliers ?? true,
      modifiers: { shift: event.shiftKey, ctrl: event.ctrlKey || event.metaKey },
    });
    if (emitChange(next, true)) {
      flashBubble();
    }
  };

  const syncWheelBinding = () => {
    const shouldBind = Boolean(opts.enableWheel ?? true) && !opts.disabled;
    if (shouldBind && !wheelAttached) {
      unsubscribeScroll = subscribeScrollCooldown();
      root.addEventListener("wheel", handleWheel, { passive: false });
      wheelAttached = true;
    } else if (!shouldBind && wheelAttached) {
      root.removeEventListener("wheel", handleWheel);
      unsubscribeScroll?.();
      unsubscribeScroll = null;
      wheelAttached = false;
    }
  };

  const onFocus = () => {
    focused = true;
    root.dataset.focused = "true";
  };

  const onBlur = () => {
    focused = false;
    delete root.dataset.focused;
  };

  const onPointerEnter = () => {
    hovered = true;
    syncBubble();
  };

  const onPointerLeave = () => {
    hovered = false;
    syncBubble();
  };

  const onPointerDown = (event: PointerEvent) => {
    if (opts.disabled || event.button !== 0) return;
    control.focus();
    if (typeof control.setPointerCapture === "function") {
      try {
        control.setPointerCapture(event.pointerId);
      } catch {
        // Ignore synthetic events without an active pointer ID.
      }
    }
    dragging = true;
    pointerChanged = false;
    root.dataset.dragging = "true";
    syncBubble();
    if (emitChange(valueFromClientX(event.clientX), false)) {
      pointerChanged = true;
    }
  };

  const onPointerMove = (event: PointerEvent) => {
    if (!dragging || opts.disabled) return;
    if (emitChange(valueFromClientX(event.clientX), false)) {
      pointerChanged = true;
    }
  };

  const onPointerUp = (event: PointerEvent) => {
    if (typeof control.hasPointerCapture === "function" && control.hasPointerCapture(event.pointerId)) {
      try {
        control.releasePointerCapture(event.pointerId);
      } catch {
        // Ignore synthetic events without an active pointer ID.
      }
    }
    if (dragging) {
      dragging = false;
      delete root.dataset.dragging;
      syncBubble();
      if (pointerChanged) {
        pointerChanged = false;
        opts.onCommit?.(currentValue);
      }
    }
  };

  const onDoubleClick = () => {
    if (opts.disabled || !(opts.enableReset ?? true) || opts.defaultValue === undefined) return;
    if (emitChange(opts.defaultValue, true)) {
      flashBubble();
    }
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (opts.disabled) return;
    const modifiers = { shift: event.shiftKey, ctrl: event.ctrlKey || event.metaKey };
    const enableMultipliers = opts.enableMultipliers ?? true;
    if (event.key === "ArrowRight" || event.key === "ArrowUp") {
      event.preventDefault();
      const next = stepSliderValue(currentValue, 1, {
        min: getMin(),
        max: getMax(),
        step: getStep(),
        enableMultipliers,
        modifiers,
      });
      if (emitChange(next, true)) flashBubble();
    } else if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
      event.preventDefault();
      const next = stepSliderValue(currentValue, -1, {
        min: getMin(),
        max: getMax(),
        step: getStep(),
        enableMultipliers,
        modifiers,
      });
      if (emitChange(next, true)) flashBubble();
    } else if (event.key === "PageUp") {
      event.preventDefault();
      const next = stepSliderValue(currentValue, 1, { min: getMin(), max: getMax(), step: getStep(), customFactor: 10 });
      if (emitChange(next, true)) flashBubble();
    } else if (event.key === "PageDown") {
      event.preventDefault();
      const next = stepSliderValue(currentValue, -1, { min: getMin(), max: getMax(), step: getStep(), customFactor: 10 });
      if (emitChange(next, true)) flashBubble();
    } else if (event.key === "Home") {
      event.preventDefault();
      if (emitChange(getMin(), true)) flashBubble();
    } else if (event.key === "End") {
      event.preventDefault();
      if (emitChange(getMax(), true)) flashBubble();
    }
  };

  control.addEventListener("focus", onFocus);
  control.addEventListener("blur", onBlur);
  control.addEventListener("pointerenter", onPointerEnter);
  control.addEventListener("pointerleave", onPointerLeave);
  control.addEventListener("pointerdown", onPointerDown);
  control.addEventListener("pointermove", onPointerMove);
  control.addEventListener("pointerup", onPointerUp);
  control.addEventListener("pointercancel", onPointerUp);
  control.addEventListener("dblclick", onDoubleClick);
  control.addEventListener("keydown", onKeyDown);

  syncDom();
  syncWheelBinding();

  return {
    element: root,
    getValue: () => currentValue,
    setValue: (next: number) => {
      currentValue = clampSliderValue(next, getMin(), getMax(), getStep());
      syncDom();
    },
    updateOptions: (next) => {
      Object.assign(opts, next);
      if (next.value !== undefined) {
        currentValue = clampSliderValue(next.value, getMin(), getMax(), getStep());
      } else {
        currentValue = clampSliderValue(currentValue, getMin(), getMax(), getStep());
      }
      syncDom();
      syncWheelBinding();
    },
    destroy: () => {
      stopSpring();
      if (lingerTimer !== null) {
        window.clearTimeout(lingerTimer);
        lingerTimer = null;
      }
      if (wheelAttached) {
        root.removeEventListener("wheel", handleWheel);
        unsubscribeScroll?.();
        unsubscribeScroll = null;
        wheelAttached = false;
      }
      control.removeEventListener("focus", onFocus);
      control.removeEventListener("blur", onBlur);
      control.removeEventListener("pointerenter", onPointerEnter);
      control.removeEventListener("pointerleave", onPointerLeave);
      control.removeEventListener("pointerdown", onPointerDown);
      control.removeEventListener("pointermove", onPointerMove);
      control.removeEventListener("pointerup", onPointerUp);
      control.removeEventListener("pointercancel", onPointerUp);
      control.removeEventListener("dblclick", onDoubleClick);
      control.removeEventListener("keydown", onKeyDown);
    },
  };
}
