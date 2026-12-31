import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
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

export interface SliderProps {
  /** Current slider value. */
  value: number;
  /** Called immediately on every value change (drag, click-jump, wheel, arrow, reset). */
  onChange: (next: number) => void;
  /** Optional callback fired when a gesture or discrete adjustment finishes (pointer release, key, wheel, reset). */
  onCommit?: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  /** Default value used for the subtle track marker pip and double-click reset. */
  defaultValue?: number;
  /** Optional center-origin value (strictly between `min` and `max`) for bipolar fills (e.g. `0` dB). */
  origin?: number;
  /** `"field"` = Scrub Bar Field (default); `"ring"` = Fluent Ring Track (lighter alternative). */
  variant?: SliderVariant;
  /** `"neutral"` = Calm Neutral → Signature on hover/focus/drag (default); `"signature"` = Always Signature. */
  tone?: SliderTone;
  size?: SliderSize;
  /** Inline label shown inside Scrub Bar Field and used as fallback `aria-label`. */
  label?: string;
  /** Formats the displayed and announced (`aria-valuetext`) value. */
  formatValue?: (value: number) => string;
  /** Shows an optional always-visible trailing tabular readout on the `"ring"` variant. */
  showReadout?: boolean;
  /** Controls whether `"ring"` variant opens its floating thumb bubble on hover in addition to active adjustments. */
  bubbleOnHover?: boolean;
  /** Hover wheel stepping with shared `250 ms` page-scroll guard (default `true`). */
  enableWheel?: boolean;
  /** `Shift` ×10, `Ctrl` ×100, `Ctrl+Shift` ×1000 multipliers for wheel and arrow keys (default `true`). */
  enableMultipliers?: boolean;
  /** Default-value pip & double-click reset when `defaultValue` is provided (default `true`). */
  enableReset?: boolean;
  disabled?: boolean;
  id?: string;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  className?: string;
}

const defaultFormatValue = (value: number): string => String(value);

/**
 * Shared stock `Slider` component with two variants:
 * - **Scrub Bar Field** (`variant="field"`, default): inline label and tabular readout inside a Recessed Well with a Tapered Gradient Wash and inset rounded leading bar.
 * - **Fluent Ring Track** (`variant="ring"`): `4 px` pill track, `16 px` ring thumb with scaling dot, Frosted Glass floating thumb bubble, and optional trailing readout.
 */
