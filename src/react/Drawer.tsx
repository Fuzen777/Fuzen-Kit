import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type Ref,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { cutDrawerPage, findCurrentSection, findDrawerPage, isSideDrawerOverlay, markUnderNames, type DrawerPageCut } from "../core/drawer.js";
import { ICONS } from "../core/icons.js";
import { hasOpenModalLayer } from "../core/modal.js";
import { blurElements } from "../core/pageBlur.js";
import { isReducedMotionActive } from "../core/primitives.js";
import { Button } from "./Button.js";
import { SvgIcon } from "./ReleaseBody.js";
import { truncateText } from "./truncate.js";
import { useModalLayer } from "./useModalLayer.js";
import { useAnimatedPresence } from "./useAnimatedPresence.js";
import { MOTION_MARGIN_MS, MOTION_MS } from "../core/motionMs.js";

export const DRAWER_EXIT_MS = MOTION_MS["panel-out"] + MOTION_MARGIN_MS;

export interface DrawerContentProps {
  onClose: () => void;
  /** What identifies the item, on the left of the top row: an ID, a type. */
  eyebrow?: ReactNode;
  /** Buttons before Close. */
  actions?: ReactNode;
  /** Something to settle first, under the top row, such as where to move the item. */
  banner?: ReactNode;
  /** Actions about the item, in the strip at the bottom. */
  footer?: ReactNode;
  closeLabel?: string;
  /** The scrolling element, for `SectionJumpNav`. */
  bodyRef?: Ref<HTMLDivElement>;
  children?: ReactNode;
}

interface DrawerFrameProps extends DrawerContentProps {
  open: boolean;
  label: string;
  /** The item's color (a project's, a category's) for the line across the top. The app's signature by default. */
  color?: string;
  className?: string;
}

/** Top row, scrolling body and footer. Drawers lay it out themselves, unless they are given `content`. */
export function DrawerContent({ onClose, eyebrow, actions, banner, footer, closeLabel = "Close", bodyRef, children }: DrawerContentProps) {
  return (
    <>
      <header className="fui-drawer-head">
        <div className="fui-drawer-eyebrow">{eyebrow}</div>
        <div className="fui-drawer-actions">
          {actions}
          <Button variant="ghost" size="icon-sm" tooltip={closeLabel} onClick={onClose}>
            <SvgIcon svg={ICONS.close} />
          </Button>
        </div>
      </header>
      {banner ? <div className="fui-drawer-banner">{banner}</div> : null}
      <div ref={bodyRef} className="fui-drawer-body fui-scroll">{children}</div>
      {footer ? <footer className="fui-drawer-foot">{footer}</footer> : null}
    </>
  );
}

const colorStyle = (color: string | undefined): CSSProperties => (color ? ({ "--fui-drawer-line": color } as CSSProperties) : {});

export interface FocusDrawerProps extends DrawerFrameProps {
  /** CSS width (default `560px`), never wider than the window less `32 px`. */
  width?: string;
  /** Room left for the title bar, which stays usable. By default, the height of Fuzen-Kit's own `TitleBar`, if the window has one. */
  top?: string;
  /** A `DrawerContent` of the app's own, so items can replace each other in it while the drawer stays put. */
  content?: ReactNode;
  /** Escape closes it (default `true`). Turn off while something over it takes Escape. */
  closeOnEscape?: boolean;
  /**
   * Lets the window's Mica or Acrylic show in the drawer (default `false`): the app's page is cut where the drawer is.
   * Solid without a `fui-drawer-page`, and in a window without an effect.
   */
  transparent?: boolean;
}

/** The page behind the drawer: `undefined` until it has been looked for, `null` in an app that has none marked. */
function useDrawerPage(wanted: boolean): HTMLElement | null | undefined {
  const [page, setPage] = useState<HTMLElement | null | undefined>(undefined);
  useLayoutEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the page is only in the document after the first render
    setPage(wanted ? findDrawerPage() : undefined);
  }, [wanted]);
  return wanted ? page : null;
}

/**
 * Closes a drawer with Escape wherever the keyboard is, since it usually stays on the list. Listens last, on the
 * window, so what is open over it or a field being edited can use the key first.
 */
