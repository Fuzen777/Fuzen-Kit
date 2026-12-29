/**
 * Shared `2C` Dramatic Iris reveal (`720 ms`, `2 px` Signature Fill leading rim,
 * `3B` Iris Reverse: Light expands outward from the trigger, Dark contracts Light back in)
 * and compositor-safe `1B` + `Option A` Half-Eclipse SVG markup for theme switches.
 */

import { backdropFlatColors, upcomingBackdropFlatColors } from "./backdrop.js";
import { isDarkRgb, isWindowsDark, parseCssColor } from "./titleBar.js";

export const THEME_TRANSITION_DURATION_MS = 720;
export const THEME_TRANSITION_EASING = "cubic-bezier(0.45, 0, 0.2, 1)";

/** How long the window's Mica or Acrylic takes to come back through once the reveal is over. */
const BACKING_FADE_MS = 180;

/** How long Windows fades an effect between light and dark, so a reveal that was sent back hides that too. */
const WINDOW_FADE_MS = 260;

/** From the reveal's first frames to when they are surely on screen, whatever the display's refresh rate. */
const COVER_DELAY_MS = 80;

const SVG_NS = "http://www.w3.org/2000/svg";

export const THEME_MORPH_SVG_PATHS = {
  leftRays: "M12 2.2v2.1M4.93 4.93l1.48 1.48M2.2 12h2.1M4.93 19.07l1.48-1.48",
  rightRays: "M12 19.7v2.1M17.59 17.59l1.48 1.48M19.7 12h2.1M17.59 6.41l1.48-1.48",
} as const;

export interface ThemeTransitionOptions {
  /** Target theme polarity: `true` shrinks Light back into the origin (`3B`), `false` expands Light outward. Omit to auto-detect after `applyFn`. */
  toDark?: boolean;
  /** Polarity hint used only when redirecting an already-active transition mid-flight and `toDark` is omitted (e.g., RMB to Auto). */
  fallbackToDark?: boolean;
  /** Logical choice key (e.g. `"light"`, `"dark"`, `"auto"`) compared against the live DOM choice during mid-flight redirects. */
  targetKey?: string;
  /** Explicit override for the iris direction; defaults to `"auto"` (uses `toDark` or detected polarity). */
  direction?: "expand" | "shrink" | "auto";
  /** Animation duration in milliseconds (default `720`). */
  durationMs?: number;
  /** CSS easing curve (default `"cubic-bezier(0.45, 0, 0.2, 1)"`). */
  easing?: string;
  /** Draw a `2 px` Signature Fill leading rim along the iris edge (default `true`). */
  leadingRim?: boolean;
  /** Skip animation immediately when `true`. */
  reducedMotion?: boolean;
  /** Invoked once the transition finishes, is cancelled, or is bypassed. */
  onSettled?: () => void;
}

type ThemeApplyFn = () => void | Promise<void>;
type TransitionPhase = "preparing" | "running" | "finishing";

interface QueuedTransition {
  originEl: HTMLElement | null | undefined;
  applyFn: ThemeApplyFn;
  options: ThemeTransitionOptions;
}

interface ActiveTransitionState {
  phase: TransitionPhase;
  originEl: HTMLElement | null;
  onDocumentClick: ((event: MouseEvent) => void) | null;
  onDocumentContextMenu: ((event: MouseEvent) => void) | null;
  animation: Animation | null;
  rimAnimation: Animation | null;
  rimOpacityAnimation: Animation | null;
  /** Over Mica or Acrylic: what ends the solid backing after the reveal. */
  backingAnimations: Animation[];
  /** Whether the reveal is on screen, hiding what the window does behind the page. */
  covering: boolean;
  rimElement: HTMLDivElement | null;
  startDark: boolean;
  forwardTargetDark: boolean;
  liveDomKey: string;
  reversed: boolean;
  deferredApplyFn: ThemeApplyFn | null;
  appliedDeferred: boolean;
  queuedNext: QueuedTransition | null;
  /** Resolves once the page-wide transition freeze around a deferred commit has been lifted. */
  snapReleased: Promise<void> | null;
  onSettledCallbacks: Array<() => void>;
}

