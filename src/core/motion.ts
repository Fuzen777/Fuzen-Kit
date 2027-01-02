/**
 * Shared Motion Round 1/2/3 helpers — zero DOM dependencies for pure diff logic.
 */
import { MOTION_MS } from "./motionMs.js";

/** One digit of an AnimatedNumber rolling to its new value. */
export const ANIMATED_NUMBER_MS = 700;
/** The last digit that changes starts first, and each one on its left this much later. */
export const ANIMATED_NUMBER_STEP_MS = 60;
/** The room for a digit that wasn't there, or that goes. */
export const ANIMATED_NUMBER_ROOM_MS = MOTION_MS["fold-out"];
export const STATUS_TEXT_SWAP_MS = MOTION_MS.swap;
export const FLIP_REORDER_MS = MOTION_MS.move;

export interface HorizontalIndicatorRect {
  left: number;
  width: number;
}

export function isReducedMotion(el?: Element | null): boolean {
  if (typeof window === "undefined") return false;
  if (
    el &&
    typeof el.closest === "function" &&
    el.closest('[data-fui-reduced-motion="true"]')
  ) {
    return true;
  }
  if (document.documentElement?.getAttribute("data-fui-reduced-motion") === "true") {
    return true;
  }
  return Boolean(
    typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
}

/** Whether this animation has neither ended nor been cancelled. */
export function isUnfinished(animation: Animation | null): boolean {
  return animation !== null && animation.playState !== "finished" && animation.playState !== "idle";
}

/** Whether a design tool is playing this element's animations at another speed. Never the case in an app. */
export function isPlayingSlowed(el: Element): boolean {
  return (
    typeof el.getAnimations === "function" &&
    el.getAnimations().some((animation) => animation.playbackRate !== 1 && animation.playState === "running")
  );
}

/**
 * Measures an element's horizontal position and width relative to `root`'s padding box,
 * compensating for ancestor CSS scale transforms and falling back to an `offsetParent` walk
 * when bounding rects are zero (e.g. jsdom unit tests mocking `offsetLeft`/`offsetWidth`).
 */
export function measureHorizontalOffsetIn(
  el: HTMLElement,
  root: HTMLElement,
): HorizontalIndicatorRect | null {
  const elRect = el.getBoundingClientRect();
  const rootRect = root.getBoundingClientRect();
  if (elRect.width > 0 && rootRect.width > 0) {
    const scaleX =
      root.offsetWidth > 0 && Math.abs(rootRect.width - root.offsetWidth) > 1
        ? rootRect.width / root.offsetWidth
        : 1;
    return {
      left: (elRect.left - rootRect.left) / scaleX - root.clientLeft + root.scrollLeft,
      width: elRect.width / scaleX,
    };
  }

  if (el.offsetWidth <= 0) {
    return null;
  }

  let left = 0;
  let current: HTMLElement | null = el;
  while (current && current !== root) {
    left += current.offsetLeft;
    const parent = current.offsetParent as HTMLElement | null;
    if (parent && parent !== root) {
      left += parent.clientLeft;
    }
    current = parent;
  }
  return { left, width: el.offsetWidth };
}

export function captureFlipPositions(elements: Iterable<HTMLElement>): Map<HTMLElement, DOMRect> {
  const snapshot = new Map<HTMLElement, DOMRect>();
  for (const el of elements) {
    snapshot.set(el, el.getBoundingClientRect());
  }
  return snapshot;
}

/**
 * Plays a simultaneous FLIP reorder transition (`440 ms --fui-ease-surface`, zero stagger)
 * from a previous `captureFlipPositions` snapshot to each element's current layout rect.
 */
export function playFlipReorder(
  before: Map<HTMLElement, DOMRect>,
  opts: { durationMs?: number } = {},
): void {
  if (typeof window === "undefined") return;
  const durationMs = opts.durationMs ?? FLIP_REORDER_MS;
  const moved: Array<{ el: HTMLElement; dx: number; dy: number }> = [];

  for (const [el, prev] of before) {
    if (!el.isConnected) continue;
    if (isReducedMotion(el)) {
      return;
    }
    const next = el.getBoundingClientRect();
    const dx = prev.left - next.left;
    const dy = prev.top - next.top;
    if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
      moved.push({ el, dx, dy });
    }
  }

  if (moved.length === 0) return;

  for (const { el, dx, dy } of moved) {
    el.style.transition = "none";
    el.style.transform = `translate(${dx}px, ${dy}px)`;
  }

  // Flush layout once across all moved elements so transitions start simultaneously.
  void document.body.offsetHeight;

  for (const { el } of moved) {
    el.style.transition = `transform ${durationMs}ms var(--fui-ease-surface)`;
    el.style.transform = "translate(0px, 0px)";

    let timer: ReturnType<typeof setTimeout> | null = null;
    const cleanup = () => {
      el.style.transition = "";
      el.style.transform = "";
      el.removeEventListener("transitionend", cleanup);
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };
    el.addEventListener("transitionend", cleanup);
    timer = setTimeout(() => {
      timer = null;
      // Slowed by a design tool: `transitionend` cleans up instead.
      if (!isPlayingSlowed(el)) cleanup();
    }, durationMs + 40);
  }
}

