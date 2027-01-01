import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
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

export interface NumberStepperProps {
  id?: string;
  value: number;
  onChange: (next: number) => void;
  min?: number;
  max?: number;
  step?: number;
  size?: NumberStepperSize;
  /** Optional unit label rendered outside the stepper box (hidden while showing `zeroLabel`). */
  unit?: string;
  /** Optional text shown while unfocused and `value === 0` (e.g. `"Unlimited"`). */
  zeroLabel?: string;
  /** Enables `Shift` (×10), `Ctrl` (×100), and `Ctrl+Shift` (×1000) stepping multipliers. */
  enableMultipliers?: boolean;
  /** Enables hover wheel stepping guarded by a 250 ms page-scroll cooldown. */
  enableWheel?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  className?: string;
}

/**
 * Shared `4B` Always-Visible Split + `1B` Recessed Well number stepper matching `DESIGN.md`:
 * `− | value | +` with keyboard stepping, `1B` accelerated hold auto-repeat, opt-in
 * `Shift`/`Ctrl` multipliers with `2B` live modifier tooltips, and opt-in scroll-guarded wheel.
 */
export function NumberStepper({
  id,
  value,
  onChange,
  min,
  max,
  step = 1,
  size = "md",
  unit,
  zeroLabel,
  enableMultipliers = false,
  enableWheel = false,
  disabled = false,
  ariaLabel,
  ariaLabelledBy,
  className,
}: NumberStepperProps) {
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState(() => String(value));
  const [mods, setMods] = useState<NumberStepperModifiers>({ shift: false, ctrl: false });

  const stepperRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const valueRef = useRef(value);
  const modsRef = useRef<NumberStepperModifiers>({ shift: false, ctrl: false });
  const holdDelayRef = useRef<number | null>(null);
  const holdRepeatRef = useRef<number | null>(null);
  const repeatStartedAtRef = useRef(0);
  const skipNextClickRef = useRef(false);
  const skipBlurCommitRef = useRef(false);

  useEffect(() => {
    valueRef.current = value;
  }, [value]);

  const clearHold = useCallback(() => {
    if (holdDelayRef.current !== null) {
      window.clearTimeout(holdDelayRef.current);
      holdDelayRef.current = null;
    }
    if (holdRepeatRef.current !== null) {
      window.clearTimeout(holdRepeatRef.current);
      holdRepeatRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => clearHold();
  }, [clearHold]);

  useEffect(() => {
    if (!enableMultipliers) return;
    const syncMods = (event: KeyboardEvent) => {
      const next = { shift: event.shiftKey, ctrl: event.ctrlKey || event.metaKey };
      if (next.shift !== modsRef.current.shift || next.ctrl !== modsRef.current.ctrl) {
        modsRef.current = next;
        setMods(next);
      }
    };
    const resetMods = () => {
      if (modsRef.current.shift || modsRef.current.ctrl) {
        modsRef.current = { shift: false, ctrl: false };
        setMods({ shift: false, ctrl: false });
      }
    };
    window.addEventListener("keydown", syncMods);
    window.addEventListener("keyup", syncMods);
    window.addEventListener("blur", resetMods);
    return () => {
      window.removeEventListener("keydown", syncMods);
      window.removeEventListener("keyup", syncMods);
      window.removeEventListener("blur", resetMods);
    };
  }, [enableMultipliers]);

  const applyStep = useCallback(
    (direction: -1 | 1, activeMods: NumberStepperModifiers) => {
      const next = stepNumberValue(valueRef.current, direction, {
        min,
        max,
        step,
        enableMultipliers,
        modifiers: activeMods,
      });
      if (next !== valueRef.current) {
        valueRef.current = next;
        setDraft(String(next));
        onChange(next);
      }
    },
    [enableMultipliers, max, min, onChange, step],
  );

  useEffect(() => {
    const node = stepperRef.current;
    if (!node || !enableWheel || disabled) return;
    const unsubscribeScroll = subscribeScrollCooldown();
    const onWheel = (event: WheelEvent) => {
      const direction = getWheelDirection(event);
      if (direction === 0 || isWithinScrollCooldown()) return;
      event.preventDefault();
      event.stopPropagation();
      applyStep(direction, {
        shift: event.shiftKey,
        ctrl: event.ctrlKey || event.metaKey,
      });
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      node.removeEventListener("wheel", onWheel);
      unsubscribeScroll();
    };
  }, [applyStep, disabled, enableWheel]);

  const startHold = (direction: -1 | 1, event: ReactPointerEvent<HTMLButtonElement>) => {
    if (disabled || event.button !== 0) return;
    clearHold();
    skipNextClickRef.current = true;
    const initialMods: NumberStepperModifiers = {
      shift: event.shiftKey,
      ctrl: event.ctrlKey || event.metaKey,
    };
    modsRef.current = initialMods;
    if (enableMultipliers) setMods(initialMods);
    applyStep(direction, initialMods);

    const scheduleRepeat = () => {
      const elapsed = Date.now() - repeatStartedAtRef.current;
      const interval = getHoldRepeatInterval(elapsed);
      holdRepeatRef.current = window.setTimeout(() => {
        const atLimit =
          (direction === -1 && min !== undefined && valueRef.current <= min) ||
          (direction === 1 && max !== undefined && valueRef.current >= max);
        if (atLimit) {
          clearHold();
          return;
        }
        applyStep(direction, modsRef.current);
        scheduleRepeat();
      }, interval);
    };

    holdDelayRef.current = window.setTimeout(() => {
      repeatStartedAtRef.current = Date.now();
      scheduleRepeat();
    }, NUMBER_STEPPER_HOLD_DELAY_MS);
  };

  const handleClick = (direction: -1 | 1, event: ReactMouseEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (skipNextClickRef.current) {
      skipNextClickRef.current = false;
      return;
    }
    applyStep(direction, {
      shift: event.shiftKey,
      ctrl: event.ctrlKey || event.metaKey,
    });
  };

  const commitDraft = () => {
    const parsed = Number.parseFloat(draft.trim());
    if (Number.isFinite(parsed)) {
      const clamped = clampStepperValue(parsed, min, max, step);
      valueRef.current = clamped;
      setDraft(String(clamped));
      if (clamped !== value) {
        onChange(clamped);
      }
    } else {
      setDraft(String(value));
    }
  };

  /** Leaves the field after Enter or Escape, which already decided what becomes of the draft. */
  const leaveField = () => {
    skipBlurCommitRef.current = true;
    inputRef.current?.blur();
    skipBlurCommitRef.current = false;
  };

  const showZeroText = Boolean(zeroLabel) && value === 0 && !focused;
  const displayValue = showZeroText ? (zeroLabel ?? "") : focused ? draft : String(value);

  const decDisabled = disabled || (min !== undefined && value <= min);
  const incDisabled = disabled || (max !== undefined && value >= max);

  const activeMods = enableMultipliers ? mods : undefined;
  const decTooltip = formatStepperButtonTooltip("dec", {
    enableMultipliers,
    step,
    modifiers: activeMods,
  });
  const incTooltip = formatStepperButtonTooltip("inc", {
    enableMultipliers,
    step,
    modifiers: activeMods,
  });

  const wrapClass = className ? `fui-stepper-wrap ${className}` : "fui-stepper-wrap";

  return (
    <span className={wrapClass}>
      <div
        ref={stepperRef}
        className="fui-stepper"
        data-size={size}
        data-disabled={disabled ? "true" : undefined}
      >
        <button
          type="button"
          className="fui-stepper-btn fui-stepper-btn--dec"
          disabled={decDisabled}
          aria-label={decTooltip.split("\n")[0]}
          data-tooltip={decTooltip}
          onPointerDown={(event) => startHold(-1, event)}
          onPointerUp={clearHold}
          onPointerCancel={clearHold}
          onPointerLeave={clearHold}
          onBlur={clearHold}
          onClick={(event) => handleClick(-1, event)}
        >
          −
        </button>
        <input
          ref={inputRef}
          id={id}
          type="text"
          inputMode="decimal"
          role="spinbutton"
          aria-label={ariaLabel}
          aria-labelledby={ariaLabelledBy}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={value}
          aria-valuetext={showZeroText ? zeroLabel : unit ? `${value} ${unit}` : String(value)}
          disabled={disabled}
          className="fui-stepper-input"
          data-zero-label={showZeroText ? "true" : undefined}
          value={displayValue}
          onFocus={() => {
            setFocused(true);
            setDraft(String(value));
            window.requestAnimationFrame(() => inputRef.current?.select());
          }}
          onBlur={() => {
            setFocused(false);
            if (!skipBlurCommitRef.current) commitDraft();
          }}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "ArrowUp") {
              event.preventDefault();
              applyStep(1, { shift: event.shiftKey, ctrl: event.ctrlKey || event.metaKey });
            } else if (event.key === "ArrowDown") {
              event.preventDefault();
              applyStep(-1, { shift: event.shiftKey, ctrl: event.ctrlKey || event.metaKey });
            } else if (event.key === "Enter") {
              event.preventDefault();
              commitDraft();
              leaveField();
            } else if (event.key === "Escape") {
              event.preventDefault();
              setDraft(String(value));
              leaveField();
            }
          }}
        />
        <button
          type="button"
          className="fui-stepper-btn fui-stepper-btn--inc"
          disabled={incDisabled}
          aria-label={incTooltip.split("\n")[0]}
          data-tooltip={incTooltip}
          onPointerDown={(event) => startHold(1, event)}
          onPointerUp={clearHold}
          onPointerCancel={clearHold}
          onPointerLeave={clearHold}
          onBlur={clearHold}
          onClick={(event) => handleClick(1, event)}
        >
          +
        </button>
      </div>
      {unit && !showZeroText && <span className="fui-stepper-unit">{unit}</span>}
    </span>
  );
}