let activeTransition: ActiveTransitionState | null = null;
const coverWaiters: Array<() => void> = [];
let morphSnapToken = 0;
let transitionEpoch = 0;

function scheduleAfterFrames(count: number, fn: () => void): void {
  if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
    let remaining = count;
    const step = () => {
      remaining -= 1;
      if (remaining <= 0) {
        fn();
      } else {
        window.requestAnimationFrame(step);
      }
    };
    window.requestAnimationFrame(step);
    return;
  }
  setTimeout(fn, 0);
}

/** Longest wait for a reveal to cover the window, in case the app holds the reveal back until the window has changed. */
const COVER_WAIT_MS = 400;

/**
 * Resolves once a theme reveal that is starting covers the window, or at once when none is. Until then the old page is
 * still on screen, and changing the window's effect would flash through it.
 */
export function whenThemeRevealCovers(): Promise<void> {
  if (!activeTransition || activeTransition.covering) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, COVER_WAIT_MS);
    coverWaiters.push(() => {
      clearTimeout(timer);
      resolve();
    });
  });
}

function releaseCoverWaiters(): void {
  for (const release of coverWaiters.splice(0)) release();
}

function beginMorphSnap(): number {
  const token = ++morphSnapToken;
  if (typeof document !== "undefined") {
    document.documentElement.dataset.fuiThemeMorphSnap = "true";
  }
  return token;
}

/** Minimum time the page-wide transition freeze stays on, so the app has rendered the restored theme first. */
const MORPH_SNAP_MIN_MS = 100;

/**
 * Lifts the page-wide transition freeze once the restored theme has been rendered: after at least 2 frames and
 * `MORPH_SNAP_MIN_MS`, styles are flushed while transitions are still off, so nothing fades from the cancelled theme.
 */
function releaseMorphSnap(token: number): Promise<void> {
  return new Promise((resolve) => {
    let framesDone = false;
    let timeDone = false;
    const finish = () => {
      if (!framesDone || !timeDone) return;
      if (morphSnapToken === token && typeof document !== "undefined") {
        const root = document.documentElement;
        if (typeof window.getComputedStyle === "function") {
          // Flush pending style changes while transitions are still disabled.
          void window.getComputedStyle(document.body ?? root).backgroundColor;
          void root.offsetHeight;
        }
        delete root.dataset.fuiThemeMorphSnap;
      }
      resolve();
    };
    scheduleAfterFrames(2, () => {
      framesDone = true;
      finish();
    });
    setTimeout(() => {
      timeDone = true;
      finish();
    }, MORPH_SNAP_MIN_MS);
  });
}

function prefersReducedMotion(override?: boolean): boolean {
  if (override) return true;
  if (typeof document !== "undefined" && document.documentElement?.dataset.fuiReducedMotion === "true") {
    return true;
  }
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return (
    (typeof value === "object" || typeof value === "function") &&
    value !== null &&
    typeof (value as { then?: unknown }).then === "function"
  );
}

function detectDocumentDark(): boolean {
  const root = document.documentElement;
  const inlineScheme = root.style.colorScheme?.trim().toLowerCase();
  if (inlineScheme === "dark") return true;
  if (inlineScheme === "light") return false;

  const dataTheme = root.dataset.theme?.trim().toLowerCase();
  if (dataTheme === "dark") return true;
  if (dataTheme === "light") return false;

  if (typeof window.getComputedStyle === "function") {
    const computedScheme = window.getComputedStyle(root).colorScheme?.trim().toLowerCase();
    if (computedScheme === "dark") return true;
    if (computedScheme === "light") return false;

    const surfaceEl = document.body ?? root;
    const bg = window.getComputedStyle(surfaceEl).backgroundColor;
    const parsed = parseCssColor(bg);
    if (parsed && parsed.a >= 0.5) {
      return isDarkRgb(parsed.r, parsed.g, parsed.b);
    }
  }

  return isWindowsDark();
}

/** Longest wait for Windows' theme to show in the page once an app's own theme is taken off its window. */
const WINDOWS_THEME_WAIT_MS = 120;

/**
 * Resolves once the page reads another theme than `oldDark` from Windows, or after a short wait. An app that gives its
 * window the theme picked hides Windows' own from the page until it follows Windows again. Asked again and again, since
 * the page hears of no change while the reveal holds back its next frame.
 */
