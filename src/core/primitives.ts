/**
 * Pure shared helpers, types, and SVG markup for `@fuzen/ui` stock primitives:
 * `Button`, `SegmentedControl`, `ToggleSwitch`, `RadioCardGroup`, `Input`/`Textarea`,
 * `Select` (1B custom popover), `ComboBox`/`MultiComboBox` (1D/2D/3C/3A), and `StickySaveBar`.
 */

import { isPlayingSlowed } from "./motion.js";

export type ButtonVariant = "primary" | "secondary" | "boxless" | "ghost" | "danger" | "success";

export type ButtonSize = "xs" | "sm" | "md" | "icon-sm" | "icon-md" | "icon-bare";

export type ButtonStatus = "idle" | "loading" | "confirmed";

export type ControlSize = "sm" | "md";

export const OVERLAY_EXIT_MS = 110;
export const CHIP_EXIT_MS = 175;
export const FIELD_SHAKE_MS = 280;

/**
 * Returns true when reduced motion is enabled either via an ancestor
 * `[data-fui-reduced-motion="true"]` attribute or the OS media query.
 */
export function isReducedMotionActive(node?: Element | null): boolean {
  if (node && typeof node.closest === "function" && node.closest('[data-fui-reduced-motion="true"]')) {
    return true;
  }
  if (
    typeof document !== "undefined" &&
    document.documentElement?.getAttribute("data-fui-reduced-motion") === "true"
  ) {
    return true;
  }
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }
  return false;
}

/**
 * Triggers the tight micro-shake animation (`±4 px`, `260 ms`) on a field wrapper or trigger.
 * Returns a cleanup callback to cancel the fallback removal timer.
 */
export function triggerElementShake(element: HTMLElement | null): () => void {
  if (!element || isReducedMotionActive(element)) return () => {};
  element.classList.remove("fui-shake");
  void element.offsetWidth;
  element.classList.add("fui-shake");

  let timer: ReturnType<typeof setTimeout> | null = null;
  const finish = () => {
    element.classList.remove("fui-shake");
    element.removeEventListener("animationend", finish);
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };
  element.addEventListener("animationend", finish);
  timer = setTimeout(() => {
    timer = null;
    // Slowed by a design tool: `animationend` finishes it instead.
    if (!isPlayingSlowed(element)) finish();
  }, FIELD_SHAKE_MS);
  return finish;
}

/** Shared drawn checkmark SVG (`stroke-dasharray: 24`) for confirm/copy animations. */
export const DRAWN_CHECK_SVG =
  '<svg class="fui-draw-check-svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path class="fui-draw-check-path" d="M20 6 9 17l-5-5"/></svg>';

export type StatusTone = "success" | "warning" | "error" | "neutral";

export interface StatusMessageAction {
  label: string;
  onClick: () => void;
  loading?: boolean;
  disabled?: boolean;
  tooltip?: string;
}

export type NavItemLayout = "sidebar" | "rail" | "topbar" | "bottom-tab";

export function resolveNavItemLayout(
  layout: NavItemLayout = "sidebar",
  collapsed = false,
): NavItemLayout {
  if (collapsed && layout === "sidebar") return "rail";
  return layout;
}

export interface SegmentedOption<T extends string = string> {
  value: T;
  label: string;
  disabled?: boolean;
  tooltip?: string;
}

export interface RadioCardOption<T extends string = string> {
  value: T;
  label: string;
  description?: string;
  disabled?: boolean;
}

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
  description?: string;
  disabled?: boolean;
}

export interface ComboBoxOption<T extends string = string> extends SelectOption<T> {
  group?: string;
}

export type ComboBoxChipPlacement = "below" | "inline";

export interface ComboBoxGhostMatch<T extends string = string> {
  option: ComboBoxOption<T>;
  rest: string;
}

export interface SelectMenuRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface SelectMenuPosition {
  left: number;
  top: number;
  width: number;
  maxHeight: number;
  side: "below" | "above";
}

export const SELECT_CHEVRON_SVG =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';

export const SELECT_CHECK_SVG =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';

export const SELECT_SEARCH_SVG =
  '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>';

export const COMBOBOX_CLEAR_SVG =
  '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';

export const COMBOBOX_PLUS_SVG =
  '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14"/><path d="M5 12h14"/></svg>';

export function isIconOnlyButtonSize(size?: ButtonSize): boolean {
  return size === "icon-sm" || size === "icon-md" || size === "icon-bare";
}

