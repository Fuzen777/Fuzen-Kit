import { ICONS } from "../core/icons.js";
import {
  acquireModalLayer,
  acquireModalRecede,
  type ModalLayer,
  focusModalInitialTarget,
  MODAL_EXIT_MS,
  SHEET_EXIT_MS,
  trapFocusInContainer,
  type ModalSize,
} from "../core/modal.js";
import { isReducedMotionActive } from "../core/primitives.js";
import {
  attachSheetSwipe,
  DEFAULT_SHEET_BELOW_PX,
  isSheetWidth,
  watchKeyboardInset,
  watchSheetWidth,
} from "../core/sheet.js";
import { attachTooltipHost } from "../core/tooltip.js";
import { createButton, type VanillaButtonHandle } from "./primitives.js";

function makeEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

let nextModalId = 0;

export interface VanillaModalOptions {
  title: string;
  subtitle?: string;
  icon?: string | Node;
  size?: ModalSize;
  body?: string | Node | readonly Node[];
  footer?: Node | readonly Node[];
  footerStart?: Node | readonly Node[];
  open?: boolean;
  closeOnBackdrop?: boolean;
  closeOnEscape?: boolean;
  showCloseButton?: boolean;
  autoFocus?: boolean;
  initialFocus?: HTMLElement | string | null;
  mobileSheet?: boolean;
  /** How narrow the window has to be for a bottom sheet, in pixels (default `640`). */
  sheetBelow?: number;
  /** Lets a finger pull the sheet down to close it (default: as `closeOnEscape`). */
  closeOnSwipe?: boolean;
  reducedMotion?: boolean;
  manageTooltips?: boolean;
  portalTarget?: Element | null;
  className?: string;
  onClose?: () => void;
}

export interface VanillaModalHandle {
  element: HTMLDivElement;
  dialog: HTMLDivElement;
  body: HTMLDivElement;
  isOpen: () => boolean;
  open: () => void;
  close: () => void;
  update: (next: Partial<VanillaModalOptions>) => void;
  destroy: () => void;
}

function appendContent(target: HTMLElement, content: string | Node | readonly Node[] | undefined) {
  target.replaceChildren();
  if (content === undefined) return;
  if (typeof content === "string") {
    target.textContent = content;
    return;
  }
  if (Array.isArray(content)) {
    for (const node of content) target.appendChild(node);
    return;
  }
  target.appendChild(content as Node);
}

/**
 * Creates a generic `DESIGN.md` modal dialog with `2C` Separated Footer Strip,
 * Tab focus trap, opener focus restoration, primary-field auto-focus, and a bottom sheet in narrow windows.
 */
