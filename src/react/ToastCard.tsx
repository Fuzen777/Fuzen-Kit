import { type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { ICONS } from "../core/icons.js";
import {
  formatToastRelativeTime,
  resolveToastBaseWash,
  resolveToastHeaderLabel,
  type NotificationAppIdentity,
  type NotificationCardStyle,
  type NotificationChip,
  type NotificationTarget,
  type NotificationTone,
} from "../core/notifications.js";
import { SvgIcon } from "./ReleaseBody.js";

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
  action?: ToastCardAction;
  actionBusy?: boolean;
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
  onOpen?: () => void;
  onContextDismiss?: () => void;
}

const TONE_ICONS: Record<NotificationTone, string> = {
  info: ICONS.info,
  success: ICONS.checkCircle,
  warning: ICONS.warning,
  error: ICONS.xCircle,
};

/**
 * Framed Header Strip toast card: `8 px` radius, `2D` specular top catch-light +
 * grounding dark shadow, recessed Page-tinted header strip with leading icon,
 * destination label, live tabular timestamp and `22 px` round dismiss `×`,
 * Whisper Base Wash (`3.5%` on timed Success/Warning, `7%` on Error/Sticky),
 * and Crisp Hard-Edge Body Background Sweep countdown inside the body only.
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
  actionBusy = false,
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
  onOpen,
  onContextDismiss,
}: ToastCardProps) {
  const isDesktop = variant === "desktop";
  const classes = className ? `fui-toast-card ${className}` : "fui-toast-card";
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
  const isTintedAction =
    action?.variant === "danger" || tone === "warning" || tone === "error";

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

  return (
    <div
      className={classes}
      data-tone={tone}
      data-base-wash={baseWash}
      data-card-style={cardStyle === "milestone" ? "milestone" : undefined}
      data-variant={variant}
      role={tone === "error" ? "alert" : "status"}
      onClick={handleCardClick}
      onKeyDown={handleKeyDown}
      onContextMenu={handleContextMenu}
    >
      <div className="fui-toast-head">
        {isDesktop && app?.iconSvg ? (
          <span
            className="fui-toast-mini-app"
            data-tooltip={app.name}
            aria-hidden="true"
            dangerouslySetInnerHTML={{ __html: app.iconSvg }}
          />
        ) : (
          <SvgIcon svg={TONE_ICONS[tone]} className="fui-toast-head-icon" />
        )}
        <span className="fui-toast-dest">{destinationLabel}</span>
        <span className="fui-toast-time">{resolvedTimestamp}</span>
        <button
          type="button"
          className="fui-toast-close"
          aria-label="Dismiss"
          data-tooltip="Dismiss"
          onClick={(event) => {
            event.stopPropagation();
            onDismiss();
          }}
        >
          <SvgIcon svg={ICONS.close} />
        </button>
      </div>

      <div className="fui-toast-body">
        {showSweep && (
          <div
            className="fui-toast-sweep"
            style={{ "--fui-toast-ratio": clampedRatio.toFixed(4) } as CSSProperties}
            aria-hidden="true"
          />
        )}

        <div className="fui-toast-body-inner">
          <div className="fui-toast-title-row">
            <div className="fui-toast-card-title">{title}</div>
            {badge && <span className="fui-toast-badge">{badge}</span>}
            {count > 1 && (
              <span
                key={`${count}-${revision}`}
                className={
                  revision > 0 ? "fui-toast-count fui-toast-count-bump" : "fui-toast-count"
                }
              >
                ×{count}
              </span>
            )}
          </div>
          {message !== undefined && message !== null && message !== "" && (
            <div className="fui-toast-message">{message}</div>
          )}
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
          {action && onAction && (
            <div className="fui-toast-action-row">
              <button
                type="button"
                disabled={actionBusy}
                className={
                  action.variant === "danger"
                    ? "fui-toast-action-btn fui-toast-action-btn--danger"
                    : isTintedAction
                      ? "fui-toast-action-btn fui-toast-action-btn--tinted"
                      : "fui-toast-action-btn"
                }
                onClick={(event) => {
                  event.stopPropagation();
                  onAction();
                }}
              >
                {actionBusy ? (
                  <SvgIcon svg={ICONS.loader} className="fui-spin" />
                ) : action.label === "Undo" ? (
                  <SvgIcon svg={ICONS.undo} />
                ) : null}
                <span>{action.label}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
