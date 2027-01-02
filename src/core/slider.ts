/**
 * Pure zero-dependency helpers and shared constants for the stock `Slider` component
 * (`@fuzen/ui/react`).
 *
 * Reuses `NumberStepper`'s scroll cooldown guard and modifier multiplier math so both
 * precision controls stay consistent.
 */
import {
  NUMBER_STEPPER_SCROLL_COOLDOWN_MS,
  getStepDecimalPlaces,
  getStepMultiplier,
  isWithinScrollCooldown,
  subscribeScrollCooldown,
  type NumberStepperModifiers,
} from "./numberStepper.js";

export type SliderVariant = "field" | "ring";
export type SliderTone = "neutral" | "signature";
export type SliderSize = "md" | "sm";
export type SliderModifiers = NumberStepperModifiers;

export interface SliderFillMetrics {
  percent: number;
  negativePercent: number;
  positivePercent: number;
  originPercent: number;
  isBipolar: boolean;
}

export interface SliderSpringState {
  position: number;
  velocity: number;
}

export interface SliderSpringStepResult {
  position: number;
  velocity: number;
  settled: boolean;
}

export interface StepSliderValueOptions {
  min: number;
  max: number;
  step?: number;
  enableMultipliers?: boolean;
  modifiers?: SliderModifiers;
  customFactor?: number;
}

/** Shared cooldown window after page/ancestor scrolling during which hover wheel stepping is ignored. */
export const SLIDER_SCROLL_COOLDOWN_MS = NUMBER_STEPPER_SCROLL_COOLDOWN_MS;

/** Duration the floating thumb bubble lingers after wheel or keyboard stepping on the Fluent Ring variant. */
export const SLIDER_BUBBLE_LINGER_MS = 900;

/** How fast the bar catches up with the value, per second: it trails a moving value by about `2000 / speed` ms, and never goes past it. */
export const SLIDER_FOLLOW_SPEED = 42;
/** While dragging, only enough to smooth the jumps from one step to the next. */
export const SLIDER_DRAG_FOLLOW_SPEED = 110;

export { isWithinScrollCooldown, subscribeScrollCooldown };

/** Snaps `raw` relative to `min` at `step` precision and clamps it to `[min, max]`. */
export function clampSliderValue(
  raw: number,
  min: number,
  max: number,
  step = 1,
): number {
  const safeMin = Number.isFinite(min) ? min : 0;
  const safeMax = Number.isFinite(max) && max >= safeMin ? max : safeMin;
  if (!Number.isFinite(raw)) {
    return safeMin;
  }
  const safeStep = Number.isFinite(step) && step > 0 ? step : 1;
  const precision = getStepDecimalPlaces(safeStep);
  const factor = Math.pow(10, precision);
  const snapped = safeMin + Math.round((raw - safeMin) / safeStep) * safeStep;
  const rounded = precision > 0 ? Math.round(snapped * factor) / factor : Math.round(snapped);
  const normalized = Object.is(rounded, -0) ? 0 : rounded;
  return Math.min(safeMax, Math.max(safeMin, normalized));
}

/** Computes the next clamped slider value after stepping by `direction` (`-1` or `1`). */
export function stepSliderValue(
  current: number,
  direction: -1 | 1,
  options: StepSliderValueOptions,
): number {
  const step = options.step ?? 1;
  const multiplier =
    options.customFactor !== undefined && Number.isFinite(options.customFactor) && options.customFactor > 0
      ? options.customFactor
      : getStepMultiplier(options.modifiers, options.enableMultipliers ?? true);
  return clampSliderValue(current + direction * step * multiplier, options.min, options.max, step);
}

/** Converts a slider value to a clamped percentage in `[0, 100]`. */
export function getSliderPercent(value: number, min: number, max: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(min) || !Number.isFinite(max) || max <= min) {
    return 0;
  }
  return Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100));
}

/** Converts a normalized track ratio (`0..1`) to a clamped, step-snapped slider value. */
export function valueFromSliderRatio(
  ratio: number,
  min: number,
  max: number,
  step = 1,
): number {
  const safeRatio = Number.isFinite(ratio) ? Math.min(1, Math.max(0, ratio)) : 0;
  return clampSliderValue(min + safeRatio * (max - min), min, max, step);
}

/** Computes unipolar or bipolar center-origin fill percentages (`0..100` each). */
export function computeSliderFillMetrics(
  percent: number,
  min: number,
  max: number,
  origin?: number,
): SliderFillMetrics {
  const clamped = Number.isFinite(percent) ? Math.min(100, Math.max(0, percent)) : 0;
  const isBipolar = origin !== undefined && Number.isFinite(origin) && origin > min && origin < max;
  if (!isBipolar || origin === undefined) {
    return {
      percent: clamped,
      negativePercent: 0,
      positivePercent: clamped,
      originPercent: 0,
      isBipolar: false,
    };
  }
  const originPercent = getSliderPercent(origin, min, max);
  const negativePercent =
    originPercent > 0 ? Math.min(100, Math.max(0, ((originPercent - clamped) / originPercent) * 100)) : 0;
  const positivePercent =
    100 - originPercent > 0
      ? Math.min(100, Math.max(0, ((clamped - originPercent) / (100 - originPercent)) * 100))
      : 0;
  return {
    percent: clamped,
    negativePercent,
    positivePercent,
    originPercent,
    isBipolar: true,
  };
}

/** Where the bar is `dtSeconds` later, on a spring without bounce. Worked out exactly, so a slow frame can't make it shake. */
export function stepSliderSpring(
  state: SliderSpringState,
  target: number,
  dtSeconds: number,
  isDragging = false,
): SliderSpringStepResult {
  const dt = Math.min(0.1, Math.max(0.001, dtSeconds));
  const speed = isDragging ? SLIDER_DRAG_FOLLOW_SPEED : SLIDER_FOLLOW_SPEED;
  const distance = state.position - target;
  const push = state.velocity + speed * distance;
  const left = Math.exp(-speed * dt);
  const nextVelocity = (state.velocity - speed * push * dt) * left;
  const nextPosition = target + (distance + push * dt) * left;
  if (Math.abs(target - nextPosition) < 0.04 && Math.abs(nextVelocity) < 0.08) {
    return { position: target, velocity: 0, settled: true };
  }
  return { position: nextPosition, velocity: nextVelocity, settled: false };
}

/** Returns `true` when Reduced Motion is active via app toggle, element ancestor, or OS preference. */
export function isSliderReducedMotion(element?: Element | null): boolean {
  if (element?.closest?.('[data-fui-reduced-motion="true"]')) {
    return true;
  }
  if (typeof document !== "undefined" && document.documentElement?.dataset?.fuiReducedMotion === "true") {
    return true;
  }
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }
  return false;
}