export function Slider({
  value,
  onChange,
  onCommit,
  min = 0,
  max = 100,
  step = 1,
  defaultValue,
  origin,
  variant = "field",
  tone = "neutral",
  size = "md",
  label,
  formatValue = defaultFormatValue,
  showReadout = false,
  bubbleOnHover = true,
  enableWheel = true,
  enableMultipliers = true,
  enableReset = true,
  disabled = false,
  id,
  ariaLabel,
  ariaLabelledBy,
  className,
}: SliderProps) {
  const clampedValue = clampSliderValue(value, min, max, step);
  const targetPercent = getSliderPercent(clampedValue, min, max);
  const metrics = computeSliderFillMetrics(targetPercent, min, max, origin);
  const hasReset = enableReset && defaultValue !== undefined && Number.isFinite(defaultValue);
  const clampedDefault = hasReset ? clampSliderValue(defaultValue, min, max, step) : undefined;
  const defaultPercent = clampedDefault !== undefined ? getSliderPercent(clampedDefault, min, max) : 0;
  const formatted = formatValue(clampedValue);

  const [focused, setFocused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [bubbleLinger, setBubbleLinger] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const fillRef = useRef<HTMLDivElement>(null);
  const negFillRef = useRef<HTMLDivElement>(null);
  const posFillRef = useRef<HTMLDivElement>(null);
  const valueRef = useRef(clampedValue);
  const draggingRef = useRef(false);
  const pointerChangedRef = useRef(false);
  const onChangeRef = useRef(onChange);
  const onCommitRef = useRef(onCommit);
  const lingerTimerRef = useRef<number | null>(null);

  const springPosRef = useRef(targetPercent);
  const springVelRef = useRef(0);
  const springTargetRef = useRef(targetPercent);
  const springRafRef = useRef<number | null>(null);
  const springLastTimeRef = useRef(0);

  useEffect(() => {
    valueRef.current = clampedValue;
  }, [clampedValue]);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    onCommitRef.current = onCommit;
  }, [onCommit]);

  const applyCssVars = useCallback(
    (pct: number) => {
      const node = rootRef.current;
      if (!node) return;
      const next = computeSliderFillMetrics(pct, min, max, origin);
      node.style.setProperty("--fui-slider-p", next.percent.toFixed(3));
      if (next.isBipolar) {
        node.style.setProperty("--fui-slider-neg", next.negativePercent.toFixed(3));
        node.style.setProperty("--fui-slider-pos", next.positivePercent.toFixed(3));
        if (negFillRef.current) {
          negFillRef.current.dataset.empty = next.negativePercent <= 0.05 ? "true" : "false";
        }
        if (posFillRef.current) {
          posFillRef.current.dataset.empty = next.positivePercent <= 0.05 ? "true" : "false";
        }
      } else if (fillRef.current) {
        fillRef.current.dataset.empty = next.percent <= 0.05 ? "true" : "false";
      }
    },
    [max, min, origin],
  );

  const stopSpring = useCallback(() => {
    if (springRafRef.current !== null && typeof window !== "undefined") {
      window.cancelAnimationFrame(springRafRef.current);
      springRafRef.current = null;
    }
  }, []);

  const startSpring = useCallback(() => {
    if (springRafRef.current !== null || typeof window === "undefined" || typeof window.requestAnimationFrame !== "function") {
      return;
    }
    springLastTimeRef.current = performance.now();

    const tick = (now: number) => {
      const dtSeconds = (now - springLastTimeRef.current) / 1000;
      springLastTimeRef.current = now;
      const stepRes = stepSliderSpring(
        { position: springPosRef.current, velocity: springVelRef.current },
        springTargetRef.current,
        dtSeconds,
        draggingRef.current,
      );
      springPosRef.current = stepRes.position;
      springVelRef.current = stepRes.velocity;
      applyCssVars(stepRes.position);
      if (stepRes.settled) {
        springRafRef.current = null;
        return;
      }
      springRafRef.current = window.requestAnimationFrame(tick);
    };

    springRafRef.current = window.requestAnimationFrame(tick);
  }, [applyCssVars]);

  useEffect(() => {
    springTargetRef.current = targetPercent;
    if (
      isSliderReducedMotion(rootRef.current) ||
      typeof window === "undefined" ||
      typeof window.requestAnimationFrame !== "function"
    ) {
      stopSpring();
      springPosRef.current = targetPercent;
      springVelRef.current = 0;
      applyCssVars(targetPercent);
      return;
    }
    if (Math.abs(targetPercent - springPosRef.current) > 0.04 || Math.abs(springVelRef.current) > 0.08) {
      startSpring();
    } else {
      applyCssVars(targetPercent);
    }
  }, [applyCssVars, startSpring, stopSpring, targetPercent]);

  useEffect(() => {
    return () => {
      stopSpring();
      if (lingerTimerRef.current !== null) {
        window.clearTimeout(lingerTimerRef.current);
        lingerTimerRef.current = null;
      }
    };
  }, [stopSpring]);

  const flashBubble = useCallback(() => {
    if (variant !== "ring" || typeof window === "undefined") return;
    setBubbleLinger(true);
    if (lingerTimerRef.current !== null) {
      window.clearTimeout(lingerTimerRef.current);
    }
    lingerTimerRef.current = window.setTimeout(() => {
      setBubbleLinger(false);
      lingerTimerRef.current = null;
    }, SLIDER_BUBBLE_LINGER_MS);
  }, [variant]);

  const emitChange = useCallback((nextRaw: number, commitAfter: boolean): boolean => {
    const next = clampSliderValue(nextRaw, min, max, step);
    if (next === valueRef.current) return false;
    valueRef.current = next;
    onChangeRef.current(next);
    if (commitAfter) {
      onCommitRef.current?.(next);
    }
    return true;
  }, [max, min, step]);

  // Shared global capture-phase scroll listener feeding the hover wheel cooldown guard.
  useEffect(() => {
    if (!enableWheel || disabled) return;
    return subscribeScrollCooldown();
  }, [disabled, enableWheel]);

  // Non-passive wheel listener so active wheel stepping prevents page scroll once cooldown expires.
  useEffect(() => {
    const node = rootRef.current;
    if (!node || !enableWheel || disabled) return;
    const handleWheel = (event: WheelEvent) => {
      if (isWithinScrollCooldown(SLIDER_SCROLL_COOLDOWN_MS)) return;
      const direction = getWheelDirection(event);
      if (direction === 0) return;
      event.preventDefault();
      event.stopPropagation();
      const next = stepSliderValue(valueRef.current, direction, {
        min,
        max,
        step,
        enableMultipliers,
        modifiers: { shift: event.shiftKey, ctrl: event.ctrlKey || event.metaKey },
      });
      if (emitChange(next, true)) {
        flashBubble();
      }
    };
    node.addEventListener("wheel", handleWheel, { passive: false });
    return () => node.removeEventListener("wheel", handleWheel);
  }, [disabled, emitChange, enableMultipliers, enableWheel, flashBubble, max, min, step]);

  const valueFromClientX = useCallback(
    (clientX: number): number => {
      const node = trackRef.current;
      if (!node) return valueRef.current;
      const rect = node.getBoundingClientRect();
      if (rect.width <= 0) return valueRef.current;
      return valueFromSliderRatio((clientX - rect.left) / rect.width, min, max, step);
    },
    [max, min, step],
  );

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || event.button !== 0) return;
    const controlEl = event.currentTarget;
    controlEl.focus();
    if (typeof controlEl.setPointerCapture === "function") {
      try {
        controlEl.setPointerCapture(event.pointerId);
      } catch {
        // Ignore synthetic events without an active pointer ID.
      }
    }
    draggingRef.current = true;
    pointerChangedRef.current = false;
    setDragging(true);
    const next = valueFromClientX(event.clientX);
    if (emitChange(next, false)) {
      pointerChangedRef.current = true;
    }
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current || disabled) return;
    const next = valueFromClientX(event.clientX);
    if (emitChange(next, false)) {
      pointerChangedRef.current = true;
    }
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const controlEl = event.currentTarget;
    if (typeof controlEl.hasPointerCapture === "function" && controlEl.hasPointerCapture(event.pointerId)) {
      try {
        controlEl.releasePointerCapture(event.pointerId);
      } catch {
        // Ignore synthetic events without an active pointer ID.
      }
    }
    if (draggingRef.current) {
      draggingRef.current = false;
      setDragging(false);
      if (pointerChangedRef.current) {
        pointerChangedRef.current = false;
        onCommitRef.current?.(valueRef.current);
      }
    }
  };

  const handleDoubleClick = () => {
    if (disabled || clampedDefault === undefined) return;
    if (emitChange(clampedDefault, true)) {
      flashBubble();
    }
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const modifiers = { shift: event.shiftKey, ctrl: event.ctrlKey || event.metaKey };
    if (event.key === "ArrowRight" || event.key === "ArrowUp") {
      event.preventDefault();
      const next = stepSliderValue(valueRef.current, 1, { min, max, step, enableMultipliers, modifiers });
      if (emitChange(next, true)) flashBubble();
    } else if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
      event.preventDefault();
      const next = stepSliderValue(valueRef.current, -1, { min, max, step, enableMultipliers, modifiers });
      if (emitChange(next, true)) flashBubble();
    } else if (event.key === "PageUp") {
      event.preventDefault();
      const next = stepSliderValue(valueRef.current, 1, { min, max, step, customFactor: 10 });
      if (emitChange(next, true)) flashBubble();
    } else if (event.key === "PageDown") {
      event.preventDefault();
      const next = stepSliderValue(valueRef.current, -1, { min, max, step, customFactor: 10 });
      if (emitChange(next, true)) flashBubble();
    } else if (event.key === "Home") {
      event.preventDefault();
      if (emitChange(min, true)) flashBubble();
    } else if (event.key === "End") {
      event.preventDefault();
      if (emitChange(max, true)) flashBubble();
    }
  };

  const bubbleOpen = variant === "ring" && ((bubbleOnHover && hovered) || dragging || bubbleLinger);
  const rootClassName = className ? `fui-slider ${className}` : "fui-slider";
  const cssVars = {
    "--fui-slider-p": String(metrics.percent),
    "--fui-slider-neg": String(metrics.negativePercent),
    "--fui-slider-pos": String(metrics.positivePercent),
  } as CSSProperties;

  return (
    <div
      ref={rootRef}
      className={rootClassName}
      style={cssVars}
      data-variant={variant}
      data-tone={tone}
      data-size={size}
      data-disabled={disabled ? "true" : undefined}
      data-focused={focused ? "true" : undefined}
      data-dragging={dragging ? "true" : undefined}
    >
      <div
        id={id}
        className="fui-slider-control"
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={ariaLabel ?? (ariaLabelledBy ? undefined : label)}
        aria-labelledby={ariaLabelledBy}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={clampedValue}
        aria-valuetext={formatted}
        aria-disabled={disabled ? "true" : undefined}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onPointerEnter={() => setHovered(true)}
        onPointerLeave={() => setHovered(false)}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onDoubleClick={handleDoubleClick}
        onKeyDown={handleKeyDown}
      >
        <div ref={trackRef} className="fui-slider-track">
          {metrics.isBipolar ? (
            <>
              <div className="fui-slider-fill-clip--neg" style={{ width: `${metrics.originPercent}%` }}>
                <div
                  ref={negFillRef}
                  className="fui-slider-fill fui-slider-fill--neg"
                  data-empty={metrics.negativePercent <= 0.05 ? "true" : "false"}
                />
              </div>
              <div
                className="fui-slider-fill-clip--pos"
                style={{ left: `${metrics.originPercent}%`, width: `${100 - metrics.originPercent}%` }}
              >
                <div
                  ref={posFillRef}
                  className="fui-slider-fill fui-slider-fill--pos"
                  data-empty={metrics.positivePercent <= 0.05 ? "true" : "false"}
                />
              </div>
              <span
                className="fui-slider-origin-tick"
                style={{ left: `${metrics.originPercent}%` }}
                aria-hidden="true"
              />
            </>
          ) : (
            <div className="fui-slider-fill-clip">
              <div
                ref={fillRef}
                className="fui-slider-fill"
                data-empty={metrics.percent <= 0.05 ? "true" : "false"}
              />
            </div>
          )}

          {clampedDefault !== undefined && (
            <span
              className="fui-slider-default-pip"
              style={{ left: `${defaultPercent}%` }}
              aria-hidden="true"
              data-tooltip={`Default: ${formatValue(clampedDefault)} (Double-click to reset)`}
            />
          )}

          {variant === "field" && (
            <div className="fui-slider-overlay">
              <span className="fui-slider-label fui-truncate">{label}</span>
              <span className="fui-slider-value">{formatted}</span>
            </div>
          )}
        </div>

        {variant === "ring" && (
          <div className="fui-slider-carrier">
            <span
              className="fui-slider-bubble"
              data-open={bubbleOpen ? "true" : "false"}
              aria-hidden="true"
            >
              {formatted}
            </span>
            <div
              className="fui-slider-thumb"
              aria-hidden="true"
              data-tooltip={clampedDefault !== undefined ? "Double-click to reset to default" : undefined}
            />
          </div>
        )}
      </div>

      {variant === "ring" && showReadout && (
        <output className="fui-slider-output" htmlFor={id}>
          {formatted}
        </output>
      )}
    </div>
  );
}
