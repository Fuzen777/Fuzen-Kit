import type { ReactNode } from "react";
import { ICONS } from "../core/icons.js";
import type { StatusMessageAction, StatusTone } from "../core/primitives.js";
import { Button } from "./Button.js";
import { SvgIcon } from "./ReleaseBody.js";
import { truncateText } from "./truncate.js";

export interface StatusMessageProps {
  tone: StatusTone;
  message: ReactNode;
  title?: ReactNode;
  /** Technical cause, path, or detail text (selectable for copying). */
  detail?: ReactNode;
  /** Renders `detail` in monospace (`--fui-font-mono`, default `true`). */
  detailMono?: boolean;
  /** Main fix action rendered on the right with a `16%` tone-tinted fill (`Control` for `neutral`). */
  primaryAction?: StatusMessageAction;
  /** Secondary escape action rendered boxless to the left of `primaryAction`. */
  secondaryAction?: StatusMessageAction;
  onDismiss?: () => void;
  icon?: ReactNode;
  className?: string;
}

const STATUS_ICONS: Record<StatusTone, string> = {
  success: ICONS.checkCircle,
  warning: ICONS.warning,
  error: ICONS.alertCircle,
  neutral: ICONS.info,
};

/**
 * Shared `DESIGN.md › Feedback › Status Messages` inline banner covering all four tones
 * (`success`, `warning`, `error`, `neutral`), selectable `12 px` detail, and `sm` actions
 * (`boxless` escape left, `16%` tone-tinted or `Control` fix right) beside the text, level with its
 * last line. They take a row of their own only when there is no room.
 */
export function StatusMessage({
  tone,
  message,
  title,
  detail,
  detailMono = true,
  primaryAction,
  secondaryAction,
  onDismiss,
  icon,
  className,
}: StatusMessageProps) {
  const hasActions = Boolean(primaryAction || secondaryAction);

  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      data-tone={tone}
      className={className ? `fui-status-message ${className}` : "fui-status-message"}
    >
      <div className="fui-status-message-head">
        <span className="fui-status-message-icon" aria-hidden="true">
          {icon !== undefined ? icon : <SvgIcon svg={STATUS_ICONS[tone]} />}
        </span>

        <div className="fui-status-message-content">
          <div className="fui-status-message-copy">
            {title !== undefined && title !== null && title !== "" && (
              <div className="fui-status-message-title">{title}</div>
            )}
            <div className="fui-status-message-body">{message}</div>
            {detail !== undefined && detail !== null && detail !== "" && (
              <div
                className="fui-status-message-detail"
                data-mono={detailMono ? "true" : "false"}
              >
                {detail}
              </div>
            )}
          </div>

          {hasActions && (
            <div className="fui-status-message-actions">
              {secondaryAction && (
                <Button
                  variant="boxless"
                  size="sm"
                  loading={secondaryAction.loading}
                  disabled={secondaryAction.disabled}
                  tooltip={secondaryAction.tooltip}
                  onClick={secondaryAction.onClick}
                >
                  {secondaryAction.label}
                </Button>
              )}
              {primaryAction && (
                <button
                  type="button"
                  className="fui-btn fui-btn-fix fui-btn-sm"
                  data-tone={tone}
                  data-loading={primaryAction.loading ? "true" : undefined}
                  aria-busy={primaryAction.loading || undefined}
                  disabled={Boolean(primaryAction.disabled || primaryAction.loading)}
                  data-tooltip={primaryAction.tooltip || undefined}
                  onClick={primaryAction.onClick}
                >
                  <span className="fui-btn-content">{truncateText(primaryAction.label)}</span>
                  {primaryAction.loading && (
                    <span className="fui-btn-spinner" aria-hidden="true" />
                  )}
                </button>
              )}
            </div>
          )}
        </div>

        {onDismiss && (
          <Button
            variant="ghost"
            size="icon-sm"
            tooltip="Dismiss"
            aria-label="Dismiss"
            onClick={onDismiss}
            icon={<SvgIcon svg={ICONS.close} />}
          />
        )}
      </div>
    </div>
  );
}
