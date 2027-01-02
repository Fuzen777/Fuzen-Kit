import { useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import {
  ANIMATED_NUMBER_MS,
  ANIMATED_NUMBER_ROOM_MS,
  ANIMATED_NUMBER_STEP_MS,
  diffAnimatedNumberChars,
  isReducedMotion,
  isUnfinished,
  planDigitRoll,
  resolveNumberDirection,
  type DigitDiffSlot,
  type DigitRoll,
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

const SURFACE_EASING = "cubic-bezier(0.3, 0.6, 0.35, 1)";

function canAnimate(element: Element | null): element is HTMLElement {
  return element !== null && typeof element.animate === "function" && !isReducedMotion(element);
}

/** The height of a digit in the strip, which is the number's line. */
const DIGIT_EM = 1.25;

interface RunningRoll extends DigitRoll {
  delayMs: number;
}

/**
 * One digit. It is always there as plain text, which sets the size and can be copied. While it rolls, a strip of the
 * digits in between is drawn over its place.
 */
function RollingDigit({ digit, direction, place }: { digit: string; direction: NumberDirection; place: number }) {
  const [roll, setRoll] = useState<RunningRoll | null>(null);
  const columnRef = useRef<HTMLSpanElement>(null);
  const stripRef = useRef<HTMLSpanElement>(null);
  const shownDigit = useRef(digit);

  useLayoutEffect(() => {
    if (shownDigit.current === digit) return;
    const strip = stripRef.current;
    let position = Number(shownDigit.current);
    shownDigit.current = digit;
    if (!canAnimate(columnRef.current)) {
      setRoll(null);
      return;
    }
    // A digit that is still rolling goes on from where it is.
    if (strip && roll) {
      const style = getComputedStyle(strip);
      position = roll.to - new DOMMatrix(style.transform).m42 / (parseFloat(style.fontSize) * DIGIT_EM);
    }
    const next = planDigitRoll(position, Number(digit), direction);
    setRoll(next.from === next.to ? null : { ...next, delayMs: strip ? 0 : place * ANIMATED_NUMBER_STEP_MS });
  }, [digit, direction, place, roll]);

  useLayoutEffect(() => {
    const strip = stripRef.current;
    if (!roll || !strip) return undefined;
    // The new digit sits in the strip where the plain one is, so nothing shifts once the roll ends.
    const at = (position: number) => `translateY(${(roll.to - position) * DIGIT_EM}em)`;
    const blur = Math.min(2, Math.abs(roll.to - roll.from) * 0.35);
    const animation = strip.animate(
      [
        { transform: at(roll.from), filter: "blur(0)" },
        { filter: `blur(${blur}px)`, offset: 0.35 },
        { transform: at(roll.to), filter: "blur(0)" },
      ],
      { duration: ANIMATED_NUMBER_MS, delay: roll.delayMs, easing: SURFACE_EASING, fill: "both" },
    );
    animation.onfinish = () => setRoll((current) => (current === roll ? null : current));
    return () => animation.cancel();
  }, [roll]);

  return (
    <span ref={columnRef} className="fui-animated-digit" data-rolling={roll ? "true" : undefined}>
      <span className="fui-animated-digit-text">{digit}</span>
      {roll && (
        <span className="fui-animated-digit-window">
          <span ref={stripRef} className="fui-animated-digit-strip">
            {roll.digits.map((each, index) => (
              <span
                key={roll.lowest + index}
                data-digit={each}
                style={{ top: `${(roll.lowest + index - roll.to) * DIGIT_EM}em` }}
              />
            ))}
          </span>
        </span>
      )}
    </span>
  );
}

/** Lets a number get wider or narrower smoothly, so what is beside it slides instead of jumping. */
function useSmoothWidth(ref: RefObject<HTMLElement | null>, text: string, growsAtEnd: boolean) {
  const last = useRef<{ text: string; widthEm: number } | null>(null);
  const running = useRef<Animation | null>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || last.current?.text === text) return;
    const style = getComputedStyle(element);
    const fontSize = parseFloat(style.fontSize);
    const isRunning = isUnfinished(running.current);
    const before = isRunning ? parseFloat(style.width) : (last.current?.widthEm ?? NaN) * fontSize;
    running.current?.cancel();
    const width = parseFloat(style.width);
    last.current = { text, widthEm: width / fontSize };
    if (!(Math.abs(width - before) > 0.5) || !canAnimate(element)) return;
    const justifyContent = growsAtEnd ? "flex-start" : "flex-end";
    running.current = element.animate(
      [
        { width: `${before}px`, justifyContent },
        { width: `${width}px`, justifyContent },
      ],
      { duration: ANIMATED_NUMBER_ROOM_MS, easing: SURFACE_EASING },
    );
  }, [ref, text, growsAtEnd]);
}

/** A digit keeps its column, but a sign that takes a digit's place is a new one. */
const slotKey = (slot: DigitDiffSlot) => `${slot.columnKey}:${slot.isDigit ? "digit" : slot.char}`;

/**
 * Tabular number whose changed digits roll through those in between, like a counter: 2 to 7 passes 3, 4, 5 and 6.
 * The last digit starts first, and the room for a new one opens smoothly.
 */
export function AnimatedNumber({
  value,
  format,
  className,
  style,
  "aria-label": ariaLabel,
}: AnimatedNumberProps) {
  const rootRef = useRef<HTMLSpanElement>(null);
  const formatted = formatAnimatedValue(value, format);
  const [state, setState] = useState<AnimatedNumberState>(() => ({
    prevText: null,
    currentText: formatted,
    currentValue: value,
    direction: "up",
  }));

  if (state.currentText !== formatted) {
    setState({
      prevText: state.currentText,
      currentText: formatted,
      currentValue: value,
      direction: resolveNumberDirection(state.currentValue, value),
    });
  }

  const slots = diffAnimatedNumberChars(state.prevText, formatted);
  const before = state.prevText === null ? null : diffAnimatedNumberChars(null, state.prevText).map(slotKey);
  const startOf = (keys: string[]) => keys.filter((key) => /^(pre|int)-/.test(key)).join();
  const growsAtEnd = before !== null && startOf(before) === startOf(slots.map(slotKey));
  useSmoothWidth(rootRef, formatted, growsAtEnd);

  return (
    <span
      ref={rootRef}
      className={className ? `fui-animated-number ${className}` : "fui-animated-number"}
      style={style}
      aria-label={ariaLabel ?? formatted}
      data-dir={state.direction}
    >
      {slots.map((slot, index) => {
        const key = slotKey(slot);
        return (
          <span
            key={key}
            className="fui-animated-slot"
            data-column={slot.columnKey}
            data-changed={slot.changed ? "true" : undefined}
            data-new={before && !before.includes(key) ? "true" : undefined}
            aria-hidden="true"
          >
            {slot.isDigit ? (
              <RollingDigit
                digit={slot.char}
                direction={state.direction}
                place={slots.slice(index + 1).filter((after) => after.changed && after.isDigit).length}
              />
            ) : (
              slot.char
            )}
          </span>
        );
      })}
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
