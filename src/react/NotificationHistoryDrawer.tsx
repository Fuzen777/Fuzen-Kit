import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { ICONS } from "../core/icons.js";
import { isReducedMotion, measureHorizontalOffsetIn } from "../core/motion.js";
import {
  NOTIF_DRAWER_EXIT_MS,
  NOTIF_ROW_EXIT_MS,
  computeNotificationFlyoutPosition,
  filterNotificationHistory,
  formatNotificationRelativeTime,
  formatNotificationTime,
  splitNotificationHistoryByRead,
  type NotificationFlyoutPosition,
  type NotificationHistoryEntry,
  type NotificationHistoryFilter,
  type NotificationTone,
} from "../core/notifications.js";
import { Button } from "./Button.js";
import { SvgIcon } from "./ReleaseBody.js";
import { RemoveButton } from "./RemoveButton.js";
import { useMotionSpeed } from "./motionSpeed.js";
import { useAnimatedPresence } from "./useAnimatedPresence.js";
import { useBlurBehind } from "./useBlurBehind.js";
import { MOTION_MS } from "../core/motionMs.js";

export interface NotificationHistoryDrawerProps {
  open: boolean;
  entries: readonly NotificationHistoryEntry[];
  onClose: () => void;
  onSelect?: (entry: NotificationHistoryEntry) => void;
  onRemove?: (id: number) => void;
  onMarkAllRead?: () => void;
  onClearAll?: () => void;
  /** Title bar height override so the flyout always starts strictly below window controls. */
  titleBarHeight?: number | string;
  /** Optional explicit trigger element to anchor the flyout caret to. */
  anchorEl?: HTMLElement | null;
  /** Optional ref to the trigger bell button to anchor the flyout caret to. */
  anchorRef?: RefObject<HTMLElement | null>;
  reducedMotion?: boolean;
  title?: string;
  emptyTitle?: string;
  emptyDescription?: string;
  /** Where it goes instead of staying in place, for a history rendered inside of `fui-drawer-page`: that element can't be blurred with it inside. */
  portalTarget?: Element | null;
}

const TONE_ICONS: Record<NotificationTone, string> = {
  info: ICONS.info,
  success: ICONS.checkCircle,
  warning: ICONS.warning,
  error: ICONS.xCircle,
};

const TONE_LABELS: Record<NotificationTone, string> = {
  info: "Info",
  success: "Success",
  warning: "Warning",
  error: "Error",
};

function toCssLength(value: number | string): string {
  return typeof value === "number" ? `${value}px` : value;
}