export function createModal(initial: VanillaModalOptions): VanillaModalHandle {
  const opts: VanillaModalOptions = {
    size: "md",
    closeOnBackdrop: true,
    closeOnEscape: true,
    showCloseButton: true,
    autoFocus: true,
    mobileSheet: true,
    manageTooltips: true,
    ...initial,
  };

  const titleId = `fui-modal-title-${++nextModalId}`;
  const backdrop = makeEl("div", "fui-backdrop");
  const dialog = makeEl("div", "fui-modal");
  dialog.setAttribute("role", "dialog");
  dialog.setAttribute("aria-modal", "true");
  dialog.setAttribute("aria-labelledby", titleId);
  dialog.tabIndex = -1;

  const grab = makeEl("div", "fui-modal-grab");
  grab.setAttribute("aria-hidden", "true");

  const head = makeEl("div", "fui-modal-head");
  const iconWrap = makeEl("span", "fui-modal-icon");
  const titles = makeEl("div", "fui-modal-titles");
  const titleEl = makeEl("h2", "fui-modal-title");
  titleEl.id = titleId;
  const subtitleEl = makeEl("p", "fui-modal-subtitle");
  titles.appendChild(titleEl);

  const closeBtn = makeEl("button", "fui-btn fui-btn-ghost fui-btn-icon");
  closeBtn.type = "button";
  closeBtn.setAttribute("aria-label", "Close");
  closeBtn.dataset.tooltip = "Close (Esc)";
  closeBtn.innerHTML = ICONS.close;

  const bodyEl = makeEl("div", "fui-modal-body");
  const footEl = makeEl("div", "fui-modal-foot");
  const footStartGroup = makeEl("div", "fui-modal-foot-group");
  const footEndGroup = makeEl("div", "fui-modal-foot-group");

  dialog.append(head, bodyEl);
  backdrop.appendChild(dialog);

  let isOpen = false;
  let previouslyFocused: HTMLElement | null = null;
  let detachTooltips: (() => void) | null = null;
  let releaseRecede: (() => void) | null = null;
  let layer: ModalLayer | null = null;
  let closeTimer: ReturnType<typeof setTimeout> | null = null;
  let isSheet = false;
  let stopWatchingWidth: (() => void) | null = null;
  let detachSheet: (() => void) | null = null;

  const syncSheet = () => {
    isSheet = opts.mobileSheet !== false && isSheetWidth(opts.sheetBelow ?? DEFAULT_SHEET_BELOW_PX);
    for (const part of [backdrop, dialog]) {
      if (isSheet) part.dataset.sheet = "true";
      else delete part.dataset.sheet;
    }
    detachSheet?.();
    detachSheet = null;
    if (!isOpen || !isSheet) return;
    const canSwipe = opts.closeOnSwipe ?? opts.closeOnEscape !== false;
    const stopSwipe = canSwipe
      ? attachSheetSwipe(dialog, { onDismiss: () => closeModal(true) })
      : null;
    const stopKeyboard = watchKeyboardInset(backdrop);
    detachSheet = () => {
      stopSwipe?.();
      stopKeyboard();
    };
  };

  const watchWidth = () => {
    stopWatchingWidth?.();
    stopWatchingWidth = watchSheetWidth(opts.sheetBelow ?? DEFAULT_SHEET_BELOW_PX, syncSheet);
  };

  const stopSheet = () => {
    stopWatchingWidth?.();
    stopWatchingWidth = null;
    detachSheet?.();
    detachSheet = null;
  };

  const syncStructure = () => {
    const mobileSheet = opts.mobileSheet !== false;
    backdrop.dataset.mobileSheet = mobileSheet ? "true" : "false";
    dialog.dataset.mobileSheet = mobileSheet ? "true" : "false";
    dialog.dataset.size = opts.size ?? "md";
    dialog.className = opts.className ? `fui-modal ${opts.className}` : "fui-modal";
    if (opts.reducedMotion) backdrop.dataset.fuiReducedMotion = "true";
    else delete backdrop.dataset.fuiReducedMotion;

    if (mobileSheet && !grab.parentNode) {
      dialog.insertBefore(grab, head);
    } else if (!mobileSheet && grab.parentNode) {
      grab.remove();
    }

    head.replaceChildren();
    if (opts.icon !== undefined) {
      if (typeof opts.icon === "string") {
        iconWrap.innerHTML = opts.icon;
      } else {
        iconWrap.replaceChildren(opts.icon);
      }
      head.appendChild(iconWrap);
    }

    titleEl.textContent = opts.title;
    titles.replaceChildren(titleEl);
    if (opts.subtitle) {
      subtitleEl.textContent = opts.subtitle;
      titles.appendChild(subtitleEl);
    }
    head.appendChild(titles);

    if (opts.showCloseButton !== false) {
      head.appendChild(closeBtn);
    }

    if (opts.body !== undefined) {
      appendContent(bodyEl, opts.body);
    }

    const hasFooter = opts.footer !== undefined || opts.footerStart !== undefined;
    if (hasFooter) {
      footEl.className =
        opts.footerStart !== undefined ? "fui-modal-foot" : "fui-modal-foot fui-modal-foot--end";
      footEl.replaceChildren();
      if (opts.footerStart !== undefined) {
        appendContent(footStartGroup, opts.footerStart);
        footEl.appendChild(footStartGroup);
      }
      appendContent(footEndGroup, opts.footer);
      footEl.appendChild(footEndGroup);
      if (!footEl.parentNode) dialog.appendChild(footEl);
    } else if (footEl.parentNode) {
      footEl.remove();
    }
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (!layer?.isTop() || event.defaultPrevented) return;
    if (event.key === "Escape" && opts.closeOnEscape !== false) {
      event.preventDefault();
      event.stopPropagation();
      closeModal(true);
      return;
    }
    trapFocusInContainer(event, dialog);
  };

  const onBackdropClick = (event: MouseEvent) => {
    if (opts.closeOnBackdrop !== false && event.target === backdrop) {
      closeModal(true);
    }
  };

  const onCloseClick = () => closeModal(true);

  backdrop.addEventListener("click", onBackdropClick);
  closeBtn.addEventListener("click", onCloseClick);

  const openModal = () => {
    if (isOpen) return;
    if (closeTimer !== null) {
      clearTimeout(closeTimer);
      closeTimer = null;
    }
    delete backdrop.dataset.closing;
    delete dialog.dataset.closing;
    backdrop.removeAttribute("aria-hidden");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-labelledby", titleId);
    isOpen = true;
    previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    syncStructure();
    syncSheet();
    watchWidth();
    const target = opts.portalTarget === undefined ? document.body : opts.portalTarget;
    if (target) target.appendChild(backdrop);
    releaseRecede = acquireModalRecede();
    layer = acquireModalLayer();
    if (opts.manageTooltips !== false) {
      detachTooltips = attachTooltipHost(backdrop);
    }
    document.addEventListener("keydown", onKeyDown);
    focusModalInitialTarget(dialog, {
      initialFocus: opts.initialFocus,
      autoFocus: opts.autoFocus,
    });
  };

  const closeModal = (notify: boolean, immediate = false) => {
    if (!isOpen) {
      if (immediate && closeTimer !== null) {
        clearTimeout(closeTimer);
        closeTimer = null;
        delete backdrop.dataset.closing;
        delete dialog.dataset.closing;
        backdrop.removeAttribute("aria-hidden");
        backdrop.remove();
      }
      return;
    }
    isOpen = false;
    // The closing animation starts where the finger left the sheet.
    const pulled = dialog.style.getPropertyValue("--fui-sheet-drag");
    stopSheet();
    if (pulled) dialog.style.setProperty("--fui-sheet-drag", pulled);
    document.removeEventListener("keydown", onKeyDown);
    releaseRecede?.();
    releaseRecede = null;
    layer?.release();
    layer = null;
    if (detachTooltips) {
      detachTooltips();
      detachTooltips = null;
    }
    if (previouslyFocused && previouslyFocused.isConnected) {
      previouslyFocused.focus({ preventScroll: true });
    }
    previouslyFocused = null;

    if (immediate || opts.reducedMotion || isReducedMotionActive(backdrop)) {
      if (closeTimer !== null) {
        clearTimeout(closeTimer);
        closeTimer = null;
      }
      delete backdrop.dataset.closing;
      delete dialog.dataset.closing;
      backdrop.removeAttribute("aria-hidden");
      backdrop.remove();
    } else {
      backdrop.dataset.closing = "true";
      backdrop.setAttribute("aria-hidden", "true");
      dialog.dataset.closing = "true";
      dialog.removeAttribute("role");
      dialog.removeAttribute("aria-modal");
      dialog.removeAttribute("aria-labelledby");
      closeTimer = setTimeout(() => {
        closeTimer = null;
        delete backdrop.dataset.closing;
        delete dialog.dataset.closing;
        backdrop.removeAttribute("aria-hidden");
        backdrop.remove();
      }, isSheet ? SHEET_EXIT_MS : MODAL_EXIT_MS);
    }
    if (notify) opts.onClose?.();
  };

  syncStructure();
  if (initial.open) openModal();

  return {
    element: backdrop,
    dialog,
    body: bodyEl,
    isOpen: () => isOpen,
    open: openModal,
    close: () => closeModal(false),
    update(next) {
      Object.assign(opts, next);
      syncStructure();
      if (isOpen) {
        syncSheet();
        watchWidth();
      }
      if (next.open === true && !isOpen) openModal();
      else if (next.open === false && isOpen) closeModal(false);
    },
    destroy() {
      closeModal(false, true);
      backdrop.removeEventListener("click", onBackdropClick);
      closeBtn.removeEventListener("click", onCloseClick);
    },
  };
}