export type NumberDirection = "up" | "down";

export interface DigitDiffSlot {
  /** Stable column identifier anchored at the decimal point (or end of string). */
  columnKey: string;
  char: string;
  isDigit: boolean;
  changed: boolean;
}

const DIGIT_RE = /^[0-9]$/;

export function isDigitChar(char: string): boolean {
  return DIGIT_RE.test(char);
}

/**
 * Best-effort numeric extraction for strings like "$1,234.50", "-42", or "88%".
 * Returns null for opaque labels or malformed strings.
 */
export function parseNumericValue(value: number | string | null | undefined): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  // Strip common currency/unit affixes and grouping commas/spaces while preserving sign & decimal.
  const normalized = trimmed
    .replace(/^[^\d+-]+/, "")
    .replace(/[^\d]+$/, "")
    .replace(/[,\s\u00a0\u202f]/g, "");
  if (!/^[+-]?\d+(?:\.\d+)?$/.test(normalized)) return null;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Whether the digits count up or down. Under zero, they count up as the number drops: -2 to -7. */
export function resolveNumberDirection(
  previous: number | string | null | undefined,
  next: number | string,
): NumberDirection {
  const prevNum = parseNumericValue(previous);
  const nextNum = parseNumericValue(next);
  if (prevNum !== null && nextNum !== null) {
    return Math.abs(nextNum) < Math.abs(prevNum) ? "down" : "up";
  }
  return "up";
}

function splitAtDecimal(text: string): {
  prefix: string;
  integer: string;
  decimalSep: string;
  fraction: string;
  suffix: string;
} {
  const firstDigit = text.search(/\d/);
  if (firstDigit === -1) {
    return { prefix: text, integer: "", decimalSep: "", fraction: "", suffix: "" };
  }
  let lastDigit = text.length - 1;
  while (lastDigit > firstDigit && !isDigitChar(text[lastDigit] ?? "")) {
    lastDigit -= 1;
  }
  const prefix = text.slice(0, firstDigit);
  const core = text.slice(firstDigit, lastDigit + 1);
  const suffix = text.slice(lastDigit + 1);

  const dotIndex = core.indexOf(".");
  if (dotIndex === -1) {
    return { prefix, integer: core, decimalSep: "", fraction: "", suffix };
  }
  return {
    prefix,
    integer: core.slice(0, dotIndex),
    decimalSep: ".",
    fraction: core.slice(dotIndex + 1),
    suffix,
  };
}

/**
 * Diffs two formatted numeric strings anchored at the decimal point (or end of the integer part)
 * so adding/removing leading digits only rolls changed columns rather than shifting every key.
 */