function resolveTitleBarHeightPx(titleBarHeight: number | string | undefined): number {
  if (typeof titleBarHeight === "number" && Number.isFinite(titleBarHeight)) {
    return Math.max(0, titleBarHeight);
  }
  if (typeof titleBarHeight === "string") {
    const trimmed = titleBarHeight.trim();
    const match = trimmed.match(/^([0-9.]+)(px|rem)?$/i);
    if (match) {
      const value = Number(match[1]);
      if (match[2]?.toLowerCase() === "rem") {
        const rootPx =
          typeof window !== "undefined" && typeof getComputedStyle === "function"
            ? Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
            : 16;
        return Math.max(0, value * rootPx);
      }
      return Math.max(0, value);
    }
  }
  if (typeof window !== "undefined" && typeof getComputedStyle === "function") {
    const raw = getComputedStyle(document.documentElement).getPropertyValue(
      "--fui-title-bar-height",
    );
    const parsed = Number.parseFloat(raw);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return 44;
}

/**
 * Bell-anchored Notification History flyout popover strictly below the title bar,
 * with a soft frosted scrim, Origin-Aware Micro-Spring open/close, Underline Inbox
 * Tabs with a sliding indicator, Framed Header unread cards, and click-to-expand
 * compact read rows.
 */
export function NotificationHistoryDrawer({
  open,
  entries,
  onClose,
  onSelect,
  onRemove,
  onMarkAllRead,
  onClearAll,
  titleBarHeight,
  anchorEl,
  anchorRef,
  reducedMotion = false,
  title = "Notifications",
  emptyTitle = "All Caught Up",
  emptyDescription = "No notifications match this filter.",
  portalTarget,
}: NotificationHistoryDrawerProps) {
  const [filter, setFilter] = useState<NotificationHistoryFilter>("all");
  const [confirmingClear, setConfirmingClear] = useState(false);
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<number>>(() => new Set());
  const [leavingIds, setLeavingIds] = useState<ReadonlySet<number>>(() => new Set());
  const [flyoutPos, setFlyoutPos] = useState<NotificationFlyoutPosition | null>(null);
  const [now, setNow] = useState<number>(() => Date.now());

  const drawerRef = useRef<HTMLElement | null>(null);
  const tabsRef = useRef<HTMLDivElement | null>(null);
  const tabBtnRefs = useRef<Partial<Record<NotificationHistoryFilter, HTMLButtonElement | null>>>(
    {},
  );
  const prevTabRef = useRef<NotificationHistoryFilter | null>(null);
  const lastTabRectRef = useRef<{ left: number; width: number } | null>(null);
  const motionSpeed = useMotionSpeed();
  const stretchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearConfirmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const exitTimersRef = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map());

  const [indicator, setIndicator] = useState<{
    left: number;
    width: number;
    ready: boolean;
    animate: boolean;
    stretching: boolean;
  }>({ left: 0, width: 0, ready: false, animate: false, stretching: false });

  const { mounted, closing } = useAnimatedPresence(open, NOTIF_DRAWER_EXIT_MS, {
    reducedMotion,
    scopeRef: drawerRef,
  });
  const overPage = useBlurBehind(open, drawerRef, "page", "soft");

  const resetConfirmClear = useCallback(() => {
    if (clearConfirmTimerRef.current !== null) {
      clearTimeout(clearConfirmTimerRef.current);
      clearConfirmTimerRef.current = null;
    }
    setConfirmingClear(false);
  }, []);

  const toggleExpanded = useCallback((id: number) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const requestRemove = useCallback(
    (id: number) => {
      if (!onRemove || exitTimersRef.current.has(id)) return;
      if (reducedMotion || isReducedMotion(drawerRef.current)) {
        onRemove(id);
        return;
      }
      setLeavingIds((prev) => {
        const next = new Set(prev);
        next.add(id);
        return next;
      });
      const timer = setTimeout(() => {
        exitTimersRef.current.delete(id);
        setLeavingIds((prev) => {
          if (!prev.has(id)) return prev;
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
        onRemove(id);
      }, NOTIF_ROW_EXIT_MS / motionSpeed);
      exitTimersRef.current.set(id, timer);
    },
    [onRemove, reducedMotion, motionSpeed],
  );

  const handleClearClick = useCallback(() => {
    if (!onClearAll || entries.length === 0) return;
    if (confirmingClear) {
      resetConfirmClear();
      onClearAll();
      return;
    }
    setConfirmingClear(true);
    if (clearConfirmTimerRef.current !== null) clearTimeout(clearConfirmTimerRef.current);
    clearConfirmTimerRef.current = setTimeout(() => {
      clearConfirmTimerRef.current = null;
      setConfirmingClear(false);
    }, 3000);
  }, [confirmingClear, entries.length, onClearAll, resetConfirmClear]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        resetConfirmClear();
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose, resetConfirmClear]);

  useEffect(() => {
    if (mounted) return;
    const exitTimers = exitTimersRef.current;
    for (const timer of exitTimers.values()) clearTimeout(timer);
    exitTimers.clear();
    if (clearConfirmTimerRef.current !== null) {
      clearTimeout(clearConfirmTimerRef.current);
      clearConfirmTimerRef.current = null;
    }
    if (stretchTimerRef.current !== null) {
      clearTimeout(stretchTimerRef.current);
      stretchTimerRef.current = null;
    }
    prevTabRef.current = null;
    lastTabRectRef.current = null;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset transient state once unmounted
    setLeavingIds((prev) => (prev.size === 0 ? prev : new Set()));
    setConfirmingClear(false);
    setIndicator((prev) =>
      prev.ready ? { left: 0, width: 0, ready: false, animate: false, stretching: false } : prev,
    );
  }, [mounted]);

  const unreadCount = useMemo(
    () => entries.reduce((total, entry) => total + (entry.read ? 0 : 1), 0),
    [entries],
  );

  // Refresh live relative timestamps on unread cards while open
  useEffect(() => {
    if (!open || unreadCount === 0) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- refresh clock immediately upon opening
    setNow(Date.now());
    const interval = setInterval(() => {
      setNow(Date.now());
    }, 30_000);
    return () => {
      clearInterval(interval);
    };
  }, [open, unreadCount]);
  const filtered = useMemo(
    () => filterNotificationHistory(entries, filter),
    [entries, filter],
  );
  const { unread: unreadEntries, read: readEntries, showReadDivider } = useMemo(
    () => splitNotificationHistoryByRead(filtered),
    [filtered],
  );

  // Measure and anchor flyout below the trigger Bell button
  useLayoutEffect(() => {
    if (!mounted) return;
    const updatePosition = () => {
      const targetAnchor =
        anchorEl ??
        anchorRef?.current ??
        document.querySelector<HTMLElement>('.fui-notif-bell[aria-expanded="true"]') ??
        document.querySelector<HTMLElement>(".fui-notif-bell");
      const rawRect = targetAnchor?.getBoundingClientRect() ?? null;
      const tbHeightPx = resolveTitleBarHeightPx(titleBarHeight);
      const viewportWidth = typeof window !== "undefined" ? window.innerWidth : 0;
      const viewportHeight = typeof window !== "undefined" ? window.innerHeight : 0;
      const flyoutWidth = Math.min(390, Math.max(240, viewportWidth - 24));
      setFlyoutPos(
        computeNotificationFlyoutPosition({
          viewportWidth,
          viewportHeight,
          titleBarHeightPx: tbHeightPx,
          flyoutWidth,
          anchorRect:
            rawRect && rawRect.width > 0
              ? {
                  left: rawRect.left,
                  right: rawRect.right,
                  bottom: rawRect.bottom,
                  width: rawRect.width,
                }
              : null,
        }),
      );
    };

    updatePosition();
    window.addEventListener("resize", updatePosition);
    return () => {
      window.removeEventListener("resize", updatePosition);
    };
  }, [mounted, open, anchorEl, anchorRef, titleBarHeight]);

  // Measure sliding Underline Inbox Tabs indicator
  useLayoutEffect(() => {
    if (!mounted) return;
    const syncIndicator = (allowAnimate: boolean) => {
      const barEl = tabsRef.current;
      const activeBtn = tabBtnRefs.current[filter];
      const rect = barEl && activeBtn ? measureHorizontalOffsetIn(activeBtn, barEl) : null;
      if (!rect) {
        setIndicator((prev) =>
          prev.ready ? { left: 0, width: 0, ready: false, animate: false, stretching: false } : prev,
        );
        return;
      }
      if (
        !allowAnimate &&
        lastTabRectRef.current !== null &&
        Math.abs(lastTabRectRef.current.left - rect.left) < 0.25 &&
        Math.abs(lastTabRectRef.current.width - rect.width) < 0.25
      ) {
        return;
      }
      const tabChanged = prevTabRef.current !== null && prevTabRef.current !== filter;
      const shouldAnimate =
        allowAnimate && tabChanged && !reducedMotion && !isReducedMotion(barEl);
      prevTabRef.current = filter;
      lastTabRectRef.current = rect;

      if (stretchTimerRef.current !== null) {
        clearTimeout(stretchTimerRef.current);
        stretchTimerRef.current = null;
      }

      if (!shouldAnimate) {
        setIndicator((prev) =>
          prev.ready &&
          !prev.animate &&
          !prev.stretching &&
          Math.abs(prev.left - rect.left) < 0.25 &&
          Math.abs(prev.width - rect.width) < 0.25
            ? prev
            : { left: rect.left, width: rect.width, ready: true, animate: false, stretching: false },
        );
      } else {
        setIndicator({
          left: rect.left,
          width: rect.width,
          ready: true,
          animate: true,
          stretching: true,
        });
        stretchTimerRef.current = setTimeout(() => {
          setIndicator((prev) => (prev.stretching ? { ...prev, stretching: false } : prev));
          stretchTimerRef.current = null;
        }, MOTION_MS.glide / 2 / motionSpeed);
      }
    };

    syncIndicator(true);

    const barEl = tabsRef.current;
    if (typeof ResizeObserver === "undefined" || !barEl) return;
    const observer = new ResizeObserver(() => syncIndicator(false));
    observer.observe(barEl);
    const activeBtn = tabBtnRefs.current[filter];
    if (activeBtn) observer.observe(activeBtn);
    return () => {
      observer.disconnect();
    };
  }, [mounted, filter, unreadCount, reducedMotion, motionSpeed]);

  useEffect(() => {
    const exitTimers = exitTimersRef.current;
    return () => {
      if (stretchTimerRef.current !== null) clearTimeout(stretchTimerRef.current);
      if (clearConfirmTimerRef.current !== null) clearTimeout(clearConfirmTimerRef.current);
      for (const timer of exitTimers.values()) clearTimeout(timer);
      exitTimers.clear();
    };
  }, []);

  if (!mounted) return null;

  const tabs: readonly { id: NotificationHistoryFilter; label: string; count?: number }[] = [
    { id: "all", label: "All" },
    { id: "unread", label: "Unread", count: unreadCount > 0 ? unreadCount : undefined },
    { id: "issues", label: "Issues" },
    { id: "missed", label: "Missed" },
  ];

  const backdropStyle: CSSProperties | undefined =
    titleBarHeight !== undefined
      ? { ["--fui-title-bar-height" as string]: toCssLength(titleBarHeight) }
      : undefined;

  const drawerStyle: CSSProperties = {
    ...(titleBarHeight !== undefined
      ? { ["--fui-title-bar-height" as string]: toCssLength(titleBarHeight) }
      : {}),
    ...(flyoutPos
      ? {
          ["--fui-notif-right" as string]: `${flyoutPos.rightPx}px`,
          ["--fui-notif-top" as string]: `${flyoutPos.topPx}px`,
          ["--fui-notif-max-h" as string]: `${flyoutPos.maxHeightPx}px`,
          ...(flyoutPos.caretRightPx !== null
            ? { ["--fui-notif-caret-right" as string]: `${flyoutPos.caretRightPx}px` }
            : {}),
        }
      : {}),
  };

  const renderUnreadCard = (entry: NotificationHistoryEntry) => {
    const isLeaving = leavingIds.has(entry.id);
    const destLabel = entry.target?.label || TONE_LABELS[entry.tone];
    const originLabel = entry.app?.shortName ?? entry.app?.name;
    const hasMeta = Boolean(originLabel) || entry.source === "dnd";

    return (
      <div
        key={entry.id}
        className="fui-notif-row-slot"
        data-leaving={isLeaving ? "true" : undefined}
      >
        <div className="fui-notif-row-slot-inner">
          <div
            className={`fui-notif-row fui-notif-card${onRemove ? " fui-remove-host" : ""}`}
            data-unread="true"
            data-tone={entry.tone}
            data-card-style={entry.cardStyle === "milestone" ? "milestone" : undefined}
            onClick={() => {
              if (!isLeaving) onSelect?.(entry);
            }}
            onContextMenu={(event) => {
              event.preventDefault();
              event.stopPropagation();
              if (onRemove) requestRemove(entry.id);
            }}
          >
            <div
              className="fui-notif-card-head"
              data-tooltip={formatNotificationTime(entry.createdAt)}
            >
              <span className="fui-notif-card-icon" data-tone={entry.tone}>
                <SvgIcon svg={entry.app?.iconSvg ?? TONE_ICONS[entry.tone]} />
              </span>
              <span className="fui-notif-card-dest">{destLabel}</span>
              <span className="fui-notif-row-time">
                {formatNotificationRelativeTime(entry.createdAt, now)}
              </span>
              {onRemove && (
                <RemoveButton
                  className="fui-notif-row-remove"
                  label="Remove"
                  onClick={(event) => {
                    event.stopPropagation();
                    requestRemove(entry.id);
                  }}
                />
              )}
            </div>
            <div className="fui-notif-card-body">
              <div className="fui-notif-row-top">
                <span className="fui-notif-row-title">{entry.title}</span>
                {entry.badge && (
                  <span className="fui-notif-tone-chip" data-tone={entry.tone}>
                    {entry.badge}
                  </span>
                )}
              </div>
              {entry.message && <div className="fui-notif-row-msg">{entry.message}</div>}
              {entry.detail && <div className="fui-notif-row-detail">{entry.detail}</div>}
              {entry.chips && entry.chips.length > 0 && (
                <div className="fui-toast-chips">
                  {entry.chips.map((chip, index) => (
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
              {hasMeta && (
                <div className="fui-notif-row-meta">
                  {originLabel && <span className="fui-notif-row-origin">{originLabel}</span>}
                  {entry.source === "dnd" && (
                    <span
                      className="fui-notif-missed-badge"
                      data-tooltip="Suppressed during fullscreen or Do Not Disturb"
                    >
                      Missed
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  };

  const renderReadRow = (entry: NotificationHistoryEntry) => {
    const isLeaving = leavingIds.has(entry.id);
    const isExpanded = expandedIds.has(entry.id);
    const originParts = [entry.app?.shortName ?? entry.app?.name, entry.target?.label].filter(
      Boolean,
    );
    const openLabel = entry.target?.label ? `Open ${entry.target.label}` : "Open";

    const handleSummaryKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        toggleExpanded(entry.id);
      }
    };

    return (
      <div
        key={entry.id}
        className="fui-notif-row-slot"
        data-leaving={isLeaving ? "true" : undefined}
      >
        <div className="fui-notif-row-slot-inner">
          <div
            className={`fui-notif-row fui-notif-read-row${onRemove ? " fui-remove-host" : ""}`}
            data-unread="false"
            data-tone={entry.tone}
            data-expanded={isExpanded ? "true" : "false"}
            onContextMenu={(event) => {
              event.preventDefault();
              event.stopPropagation();
              if (onRemove) requestRemove(entry.id);
            }}
          >
            <div
              className="fui-notif-read-summary"
              role="button"
              tabIndex={0}
              aria-expanded={isExpanded}
              onClick={() => {
                if (!isLeaving) toggleExpanded(entry.id);
              }}
              onKeyDown={handleSummaryKeyDown}
            >
              <span className="fui-notif-card-icon" data-tone={entry.tone}>
                <SvgIcon svg={entry.app?.iconSvg ?? TONE_ICONS[entry.tone]} />
              </span>
              <span className="fui-notif-read-title">{entry.title}</span>
              {!isExpanded && entry.badge && (
                <span className="fui-notif-tone-chip" data-tone={entry.tone}>
                  {entry.badge}
                </span>
              )}
              {!isExpanded && entry.source === "dnd" && (
                <span
                  className="fui-notif-missed-badge"
                  data-tooltip="Suppressed during fullscreen or Do Not Disturb"
                >
                  Missed
                </span>
              )}
              <span className="fui-notif-row-time">
                {formatNotificationTime(entry.createdAt)}
              </span>
              {onRemove && (
                <RemoveButton
                  className="fui-notif-row-remove"
                  label="Remove"
                  onClick={(event) => {
                    event.stopPropagation();
                    requestRemove(entry.id);
                  }}
                />
              )}
              <span className="fui-notif-read-chevron" aria-hidden="true">
                <SvgIcon svg={ICONS.chevronDown} />
              </span>
            </div>

            <div className="fui-notif-read-expand" aria-hidden={!isExpanded}>
              <div className="fui-notif-read-expand-inner">
                <div
                  className="fui-notif-read-detail-body"
                  onClick={() => {
                    if (!isLeaving && isExpanded && onSelect) onSelect(entry);
                  }}
                >
                  <div className="fui-notif-row-top">
                    <span className="fui-notif-row-title">{entry.title}</span>
                    {entry.badge && (
                      <span className="fui-notif-tone-chip" data-tone={entry.tone}>
                        {entry.badge}
                      </span>
                    )}
                  </div>
                  {entry.message && <div className="fui-notif-row-msg">{entry.message}</div>}
                  {entry.detail && <div className="fui-notif-row-detail">{entry.detail}</div>}
                  {entry.chips && entry.chips.length > 0 && (
                    <div className="fui-toast-chips">
                      {entry.chips.map((chip, index) => (
                        <span
                          key={`${chip.label}-${index}`}
                          className="fui-toast-chip"
                          data-chip-tone={
                            chip.tone && chip.tone !== "neutral" ? chip.tone : undefined
                          }
                        >
                          <span className="fui-toast-chip-value">{chip.value}</span>
                          <span>{chip.label}</span>
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="fui-notif-read-detail-foot">
                    <div className="fui-notif-row-meta">
                      {originParts.length > 0 && (
                        <span className="fui-notif-row-origin">{originParts.join(" · ")}</span>
                      )}
                      {entry.source === "dnd" && (
                        <span
                          className="fui-notif-missed-badge"
                          data-tooltip="Suppressed during fullscreen or Do Not Disturb"
                        >
                          Missed
                        </span>
                      )}
                    </div>
                    {onSelect && (
                      <button
                        type="button"
                        className="fui-notif-read-open-btn"
                        tabIndex={isExpanded ? 0 : -1}
                        onClick={(event) => {
                          event.stopPropagation();
                          if (!isLeaving) onSelect(entry);
                        }}
                      >
                        <span>{openLabel}</span>
                        <SvgIcon svg={ICONS.chevronRight} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  };

  const flyout = (
    <>
      <div
        className={`fui-notif-drawer-backdrop${overPage}`}
        style={backdropStyle}
        data-closing={closing ? "true" : undefined}
        data-fui-reduced-motion={reducedMotion ? "true" : undefined}
        aria-hidden="true"
        onClick={() => {
          resetConfirmClear();
          onClose();
        }}
      />
      <aside
        ref={drawerRef}
        className="fui-notif-drawer"
        style={drawerStyle}
        data-has-caret={flyoutPos?.hasAnchor ? "true" : undefined}
        data-closing={closing ? "true" : undefined}
        data-fui-reduced-motion={reducedMotion ? "true" : undefined}
        role="dialog"
        aria-label={title}
      >
        <div className="fui-notif-drawer-clip">
          <div className="fui-notif-drawer-head">
            <h2 className="fui-notif-drawer-title">{title}</h2>
            <div className="fui-notif-drawer-actions">
              {onMarkAllRead && (
                <button
                  type="button"
                  className="fui-notif-icon-btn"
                  aria-label="Mark All Read"
                  data-tooltip="Mark All Read"
                  disabled={unreadCount === 0}
                  onClick={onMarkAllRead}
                >
                  <SvgIcon svg={ICONS.checkCheck} />
                </button>
              )}
              {onClearAll &&
                (confirmingClear ? (
                  <Button
                    variant="danger"
                    size="sm"
                    className="fui-notif-confirm-pill"
                    onClick={handleClearClick}
                  >
                    Confirm Clear
                  </Button>
                ) : (
                  <button
                    type="button"
                    className="fui-notif-icon-btn"
                    aria-label="Clear All"
                    data-tooltip="Clear All"
                    disabled={entries.length === 0}
                    onClick={handleClearClick}
                  >
                    <SvgIcon svg={ICONS.trash} />
                  </button>
                ))}
              <button
                type="button"
                className="fui-notif-icon-btn"
                aria-label="Close"
                data-tooltip="Close"
                onClick={() => {
                  resetConfirmClear();
                  onClose();
                }}
              >
                <SvgIcon svg={ICONS.close} />
              </button>
            </div>
          </div>

          <div
            ref={tabsRef}
            className="fui-notif-drawer-tabs"
            role="group"
            aria-label="Filter Notifications"
          >
            {tabs.map((tab) => (
              <button
                key={tab.id}
                ref={(el) => {
                  tabBtnRefs.current[tab.id] = el;
                }}
                type="button"
                className="fui-notif-tab"
                aria-pressed={filter === tab.id}
                onClick={() => setFilter(tab.id)}
              >
                <span>{tab.label}</span>
                {tab.count !== undefined && (
                  <span className="fui-notif-tab-count">{tab.count}</span>
                )}
              </button>
            ))}
            {indicator.ready && (
              <span
                className="fui-notif-tab-indicator"
                data-animate={indicator.animate ? "true" : undefined}
                data-stretching={indicator.stretching ? "true" : undefined}
                style={{
                  width: `${indicator.width}px`,
                  transform: `translateX(${indicator.left}px)${indicator.stretching ? " scaleX(1.12)" : ""}`,
                }}
                aria-hidden="true"
              />
            )}
          </div>

          <div className="fui-notif-drawer-list">
            {filtered.length === 0 ? (
              <div className="fui-notif-empty-wrap">
                <div className="fui-notif-empty">
                  <div className="fui-notif-empty-icon">
                    <SvgIcon svg={ICONS.bell} />
                  </div>
                  <h3 className="fui-notif-empty-title">{emptyTitle}</h3>
                  <p className="fui-notif-empty-desc">{emptyDescription}</p>
                </div>
              </div>
            ) : (
              <>
                {unreadEntries.map(renderUnreadCard)}
                {showReadDivider && (
                  <div className="fui-notif-read-divider">
                    <span>Read</span>
                  </div>
                )}
                {readEntries.map(renderReadRow)}
              </>
            )}
          </div>
        </div>
      </aside>
    </>
  );
  return portalTarget ? createPortal(flyout, portalTarget) : flyout;
}
