import {
  useEffect,
  useId,
  useRef,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { ICONS } from "../core/icons.js";
import {
  acquireModalRecede,
  focusModalInitialTarget,
  getModalExitMs,
  trapFocusInContainer,
  type ModalSize,
} from "../core/modal.js";
import { attachTooltipHost } from "../core/tooltip.js";
import { Button } from "./Button.js";
import { SvgIcon } from "./ReleaseBody.js";
import { useBlurBehind } from "./useBlurBehind.js";
import { useModalLayer } from "./useModalLayer.js";
import { useAnimatedPresence } from "./useAnimatedPresence.js";

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  icon?: ReactNode;
  size?: ModalSize;
  children: ReactNode;
  /** Right-aligned actions in the Separated Footer Strip. */
  footer?: ReactNode;
  /** Optional left-aligned secondary actions or status in the Separated Footer Strip. */
  footerStart?: ReactNode;
  closeOnBackdrop?: boolean;
  closeOnEscape?: boolean;
  showCloseButton?: boolean;
  /** Automatically focuses the first enabled text field (or primary action) on open (default `true`). */
  autoFocus?: boolean;
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Renders as a 4A phone Bottom Sheet Drawer below 640 px (default `true`). */
  mobileSheet?: boolean;
  reducedMotion?: boolean;
  /** Attaches the built-in `DESIGN.md` tooltip host to the modal backdrop (default `true`). */
  manageTooltips?: boolean;
  /** Optional custom portal container (defaults to `document.body`). */
  portalTarget?: Element | null;
  className?: string;
  ariaLabel?: string;
}

function renderModalIcon(icon: ReactNode) {
  if (typeof icon === "string") {
    return <span className="fui-modal-icon" dangerouslySetInnerHTML={{ __html: icon }} />;
  }
  if (!icon) return null;
  return <span className="fui-modal-icon">{icon}</span>;
}

/**
 * Shared generic `DESIGN.md` modal dialog with `2C` Separated Footer Strip, portal mounting,
 * Tab focus trap, opener focus restoration, Escape/backdrop close, primary-field auto-focus,
 * and `< 640 px` Bottom Sheet Drawer presentation by default.
 */