function windowsThemeLeaves(oldDark: boolean): Promise<void> {
  return new Promise((resolve) => {
    const started = performance.now();
    const ask = () => {
      if (isWindowsDark() !== oldDark || performance.now() - started >= WINDOWS_THEME_WAIT_MS) resolve();
      else setTimeout(ask, 8);
    };
    ask();
  });
}

function createRimOverlay(
  x: number,
  y: number,
  radius: number,
  viewW: number,
  viewH: number,
): {
  rimElement: HTMLDivElement;
  rimSvg: SVGSVGElement;
  rimCircle: SVGCircleElement;
} {
  const rimElement = document.createElement("div");
  rimElement.className = "fui-theme-transition-rim";
  rimElement.setAttribute("aria-hidden", "true");

  const rimSvg = document.createElementNS(SVG_NS, "svg");
  rimSvg.setAttribute("class", "fui-theme-transition-rim-svg");
  rimSvg.setAttribute("viewBox", `0 0 ${viewW} ${viewH}`);
  rimSvg.setAttribute("preserveAspectRatio", "none");
  rimSvg.setAttribute("aria-hidden", "true");

  const rimCircle = document.createElementNS(SVG_NS, "circle");
  rimCircle.setAttribute("class", "fui-theme-transition-rim-circle");
  rimCircle.setAttribute("cx", String(x));
  rimCircle.setAttribute("cy", String(y));
  rimCircle.setAttribute("r", String(radius));
  rimCircle.style.transformOrigin = `${x}px ${y}px`;

  rimSvg.appendChild(rimCircle);
  rimElement.appendChild(rimSvg);
  return { rimElement, rimSvg, rimCircle };
}

function commitDeferredApply(state: ActiveTransitionState): Promise<void> | null {
  if (state.appliedDeferred || !state.deferredApplyFn) return null;
  state.appliedDeferred = true;
  const apply = state.deferredApplyFn;
  state.deferredApplyFn = null;
  const snapToken = beginMorphSnap();
  let released: Promise<void>;
  try {
    const result = apply();
    released = isThenable(result)
      ? Promise.resolve(result)
          .catch(() => {})
          .then(() => releaseMorphSnap(snapToken))
      : releaseMorphSnap(snapToken);
  } catch {
    // Keep teardown reliable even if the caller's callback throws.
    released = releaseMorphSnap(snapToken);
  }
  state.snapReleased = released;
  return released;
}

function notifySettled(state: ActiveTransitionState): void {
  const callbacks = state.onSettledCallbacks.splice(0);
  for (const cb of callbacks) {
    try {
      cb();
    } catch {
      // Ignore listener errors during teardown.
    }
  }
}

/**
 * Over Mica or Acrylic, both pictures of the page are translucent, so one would show through the other, and Windows
 * changes the effect, or its tint, all at once. Each gets the flat color of its side behind it while the reveal plays.
 * A side without an effect is opaque and needs none.
 */
function setBacking(oldFlat: ReturnType<typeof backdropFlatColors>, oldDark: boolean, newDark: boolean): void {
  const newFlat = upcomingBackdropFlatColors(newDark ? "dark" : "light");
  const { style } = document.documentElement;
  if (oldFlat) style.setProperty("--fui-theme-backing-old", oldDark ? oldFlat.dark : oldFlat.light);
  if (newFlat) style.setProperty("--fui-theme-backing-new", newDark ? newFlat.dark : newFlat.light);
}

function clearBacking(): void {
  document.documentElement.style.removeProperty("--fui-theme-backing-old");
  document.documentElement.style.removeProperty("--fui-theme-backing-new");
}

function cancelBackingAnimations(state: ActiveTransitionState): void {
  for (const animation of state.backingAnimations.splice(0)) {
    try {
      animation.cancel();
    } catch {
      // Ignore already-finished animations.
    }
  }
}

/**
 * After a redirected reveal, whose own fade was cancelled: keeps the picture on top until the window has caught up, then
 * lets the effect back through it. The view transition lasts as long as these animations do.
 */
