/**
 * Pure focus-management and sizing helpers for `Modal` / `ConfirmDialog`.
 */
import { MOTION_MARGIN_MS, MOTION_MS } from "./motionMs.js";

export type ModalSize = "sm" | "md" | "lg";

const FOCUSABLE_SELECTOR = [
  'a[href]:not([tabindex="-1"])',
  'button:not(:disabled):not([tabindex="-1"])',
  'input:not(:disabled):not([type="hidden"]):not([tabindex="-1"])',
  'select:not(:disabled):not([tabindex="-1"])',
  'textarea:not(:disabled):not([tabindex="-1"])',
  '[contenteditable="true"]:not([tabindex="-1"])',
  '[tabindex]:not([tabindex="-1"])',
].join(", ");

const PRIMARY_FIELD_SELECTOR = [
  'input:not(:disabled):not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([tabindex="-1"])',
  'textarea:not(:disabled):not([tabindex="-1"])',
  '[contenteditable="true"]:not([tabindex="-1"])',
].join(", ");

function isVisibleFocusable(element: HTMLElement): boolean {
  if (element.hidden) return false;
  if (element.getAttribute("aria-hidden") === "true") return false;
  if (element.closest("[hidden]")) return false;
  return true;
}

/** Returns all keyboard-focusable elements inside `container` in DOM order. */
export function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const nodes = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    isVisibleFocusable,
  );
  nodes.sort((a, b) => {
    if (a === b) return 0;
    const pos = a.compareDocumentPosition(b);
    return pos & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
  });
  return nodes;
}

/**
 * Focuses the initial target when a modal opens:
 * 1. When `autoFocus` is `false`, focuses `modalEl` itself.
 * 2. Explicit `initialFocus` element or CSS selector.
 * 3. First enabled primary text field inside `.fui-modal-body` (per `DESIGN.md › Forms › Auto-focus on open`).
 * 4. Primary button (`[data-fui-modal-primary="true"]`), first focusable element, or `modalEl`.
 */
export function focusModalInitialTarget(
  modalEl: HTMLElement,
  options: {
    initialFocus?: HTMLElement | string | null;
    autoFocus?: boolean;
  } = {},
): HTMLElement {
  if (options.autoFocus === false) {
    modalEl.focus({ preventScroll: true });
    return modalEl;
  }

  if (options.initialFocus) {
    const explicit =
      typeof options.initialFocus === "string"
        ? modalEl.querySelector<HTMLElement>(options.initialFocus)
        : options.initialFocus;
    if (explicit && isVisibleFocusable(explicit)) {
      explicit.focus({ preventScroll: true });
      return explicit;
    }
  }

  const body = modalEl.querySelector<HTMLElement>(".fui-modal-body") ?? modalEl;
  const primaryField = Array.from(body.querySelectorAll<HTMLElement>(PRIMARY_FIELD_SELECTOR)).find(
    isVisibleFocusable,
  );
  if (primaryField) {
    primaryField.focus({ preventScroll: true });
    return primaryField;
  }

  const primaryBtn = modalEl.querySelector<HTMLElement>(
    '[data-fui-modal-primary="true"]:not(:disabled)',
  );
  if (primaryBtn && isVisibleFocusable(primaryBtn)) {
    primaryBtn.focus({ preventScroll: true });
    return primaryBtn;
  }

  const focusables = getFocusableElements(modalEl);
  const first = focusables[0] ?? modalEl;
  first.focus({ preventScroll: true });
  return first;
}

/** Traps `Tab` / `Shift+Tab` keyboard focus inside `container`. */
export function trapFocusInContainer(event: KeyboardEvent, container: HTMLElement): void {
  if (event.key !== "Tab") return;
  const focusables = getFocusableElements(container);
  if (focusables.length === 0) {
    event.preventDefault();
    container.focus({ preventScroll: true });
    return;
  }
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  const active = container.ownerDocument.activeElement as HTMLElement | null;

  if (event.shiftKey) {
    if (!active || active === first || !container.contains(active)) {
      event.preventDefault();
      last.focus();
    }
  } else if (!active || active === last || !container.contains(active)) {
    event.preventDefault();
    first.focus();
  }
}

export const MODAL_EXIT_MS = MOTION_MS["dialog-out"] + MOTION_MARGIN_MS;
export const SHEET_EXIT_MS = MOTION_MS.micro + MOTION_MARGIN_MS;

/** How long a dialog takes to leave: longer where it is a sheet, at the width `styles.css` makes it one. */
export function getModalExitMs(mobileSheet: boolean): number {
  const isSheet = mobileSheet && typeof window !== "undefined" && window.matchMedia?.("(max-width: 639px)").matches;
  return isSheet ? SHEET_EXIT_MS : MODAL_EXIT_MS;
}

export interface ModalLayer {
  /** Nothing was opened over it since. */
  isTop(): boolean;
  release(): void;
}

const openLayers: ModalLayer[] = [];

/** Puts a dialog or drawer over those already open. Each listens for Escape by itself, so it has to ask whether it is on top. */
export function acquireModalLayer(): ModalLayer {
  const layer: ModalLayer = {
    isTop: () => openLayers.at(-1) === layer,
    release: () => {
      const index = openLayers.indexOf(layer);
      if (index >= 0) openLayers.splice(index, 1);
    },
  };
  openLayers.push(layer);
  return layer;
}

/** Whether a dialog, a focus drawer, a file or a picture is open over the page. */
export function hasOpenModalLayer(): boolean {
  return openLayers.length > 0;
}

let openModalCount = 0;

/**
 * Reference-counted toggle setting `data-fui-modal-open="true"` on `<html>` while any
 * modal or lightbox is open so apps opting in with `[data-fui-recede-root]` recede cleanly.
 */
export function acquireModalRecede(): () => void {
  openModalCount += 1;
  if (typeof document !== "undefined") {
    document.documentElement.dataset.fuiModalOpen = "true";
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    releaseModalRecede();
  };
}

export function releaseModalRecede(): void {
  if (openModalCount > 0) openModalCount -= 1;
  if (openModalCount === 0 && typeof document !== "undefined") {
    delete document.documentElement.dataset.fuiModalOpen;
  }
}
