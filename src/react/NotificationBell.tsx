import { useState } from "react";
import { ICONS } from "../core/icons.js";
import { SvgIcon } from "./ReleaseBody.js";

export interface NotificationBellProps {
  unreadCount: number;
  open?: boolean;
  onClick: () => void;
  label?: string;
  className?: string;
}

/**
 * Title-bar bell trigger carrying a Signature Fill unread count badge (`99+` cap, hidden at `0`)
 * with `460 ms` diagonal pop (`0 → 1`) and `380 ms` `1.24` micro-bump on increments.
 */
export function NotificationBell({
  unreadCount,
  open = false,
  onClick,
  label = "Notifications",
  className,
}: NotificationBellProps) {
  const [badgeState, setBadgeState] = useState<{
    count: number;
    pop: "enter" | "bump" | null;
    seq: number;
  }>({ count: unreadCount, pop: null, seq: 0 });

  if (badgeState.count !== unreadCount) {
    const nextPop =
      badgeState.count === 0 && unreadCount > 0
        ? "enter"
        : unreadCount > badgeState.count
          ? "bump"
          : null;
    setBadgeState({
      count: unreadCount,
      pop: nextPop,
      seq: nextPop ? badgeState.seq + 1 : badgeState.seq,
    });
  }

  const badgeText = unreadCount > 99 ? "99+" : String(unreadCount);
  const ariaLabel = unreadCount > 0 ? `${label} (${unreadCount} unread)` : label;
  const activePop =
    badgeState.count !== unreadCount
      ? badgeState.count === 0 && unreadCount > 0
        ? "enter"
        : unreadCount > badgeState.count
          ? "bump"
          : null
      : badgeState.pop;

  return (
    <button
      type="button"
      className={className ? `fui-notif-bell ${className}` : "fui-notif-bell"}
      aria-label={ariaLabel}
      aria-expanded={open}
      data-tooltip={label}
      onClick={onClick}
    >
      <SvgIcon svg={ICONS.bell} />
      {unreadCount > 0 && (
        <span
          key={activePop ? `pop-${badgeState.seq}` : "static"}
          className="fui-notif-bell-badge"
          data-pop={activePop ?? undefined}
          aria-hidden="true"
        >
          {badgeText}
        </span>
      )}
    </button>
  );
}