function fadeBackingAfterRedirect(state: ActiveTransitionState): void {
  const root = document.documentElement;
  const side = (name: "old" | "new") => ({
    color: root.style.getPropertyValue(`--fui-theme-backing-${name}`),
    pseudoElement: `::view-transition-${name}(root)`,
  });
  const [top, under] = state.reversed ? [side("old"), side("new")] : [side("new"), side("old")];
  if (!top.color && !under.color) return;
  const delay = state.reversed ? WINDOW_FADE_MS : 0;
  state.backingAnimations.push(
    root.animate(
      { opacity: [0, 0] },
      { duration: delay + BACKING_FADE_MS, pseudoElement: under.pseudoElement, fill: "both" },
    ),
    root.animate(
      { backgroundColor: [top.color || "transparent", "transparent"] },
      { delay, duration: BACKING_FADE_MS, pseudoElement: top.pseudoElement, fill: "both" },
    ),
  );
}

function cancelAnimations(state: ActiveTransitionState): void {
  cancelBackingAnimations(state);
  try {
    state.animation?.cancel();
  } catch {
    // Ignore already-finished animations.
  }
  try {
    state.rimAnimation?.cancel();
  } catch {
    // Ignore already-finished animations.
  }
  try {
    state.rimOpacityAnimation?.cancel();
  } catch {
    // Ignore already-finished animations.
  }
}

function detachInputForwarders(state: ActiveTransitionState): void {
  if (typeof document === "undefined") return;
  if (state.onDocumentClick) {
    document.removeEventListener("click", state.onDocumentClick, true);
    state.onDocumentClick = null;
  }
  if (state.onDocumentContextMenu) {
    document.removeEventListener("contextmenu", state.onDocumentContextMenu, true);
    state.onDocumentContextMenu = null;
  }
}

function clearActiveTransition(state: ActiveTransitionState | null): void {
  if (!state) return;
  detachInputForwarders(state);
  commitDeferredApply(state);
  cancelAnimations(state);
  state.rimElement?.remove();
  if (typeof document !== "undefined") {
    delete document.documentElement.dataset.fuiThemeTransition;
    clearBacking();
  }
  const queued = state.queuedNext;
  state.queuedNext = null;
  if (activeTransition === state) {
    activeTransition = null;
    releaseCoverWaiters();
  }
  notifySettled(state);
  if (queued) {
    const epoch = transitionEpoch;
    // Start the queued switch only once the freeze around a deferred commit has lifted, so its own morph plays.
    const launch = () => {
      scheduleAfterFrames(1, () => {
        if (epoch === transitionEpoch) {
          runThemeTransition(queued.originEl, queued.applyFn, queued.options);
        }
      });
    };
    if (state.snapReleased) {
      void state.snapReleased.then(launch);
    } else {
      launch();
    }
  }
}

/** Clears any tracked transition state (intended for tests and teardown). */
export function resetThemeTransitionState(): void {
  morphSnapToken += 1;
  transitionEpoch += 1;
  if (typeof document !== "undefined") {
    delete document.documentElement.dataset.fuiThemeMorphSnap;
  }
  if (!activeTransition) return;
  const current = activeTransition;
  activeTransition = null;
  releaseCoverWaiters();
  detachInputForwarders(current);
  current.deferredApplyFn = null;
  current.appliedDeferred = true;
  if (current.queuedNext?.options.onSettled) {
    current.onSettledCallbacks.push(current.queuedNext.options.onSettled);
  }
  current.queuedNext = null;
  cancelAnimations(current);
  current.rimElement?.remove();
  if (typeof document !== "undefined") {
    delete document.documentElement.dataset.fuiThemeTransition;
    clearBacking();
  }
  notifySettled(current);
}