export function diffAnimatedNumberChars(
  previous: string | null,
  next: string,
): DigitDiffSlot[] {
  const nextParts = splitAtDecimal(next);
  const prevParts = previous !== null ? splitAtDecimal(previous) : null;

  const slots: DigitDiffSlot[] = [];

  // Prefix chars anchored from the right (next to the first digit).
  for (let i = 0; i < nextParts.prefix.length; i += 1) {
    const colFromRight = nextParts.prefix.length - 1 - i;
    const char = nextParts.prefix[i]!;
    const prevIdx = prevParts ? prevParts.prefix.length - 1 - colFromRight : -1;
    const prevChar = prevParts && prevIdx >= 0 ? prevParts.prefix[prevIdx] : undefined;
    slots.push({
      columnKey: `pre-${colFromRight}`,
      char,
      isDigit: false,
      changed: previous !== null && prevChar !== char,
    });
  }

  // Integer part anchored from the right (ones = int-0, tens = int-1, ...).
  for (let i = 0; i < nextParts.integer.length; i += 1) {
    const colFromRight = nextParts.integer.length - 1 - i;
    const char = nextParts.integer[i]!;
    const digit = isDigitChar(char);
    const prevIdx = prevParts ? prevParts.integer.length - 1 - colFromRight : -1;
    const prevChar = prevParts && prevIdx >= 0 ? prevParts.integer[prevIdx] : undefined;
    slots.push({
      columnKey: `int-${colFromRight}`,
      char,
      isDigit: digit,
      changed: previous !== null && digit && prevChar !== char,
    });
  }

  // Decimal separator.
  if (nextParts.decimalSep) {
    slots.push({
      columnKey: "dec",
      char: nextParts.decimalSep,
      isDigit: false,
      changed: false,
    });
  }

  // Fractional part anchored from the left (tenths = frac-0, hundredths = frac-1, ...).
  for (let i = 0; i < nextParts.fraction.length; i += 1) {
    const char = nextParts.fraction[i]!;
    const digit = isDigitChar(char);
    const prevChar = prevParts && i < prevParts.fraction.length ? prevParts.fraction[i] : undefined;
    slots.push({
      columnKey: `frac-${i}`,
      char,
      isDigit: digit,
      changed: previous !== null && digit && prevChar !== char,
    });
  }

  // Suffix chars anchored from the left.
  for (let i = 0; i < nextParts.suffix.length; i += 1) {
    const char = nextParts.suffix[i]!;
    const prevChar = prevParts && i < prevParts.suffix.length ? prevParts.suffix[i] : undefined;
    slots.push({
      columnKey: `suf-${i}`,
      char,
      isDigit: false,
      changed: previous !== null && prevChar !== char,
    });
  }

  return slots;
}

export interface DigitRoll {
  from: number;
  to: number;
  /** The digits it shows, from the lowest position to the highest. */
  digits: number[];
  /** The position of the first of `digits`. */
  lowest: number;
}

/**
 * The way of a digit to its new value, through those in between. A position is a digit that goes on counting past 9
 * or 0, so 8 to 1 going up is 8 to 11. `position` may be between two digits, for one that is still rolling.
 */
export function planDigitRoll(position: number, digit: number, direction: NumberDirection): DigitRoll {
  const from = position - Math.floor(position / 10) * 10;
  // A position read from the screen is never exact.
  const nearest = Math.round(from);
  const start = Math.abs(from - nearest) < 0.01 ? nearest : from;
  const first = direction === "up" ? Math.ceil(start) : Math.floor(start);
  const distance = direction === "up" ? (digit - first + 20) % 10 : (first - digit + 20) % 10;
  const to = direction === "up" ? first + distance : first - distance;
  const lowest = Math.floor(Math.min(start, to));
  const count = Math.ceil(Math.max(start, to)) - lowest + 1;
  return { from: start, to, lowest, digits: Array.from({ length: count }, (_, index) => (lowest + index + 20) % 10) };
}

/** How long `fui-skeleton-fade-out` takes in styles.css. */
export const SKELETON_EXIT_MS = MOTION_MS.move;

const STREAM_WORD_STEP_MS = 40;
const STREAM_SPREAD_MS = 400;

/** How long word `index` of `count` that arrived together waits, so they come in one after the other without falling behind. */
export function getStreamWordDelay(index: number, count: number): number {
  return Math.round(index * Math.min(STREAM_WORD_STEP_MS, STREAM_SPREAD_MS / count));
}