export function getButtonClassName(opts: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  active?: boolean;
  loading?: boolean;
  className?: string;
}): string {
  const variant: ButtonVariant = opts.variant ?? "secondary";
  const size: ButtonSize = opts.size ?? "md";
  const classes = ["fui-btn"];

  switch (variant) {
    case "primary":
      classes.push("fui-btn-primary");
      break;
    case "boxless":
      classes.push("fui-btn-boxless");
      break;
    case "ghost":
      classes.push("fui-btn-ghost");
      break;
    case "danger":
      classes.push("fui-btn-danger");
      break;
    case "success":
      classes.push("fui-btn-success");
      break;
    case "secondary":
    default:
      classes.push("fui-btn-secondary");
      break;
  }

  switch (size) {
    case "xs":
      classes.push("fui-btn-xs");
      break;
    case "sm":
      classes.push("fui-btn-sm");
      break;
    case "icon-sm":
      classes.push("fui-btn-icon");
      break;
    case "icon-md":
      classes.push("fui-btn-icon-md");
      break;
    case "icon-bare":
      classes.push("fui-btn-icon-bare");
      break;
    case "md":
    default:
      break;
  }

  if (opts.active) {
    classes.push("fui-btn-active");
  }
  if (opts.className) {
    classes.push(opts.className);
  }
  return classes.join(" ");
}

export function getNextEnabledIndex<T extends { disabled?: boolean }>(
  options: readonly T[],
  currentIndex: number,
  step: 1 | -1,
): number {
  const len = options.length;
  if (len === 0) return -1;
  let index = currentIndex;
  for (let i = 0; i < len; i += 1) {
    index = (index + step + len) % len;
    if (!options[index].disabled) {
      return index;
    }
  }
  return -1;
}

export function getEdgeEnabledIndex<T extends { disabled?: boolean }>(
  options: readonly T[],
  edge: "first" | "last",
): number {
  if (options.length === 0) return -1;
  if (edge === "first") {
    for (let i = 0; i < options.length; i += 1) {
      if (!options[i].disabled) return i;
    }
    return -1;
  }
  for (let i = options.length - 1; i >= 0; i -= 1) {
    if (!options[i].disabled) return i;
  }
  return -1;
}

export function filterSelectOptions<T extends string>(
  options: readonly SelectOption<T>[],
  query: string,
): readonly SelectOption<T>[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return options;
  return options.filter(
    (opt) =>
      opt.label.toLowerCase().includes(normalized) ||
      (opt.description ? opt.description.toLowerCase().includes(normalized) : false),
  );
}

export function findTypeaheadMatch<T extends string>(
  options: readonly SelectOption<T>[],
  query: string,
  startAfterIndex: number,
): number {
  const normalized = query.trim().toLowerCase();
  if (!normalized || options.length === 0) return -1;
  const len = options.length;
  for (let offset = 1; offset <= len; offset += 1) {
    const idx = (startAfterIndex + offset + len) % len;
    const opt = options[idx];
    if (!opt.disabled && opt.label.toLowerCase().startsWith(normalized)) {
      return idx;
    }
  }
  return -1;
}

export function computeSelectMenuPosition(
  triggerRect: SelectMenuRect,
  preferredHeight: number,
  viewport: { width: number; height: number },
  opts?: { gapPx?: number; edgePx?: number; maxHeight?: number },
): SelectMenuPosition {
  const gapPx = opts?.gapPx ?? 4;
  const edgePx = opts?.edgePx ?? 8;
  const maxHeight = opts?.maxHeight ?? 280;

  const width = Math.min(
    Math.max(triggerRect.width, 160),
    Math.max(120, viewport.width - edgePx * 2),
  );
  const spaceBelow = Math.max(0, viewport.height - triggerRect.bottom - gapPx - edgePx);
  const spaceAbove = Math.max(0, triggerRect.top - gapPx - edgePx);
  const side: "below" | "above" =
    spaceBelow >= Math.min(preferredHeight, maxHeight) || spaceBelow >= spaceAbove
      ? "below"
      : "above";
  const resolvedMaxHeight = Math.max(80, Math.min(maxHeight, side === "below" ? spaceBelow : spaceAbove));
  const renderedHeight = Math.min(preferredHeight, resolvedMaxHeight);
  const top =
    side === "below"
      ? Math.min(triggerRect.bottom + gapPx, Math.max(edgePx, viewport.height - renderedHeight - edgePx))
      : Math.max(edgePx, triggerRect.top - gapPx - renderedHeight);
  const left = Math.min(
    Math.max(triggerRect.left, edgePx),
    Math.max(edgePx, viewport.width - width - edgePx),
  );

  return { left, top, width, maxHeight: resolvedMaxHeight, side };
}

