import { useEffect, useId, useRef, useSyncExternalStore, type ReactNode } from "react";
import { THEME_MORPH_SVG_PATHS, runThemeTransition } from "../../core/themeTransition.js";
import {
  DEFAULT_THEME_BUTTON_LABELS,
  isWindowsDark,
  nextTheme,
  themeButtonLabel,
  watchWindowsDark,
  type ThemeButtonLabels,
  type ThemeChoice,
} from "../../core/titleBar.js";

export interface ThemeButtonProps {
  /** The theme picked, as the app saved it. */
  theme: ThemeChoice;
  /** Saves and applies the theme just picked. */
  onChange: (theme: ThemeChoice) => void | Promise<void>;
  /** Icons in place of the built-in morphing Sun, Moon, and Half-Eclipse Auto glyph. */
  icons?: Partial<Record<ThemeChoice, ReactNode>>;
  labels?: Partial<ThemeButtonLabels>;
  /** Enables the `2C` Dramatic Iris reveal with `2 px` Signature rim and `3B` reverse direction (default `true`). */
  animateReveal?: boolean;
}

function ThemeMorphGlyph({ maskId }: { maskId: string }) {
  return (
    <svg className="fui-theme-morph-svg" width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <mask id={maskId}>
          <rect x="0" y="0" width="24" height="24" fill="white" />
          <circle className="fui-theme-morph-mask" cx="16.5" cy="8" r="6.2" fill="black" />
        </mask>
      </defs>
      <circle className="fui-theme-morph-core" cx="12" cy="12" r="7.8" fill="currentColor" mask={`url(#${maskId})`} />
      <g className="fui-theme-morph-rays-left" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <path d={THEME_MORPH_SVG_PATHS.leftRays} />
      </g>
      <g className="fui-theme-morph-rays-right" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <path d={THEME_MORPH_SVG_PATHS.rightRays} />
      </g>
    </svg>
  );
}

/** A click switches between light and dark; a right-click, or the keyboard's menu key, goes back to Auto. */
export function ThemeButton({ theme, onChange, icons, labels, animateReveal = true }: ThemeButtonProps) {
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const pendingThemeRef = useRef<ThemeChoice | null>(null);
  const pickTokenRef = useRef(0);
  const lastKnownOsDarkRef = useRef<boolean | null>(null);
  const maskId = useId();
  const windowsDark = useSyncExternalStore(watchWindowsDark, isWindowsDark, () => false);
  const label = themeButtonLabel(theme, windowsDark, { ...DEFAULT_THEME_BUTTON_LABELS, ...labels });

  useEffect(() => {
    if (theme === "auto") {
      lastKnownOsDarkRef.current = windowsDark;
    }
  }, [theme, windowsDark]);

  const pick = (next: ThemeChoice) => {
    const activeChoice = pendingThemeRef.current ?? theme;
    if (next === activeChoice) return;
    if (animateReveal) {
      const token = ++pickTokenRef.current;
      pendingThemeRef.current = next;
      const fallbackToDark =
        next === "auto"
          ? theme === "auto"
            ? windowsDark
            : (lastKnownOsDarkRef.current ?? undefined)
          : undefined;
      runThemeTransition(buttonRef.current, () => onChange(next), {
        toDark: next === "auto" ? undefined : next === "dark",
        fallbackToDark,
        targetKey: next,
        onSettled: () => {
          if (pickTokenRef.current === token) {
            pendingThemeRef.current = null;
          }
        },
      });
    } else {
      pickTokenRef.current += 1;
      pendingThemeRef.current = null;
      void onChange(next);
    }
  };

  return (
    <button
      ref={buttonRef}
      type="button"
      className="fui-theme-button"
      aria-label={label}
      data-tooltip={label}
      data-theme-choice={theme}
      onClick={() => {
        const activeChoice = pendingThemeRef.current ?? theme;
        const osDark = theme === "auto" ? windowsDark : (lastKnownOsDarkRef.current ?? windowsDark);
        pick(nextTheme(activeChoice, osDark));
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        if ((pendingThemeRef.current ?? theme) !== "auto") pick("auto");
      }}
    >
      {icons?.[theme] ?? <ThemeMorphGlyph maskId={maskId} />}
    </button>
  );
}
