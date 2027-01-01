import {
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { ICONS } from "../core/icons.js";
import {
  formatToastRelativeTime,
  isCompactToast,
  measureCompactOverflow,
  resolveToastBaseWash,
  resolveToastHeaderLabel,
  type NotificationAppIdentity,
  type NotificationCardStyle,
  type NotificationChip,
  type NotificationTarget,
  type NotificationTone,
} from "../core/notifications.js";
import { SvgIcon } from "./ReleaseBody.js";
import { RemoveButton } from "./RemoveButton.js";

export interface ToastCardAction {
  label: string;
  variant?: "secondary" | "danger";
}

export interface ToastCardProps {
  tone: NotificationTone;
  title: ReactNode;
  message?: ReactNode;
  detail?: ReactNode;
  cardStyle?: NotificationCardStyle;
  badge?: string;
  chips?: readonly NotificationChip[];
  /** Optional custom sub-content (e.g. skipped export details). */
  children?: ReactNode;
  count?: number;
  revision?: number;
  /** The main button. */
  action?: ToastCardAction;
  /** Other buttons, shown before the main one. */
  secondaryActions?: readonly ToastCardAction[];
  actionBusy?: boolean;
  /** Which of `secondaryActions` is running while `actionBusy`, or null for the main one. */
  busySecondaryIndex?: number | null;
  /** Remaining countdown fraction in `[0, 1]`, or `null` for sticky/unbounded cards. */
  countdownRatio?: number | null;
  showCountdown?: boolean;
  /** Explicitly marks the card sticky (`ttlMs: null`), showing `"Sticky"` and full base wash. */
  sticky?: boolean;
  /** Optional override for the framed header destination label. */
  headerLabel?: string;
  /** Creation/arrival timestamp in ms for live relative header timestamps (`Just now`, `4s ago`). */
  createdAt?: number;
  /** Current clock timestamp in ms used to compute relative age. */
  now?: number;
  /** Explicit header timestamp string override (bypasses `createdAt`/`now` formatting). */
  timestampLabel?: string;
  variant?: "in-app" | "desktop";
  app?: NotificationAppIdentity;
  target?: NotificationTarget;
  className?: string;
  onDismiss: () => void;
  onAction?: () => void;
  onSecondaryAction?: (index: number) => void;
  onOpen?: () => void;
  onContextDismiss?: () => void;
}

const TONE_ICONS: Record<NotificationTone, string> = {
  info: ICONS.info,
  success: ICONS.checkCircle,
  warning: ICONS.warning,
  error: ICONS.xCircle,
};

/** Draws one line while its text fits, and the full card while it doesn't. */
function useCompactLayout(wanted: boolean, contentKey: string) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [tooNarrow, setTooNarrow] = useState<{ contentKey: string; neededWidth: number } | null>(null);
  const neededWidth = tooNarrow?.contentKey === contentKey ? tooNarrow.neededWidth : 0;

  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!wanted || !card) return;
    const check = () => {
      if (neededWidth > 0) {
        if (card.offsetWidth >= neededWidth) setTooNarrow(null);
        return;
      }
      const overflow = measureCompactOverflow(card);
      if (overflow > 0) setTooNarrow({ contentKey, neededWidth: card.offsetWidth + overflow });
    };
    check();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(check);
    observer.observe(card);
    return () => observer.disconnect();
  }, [wanted, contentKey, neededWidth]);

  return { cardRef, isCompact: wanted && neededWidth === 0 };
}

/**
 * Framed Header Strip toast card: `8 px` radius, `2D` specular top catch-light +
 * grounding dark shadow, recessed Page-tinted header strip with leading icon,
 * destination label, live tabular timestamp whose place the `×` takes while the card is pointed at,
 * Whisper Base Wash (`3.5%` on timed Success/Warning, `7%` on Error/Sticky),
 * and Crisp Hard-Edge Body Background Sweep countdown inside the body only. Buttons sit beside
 * the text and take a row of their own only when there's no room. `cardStyle="compact"` is one
 * line for quick feedback (see `NotificationCardStyle`).
 */
