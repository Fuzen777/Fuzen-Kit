import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { acquireModalRecede, releaseModalRecede } from "../core/modal.js";

export interface ActiveRunStatusProps {
  label: string;
  variant?: "inline" | "pill";
  active?: boolean;
  className?: string;
}

/**
 * `12 px` thin ring spinner paired with a subtle text shimmer sweep for active runs.
 * Under Reduced Motion, the shimmer collapses to solid `--fui-fg-secondary` text.
 */
export function ActiveRunStatus({
  label,
  variant = "inline",
  active = true,
  className,
}: ActiveRunStatusProps) {
  const classes = [
    "fui-active-run",
    variant === "pill" ? "fui-active-run--pill" : "",
    className ?? "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <span
      className={classes}
      role="status"
      aria-live="polite"
      data-active={active ? "true" : "false"}
      data-variant={variant}
    >
      {active && <span className="fui-spin-sm" aria-hidden="true" />}
      <span className={active ? "fui-shimmer-text fui-truncate" : "fui-active-run-label fui-truncate"}>{label}</span>
    </span>
  );
}

export interface StreamingToken {
  key: string;
  value: string;
  isNewline: boolean;
  isSpace: boolean;
}

/**
 * Splits accumulating streamed text into stable word/newline/space tokens so previously
 * rendered words keep their keys and never re-blur when new text arrives.
 */
export function tokenizeStreamingText(text: string): StreamingToken[] {
  const parts = text.split(/(\n|[ \t]+)/);
  const tokens: StreamingToken[] = [];
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i]!;
    if (!part) continue;
    tokens.push({
      key: `tok-${i}`,
      value: part,
      isNewline: part === "\n",
      isSpace: /^[ \t]+$/.test(part),
    });
  }
  return tokens;
}

export interface StreamingTextProps {
  /** Accumulating output text; only newly appended words cross-blur in (`210 ms`). */
  text: string;
  className?: string;
}

export function StreamingText({ text, className }: StreamingTextProps) {
  const tokens = tokenizeStreamingText(text);
  const [state, setState] = useState<{ count: number; freshFrom: number }>({
    count: tokens.length,
    freshFrom: tokens.length,
  });

  if (state.count !== tokens.length) {
    setState({
      count: tokens.length,
      freshFrom: tokens.length > state.count ? state.count : tokens.length,
    });
  }

  const activeFreshFrom =
    state.count !== tokens.length
      ? tokens.length > state.count
        ? state.count
        : tokens.length
      : state.freshFrom;

  return (
    <span className={className ? `fui-stream-text ${className}` : "fui-stream-text"}>
      {tokens.map((tok, index) => {
        if (tok.isNewline) return <br key={tok.key} />;
        if (tok.isSpace) return <Fragment key={tok.key}>{tok.value}</Fragment>;
        const isFresh = index >= activeFreshFrom;
        return (
          <span
            key={tok.key}
            className={isFresh ? "fui-stream-word fui-stream-word--enter" : "fui-stream-word"}
          >
            {tok.value}
          </span>
        );
      })}
    </span>
  );
}

export interface SkeletonProps {
  width?: number | string;
  height?: number | string;
  radius?: number | string;
  className?: string;
  style?: CSSProperties;
}

export function Skeleton({ width, height, radius, className, style }: SkeletonProps) {
  const mergedStyle: CSSProperties = {
    ...style,
    width: typeof width === "number" ? `${width}px` : width,
    height: typeof height === "number" ? `${height}px` : height,
    borderRadius: typeof radius === "number" ? `${radius}px` : radius,
  };
  return (
    <div
      className={className ? `fui-skeleton ${className}` : "fui-skeleton"}
      style={mergedStyle}
      aria-hidden="true"
    />
  );
}

export interface SkeletonRevealProps {
  loading: boolean;
  skeleton: ReactNode;
  children: ReactNode;
  className?: string;
}

/**
 * Switches between skeleton shimmer placeholders and real content with a simultaneous
 * `220 ms --fui-ease-surface` fade dissolve (zero grid stagger).
 */
export function SkeletonReveal({
  loading,
  skeleton,
  children,
  className,
}: SkeletonRevealProps) {
  const [everLoaded, setEverLoaded] = useState(!loading);
  const [wasLoading, setWasLoading] = useState(loading);

  if (wasLoading !== loading) {
    setWasLoading(loading);
    if (!loading) setEverLoaded(true);
  }

  return (
    <div
      className={className ? `fui-skeleton-reveal ${className}` : "fui-skeleton-reveal"}
      aria-busy={loading || undefined}
      data-loading={loading ? "true" : "false"}
    >
      {loading ? (
        skeleton
      ) : (
        <div
          className={
            everLoaded
              ? "fui-skeleton-content fui-skeleton-content--reveal"
              : "fui-skeleton-content"
          }
        >
          {children}
        </div>
      )}
    </div>
  );
}

export interface LightboxProps {
  open: boolean;
  onClose: () => void;
  ariaLabel?: string;
  children: ReactNode;
  portalTarget?: HTMLElement | null;
  closeOnBackdrop?: boolean;
  closeOnEscape?: boolean;
  className?: string;
}

/**
 * Minimal portaled lightbox shell (`4 px` frosted dark scrim + `0.92 → 1` `200 ms` zoom,
 * Escape/backdrop close, opener focus restore). Apps render their own media/controls inside.
 */
export function Lightbox({
  open,
  onClose,
  ariaLabel = "Media Preview",
  children,
  portalTarget,
  closeOnBackdrop = true,
  closeOnEscape = true,
  className,
}: LightboxProps) {
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    openerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    surfaceRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (closeOnEscape && event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    const release = typeof acquireModalRecede === "function" ? acquireModalRecede() : null;

    return () => {
      document.removeEventListener("keydown", onKeyDown);
      if (typeof release === "function") release();
      else if (typeof releaseModalRecede === "function") releaseModalRecede();
      openerRef.current?.focus?.();
      openerRef.current = null;
    };
  }, [open, closeOnEscape]);

  if (!open || typeof document === "undefined") return null;

  const target = portalTarget ?? document.body;
  return createPortal(
    <div
      className="fui-lightbox-scrim"
      onMouseDown={(event) => {
        if (closeOnBackdrop && event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={surfaceRef}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        tabIndex={-1}
        className={className ? `fui-lightbox-surface ${className}` : "fui-lightbox-surface"}
      >
        {children}
      </div>
    </div>,
    target,
  );
}