function useCloseOnEscape(enabled: boolean, onClose: () => void, isCovered: () => boolean): void {
  const latestRef = useRef({ onClose, isCovered });
  useEffect(() => {
    latestRef.current = { onClose, isCovered };
  });
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing || latestRef.current.isCovered()) return;
      event.preventDefault();
      latestRef.current.onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enabled]);
}

/**
 * For working on one item: over the page and a frosted scrim, from the right edge. A click on the scrim closes it.
 *
 * The app puts `fui-drawer-page` on its page, beside the title bar, with toasts and dialogs outside of it. The drawer
 * opens next to that element, which is blurred itself in a see-through window. Without it, its letters stay sharp there.
 */
export function FocusDrawer({ open, onClose, label, color, width = "560px", top = "var(--fui-window-top, 0px)", content, closeOnEscape = true, transparent = false, className, ...frame }: FocusDrawerProps) {
  const { mounted, closing } = useAnimatedPresence(open, DRAWER_EXIT_MS);
  const layerRef = useModalLayer(open);
  const layoutRef = useRef<HTMLDivElement | null>(null);
  const drawerRef = useRef<HTMLElement | null>(null);
  const cutRef = useRef<DrawerPageCut | null>(null);
  const page = useDrawerPage(mounted);
  const isReady = page !== undefined;
  const isClear = transparent && Boolean(page);
  useLayoutEffect(() => {
    const [layer, drawer] = [layoutRef.current, drawerRef.current];
    if (!page || !isClear || !layer || !drawer) return;
    const cut = cutDrawerPage(page);
    cutRef.current = cut;
    const measure = () => {
      const taken = drawer.offsetWidth;
      layer.style.setProperty("--fui-drawer-cut", `${taken}px`);
      cut.setWidth(Math.max(0, taken - (layer.getBoundingClientRect().right - page.getBoundingClientRect().right)));
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(drawer);
    observer?.observe(page);
    return () => {
      observer?.disconnect();
      cut.release();
      cutRef.current = null;
    };
  }, [page, isClear]);

  // In the same frame as the drawer's own change, so the cut and the drawer move together.
  useLayoutEffect(() => cutRef.current?.setClosing(closing), [page, isClear, closing]);

  useLayoutEffect(() => {
    if (page && open) return blurElements([page]);
  }, [page, open]);

  useEffect(() => {
    if (!open || !isReady) return;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const drawer = drawerRef.current;
    if (drawer && !drawer.contains(document.activeElement)) drawer.focus({ preventScroll: true });
    return () => {
      const active = document.activeElement;
      if (previouslyFocused?.isConnected && (!active || active === document.body || drawer?.contains(active))) {
        previouslyFocused.focus({ preventScroll: true });
      }
    };
  }, [open, isReady]);

  useCloseOnEscape(open && closeOnEscape, onClose, () => !layerRef.current?.isTop());

  if (!mounted || !isReady) return null;
  const classes = ["fui-drawer", isClear ? "fui-drawer-clear" : "", className ?? ""].filter(Boolean).join(" ");
  const layer = (
    <div ref={layoutRef} className="fui-drawer-layer" data-clear={isClear ? "true" : undefined} data-closing={closing ? "true" : undefined} style={{ top }}>
      <div className={page ? "fui-drawer-scrim fui-over-page" : "fui-drawer-scrim"} onClick={onClose} />
      <aside
        ref={drawerRef}
        role="dialog"
        aria-label={label}
        tabIndex={-1}
        className={classes}
        style={{ width, ...colorStyle(color) }}
      >
        {content ?? <DrawerContent onClose={onClose} {...frame} />}
      </aside>
    </div>
  );
  // Inside the page, the drawer would be blurred with it.
  return page?.parentElement ? createPortal(layer, page.parentElement) : layer;
}

export interface SideDrawerProps extends DrawerFrameProps {
  /** Width in pixels (default `340`). */
  width?: number;
  /** Lets its left edge be dragged, or moved with the arrow keys. */
  onWidthChange?: (width: number) => void;
  minWidth?: number;
  maxWidth?: number;
  resizeLabel?: string;
  /** Escape closes it, from the list too (default `true`). Turn off while something over it takes Escape. */
  closeOnEscape?: boolean;
  /** The list's least width. In a window too narrow for both, the drawer covers the list instead (default `420`). */
  minListWidth?: number;
}

/**
 * For switching quickly between items: beside the list, which gets narrower, and over it only when the window is too
 * narrow for both. Goes right after the list, in a `display: flex` row that is `position: relative`.
 */
export function SideDrawer({
  open,
  onClose,
  label,
  color,
  width = 340,
  onWidthChange,
  minWidth = 280,
  maxWidth = 640,
  resizeLabel = "Resize",
  minListWidth = 420,
  closeOnEscape = true,
  className,
  ...frame
}: SideDrawerProps) {
  const { mounted, closing } = useAnimatedPresence(open, DRAWER_EXIT_MS);
  useCloseOnEscape(open && closeOnEscape, onClose, hasOpenModalLayer);
  const [containerWidth, setContainerWidth] = useState(0);
  const containerObserverRef = useRef<ResizeObserver | null>(null);
  const measureRef = useCallback((node: HTMLElement | null) => {
    containerObserverRef.current?.disconnect();
    const container = node?.parentElement;
    if (!container) return;
    const measure = () => setContainerWidth(container.clientWidth);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    containerObserverRef.current = new ResizeObserver(measure);
    containerObserverRef.current.observe(container);
  }, []);

  if (!mounted) return null;
  const isOverlay = isSideDrawerOverlay(containerWidth, width, minListWidth);
  const roomForDrawer = containerWidth > 0 ? containerWidth - (isOverlay ? 32 : minListWidth) : maxWidth;
  const resizeTo = (next: number) => onWidthChange?.(Math.round(Math.min(Math.max(next, minWidth), maxWidth, Math.max(minWidth, roomForDrawer))));

  const startResizing = (event: ReactPointerEvent<HTMLDivElement>) => {
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    const startX = event.clientX;
    const move = (moved: PointerEvent) => resizeTo(width + startX - moved.clientX);
    const end = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  };

  return (
    <aside
      ref={measureRef}
      aria-label={label}
      className={className ? `fui-side-drawer ${className}` : "fui-side-drawer"}
      data-overlay={isOverlay ? "true" : undefined}
      data-closing={closing ? "true" : undefined}
      style={{ "--fui-drawer-width": `${width}px`, ...colorStyle(color) } as CSSProperties}
    >
      <div className="fui-side-drawer-panel">
        {onWidthChange ? (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label={resizeLabel}
            aria-valuenow={width}
            aria-valuemin={minWidth}
            aria-valuemax={maxWidth}
            tabIndex={0}
            className="fui-drawer-resize"
            onPointerDown={startResizing}
            onKeyDown={(event) => {
              if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
              event.preventDefault();
              resizeTo(width + (event.key === "ArrowLeft" ? 16 : -16));
            }}
          />
        ) : null}
        <DrawerContent onClose={onClose} {...frame} />
      </div>
    </aside>
  );
}

export interface BottomDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  /** The essentials, which stay readable while it is collapsed. */
  summary?: ReactNode;
  /** Buttons at the end of the strip, apart from the click that opens it. */
  actions?: ReactNode;
  /** Height of what is under the strip, in pixels (default `220`). */
  height?: number;
  /** Escape collapses it, from the list too (default `true`). Turn off while something over it takes Escape. */
  closeOnEscape?: boolean;
  className?: string;
  children?: ReactNode;
}