export function ToastCard({
  tone,
  title,
  message,
  detail,
  cardStyle,
  badge,
  chips,
  children,
  count = 1,
  revision = 0,
  action,
  secondaryActions,
  actionBusy = false,
  busySecondaryIndex = null,
  countdownRatio = null,
  showCountdown = true,
  sticky,
  headerLabel,
  createdAt,
  now,
  timestampLabel,
  variant = "in-app",
  app,
  target,
  className,
  onDismiss,
  onAction,
  onSecondaryAction,
  onOpen,
  onContextDismiss,
}: ToastCardProps) {
  const isDesktop = variant === "desktop";
  const classes = className ? `fui-toast-card fui-remove-host ${className}` : "fui-toast-card fui-remove-host";
  const clampedRatio =
    countdownRatio === null ? null : Math.max(0, Math.min(1, countdownRatio));
  const isSticky = sticky ?? (showCountdown && clampedRatio === null);
  const baseWash = resolveToastBaseWash(tone, isSticky);

  const destinationLabel = resolveToastHeaderLabel({
    variant,
    tone,
    app,
    target,
    headerLabel,
  });

  const resolvedTimestamp =
    timestampLabel ??
    (isSticky
      ? "Sticky"
      : createdAt !== undefined
        ? formatToastRelativeTime(createdAt, now ?? createdAt, false)
        : "Just now");

  const showSweep = showCountdown && !isSticky && clampedRatio !== null;
  const secondaryButtons = onSecondaryAction ? (secondaryActions ?? []) : [];
  const mainButton = onAction ? action : undefined;
  const { cardRef, isCompact } = useCompactLayout(
    isCompactToast({
      cardStyle,
      tone,
      detail: detail ?? children,
      badge,
      chips,
      buttonCount: secondaryButtons.length + (mainButton ? 1 : 0),
    }),
    [title, message, count, mainButton?.label ?? secondaryButtons[0]?.label]
      .map((part) => (typeof part === "object" ? "" : String(part)))
      .join("\n"),
  );

  const handleCardClick = () => {
    if (onOpen) {
      onOpen();
      return;
    }
    onDismiss();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      onDismiss();
    }
  };

  const handleContextMenu = (event: MouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (onContextDismiss) {
      onContextDismiss();
    } else {
      onDismiss();
    }
  };

  const renderButton = (button: ToastCardAction, index: number | null) => {
    const isBusy = actionBusy && busySecondaryIndex === index;
    const isTinted = index === null && (tone === "warning" || tone === "error");
    return (
      <button
        key={index ?? "main"}
        type="button"
        disabled={actionBusy}
        className={
          button.variant === "danger"
            ? "fui-toast-action-btn fui-toast-action-btn--danger"
            : isTinted
              ? "fui-toast-action-btn fui-toast-action-btn--tinted"
              : "fui-toast-action-btn"
        }
        onClick={(event) => {
          event.stopPropagation();
          if (index === null) onAction?.();
          else onSecondaryAction?.(index);
        }}
      >
        {isBusy ? (
          <SvgIcon svg={ICONS.loader} className="fui-spin" />
        ) : button.label === "Undo" ? (
          <SvgIcon svg={ICONS.undo} />
        ) : null}
        <span className="fui-truncate">{button.label}</span>
      </button>
    );
  };

  const buttons = (secondaryButtons.length > 0 || mainButton) && (
    <div className="fui-toast-action-row">
      {secondaryButtons.map((button, index) => renderButton(button, index))}
      {mainButton && renderButton(mainButton, null)}
    </div>
  );

  const leadIcon =
    isDesktop && app?.iconSvg ? (
      <span
        className="fui-toast-mini-app"
        data-tooltip={app.name}
        aria-hidden="true"
        dangerouslySetInnerHTML={{ __html: app.iconSvg }}
      />
    ) : (
      <SvgIcon svg={TONE_ICONS[tone]} className="fui-toast-head-icon" />
    );

  const closeButton = (
    <RemoveButton
      className="fui-toast-close"
      label="Dismiss"
      onClick={(event) => {
        event.stopPropagation();
        onDismiss();
      }}
    />
  );

  const sweep = showSweep && (
    <div
      className="fui-toast-sweep"
      style={{ "--fui-toast-ratio": clampedRatio.toFixed(4) } as CSSProperties}
      aria-hidden="true"
    />
  );

  const countPill = count > 1 && (
    <span
      key={`${count}-${revision}`}
      className={revision > 0 ? "fui-toast-count fui-toast-count-bump" : "fui-toast-count"}
    >
      ×{count}
    </span>
  );

  const hasMessage = message !== undefined && message !== null && message !== "";

  return (
    <div
      ref={cardRef}
      className={classes}
      data-tone={tone}
      data-base-wash={baseWash}
      data-card-style={cardStyle === "milestone" ? "milestone" : undefined}
      data-layout={isCompact ? "compact" : undefined}
      data-variant={variant}
      role={tone === "error" ? "alert" : "status"}
      onClick={handleCardClick}
      onKeyDown={handleKeyDown}
      onContextMenu={handleContextMenu}
    >
      {isCompact ? (
        <>
          {sweep}
          {leadIcon}
          <div className="fui-toast-line">
            <span className="fui-toast-card-title">{title}</span>
            {hasMessage && <span className="fui-toast-message">{message}</span>}
          </div>
          {countPill}
          {buttons}
          {closeButton}
        </>
      ) : (
        <>
          <div className="fui-toast-head">
            {leadIcon}
            <span className="fui-toast-dest">{destinationLabel}</span>
            <span className="fui-toast-time">{resolvedTimestamp}</span>
            {closeButton}
          </div>

          <div className="fui-toast-body">
            {sweep}

            <div className="fui-toast-body-inner">
              <div className="fui-toast-text">
                <div className="fui-toast-title-row">
                  <div className="fui-toast-card-title">{title}</div>
                  {badge && <span className="fui-toast-badge">{badge}</span>}
                  {countPill}
                </div>
                {hasMessage && <div className="fui-toast-message">{message}</div>}
                {detail !== undefined && detail !== null && detail !== "" && (
                  <div className="fui-toast-detail">{detail}</div>
                )}
                {chips && chips.length > 0 && (
                  <div className="fui-toast-chips">
                    {chips.map((chip, index) => (
                      <span
                        key={`${chip.label}-${index}`}
                        className="fui-toast-chip"
                        data-chip-tone={chip.tone && chip.tone !== "neutral" ? chip.tone : undefined}
                      >
                        <span className="fui-toast-chip-value">{chip.value}</span>
                        <span>{chip.label}</span>
                      </span>
                    ))}
                  </div>
                )}
                {children && <div className="fui-toast-extra">{children}</div>}
              </div>
              {buttons}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