/** Builds the compositor-safe `1B` + `Option A` Sun ⇄ Moon ⇄ Half-Eclipse SVG markup. */
export function createThemeMorphSvgMarkup(maskId: string, size = 16): string {
  return [
    `<svg class="fui-theme-morph-svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" aria-hidden="true">`,
    `<defs><mask id="${maskId}">`,
    `<rect x="0" y="0" width="24" height="24" fill="white" />`,
    `<circle class="fui-theme-morph-mask" cx="16.5" cy="8" r="6.2" fill="black" />`,
    `</mask></defs>`,
    `<circle class="fui-theme-morph-core" cx="12" cy="12" r="7.8" fill="currentColor" mask="url(#${maskId})" />`,
    `<g class="fui-theme-morph-rays-left" stroke="currentColor" stroke-width="2" stroke-linecap="round">`,
    `<path d="${THEME_MORPH_SVG_PATHS.leftRays}" />`,
    `</g>`,
    `<g class="fui-theme-morph-rays-right" stroke="currentColor" stroke-width="2" stroke-linecap="round">`,
    `<path d="${THEME_MORPH_SVG_PATHS.rightRays}" />`,
    `</g>`,
    `</svg>`,
  ].join("");
}

type ViewTransitionLike = {
  ready: Promise<unknown>;
  finished: Promise<unknown>;
  skipTransition?: () => void;
};

type DocumentWithViewTransition = Document & {
  startViewTransition?: (callback: () => void | Promise<void>) => ViewTransitionLike;
};

function runBypassed(applyFn: ThemeApplyFn, onSettled?: () => void): void {
  const result = applyFn();
  if (isThenable(result)) {
    Promise.resolve(result)
      .catch(() => {})
      .finally(() => onSettled?.());
  } else {
    onSettled?.();
  }
}

/**
 * Runs a `DESIGN.md` `2C` Dramatic Iris theme reveal anchored on `originEl`, using `3B` Iris Reverse
 * (Light expands outward, Dark shrinks Light back into the trigger). Rapid clicks reverse the live
 * circle animation mid-flight via `Animation.reverse()` without mutating the live DOM until finish.
 */
