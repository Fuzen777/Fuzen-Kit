/**
 * Pure zero-dependency helpers and shared constants for the stock `4B` split `NumberStepper`
 * component (`@fuzen/ui/react` and `@fuzen/ui/vanilla`).
 */

export type NumberStepperSize = "md" | "sm";

export interface NumberStepperModifiers {
  shift?: boolean;
  ctrl?: boolean;
}

export interface NumberStepperTooltipOptions {
  enableMultipliers?: boolean;
  step?: number;
  modifiers?: NumberStepperModifiers;
}

/** Delay before press-and-hold auto-repeat begins (`1B` Accelerated Auto-Repeat). */
export const NUMBER_STEPPER_HOLD_DELAY_MS = 400;

/** Initial repeat interval once press-and-hold activates. */
export const NUMBER_STEPPER_HOLD_INITIAL_MS = 90;

/** Accelerated repeat interval after holding past `NUMBER_STEPPER_HOLD_ACCEL_AFTER_MS`. */
export const NUMBER_STEPPER_HOLD_FAST_MS = 35;

/** Elapsed repeat time after which hold cadence accelerates to `NUMBER_STEPPER_HOLD_FAST_MS`. */
export const NUMBER_STEPPER_HOLD_ACCEL_AFTER_MS = 1200;

/** Cooldown window after page/ancestor scrolling during which hover wheel stepping is skipped. */
export const NUMBER_STEPPER_SCROLL_COOLDOWN_MS = 250;

/** Returns the multiplier implied by held modifier keys when `enableMultipliers` is enabled. */
export function getStepMultiplier(
  modifiers: NumberStepperModifiers | undefined,
  enableMultipliers = false,
): number {
  if (!enableMultipliers || !modifiers) return 1;
  if (modifiers.ctrl && modifiers.shift) return 1000;
  if (modifiers.ctrl) return 100;
  if (modifiers.shift) return 10;
  return 1;
}

/** Counts decimal digits in `step` so arithmetic avoids floating-point drift (e.g. `0.1 + 0.2`). */
export function getStepDecimalPlaces(step: number): number {
  if (!Number.isFinite(step) || step <= 0) return 0;
  const text = String(step);
  if (text.includes("e-") || text.includes("E-")) {
    const [, exp] = text.split(/[eE]-/);
    const mantissa = text.split(/[eE]/)[0] ?? "";
    const dot = mantissa.indexOf(".");
    const frac = dot === -1 ? 0 : mantissa.length - dot - 1;
    return frac + (Number.parseInt(exp ?? "0", 10) || 0);
  }
  const dot = text.indexOf(".");
  return dot === -1 ? 0 : text.length - dot - 1;
}

/** Rounds `raw` to the decimal precision implied by `step` and clamps to `[min, max]`. */
export function clampStepperValue(
  raw: number,
  min?: number,
  max?: number,
  step = 1,
): number {
  const safeMin = min !== undefined && Number.isFinite(min) ? min : -Infinity;
  const safeMax = max !== undefined && Number.isFinite(max) ? max : Infinity;
  if (!Number.isFinite(raw)) {
    return Number.isFinite(safeMin) ? safeMin : 0;
  }
  const precision = getStepDecimalPlaces(step);
  const factor = Math.pow(10, precision);
  const rounded = precision > 0 ? Math.round(raw * factor) / factor : Math.round(raw);
  return Math.min(safeMax, Math.max(safeMin, Object.is(rounded, -0) ? 0 : rounded));
}

export interface StepNumberValueOptions {
  min?: number;
  max?: number;
  step?: number;
  enableMultipliers?: boolean;
  modifiers?: NumberStepperModifiers;
}

/** Computes the next clamped value after stepping by `direction` (`-1` or `1`). */
export function stepNumberValue(
  current: number,
  direction: -1 | 1,
  options: StepNumberValueOptions = {},
): number {
  const step = options.step ?? 1;
  const multiplier = getStepMultiplier(options.modifiers, options.enableMultipliers);
  return clampStepperValue(current + direction * step * multiplier, options.min, options.max, step);
}

/**
 * Formats the `data-tooltip` string for `−` / `+` buttons (`2B` Short Hint + Live Modifier Step).
 * Always falls back to plain `"Decrease"` / `"Increase"` when `enableMultipliers` is `false`.
 */
export function formatStepperButtonTooltip(
  direction: "dec" | "inc",
  options: NumberStepperTooltipOptions = {},
): string {
  const base = direction === "dec" ? "Decrease" : "Increase";
  if (!options.enableMultipliers) {
    return base;
  }
  const step = options.step ?? 1;
  const multiplier = getStepMultiplier(options.modifiers, true);
  if (multiplier > 1) {
    const precision = getStepDecimalPlaces(step);
    const factor = Math.pow(10, precision);
    const rawAmount = step * multiplier;
    const amount = precision > 0 ? Math.round(rawAmount * factor) / factor : Math.round(rawAmount);
    return `${base} by ${amount}`;
  }
  return `${base}\nHold Shift or Ctrl for larger steps`;
}

/** Returns the repeat interval in ms for `1B` Accelerated Auto-Repeat. */
export function getHoldRepeatInterval(elapsedRepeatMs: number): number {
  return elapsedRepeatMs >= NUMBER_STEPPER_HOLD_ACCEL_AFTER_MS
    ? NUMBER_STEPPER_HOLD_FAST_MS
    : NUMBER_STEPPER_HOLD_INITIAL_MS;
}

// Ref-counted capture-phase scroll tracker so hover wheel guards ignore accidental scrolling.
let scrollListenerCount = 0;
let lastObservedScrollAt = 0;

function onGlobalScroll(): void {
  lastObservedScrollAt = Date.now();
}

/** Subscribes to global scroll events to feed the wheel cooldown guard; returns unsubscribe. */
export function subscribeScrollCooldown(): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }
  if (scrollListenerCount === 0) {
    window.addEventListener("scroll", onGlobalScroll, { passive: true, capture: true });
  }
  scrollListenerCount += 1;
  let active = true;
  return () => {
    if (!active) return;
    active = false;
    scrollListenerCount = Math.max(0, scrollListenerCount - 1);
    if (scrollListenerCount === 0) {
      window.removeEventListener("scroll", onGlobalScroll, true);
    }
  };
}

/** Returns `true` when the page or an ancestor scrolled within `cooldownMs`. */
export function isWithinScrollCooldown(
  cooldownMs: number = NUMBER_STEPPER_SCROLL_COOLDOWN_MS,
  now: number = Date.now(),
): boolean {
  return lastObservedScrollAt > 0 && now - lastObservedScrollAt < cooldownMs;
}

/** Resets recorded scroll timestamp (useful in unit tests). */
export function resetScrollCooldown(): void {
  lastObservedScrollAt = 0;
}

/** Which way a turn of the wheel steps, or 0. With Shift held, browsers report it as sideways scrolling. */
export function getWheelDirection(event: { deltaX: number; deltaY: number; shiftKey: boolean }): -1 | 0 | 1 {
  const delta = event.deltaY || (event.shiftKey ? event.deltaX : 0);
  if (delta === 0) return 0;
  return delta < 0 ? 1 : -1;
}
