/** Window transparency: the names, the slider's range, and the solid colors behind a theme change. */

import type { SegmentedOption } from "./primitives.js";

export type Backdrop = "solid" | "mica" | "micaAlt" | "acrylic";

/** The effects this version of Windows has (`crates/tauri-plugin-fuzen-backdrop`). */
export interface BackdropSupport {
  mica: boolean;
  micaAlt: boolean;
  acrylic: boolean;
}

/** Transparency Strength, in percent: 100 is the clearest setting that stays readable, 0 is nearly solid. */
export const DEFAULT_BACKDROP_STRENGTH = 80;

export function clampBackdropStrength(strength: number): number {
  return Number.isFinite(strength) ? Math.min(100, Math.max(0, Math.round(strength))) : DEFAULT_BACKDROP_STRENGTH;
}

/** What one theme shows behind the window. */
export interface BackdropChoice {
  backdrop: Backdrop;
  /** Transparency Strength, 0 to 100. */
  strength: number;
}

export type BackdropTheme = "dark" | "light";
export type BackdropChoices = Record<BackdropTheme, BackdropChoice>;

/** Goes under the setting's description, since switching the theme can change the effect. */
export const BACKDROP_PER_THEME_NOTE = "Saved separately for Dark and Light.";

/** Where the choices are kept, in the app's own `localStorage`. */
export const BACKDROP_STORAGE_KEY = "fuzen-ui-backdrop";

const EFFECTS: readonly unknown[] = ["mica", "micaAlt", "acrylic"] satisfies Backdrop[];
const choiceListeners = new Set<() => void>();
let choices: BackdropChoices | null = null;

function toChoice(value: unknown): BackdropChoice {
  const { backdrop, strength } = (value ?? {}) as Partial<BackdropChoice>;
  return {
    backdrop: EFFECTS.includes(backdrop) ? (backdrop as Backdrop) : "solid",
    strength: typeof strength === "number" ? clampBackdropStrength(strength) : DEFAULT_BACKDROP_STRENGTH,
  };
}

function readSavedChoices(): BackdropChoices | null {
  try {
    const saved = JSON.parse(window.localStorage.getItem(BACKDROP_STORAGE_KEY) ?? "null") as Partial<BackdropChoices> | null;
    return saved && typeof saved === "object" ? { dark: toChoice(saved.dark), light: toChoice(saved.light) } : null;
  } catch {
    return null;
  }
}

function keepChoices(next: BackdropChoices): void {
  choices = next;
  try {
    window.localStorage.setItem(BACKDROP_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Without storage, they last until the app closes.
  }
  for (const listener of choiceListeners) listener();
}

/** Each theme's effect and strength. Off in both until something is picked. */
export function getBackdropChoices(): BackdropChoices {
  choices ??= readSavedChoices() ?? { dark: toChoice(null), light: toChoice(null) };
  return choices;
}

/** Saves what `theme` shows, and leaves the other theme's choice alone. The app then calls `setBackdrop`. */
export function saveBackdropChoice(theme: BackdropTheme, choice: BackdropChoice): void {
  keepChoices({ ...getBackdropChoices(), [theme]: toChoice(choice) });
}

/**
 * Gives both themes the choice an app saved before each theme had its own. Does nothing once choices are saved here, so
 * an app can call it at every start, before `getBackdropChoices`.
 */
export function adoptBackdropChoice(previous: BackdropChoice): void {
  if (readSavedChoices()) return;
  keepChoices({ dark: toChoice(previous), light: toChoice(previous) });
}

/** Calls `listener` whenever a choice is saved. Returns what stops it. */
export function watchBackdropChoices(listener: () => void): () => void {
  choiceListeners.add(listener);
  return () => void choiceListeners.delete(listener);
}

/** Forgets the choices held in memory, so the next read comes from storage (for tests). */
export function resetBackdropChoices(): void {
  choices = null;
}

/** Off, then each effect Windows supports. */
export function backdropOptions(support: BackdropSupport | null | undefined): SegmentedOption<Backdrop>[] {
  const options: SegmentedOption<Backdrop>[] = [{ value: "solid", label: "Off" }];
  if (support?.mica) options.push({ value: "mica", label: "Mica" });
  if (support?.micaAlt) options.push({ value: "micaAlt", label: "Mica Alt" });
  if (support?.acrylic) options.push({ value: "acrylic", label: "Acrylic" });
  return options;
}

const REDUCED_TRANSPARENCY = "(prefers-reduced-transparency: reduce)";

/** Whether Windows' own Transparency Effects setting is off. */
export function isTransparencyReduced(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia(REDUCED_TRANSPARENCY).matches
    : false;
}

/** Calls `listener` whenever that setting changes. Returns what stops it. */
export function watchTransparencyReduced(listener: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
  const query = window.matchMedia(REDUCED_TRANSPARENCY);
  query.addEventListener?.("change", listener);
  return () => query.removeEventListener?.("change", listener);
}

/** The flat colors Windows itself shows in place of each effect, such as in a window that isn't focused. */
const FLAT_COLORS: Record<string, { dark: string; light: string }> = {
  mica: { dark: "#202020", light: "#f3f3f3" },
  micaAlt: { dark: "#202020", light: "#e8e8e8" },
  acrylic: { dark: "#545454", light: "#d3d3d3" },
  // Tsundoku's name for Acrylic.
  translucent: { dark: "#545454", light: "#d3d3d3" },
};

/** The flat stand-ins for the effect the page is drawn over, or `null` over none. */
export function backdropFlatColors(): { dark: string; light: string } | null {
  if (typeof document === "undefined") return null;
  const { fuiBackdrop, backdrop } = document.documentElement.dataset;
  return FLAT_COLORS[fuiBackdrop ?? backdrop ?? ""] ?? null;
}

/**
 * The same for the effect `theme` is about to show, which the window may not have switched to yet. Apps that don't save
 * their choices here show one effect in both themes.
 */
export function upcomingBackdropFlatColors(theme: BackdropTheme): { dark: string; light: string } | null {
  const saved = choices ?? readSavedChoices();
  if (!saved) return backdropFlatColors();
  return isTransparencyReduced() ? null : (FLAT_COLORS[saved[theme].backdrop] ?? null);
}