export interface VanillaConfirmDialogOptions {
  title: string;
  message: string;
  detail?: string;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  confirming?: boolean;
  open?: boolean;
  size?: ModalSize;
  mobileSheet?: boolean;
  closeOnBackdrop?: boolean;
  reducedMotion?: boolean;
  portalTarget?: Element | null;
  onConfirm: () => void | Promise<void>;
  onClose?: () => void;
}

export interface VanillaConfirmDialogHandle {
  element: HTMLDivElement;
  isOpen: () => boolean;
  open: () => void;
  close: () => void;
  update: (next: Partial<VanillaConfirmDialogOptions>) => void;
  destroy: () => void;
}

/**
 * Convenience vanilla confirmation dialog wrapping `createModal` with boxless `Cancel`
 * on the left and `primary` or `danger` confirm action on the right.
 */
export function createConfirmDialog(
  initial: VanillaConfirmDialogOptions,
): VanillaConfirmDialogHandle {
  const opts: VanillaConfirmDialogOptions = { ...initial };
  const msgEl = makeEl("p", "fui-confirm-message", opts.message);
  const detailEl = makeEl("div", "fui-confirm-detail");

  const buildBodyNodes = (): Node[] => {
    msgEl.textContent = opts.message;
    if (opts.detail) {
      detailEl.textContent = opts.detail;
      return [msgEl, detailEl];
    }
    return [msgEl];
  };

  const cancelBtn: VanillaButtonHandle = createButton({
    variant: "boxless",
    label: opts.cancelLabel ?? "Cancel",
    disabled: Boolean(opts.confirming),
    onClick: () => {
      modal.close();
      opts.onClose?.();
    },
  });
  const confirmBtn: VanillaButtonHandle = createButton({
    variant: opts.danger ? "danger" : "primary",
    label: opts.confirmLabel,
    loading: Boolean(opts.confirming),
    onClick: () => void opts.onConfirm(),
  });
  confirmBtn.element.dataset.fuiModalPrimary = "true";

  const modal: VanillaModalHandle = createModal({
    title: opts.title,
    size: opts.size ?? "sm",
    body: buildBodyNodes(),
    footer: [cancelBtn.element, confirmBtn.element],
    open: opts.open,
    mobileSheet: opts.mobileSheet,
    closeOnBackdrop: (opts.closeOnBackdrop ?? true) && !opts.confirming,
    closeOnEscape: !opts.confirming,
    reducedMotion: opts.reducedMotion,
    portalTarget: opts.portalTarget,
    onClose: () => opts.onClose?.(),
  });

  return {
    element: modal.element,
    isOpen: modal.isOpen,
    open: modal.open,
    close: modal.close,
    update(next) {
      Object.assign(opts, next);
      cancelBtn.update({
        label: opts.cancelLabel ?? "Cancel",
        disabled: Boolean(opts.confirming),
      });
      confirmBtn.update({
        variant: opts.danger ? "danger" : "primary",
        label: opts.confirmLabel,
        loading: Boolean(opts.confirming),
      });
      modal.update({
        title: opts.title,
        size: opts.size ?? "sm",
        body: buildBodyNodes(),
        open: next.open,
        mobileSheet: opts.mobileSheet,
        closeOnBackdrop: (opts.closeOnBackdrop ?? true) && !opts.confirming,
        closeOnEscape: !opts.confirming,
        reducedMotion: opts.reducedMotion,
        portalTarget: opts.portalTarget,
      });
    },
    destroy() {
      modal.destroy();
      cancelBtn.destroy();
      confirmBtn.destroy();
    },
  };
}