export function runThemeTransition(
  originEl: HTMLElement | null | undefined,
  applyFn: ThemeApplyFn,
  options: ThemeTransitionOptions = {},
): void {
  if (typeof document === "undefined" || typeof window === "undefined") {
    runBypassed(applyFn, options.onSettled);
    return;
  }

  const doc = document as DocumentWithViewTransition;
  if (prefersReducedMotion(options.reducedMotion) || typeof doc.startViewTransition !== "function") {
    runBypassed(applyFn, options.onSettled);
    return;
  }

  if (activeTransition) {
    const state = activeTransition;
    const isAnimRunning = state.phase === "running" && state.animation?.playState === "running";
    if (state.phase === "preparing" || isAnimRunning) {
      const currentHeadingDark = state.reversed ? state.startDark : state.forwardTargetDark;
      const requestedDark =
        typeof options.toDark === "boolean"
          ? options.toDark
          : typeof options.fallbackToDark === "boolean"
            ? options.fallbackToDark
            : currentHeadingDark;
      if (requestedDark !== currentHeadingDark) {
        state.reversed = !state.reversed;
        if (isAnimRunning) {
          state.animation?.reverse();
          state.rimAnimation?.reverse();
          state.rimOpacityAnimation?.reverse();
          // Going back, the old picture stays on top to the end, so its backing has to stay too.
          cancelBackingAnimations(state);
        }
      }
      const nextKey = options.targetKey ?? String(requestedDark);
      state.deferredApplyFn = !state.reversed && nextKey === state.liveDomKey ? null : applyFn;
      if (options.onSettled) {
        state.onSettledCallbacks.push(options.onSettled);
      }
      return;
    }

    state.phase = "finishing";
    if (state.queuedNext?.options.onSettled) {
      state.onSettledCallbacks.push(state.queuedNext.options.onSettled);
    }
    state.queuedNext = { originEl, applyFn, options };
    return;
  }

  const rect = originEl?.getBoundingClientRect();
  const viewW = window.innerWidth || document.documentElement.clientWidth || 1280;
  const viewH = window.innerHeight || document.documentElement.clientHeight || 720;
  const x = rect ? rect.left + rect.width / 2 : viewW - 60;
  const y = rect ? rect.top + rect.height / 2 : 24;
  const radius = Math.hypot(Math.max(x, viewW - x), Math.max(y, viewH - y));

  const duration = options.durationMs ?? THEME_TRANSITION_DURATION_MS;
  const easing = options.easing ?? THEME_TRANSITION_EASING;
  const beforeDark = detectDocumentDark();
  // Read now: the app may already show the next theme's effect by the time its own theme is applied.
  const beforeFlat = backdropFlatColors();
  const initialForwardTargetDark =
    typeof options.toDark === "boolean"
      ? options.toDark
      : typeof options.fallbackToDark === "boolean"
        ? options.fallbackToDark
        : !beforeDark;
  const state: ActiveTransitionState = {
    phase: "preparing",
    originEl: originEl ?? null,
    onDocumentClick: null,
    onDocumentContextMenu: null,
    animation: null,
    rimAnimation: null,
    rimOpacityAnimation: null,
    backingAnimations: [],
    covering: false,
    rimElement: null,
    startDark: beforeDark,
    forwardTargetDark: initialForwardTargetDark,
    liveDomKey: options.targetKey ?? String(initialForwardTargetDark),
    reversed: false,
    deferredApplyFn: null,
    appliedDeferred: false,
    queuedNext: null,
    snapReleased: null,
    onSettledCallbacks: options.onSettled ? [options.onSettled] : [],
  };
  let rimSvg: SVGSVGElement | null = null;
  let rimCircle: SVGCircleElement | null = null;
  let isShrink = false;
  let skipped = false;

  // An app may only redraw its page after `applyFn`, so for Auto a page that looks the same proves nothing: Windows does.
  const asksWindows = () =>
    options.toDark === undefined && options.targetKey === "auto" && detectDocumentDark() === beforeDark;
  const afterApply = (): Promise<void> | undefined => {
    if (asksWindows() && options.fallbackToDark !== beforeDark && isWindowsDark() === beforeDark) {
      return windowsThemeLeaves(beforeDark).then(finalizeDomAfterApply);
    }
    finalizeDomAfterApply();
    return undefined;
  };

  const finalizeDomAfterApply = () => {
    const resolvedToDark =
      typeof options.toDark === "boolean" ? options.toDark : asksWindows() ? isWindowsDark() : detectDocumentDark();
    state.forwardTargetDark = resolvedToDark;
    state.liveDomKey = options.targetKey ?? String(resolvedToDark);
    setBacking(beforeFlat, beforeDark, resolvedToDark);
    if (options.toDark === undefined && resolvedToDark === beforeDark) {
      skipped = true;
      delete document.documentElement.dataset.fuiThemeTransition;
      return;
    }

    isShrink = options.direction === "shrink" || (options.direction !== "expand" && resolvedToDark);
    if (isShrink) {
      document.documentElement.dataset.fuiThemeTransition = "shrink";
    } else {
      delete document.documentElement.dataset.fuiThemeTransition;
    }

    if (options.leadingRim !== false) {
      const overlay = createRimOverlay(x, y, radius, viewW, viewH);
      state.rimElement = overlay.rimElement;
      rimSvg = overlay.rimSvg;
      rimCircle = overlay.rimCircle;
      document.body.appendChild(overlay.rimElement);
    }
  };

  if (typeof options.toDark === "boolean") {
    const predictedShrink = options.direction === "shrink" || (options.direction !== "expand" && options.toDark);
    if (predictedShrink) {
      document.documentElement.dataset.fuiThemeTransition = "shrink";
    } else {
      delete document.documentElement.dataset.fuiThemeTransition;
    }
  }

  let transition: ViewTransitionLike;
  try {
    transition = doc.startViewTransition(() => {
      const result = applyFn();
      if (isThenable(result)) {
        return Promise.resolve(result).then(afterApply);
      }
      return afterApply();
    });
  } catch {
    delete document.documentElement.dataset.fuiThemeTransition;
    runBypassed(applyFn, options.onSettled);
    return;
  }

  activeTransition = state;

  // Chromium routes hit-testing to <html> while a root view transition is active; forward clicks
  // and contextmenu events landing inside the trigger button's box so rapid clicks reverse the
  // live iris and mid-animation RMB switches cleanly to Auto instead of spawning the browser menu.
  if (state.originEl) {
    let isForwarding = false;
    const isInsideOrigin = (event: MouseEvent): boolean => {
      if (isForwarding || activeTransition !== state || !state.originEl) return false;
      if (typeof Node !== "undefined" && event.target instanceof Node && state.originEl.contains(event.target)) {
        return false;
      }
      const r = state.originEl.getBoundingClientRect();
      return (
        event.clientX >= r.left &&
        event.clientX <= r.right &&
        event.clientY >= r.top &&
        event.clientY <= r.bottom
      );
    };

    const onDocumentClick = (event: MouseEvent) => {
      if (!isInsideOrigin(event) || !state.originEl) return;
      event.preventDefault();
      event.stopPropagation();
      isForwarding = true;
      try {
        state.originEl.click();
      } finally {
        isForwarding = false;
      }
    };

    const onDocumentContextMenu = (event: MouseEvent) => {
      if (!isInsideOrigin(event) || !state.originEl) return;
      event.preventDefault();
      event.stopPropagation();
      isForwarding = true;
      try {
        state.originEl.dispatchEvent(
          new MouseEvent("contextmenu", {
            bubbles: true,
            cancelable: true,
            clientX: event.clientX,
            clientY: event.clientY,
            button: 2,
          }),
        );
      } finally {
        isForwarding = false;
      }
    };

    state.onDocumentClick = onDocumentClick;
    state.onDocumentContextMenu = onDocumentContextMenu;
    document.addEventListener("click", onDocumentClick, true);
    document.addEventListener("contextmenu", onDocumentContextMenu, true);
  }

  transition.ready
    .then(() => {
      if (activeTransition !== state) return;
      if (skipped || state.reversed) {
        transition.skipTransition?.();
        clearActiveTransition(state);
        return;
      }

      setTimeout(() => {
        if (activeTransition !== state) return;
        state.covering = true;
        releaseCoverWaiters();
      }, COVER_DELAY_MS);

      const startClip = isShrink ? `circle(${radius}px at ${x}px ${y}px)` : `circle(0px at ${x}px ${y}px)`;
      const endClip = isShrink ? `circle(0px at ${x}px ${y}px)` : `circle(${radius}px at ${x}px ${y}px)`;
      const pseudoElement = isShrink ? "::view-transition-old(root)" : "::view-transition-new(root)";

      if (typeof document.documentElement.animate !== "function") return;

      const animation = document.documentElement.animate(
        { clipPath: [startClip, endClip] },
        { duration, easing, pseudoElement, fill: "both" },
      );
      animation.onfinish = () => {
        state.phase = "finishing";
        if (state.backingAnimations.length === 0) fadeBackingAfterRedirect(state);
        commitDeferredApply(state);
      };
      state.animation = animation;
      state.phase = "running";

      const newBacking = document.documentElement.style.getPropertyValue("--fui-theme-backing-new");
      if (newBacking) {
        if (!isShrink) {
          // The old picture is still whole under the new one.
          state.backingAnimations.push(
            document.documentElement.animate(
              { opacity: [0, 0] },
              { delay: duration, duration: BACKING_FADE_MS, pseudoElement: "::view-transition-old(root)", fill: "forwards" },
            ),
          );
        }
        state.backingAnimations.push(
          document.documentElement.animate(
            { backgroundColor: [newBacking, "transparent"] },
            { delay: duration, duration: BACKING_FADE_MS, pseudoElement: "::view-transition-new(root)", fill: "both" },
          ),
        );
      }

      if (rimCircle && typeof rimCircle.animate === "function") {
        state.rimAnimation = rimCircle.animate(
          [
            { transform: isShrink ? "scale(1)" : "scale(0)" },
            { transform: isShrink ? "scale(0)" : "scale(1)" },
          ],
          { duration, easing, fill: "both" },
        );
      }

      if (rimSvg && typeof rimSvg.animate === "function") {
        state.rimOpacityAnimation = rimSvg.animate(
          [
            { opacity: 0 },
            { opacity: 0.92, offset: 0.07 },
            { opacity: 0.92, offset: 0.93 },
            { opacity: 0 },
          ],
          { duration, easing: "linear", fill: "both" },
        );
      }
    })
    .catch(() => {
      clearActiveTransition(state);
    });

  transition.finished
    .finally(() => {
      clearActiveTransition(state);
    })
    .catch(() => {});
}
