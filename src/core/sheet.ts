/**
 * Bottom sheets: when a dialog turns into one, swiping it away, and staying above the phone's keyboard. Shared by the
 * React and vanilla dialogs.
 */
import { isReducedMotionActive } from "./primitives.js";

/** Dialogs turn into bottom sheets in windows narrower than this, unless the app picks another width. */
export const DEFAULT_SHEET_BELOW_PX = 640;

/** Let go past this much of the sheet's height, or this far down, and it closes. */
const DISMISS_PART = 0.25;
const DISMISS_MAX_PX = 140;
/** A quick flick closes it too, in pixels per millisecond. */
const FLICK_SPEED = 0.5;
const FLICK_MIN_PX = 24;
/** Speed is measured over the last moves only: a finger that stopped before leaving isn't flicking. */
const FLICK_WINDOW_MS = 100;
const DRAG_STARTS_PX = 4;

function sheetQuery(belowPx: number): MediaQueryList | null {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return null;
  return window.matchMedia(`(max-width: ${belowPx - 0.02}px)`);
}

/** Whether the window is narrow enough for dialogs to be bottom sheets. */
export function isSheetWidth(belowPx: number = DEFAULT_SHEET_BELOW_PX): boolean {
  return sheetQuery(belowPx)?.matches ?? false;
}

/** Calls `onChange` whenever `isSheetWidth` changes. Returns a function that stops it. */
export function watchSheetWidth(belowPx: number, onChange: () => void): () => void {
  const query = sheetQuery(belowPx);
  if (!query) return () => {};
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/** Whether a finger on `target` is free to pull the sheet, rather than scroll or drag something in it. */
function canPullFrom(target: EventTarget | null, sheet: HTMLElement): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest('input[type="range"], [role="slider"], [draggable="true"], [data-fui-no-swipe]')) {
    return false;
  }
  for (let node: Element | null = target; node && node !== sheet; node = node.parentElement) {
    if (node.scrollTop > 0) return false;
  }
  return true;
}

export interface SheetSwipeOptions {
  /** The sheet was swiped away. It springs back if it is still open afterwards, so the app can ask first. */
  onDismiss: () => void;
}

/**
 * Lets a finger pull `sheet` down to close it, from anywhere in it that isn't scrolled. Returns a function that stops it.
 * `--fui-sheet-drag` keeps how far it was pulled, for the closing animation to start there.
 */
export function attachSheetSwipe(sheet: HTMLElement, { onDismiss }: SheetSwipeOptions): () => void {
  let start: { x: number; y: number } | null = null;
  let moves: { y: number; at: number }[] = [];
  let pulled = 0;
  let dragging = false;

  const forget = () => {
    start = null;
    dragging = false;
    pulled = 0;
    moves = [];
  };

  const speedAt = (now: number): number => {
    const recent = moves.filter((move) => now - move.at <= FLICK_WINDOW_MS);
    const first = recent[0];
    const last = recent.at(-1);
    if (!first || !last || now <= first.at) return 0;
    return (last.y - first.y) / (now - first.at);
  };

  const onStart = (event: TouchEvent) => {
    forget();
    sheet.style.removeProperty("--fui-sheet-drag");
    const touch = event.touches[0];
    if (event.touches.length !== 1 || !touch || !canPullFrom(event.target, sheet)) return;
    start = { x: touch.clientX, y: touch.clientY };
    moves = [{ y: touch.clientY, at: event.timeStamp }];
  };

  const onMove = (event: TouchEvent) => {
    const touch = event.touches[0];
    if (!start || !touch) return;
    if (event.touches.length !== 1) {
      release(null);
      return;
    }
    const down = touch.clientY - start.y;
    if (!dragging && (down < 0 || Math.abs(touch.clientX - start.x) > down)) {
      start = null;
      return;
    }
    // From the first move, or the browser takes the finger to scroll and stops reporting it.
    if (event.cancelable) event.preventDefault();
    if (!dragging && down < DRAG_STARTS_PX) return;
    dragging = true;
    moves.push({ y: touch.clientY, at: event.timeStamp });
    pulled = Math.max(0, down);
    sheet.style.transition = "none";
    sheet.style.transform = `translateY(${pulled}px)`;
  };

  /** `endedAt` is null when the browser took the finger away. */
  const release = (endedAt: number | null) => {
    if (!dragging) {
      forget();
      return;
    }
    const far = pulled > Math.min(DISMISS_MAX_PX, sheet.offsetHeight * DISMISS_PART);
    const flicked = endedAt !== null && pulled > FLICK_MIN_PX && speedAt(endedAt) > FLICK_SPEED;
    const dismissed = endedAt !== null && (far || flicked);
    if (dismissed) sheet.style.setProperty("--fui-sheet-drag", `${pulled}px`);
    sheet.style.transition = isReducedMotionActive(sheet)
      ? "none"
      : "transform 200ms var(--fui-ease-surface)";
    sheet.style.removeProperty("transform");
    forget();
    if (dismissed) onDismiss();
  };

  const onEnd = (event: TouchEvent) => release(event.timeStamp);
  const onCancel = () => release(null);

  sheet.addEventListener("touchstart", onStart, { passive: true });
  sheet.addEventListener("touchmove", onMove, { passive: false });
  sheet.addEventListener("touchend", onEnd);
  sheet.addEventListener("touchcancel", onCancel);
  return () => {
    forget();
    for (const name of ["transform", "transition", "--fui-sheet-drag"]) sheet.style.removeProperty(name);
    sheet.removeEventListener("touchstart", onStart);
    sheet.removeEventListener("touchmove", onMove);
    sheet.removeEventListener("touchend", onEnd);
    sheet.removeEventListener("touchcancel", onCancel);
  };
}

/**
 * Keeps `--fui-keyboard-inset` on `backdrop` at the height the on-screen keyboard covers, so the sheet and its buttons
 * stay above it, and the field being typed in stays in view. Returns a function that stops it.
 */
export function watchKeyboardInset(backdrop: HTMLElement): () => void {
  const viewport = typeof window === "undefined" ? null : window.visualViewport;
  if (!viewport) return () => {};
  const sync = () => {
    // Pinching in shrinks it as well, without any keyboard.
    const covered = viewport.scale > 1.01 ? 0 : window.innerHeight - viewport.height - viewport.offsetTop;
    const inset = Math.max(0, Math.round(covered));
    const value = `${inset}px`;
    if (backdrop.style.getPropertyValue("--fui-keyboard-inset") === value) return;
    backdrop.style.setProperty("--fui-keyboard-inset", value);
    const field = document.activeElement;
    if (inset > 0 && field && backdrop.contains(field)) field.scrollIntoView?.({ block: "nearest" });
  };
  sync();
  viewport.addEventListener("resize", sync);
  viewport.addEventListener("scroll", sync);
  return () => {
    viewport.removeEventListener("resize", sync);
    viewport.removeEventListener("scroll", sync);
    backdrop.style.removeProperty("--fui-keyboard-inset");
  };
}
