import { useState, type CSSProperties } from "react";
import {
  diffAnimatedNumberChars,
  resolveNumberDirection,
  type NumberDirection,
} from "../core/motion.js";

export interface AnimatedNumberProps {
  value: number | string;
  format?: (value: number) => string;
  className?: string;
  style?: CSSProperties;
  "aria-label"?: string;
}

interface AnimatedNumberState {
  prevText: string | null;
  prevValue: number | string | null;
  currentText: string;
  currentValue: number | string;
  direction: NumberDirection;
}

function formatAnimatedValue(
  value: number | string,
  format?: (value: number) => string,
): string {
  if (typeof value === "number") {
    return format ? format(value) : String(value);
  }
  return value;
}

/**
 * Tabular numeric display that drum-rolls only changed digits vertically
 * (`460 ms --fui-ease-micro`) without horizontal layout jitter.
 */
export function AnimatedNumber({
  value,
  format,
  className,
  style,
  "aria-label": ariaLabel,
}: AnimatedNumberProps) {
  const formatted = formatAnimatedValue(value, format);
  const [state, setState] = useState<AnimatedNumberState>(() => ({
    prevText: null,
    prevValue: null,
    currentText: formatted,
    currentValue: value,
    direction: "up",
  }));

  if (state.currentText !== formatted) {
    setState({
      prevText: state.currentText,
      prevValue: state.currentValue,
      currentText: formatted,
      currentValue: value,
      direction: resolveNumberDirection(state.currentValue, value),
    });
  }

  const activePrevText = state.currentText !== formatted ? state.currentText : state.prevText;
  const activeDirection =
    state.currentText !== formatted
      ? resolveNumberDirection(state.currentValue, value)
      : state.direction;
  const slots = diffAnimatedNumberChars(activePrevText, formatted);

  return (
    <span
      className={className ? `fui-animated-number ${className}` : "fui-animated-number"}
      style={style}
      aria-label={ariaLabel ?? formatted}
      data-dir={activeDirection}
    >
      {slots.map((slot) => (
        <span
          key={`${slot.columnKey}:${slot.char}`}
          className={
            slot.isDigit
              ? slot.changed
                ? "fui-animated-digit fui-animated-digit--roll"
                : "fui-animated-digit"
              : "fui-animated-sep"
          }
          data-column={slot.columnKey}
          data-changed={slot.changed ? "true" : undefined}
          data-dir={slot.changed ? activeDirection : undefined}
          aria-hidden="true"
        >
          {slot.char}
        </span>
      ))}
    </span>
  );
}

export interface StatusTextSwapProps {
  text: string;
  className?: string;
  style?: CSSProperties;
  "aria-live"?: "off" | "polite" | "assertive";
}

/**
 * Inline status label that cross-blurs (`2.5 px` vertical, `390 ms --fui-ease-surface`)
 * whenever `text` changes, without shifting surrounding controls.
 */
export function StatusTextSwap({
  text,
  className,
  style,
  "aria-live": ariaLive = "polite",
}: StatusTextSwapProps) {
  const [swapState, setSwapState] = useState<{ text: string; swapped: boolean }>({
    text,
    swapped: false,
  });

  if (swapState.text !== text) {
    setSwapState({ text, swapped: true });
  }

  const shouldAnimate = swapState.swapped || swapState.text !== text;

  return (
    <span
      className={className ? `fui-status-swap ${className}` : "fui-status-swap"}
      style={style}
      aria-live={ariaLive}
    >
      <span
        key={text}
        className={
          shouldAnimate
            ? "fui-status-swap-text fui-status-swap-text--enter fui-truncate"
            : "fui-status-swap-text fui-truncate"
        }
      >
        {text}
      </span>
    </span>
  );
}
