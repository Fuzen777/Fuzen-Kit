import { useCallback, useEffect, useRef, useState, type HTMLAttributes, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { computeHoverCardPosition, type FloatingAnchorRect } from "../core/floating.js";
import { OVERLAY_EXIT_MS } from "../core/primitives.js";
import { useFloatingPosition } from "./floating.js";
import { useAnimatedPresence } from "./useAnimatedPresence.js";

export const HOVER_CARD_DELAY_MS = 450;
/** Time to cross the gap onto a card that holds buttons. */
const HOVER_CARD_GRACE_MS = 180;

export interface HoverCardFact {
  label: ReactNode;
  value: ReactNode;
}

export interface HoverCardContent {
  /** Small line over the title: an ID, where the item belongs. */
  eyebrow?: ReactNode;
  title: ReactNode;
  /** Badges under the title. */
  badges?: ReactNode;
  /** The first lines of the item's text. */
  description?: ReactNode;
  /** Opt-in: a picture across the top. */
  picture?: ReactNode;
  /** Opt-in: labels and values in two columns. */
  facts?: readonly HoverCardFact[];
  /** Opt-in: buttons at the bottom. The card then stays while the pointer is on it. */
  actions?: ReactNode;
  /** Opt-in: one line with the eyebrow, title and badges, and nothing else. */
  oneLine?: boolean;
}

export interface HoverCardProps extends HoverCardContent {
  /** What the card describes, or `null` to hide it. */
  anchor: FloatingAnchorRect | null;
  onClose: () => void;
  /** Card width in pixels (default `320`; one line takes what it needs). */
  width?: number;
  portalTarget?: Element | null;
  className?: string;
  onPointerEnter?: () => void;
  onPointerLeave?: () => void;
}

/**
 * Details of an item on the frosted glass of tooltips, beside what the pointer rests on. Closes on Escape, scrolling,
 * a press or a resize. An app that decides when to show it passes `anchor` itself; `HoverCardTrigger` does it otherwise.
 */
export function HoverCard({
  anchor,
  onClose,
  width = 320,
  portalTarget,
  className,
  onPointerEnter,
  onPointerLeave,
  ...content
}: HoverCardProps) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const open = anchor !== null;
  const { mounted, closing } = useAnimatedPresence(open, OVERLAY_EXIT_MS);
  // Kept while it closes, so the card fades out with what it showed.
  const [shown, setShown] = useState({ anchor, content });
  if (anchor && (shown.anchor !== anchor || shown.content.title !== content.title)) setShown({ anchor, content });
  const visible = anchor ? content : shown.content;
  const position = useFloatingPosition(mounted, cardRef, () => anchor ?? shown.anchor, computeHoverCardPosition);

  useEffect(() => {
    if (!open) return;
    const dismiss = (event: Event) => {
      if (event.target instanceof Node && cardRef.current?.contains(event.target)) return;
      onCloseRef.current();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCloseRef.current();
    };
    document.addEventListener("pointerdown", dismiss, true);
    window.addEventListener("scroll", dismiss, true);
    window.addEventListener("resize", dismiss);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", dismiss, true);
      window.removeEventListener("scroll", dismiss, true);
      window.removeEventListener("resize", dismiss);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const target = portalTarget === undefined ? (typeof document === "undefined" ? null : document.body) : portalTarget;
  if (!mounted || !target) return null;
  const { eyebrow, title, badges, description, picture, facts, actions, oneLine } = visible;

  return createPortal(
    <div
      ref={cardRef}
      role={actions ? "dialog" : "tooltip"}
      aria-label={actions && typeof title === "string" ? title : undefined}
      className={className ? `fui-hover-card ${className}` : "fui-hover-card"}
      data-one-line={oneLine ? "true" : undefined}
      data-interactive={actions ? "true" : undefined}
      data-closing={closing ? "true" : undefined}
      data-side={position?.side}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      style={{
        width: oneLine ? undefined : width,
        left: position?.left ?? 0,
        top: position?.top ?? 0,
        visibility: position ? undefined : "hidden",
      }}
    >
      {picture && !oneLine ? <div className="fui-hover-card-picture">{picture}</div> : null}
      <div className="fui-hover-card-body">
        {eyebrow ? <div className="fui-hover-card-eyebrow">{eyebrow}</div> : null}
        <div className="fui-hover-card-title">{title}</div>
        {badges ? <div className="fui-hover-card-badges">{badges}</div> : null}
        {facts && facts.length > 0 && !oneLine ? (
          <dl className="fui-hover-card-facts">
            {facts.map((fact, index) => (
              <div key={index}>
                <dt>{fact.label}</dt>
                <dd>{fact.value}</dd>
              </div>
            ))}
          </dl>
        ) : null}
        {description && !oneLine ? <div className="fui-hover-card-text">{description}</div> : null}
      </div>
      {actions && !oneLine ? <div className="fui-hover-card-actions">{actions}</div> : null}
    </div>,
    target,
  );
}

export interface HoverCardTriggerProps extends Omit<HTMLAttributes<HTMLSpanElement>, "content"> {
  content: HoverCardContent;
  /** Time the pointer rests before the card shows (default `450` ms). Keyboard focus shows it at once. */
  delayMs?: number;
  width?: number;
  portalTarget?: Element | null;
}

/** Shows a `HoverCard` when the pointer rests on its children, or when the keyboard reaches them. */
export function HoverCardTrigger({ content, delayMs = HOVER_CARD_DELAY_MS, width, portalTarget, children, ...rest }: HoverCardTriggerProps) {
  const [anchor, setAnchor] = useState<FloatingAnchorRect | null>(null);
  const triggerRef = useRef<HTMLSpanElement | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const schedule = useCallback((run: () => void, ms: number) => {
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(run, ms);
  }, []);
  useEffect(
    () => () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current);
    },
    [],
  );

  const show = () => setAnchor(triggerRef.current?.getBoundingClientRect() ?? null);
  const hide = () => {
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    setAnchor(null);
  };
  const leave = () => (content.actions ? schedule(hide, HOVER_CARD_GRACE_MS) : hide());

  return (
    <>
      <span
        {...rest}
        ref={triggerRef}
        onPointerEnter={(event) => {
          if (event.pointerType !== "touch") schedule(show, anchor ? 0 : delayMs);
        }}
        onPointerLeave={leave}
        onFocus={(event) => {
          if (event.target.matches(":focus-visible")) show();
        }}
        onBlur={leave}
      >
        {children}
      </span>
      <HoverCard
        {...content}
        anchor={anchor}
        onClose={hide}
        width={width}
        portalTarget={portalTarget}
        onPointerEnter={() => schedule(() => undefined, 0)}
        onPointerLeave={leave}
      />
    </>
  );
}