/**
 * Returns the viewport offset of the nearest fixed-position containing block around `portalTarget`
 * (e.g., an ancestor with `transform`, `filter`, `backdrop-filter`, `perspective`, or `contain`),
 * or `{ x: 0, y: 0 }` when `position: fixed` is viewport-relative.
 */
export function resolveFixedPortalOffset(portalTarget: HTMLElement | null | undefined): {
  x: number;
  y: number;
} {
  if (!portalTarget || typeof window === "undefined" || typeof window.getComputedStyle !== "function") {
    return { x: 0, y: 0 };
  }
  const doc = portalTarget.ownerDocument;
  let current: HTMLElement | null = portalTarget;
  while (current && current !== doc.body && current !== doc.documentElement) {
    const style = window.getComputedStyle(current);
    const hasTransform = Boolean(style.transform && style.transform !== "none");
    const hasFilter = Boolean(style.filter && style.filter !== "none");
    const backdropFilter = (style as CSSStyleDeclaration & { backdropFilter?: string }).backdropFilter;
    const hasBackdrop = Boolean(backdropFilter && backdropFilter !== "none");
    const hasPerspective = Boolean(style.perspective && style.perspective !== "none");
    const contain = style.contain ?? "";
    const hasContain =
      contain.includes("layout") ||
      contain.includes("paint") ||
      contain.includes("strict") ||
      contain.includes("content");
    if (hasTransform || hasFilter || hasBackdrop || hasPerspective || hasContain) {
      const rect = current.getBoundingClientRect();
      return { x: rect.left, y: rect.top };
    }
    current = current.parentElement;
  }
  return { x: 0, y: 0 };
}

export function resolveComboBoxDisplayLabel<T extends string>(
  options: readonly ComboBoxOption<T>[],
  value: T | null | undefined,
): string {
  if (value === null || value === undefined || value === "") return "";
  const match = options.find((opt) => opt.value === value);
  return match ? match.label : value;
}

export function filterComboBoxOptions<T extends string>(
  options: readonly ComboBoxOption<T>[],
  query: string,
  filterActive: boolean,
): readonly ComboBoxOption<T>[] {
  if (!filterActive) return options;
  const normalized = query.trim().toLowerCase();
  if (!normalized) return options;
  return options.filter(
    (opt) =>
      opt.label.toLowerCase().includes(normalized) ||
      (opt.description ? opt.description.toLowerCase().includes(normalized) : false) ||
      (opt.group ? opt.group.toLowerCase().includes(normalized) : false),
  );
}

export function findComboBoxGhostMatch<T extends string>(
  options: readonly ComboBoxOption<T>[],
  query: string,
  filterActive: boolean,
  excludedValues?: readonly string[],
): ComboBoxGhostMatch<T> | null {
  if (!filterActive || !query.trim()) return null;
  const lower = query.toLowerCase();
  const excludedSet = excludedValues
    ? new Set(excludedValues.map((v) => v.toLowerCase()))
    : null;
  for (const opt of options) {
    if (opt.disabled) continue;
    if (excludedSet && excludedSet.has(opt.value.toLowerCase())) continue;
    if (opt.label.length > query.length && opt.label.toLowerCase().startsWith(lower)) {
      return { option: opt, rest: opt.label.slice(query.length) };
    }
  }
  return null;
}

export function canCreateCustomComboValue<T extends string>(
  options: readonly ComboBoxOption<T>[],
  query: string,
  allowCustom: boolean,
  existingValues?: readonly string[],
): boolean {
  if (!allowCustom) return false;
  const trimmed = query.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  if (options.some((opt) => opt.label.toLowerCase() === lower || opt.value.toLowerCase() === lower)) {
    return false;
  }
  if (existingValues && existingValues.some((val) => val.toLowerCase() === lower)) {
    return false;
  }
  return true;
}

export function addUniqueComboValue(values: readonly string[], next: string): string[] {
  const trimmed = next.trim();
  if (!trimmed) return [...values];
  const lower = trimmed.toLowerCase();
  if (values.some((val) => val.toLowerCase() === lower)) {
    return [...values];
  }
  return [...values, trimmed];
}

/** The focus came from the keyboard, and not from a click. */
export function isKeyboardFocus(element: Element): boolean {
  return element.matches(":focus-visible");
}
