import { useEffect, useRef, type CSSProperties, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { computePanelPosition, type FloatingAlign } from "../core/floating.js";
import { focusModalInitialTarget } from "../core/modal.js";
import { OVERLAY_EXIT_MS } from "../core/primitives.js";
import { useFloatingPosition } from "./floating.js";
import { useAnimatedPresence } from "./useAnimatedPresence.js";

/** Panels a control inside the popover opens elsewhere on the page. A press there isn't a press outside. */
const NESTED_LISTS = ".fui-select-menu, .fui-menu, .fui-color-picker, .fui-icon-picker";
const NESTED_PANELS = `${NESTED_LISTS}, .fui-popover, .fui-backdrop`;

export interface PopoverPanelProps {
  open: boolean;
  onClose: () => void;
  /** The button that opens it: the panel sits under it, and a press on it is left to the button. */
  anchorRef: RefObject<HTMLElement | null>;
  label: string;
  /** Which edge of the button the panel lines up with. */
  align?: FloatingAlign;
  /** Panel width in pixels, or any CSS width (default `268`). */
  width?: number | string;
  /** Unfolds where it is written and pushes what follows down, for a panel with a lot of content. */
  inline?: boolean;
  /** Focuses the first text field, or the panel itself (default `true`). */
  autoFocus?: boolean;
  portalTarget?: Element | null;
  className?: string;
  children?: ReactNode;
}

/** A small panel of controls under a button, with the look of menus. Closes on Escape or a press elsewhere. */
export function PopoverPanel(props: PopoverPanelProps) {
  return props.inline ? <InlinePopover {...props} /> : <FloatingPopover {...props} />;
}

function useEscape(active: boolean, onClose: () => void, anchorRef: RefObject<HTMLElement | null>) {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      // A list opened from this panel closes first.
      const lists = [...document.querySelectorAll(NESTED_LISTS)];
      if (lists.some((list) => !list.contains(anchorRef.current) && !list.matches("[data-closing='true']"))) return;
      event.preventDefault();
      event.stopPropagation();
      onCloseRef.current();
      anchorRef.current?.focus({ preventScroll: true });
    };
    // Before the dialog or drawer under it, which would close too.
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [active, anchorRef]);
  return onCloseRef;
}

function FloatingPopover({
  open,
  onClose,
  anchorRef,
  label,
  align = "start",
  width = 268,
  autoFocus = true,
  portalTarget,
  className,
  children,
}: PopoverPanelProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const { mounted, closing } = useAnimatedPresence(open, OVERLAY_EXIT_MS);
  const onCloseRef = useEscape(open, onClose, anchorRef);
  const position = useFloatingPosition(
    mounted,
    panelRef,
    () => anchorRef.current?.getBoundingClientRect() ?? null,
    (anchor, panel, viewport) => computePanelPosition(anchor, panel, viewport, { align }),
  );

  useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    if (panel && autoFocus) focusFirstField(panel);
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (!target || panelRef.current?.contains(target) || anchorRef.current?.contains(target)) return;
      const nested = target.closest?.(NESTED_PANELS);
      // A dialog or popover this panel sits in isn't one it opened.
      if (nested && !nested.contains(anchorRef.current)) return;
      onCloseRef.current();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [open, autoFocus, anchorRef, onCloseRef]);

  const target = portalTarget === undefined ? (typeof document === "undefined" ? null : document.body) : portalTarget;
  if (!mounted || !target) return null;

  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      aria-label={label}
      tabIndex={-1}
      className={className ? `fui-popover fui-scroll ${className}` : "fui-popover fui-scroll"}
      data-closing={closing ? "true" : undefined}
      data-side={position?.side}
      data-align={align}
      style={
        {
          width,
          left: position?.left ?? 0,
          top: position?.top ?? 0,
          maxHeight: position?.maxHeight,
          visibility: position ? undefined : "hidden",
        } as CSSProperties
      }
    >
      {children}
    </div>,
    target,
  );
}

function focusFirstField(panel: HTMLElement) {
  const field = panel.querySelector<HTMLElement>("input:not([type='checkbox']):not([type='radio']):not(:disabled), textarea:not(:disabled)");
  if (field) focusModalInitialTarget(panel);
  else panel.focus({ preventScroll: true });
}

function InlinePopover({ open, onClose, anchorRef, label, autoFocus = true, className, children }: PopoverPanelProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  useEscape(open, onClose, anchorRef);
  useEffect(() => {
    if (open && autoFocus && panelRef.current) focusFirstField(panelRef.current);
  }, [open, autoFocus]);
  return (
    <div className="fui-popover-fold" data-open={open} inert={!open}>
      <div className="fui-popover-fold-inner">
        <div
          ref={panelRef}
          role="group"
          aria-label={label}
          tabIndex={-1}
          className={className ? `fui-popover-inline ${className}` : "fui-popover-inline"}
        >
          {children}
        </div>
      </div>
    </div>
  );
}
