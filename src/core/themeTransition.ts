/**
 * Shared `2C` Dramatic Iris reveal (`720 ms`, `2 px` Signature Fill leading rim,
 * `3B` Iris Reverse: Light expands outward from the trigger, Dark contracts Light back in)
 * and compositor-safe `1B` + `Option A` Half-Eclipse SVG markup for theme switches.
 */

export const THEME_TRANSITION_DURATION_MS = 720;
export const THEME_TRANSITION_EASING = "cubic-bezier(0.45, 0, 0.2, 1)";

export const THEME_MORPH_SVG_PATHS = {
  leftRays: "M12 2.2v2.1M4.93 4.93l1.48 1.48M2.2 12h2.1M4.93 19.07l1.48-1.48",
  rightRays: "M12 19.7v2.1M17.59 17.59l1.48 1.48M19.7 12h2.1M17.59 6.41l1.48-1.48",
} as const;

export interface ThemeTransitionOptions {
  /** Target theme polarity: `true` shrinks Light back into the origin (`3B`), `false` expands Light outward. */
  toDark?: boolean;
  /** Explicit override for the iris direction; defaults to `"auto"` (uses `toDark`). */
  direction?: "expand" | "shrink" | "auto";
  /** Animation duration in milliseconds (default `720`). */
  durationMs?: number;
  /** CSS easing curve (default `"cubic-bezier(0.45, 0, 0.2, 1)"`). */
  easing?: string;
  /** Draw a `2 px` Signature Fill leading rim along the iris edge (default `true`). */
  leadingRim?: boolean;
  /** Skip animation immediately when `true`. */
  reducedMotion?: boolean;
}

interface ActiveTransitionState {
  animation: Animation;
  rimAnimation: Animation | null;
  rimElement: HTMLDivElement | null;
  toDark: boolean;
}

let activeTransition: ActiveTransitionState | null = null;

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

function clearActiveTransition(state: ActiveTransitionState | null) {
  if (!state) return;
  state.rimElement?.remove();
  if (typeof document !== "undefined") {
    delete document.documentElement.dataset.fuiThemeTransition;
  }
  if (activeTransition === state) {
    activeTransition = null;
  }
}

/** Clears any tracked transition state (intended for tests and teardown). */
export function resetThemeTransitionState(): void {
  if (!activeTransition) return;
  const current = activeTransition;
  activeTransition = null;
  try {
    current.animation.cancel();
  } catch {
    // Ignore already-finished animations.
  }
  try {
    current.rimAnimation?.cancel();
  } catch {
    // Ignore already-finished animations.
  }
  current.rimElement?.remove();
  if (typeof document !== "undefined") {
    delete document.documentElement.dataset.fuiThemeTransition;
  }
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
};

type DocumentWithViewTransition = Document & {
  startViewTransition?: (callback: () => void) => ViewTransitionLike;
};

/**
 * Runs a `DESIGN.md` `2C` Dramatic Iris theme reveal anchored on `originEl`, using `3B` Iris Reverse
 * (Light expands outward, Dark shrinks Light back into the trigger). Rapid clicks reverse the live
 * circle animation mid-flight via `Animation.reverse()` instead of jumping or cancelling.
 */
export function runThemeTransition(
  originEl: HTMLElement | null | undefined,
  applyFn: () => void,
  options: ThemeTransitionOptions = {},
): void {
  if (typeof document === "undefined" || typeof window === "undefined") {
    applyFn();
    return;
  }

  const doc = document as DocumentWithViewTransition;
  if (prefersReducedMotion(options.reducedMotion) || typeof doc.startViewTransition !== "function") {
    applyFn();
    return;
  }

  if (activeTransition && activeTransition.animation.playState === "running") {
    applyFn();
    activeTransition.animation.reverse();
    activeTransition.rimAnimation?.reverse();
    activeTransition.toDark = !activeTransition.toDark;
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
  const toDark = Boolean(options.toDark);
  const isShrink = options.direction === "shrink" || (options.direction !== "expand" && toDark);

  if (isShrink) {
    document.documentElement.dataset.fuiThemeTransition = "shrink";
  } else {
    delete document.documentElement.dataset.fuiThemeTransition;
  }

  let transition: ViewTransitionLike;
  try {
    transition = doc.startViewTransition(() => {
      applyFn();
    });
  } catch {
    delete document.documentElement.dataset.fuiThemeTransition;
    applyFn();
    return;
  }

  let state: ActiveTransitionState | null = null;

  transition.ready
    .then(() => {
      const startClip = isShrink ? `circle(${radius}px at ${x}px ${y}px)` : `circle(0px at ${x}px ${y}px)`;
      const endClip = isShrink ? `circle(0px at ${x}px ${y}px)` : `circle(${radius}px at ${x}px ${y}px)`;
      const pseudoElement = isShrink ? "::view-transition-old(root)" : "::view-transition-new(root)";

      if (typeof document.documentElement.animate !== "function") return;

      const animation = document.documentElement.animate(
        { clipPath: [startClip, endClip] },
        { duration, easing, pseudoElement, fill: "forwards" },
      );

      let rimElement: HTMLDivElement | null = null;
      let rimAnimation: Animation | null = null;

      if (options.leadingRim !== false) {
        rimElement = document.createElement("div");
        rimElement.className = "fui-theme-transition-rim";
        rimElement.setAttribute("aria-hidden", "true");
        rimElement.style.left = `${x}px`;
        rimElement.style.top = `${y}px`;
        rimElement.style.width = `${radius * 2}px`;
        rimElement.style.height = `${radius * 2}px`;
        document.body.appendChild(rimElement);

        if (typeof rimElement.animate === "function") {
          rimAnimation = rimElement.animate(
            isShrink
              ? [
                  { transform: "translate(-50%, -50%) scale(1)", opacity: 0.2 },
                  { transform: "translate(-50%, -50%) scale(0.92)", opacity: 0.9, offset: 0.1 },
                  { transform: "translate(-50%, -50%) scale(0.06)", opacity: 0.9, offset: 0.9 },
                  { transform: "translate(-50%, -50%) scale(0)", opacity: 0 },
                ]
              : [
                  { transform: "translate(-50%, -50%) scale(0)", opacity: 0 },
                  { transform: "translate(-50%, -50%) scale(0.06)", opacity: 0.9, offset: 0.1 },
                  { transform: "translate(-50%, -50%) scale(0.92)", opacity: 0.9, offset: 0.9 },
                  { transform: "translate(-50%, -50%) scale(1)", opacity: 0.2 },
                ],
            { duration, easing, fill: "forwards" },
          );
        }
      }

      state = { animation, rimAnimation, rimElement, toDark };
      activeTransition = state;
    })
    .catch(() => {
      clearActiveTransition(state);
      delete document.documentElement.dataset.fuiThemeTransition;
    });

  transition.finished
    .finally(() => {
      clearActiveTransition(state);
    })
    .catch(() => {});
}