/**
 * For wide lists: under the list, across its whole width. Collapsing leaves its strip, and the whole strip is the button.
 * `nextBottomDrawerState` gives the list its part: a click on the selected row again collapses the drawer.
 */
export function BottomDrawer({ open, onOpenChange, title, summary, actions, height = 220, closeOnEscape = true, className, children }: BottomDrawerProps) {
  useCloseOnEscape(open && closeOnEscape, () => onOpenChange(false), hasOpenModalLayer);
  return (
    <section
      className={className ? `fui-bottom-drawer ${className}` : "fui-bottom-drawer"}
      data-open={open}
      style={{ "--fui-drawer-height": `${height}px` } as CSSProperties}
    >
      <div className="fui-bottom-drawer-strip">
        <button type="button" className="fui-bottom-drawer-toggle" aria-expanded={open} onClick={() => onOpenChange(!open)}>
          <span className="fui-bottom-drawer-title fui-truncate">{title}</span>
          {summary ? <span className="fui-bottom-drawer-summary fui-truncate">{summary}</span> : null}
          <span className="fui-bottom-drawer-chevron" aria-hidden="true"><SvgIcon svg={ICONS.chevronDown} /></span>
        </button>
        {actions ? <div className="fui-drawer-actions">{actions}</div> : null}
      </div>
      <div className="fui-bottom-drawer-body fui-scroll" inert={!open}>{children}</div>
    </section>
  );
}

