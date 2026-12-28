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