export function Modal({
  open,
  onClose,
  title,
  subtitle,
  icon,
  size = "md",
  children,
  footer,
  footerStart,
  closeOnBackdrop = true,
  closeOnEscape = true,
  showCloseButton = true,
  autoFocus = true,
  initialFocusRef,
  mobileSheet = true,
  reducedMotion = false,
  manageTooltips = true,
  portalTarget,
  className,
  ariaLabel,
}: ModalProps) {
  const titleId = useId();
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const layerRef = useModalLayer(open);
  const { mounted, closing } = useAnimatedPresence(open, reducedMotion ? 0 : getModalExitMs(mobileSheet));
  const overPage = useBlurBehind(open, backdropRef, "app");

  useEffect(() => {
    if (!open || !manageTooltips) return;
    const node = backdropRef.current;
    if (!node) return;
    return attachTooltipHost(node);
  }, [open, manageTooltips]);

  useEffect(() => {
    if (!open) return;
    const releaseRecede = acquireModalRecede();
    const previouslyFocused =
      typeof document !== "undefined" && document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    const dialog = dialogRef.current;
    if (dialog) {
      focusModalInitialTarget(dialog, {
        initialFocus: initialFocusRef?.current ?? null,
        autoFocus,
      });
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (!layerRef.current?.isTop() || event.defaultPrevented) return;
      if (event.key === "Escape" && closeOnEscape) {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (dialogRef.current) {
        trapFocusInContainer(event, dialogRef.current);
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      releaseRecede();
      if (previouslyFocused && previouslyFocused.isConnected) {
        previouslyFocused.focus({ preventScroll: true });
      }
    };
  }, [open, autoFocus, closeOnEscape, initialFocusRef, layerRef]);

  if (!mounted) return null;

  const target =
    portalTarget === undefined
      ? typeof document !== "undefined"
        ? document.body
        : null
      : portalTarget;
  if (!target) return null;

  const hasFooter = footer !== undefined || footerStart !== undefined;

  return createPortal(
    <div
      ref={backdropRef}
      className={`fui-backdrop${overPage}`}
      data-closing={closing ? "true" : undefined}
      aria-hidden={closing ? "true" : undefined}
      data-mobile-sheet={mobileSheet ? "true" : "false"}
      data-fui-reduced-motion={reducedMotion ? "true" : undefined}
      onClick={(event) => {
        if (!closing && closeOnBackdrop && event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        className={className ? `fui-modal ${className}` : "fui-modal"}
        data-size={size}
        data-mobile-sheet={mobileSheet ? "true" : "false"}
        data-closing={closing ? "true" : undefined}
        role={closing ? undefined : "dialog"}
        aria-modal={closing ? undefined : "true"}
        aria-labelledby={ariaLabel || closing ? undefined : titleId}
        aria-label={closing ? undefined : ariaLabel}
        tabIndex={-1}
      >
        {mobileSheet && <div className="fui-modal-grab" aria-hidden="true" />}

        <div className="fui-modal-head">
          {renderModalIcon(icon)}
          <div className="fui-modal-titles">
            <h2 id={titleId} className="fui-modal-title">
              {title}
            </h2>
            {subtitle !== undefined && subtitle !== null && subtitle !== "" && (
              <p className="fui-modal-subtitle">{subtitle}</p>
            )}
          </div>
          {showCloseButton && (
            <button
              type="button"
              className="fui-btn fui-btn-ghost fui-btn-icon"
              aria-label="Close"
              data-tooltip="Close (Esc)"
              onClick={onClose}
            >
              <SvgIcon svg={ICONS.close} />
            </button>
          )}
        </div>

        <div className="fui-modal-body">{children}</div>

        {hasFooter && (
          <div
            className={
              footerStart !== undefined ? "fui-modal-foot" : "fui-modal-foot fui-modal-foot--end"
            }
          >
            {footerStart !== undefined && (
              <div className="fui-modal-foot-group">{footerStart}</div>
            )}
            <div className="fui-modal-foot-group">{footer}</div>
          </div>
        )}
      </div>
    </div>,
    target,
  );
}

export interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  title: ReactNode;
  message: ReactNode;
  detail?: ReactNode;
  /** Confirm button label — should name the action (never "OK" or "Yes"). */
  confirmLabel: string;
  cancelLabel?: string;
  /** Uses the `danger` button variant for destructive confirmations. */
  danger?: boolean;
  confirming?: boolean;
  size?: ModalSize;
  mobileSheet?: boolean;
  closeOnBackdrop?: boolean;
  reducedMotion?: boolean;
  portalTarget?: Element | null;
}

/**
 * Convenience confirmation dialog wrapping `Modal` with the `DESIGN.md` `2C` Separated Footer:
 * boxless `Cancel` on the left and `primary` or `danger` confirm action on the right.
 */
export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  message,
  detail,
  confirmLabel,
  cancelLabel = "Cancel",
  danger = false,
  confirming = false,
  size = "sm",
  mobileSheet = true,
  closeOnBackdrop = true,
  reducedMotion = false,
  portalTarget,
}: ConfirmDialogProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size={size}
      mobileSheet={mobileSheet}
      closeOnBackdrop={closeOnBackdrop && !confirming}
      closeOnEscape={!confirming}
      reducedMotion={reducedMotion}
      portalTarget={portalTarget}
      footer={
        <>
          <Button variant="boxless" disabled={confirming} onClick={onClose}>
            {cancelLabel}
          </Button>
          <Button
            variant={danger ? "danger" : "primary"}
            loading={confirming}
            data-fui-modal-primary="true"
            onClick={() => void onConfirm()}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <p className="fui-confirm-message">{message}</p>
      {detail !== undefined && detail !== null && detail !== "" && (
        <div className="fui-confirm-detail">{detail}</div>
      )}
    </Modal>
  );
}