export interface JumpSection {
  /** The `id` of the element that starts this part. */
  id: string;
  label: ReactNode;
  count?: ReactNode;
}

export interface SectionJumpNavProps {
  sections: readonly JumpSection[];
  /** The element that scrolls, such as a drawer's `bodyRef`. */
  scrollRef: RefObject<HTMLElement | null>;
  label?: string;
  className?: string;
}

/** Names of a long page's parts, staying at its top. A click scrolls there, and the part being read is marked. */
export function SectionJumpNav({ sections, scrollRef, label = "Jump To", className }: SectionJumpNavProps) {
  const [currentId, setCurrentId] = useState(sections[0]?.id);
  const navRef = useRef<HTMLElement | null>(null);
  const jumpRef = useRef<string | null>(null);
  const ids = sections.map(({ id }) => id).join("\n");

  const findSection = useCallback(
    (id: string) => scrollRef.current?.querySelector<HTMLElement>(`#${CSS.escape(id)}`) ?? null,
    [scrollRef],
  );

  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const sectionIds = ids.split("\n");
    const isClear = Boolean(scroller.closest(".fui-drawer-clear"));
    const update = () => {
      if (isClear && navRef.current) markUnderNames(navRef.current);
      // While a click scrolls there, the clicked name stays marked rather than each one passed on the way.
      if (jumpRef.current) return;
      const scrollerTop = scroller.getBoundingClientRect().top;
      const found = sectionIds.filter((id) => findSection(id));
      const tops = found.map((id) => findSection(id)!.getBoundingClientRect().top - scrollerTop);
      const canScroll = scroller.scrollHeight - scroller.clientHeight > 1;
      const atEnd = canScroll && scroller.scrollTop > 0 && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1;
      setCurrentId(found[findCurrentSection(tops, (navRef.current?.offsetHeight ?? 0) + 16, atEnd)]);
    };
    const release = () => {
      jumpRef.current = null;
    };
    update();
    scroller.addEventListener("scroll", update, { passive: true });
    scroller.addEventListener("wheel", release, { passive: true });
    scroller.addEventListener("pointerdown", release);
    scroller.addEventListener("keydown", release);
    return () => {
      scroller.removeEventListener("scroll", update);
      scroller.removeEventListener("wheel", release);
      scroller.removeEventListener("pointerdown", release);
      scroller.removeEventListener("keydown", release);
    };
  }, [ids, findSection, scrollRef]);

  const jumpTo = (id: string) => {
    const scroller = scrollRef.current;
    const section = findSection(id);
    if (!scroller || !section) return;
    jumpRef.current = id;
    setCurrentId(id);
    scroller.scrollTo({
      top: scroller.scrollTop + section.getBoundingClientRect().top - scroller.getBoundingClientRect().top - (navRef.current?.offsetHeight ?? 0) - 10,
      behavior: isReducedMotionActive(scroller) ? "auto" : "smooth",
    });
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button")];
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = buttons[index + (event.key === "ArrowRight" ? 1 : -1)];
    if (index < 0 || !next) return;
    event.preventDefault();
    next.focus();
  };

  return (
    <nav ref={navRef} aria-label={label} className={className ? `fui-jump-nav ${className}` : "fui-jump-nav"} onKeyDown={onKeyDown}>
      {sections.map((section) => (
        <button key={section.id} type="button" className="fui-jump-btn" aria-current={section.id === currentId ? "true" : undefined} onClick={() => jumpTo(section.id)}>
          {truncateText(section.label)}
          {section.count !== undefined && section.count !== null ? <span className="fui-jump-count">{section.count}</span> : null}
        </button>
      ))}
    </nav>
  );
}
