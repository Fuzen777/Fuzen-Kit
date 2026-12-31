import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import {
  DEFAULT_HOVER_RESUME_FLOOR_MS,
  DEFAULT_TOAST_TTL_MS,
  TOAST_EXIT_MS,
  measureToastLeaveGeometry,
  measureToastOverlayRoom,
  playNotificationSound,
  type NotificationAppIdentity,
  type NotificationDensity,
  type ToastLeaveGeometry,
} from "../../core/notifications.js";
import { isKeyboardFocus } from "../../core/primitives.js";
import { attachTooltipHost } from "../../core/tooltip.js";
import { ToastCard } from "../../react/ToastCard.js";
import { ToastWaitingCount } from "../../react/ToastProvider.js";
import { useWaitingToasts } from "../../react/useWaitingToasts.js";
import {
  dismissOverlayNotification,
  getOverlayConfig,
  getOverlayNotifications,
  hideOverlayWindow,
  openOverlayNotification,
  pressOverlayNotificationAction,
  resizeOverlayWindow,
  watchOverlayConfig,
  watchOverlayNotifications,
  type OverlayConfig,
  type OverlayNotification,
} from "../notificationsHost.js";

export interface ToastOverlayProps {
  /** Fallback app identity if none is configured on the Rust plugin builder. */
  defaultApp?: NotificationAppIdentity;
  density?: NotificationDensity;
  reducedMotion?: boolean;
  /** Set true if the overlay WebView does not already call `attachTooltipHost()`. */
  manageTooltips?: boolean;
}

interface OverlayEntry {
  item: OverlayNotification;
  ttlMs: number | null;
  remainingMs: number | null;
  startedAt: number | null;
  arrivedAt: number;
  leaving: boolean;
  /** Out of sight, with its timer stopped, until there is room. */
  waiting: boolean;
}

/** The last button is the main one. */
function splitActions(item: OverlayNotification) {
  const actions = item.actions ?? [];
  return { action: actions.at(-1), secondaryActions: actions.slice(0, -1) };
}

/** Restarts a stopped timer, leaving enough time to read. */
function resumeClock(entry: OverlayEntry, now: number): OverlayEntry {
  if (entry.ttlMs === null || entry.remainingMs === null || entry.startedAt !== null) return entry;
  const floor = Math.min(entry.ttlMs, DEFAULT_HOVER_RESUME_FLOOR_MS);
  return { ...entry, remainingMs: Math.max(entry.remainingMs, floor), startedAt: now };
}

function stopClock(entry: OverlayEntry, now: number): OverlayEntry {
  if (entry.remainingMs === null || entry.startedAt === null) return entry;
  const elapsed = Math.max(0, now - entry.startedAt);
  return { ...entry, remainingMs: Math.max(0, entry.remainingMs - elapsed), startedAt: null };
}

/**
 * Mount inside the transparent `?window=fuzen-toasts` WebView window created by
 * `tauri-plugin-fuzen-notifications`. Renders Style A2 desktop cards with
 * `Avatar + Tone Dot`, hover-pausable `2 px` countdown rails, dynamic
 * `ResizeObserver` sizing, click-to-open, and right-click/× silent dismiss.
 */
export function ToastOverlay({
  defaultApp,
  density = "compact",
  reducedMotion = false,
  manageTooltips = true,
}: ToastOverlayProps) {
  const [entries, setEntries] = useState<OverlayEntry[]>([]);
  const [config, setConfig] = useState<OverlayConfig>({
    corner: "br",
    showCountdown: true,
    sound: false,
    overlayUrl: "index.html?window=fuzen-toasts",
  });
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  const hoveredRef = useRef(false);
  const focusedRef = useRef(false);
  const hasActiveRef = useRef(false);
  const [tickNow, setTickNow] = useState(() => Date.now());
  const containerRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const slotRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const [leaveGeoms, setLeaveGeoms] = useState<ReadonlyMap<number, ToastLeaveGeometry>>(
    () => new Map(),
  );
  const hasLeavingRef = useRef(false);
  const lastSoundKeyRef = useRef<string>("");
  const dismissingIdsRef = useRef<Set<number>>(new Set());
  const exitTimersRef = useRef<Map<number, number>>(new Map());
  const lastReportedHeightRef = useRef<number | null>(null);
  const hasLeaving = entries.some((entry) => entry.leaving);
  const isTopCorner = config.corner === "tl" || config.corner === "tr";

  useLayoutEffect(() => {
    const aliveIds = new Set(entries.map((entry) => entry.item.id));
    let changed = false;
    const next = new Map<number, ToastLeaveGeometry>();

    for (const [id, geom] of leaveGeoms) {
      if (aliveIds.has(id)) {
        next.set(id, geom);
      } else {
        changed = true;
      }
    }

    if (!reducedMotion) {
      const newlyLeaving = entries.filter((entry) => entry.leaving && !next.has(entry.item.id));
      if (newlyLeaving.length > 0) {
        const liveIds = entries
          .filter((entry) => !entry.leaving || !next.has(entry.item.id))
          .map((entry) => entry.item.id);
        for (const entry of newlyLeaving) {
          const geom = measureToastLeaveGeometry({
            itemId: entry.item.id,
            orderedIds: liveIds,
            getSlotElement: (id) => slotRefs.current.get(id) ?? null,
            stackEl: listRef.current,
            viewportEl: containerRef.current,
            anchor: isTopCorner ? "top" : "bottom",
          });
          next.set(entry.item.id, geom);
          changed = true;
        }
      }
    }

    if (changed) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- synchronous pre-paint detach geometry capture
      setLeaveGeoms(next);
    }
  }, [entries, reducedMotion, isTopCorner, leaveGeoms]);

  useEffect(() => {
    const timers = exitTimersRef.current;
    return () => {
      for (const timer of timers.values()) window.clearTimeout(timer);
      timers.clear();
    };
  }, []);

  const requestDismiss = useCallback(
    (id: number) => {
      if (dismissingIdsRef.current.has(id)) return;
      dismissingIdsRef.current.add(id);
      if (reducedMotion) {
        void dismissOverlayNotification(id);
        return;
      }
      hasLeavingRef.current = true;
      setEntries((prev) =>
        prev.map((entry) =>
          entry.item.id === id ? { ...entry, leaving: true, startedAt: null } : entry,
        ),
      );
      const timer = window.setTimeout(() => {
        exitTimersRef.current.delete(id);
        void dismissOverlayNotification(id);
      }, TOAST_EXIT_MS);
      exitTimersRef.current.set(id, timer);
    },
    [reducedMotion],
  );

  const syncEntries = useCallback(
    (incoming: readonly OverlayNotification[], playSound: boolean) => {
      const now = Date.now();
      const aliveIds = new Set(incoming.map((item) => item.id));
      for (const id of [...dismissingIdsRef.current]) {
        if (!aliveIds.has(id)) dismissingIdsRef.current.delete(id);
      }
      for (const [id, timer] of [...exitTimersRef.current.entries()]) {
        if (!aliveIds.has(id)) {
          window.clearTimeout(timer);
          exitTimersRef.current.delete(id);
        }
      }
      if (incoming.length === 0) {
        hoveredRef.current = false;
        focusedRef.current = false;
        pausedRef.current = false;
        hasActiveRef.current = false;
        setPaused(false);
        setEntries([]);
        return;
      }
      hasActiveRef.current = true;
      const newest = incoming[incoming.length - 1];
      setEntries((prev) => {
        const prevById = new Map(prev.map((entry) => [entry.item.id, entry]));
        return incoming.map((item) => {
          const ttl = item.ttlMs === undefined ? DEFAULT_TOAST_TTL_MS : item.ttlMs;
          const existing = prevById.get(item.id);
          if (existing && existing.item.revision === item.revision) {
            return { ...existing, item };
          }
          if (existing && existing.item.revision !== item.revision) {
            dismissingIdsRef.current.delete(item.id);
            const exitTimer = exitTimersRef.current.get(item.id);
            if (exitTimer !== undefined) {
              window.clearTimeout(exitTimer);
              exitTimersRef.current.delete(item.id);
            }
          }
          const shouldPlaySound =
            item.sound === "completion" ||
            item.sound === "default" ||
            (item.sound === undefined && playSound);
          if (shouldPlaySound && newest && newest.id === item.id) {
            const soundKey = `${item.id}:${item.revision}`;
            if (lastSoundKeyRef.current !== soundKey) {
              lastSoundKeyRef.current = soundKey;
              playNotificationSound(item.tone, item.sound, playSound);
            }
          }
          return {
            item,
            ttlMs: ttl,
            remainingMs: ttl,
            startedAt: ttl !== null && !pausedRef.current ? now : null,
            arrivedAt: now,
            leaving: false,
            waiting: false,
          };
        });
      });
    },
    [],
  );

  useEffect(() => {
    if (!manageTooltips || !containerRef.current) return;
    return attachTooltipHost(containerRef.current);
  }, [manageTooltips]);

  useEffect(() => {
    let active = true;
    let soundEnabled = false;
    void Promise.all([getOverlayConfig(), getOverlayNotifications()]).then(([cfg, initial]) => {
      if (!active) return;
      soundEnabled = cfg.sound;
      setConfig(cfg);
      syncEntries(initial, cfg.sound);
    });
    const stopList = watchOverlayNotifications((next) => {
      if (active) syncEntries(next, soundEnabled);
    });
    const stopCfg = watchOverlayConfig((next) => {
      if (!active) return;
      soundEnabled = next.sound;
      setConfig(next);
    });
    return () => {
      active = false;
      stopList();
      stopCfg();
    };
  }, [syncEntries]);

  const applyPaused = useCallback((nextPaused: boolean) => {
    if (pausedRef.current === nextPaused) return;
    const now = Date.now();
    pausedRef.current = nextPaused;
    setPaused(nextPaused);
    setTickNow(now);
    setEntries((prev) =>
      prev.map((entry) => {
        if (entry.leaving || entry.waiting) return entry;
        return nextPaused ? stopClock(entry, now) : resumeClock(entry, now);
      }),
    );
  }, []);

  const setWaiting = useCallback((ids: readonly number[]) => {
    setEntries((prev) => {
      const isWaiting = (entry: OverlayEntry) => !entry.leaving && ids.includes(entry.item.id);
      if (prev.every((entry) => entry.waiting === isWaiting(entry))) return prev;
      const now = Date.now();
      return prev.map((entry) => {
        const waiting = isWaiting(entry);
        if (entry.waiting === waiting) return entry;
        const next = { ...entry, waiting };
        if (waiting) return stopClock(next, now);
        return entry.leaving || pausedRef.current ? next : resumeClock(next, now);
      });
    });
  }, []);
  useWaitingToasts(
    entries.filter((entry) => !entry.leaving).map((entry) => entry.item.id),
    slotRefs,
    measureToastOverlayRoom,
    setWaiting,
  );
  const waitingCount = entries.filter((entry) => entry.waiting).length;

  const syncPaused = useCallback(() => {
    applyPaused(hasActiveRef.current && (hoveredRef.current || focusedRef.current));
  }, [applyPaused]);

  useEffect(() => {
    const hasActive = entries.some((entry) => !entry.leaving);
    hasActiveRef.current = hasActive;
    if (!hasActive) {
      hoveredRef.current = false;
      focusedRef.current = false;
      if (pausedRef.current) {
        pausedRef.current = false;
      }
    }
  }, [entries]);

  // A card that goes with the focus in it sends no blur.
  useEffect(() => {
    if (!focusedRef.current || containerRef.current?.contains(document.activeElement)) return;
    focusedRef.current = false;
    syncPaused();
  }, [entries, leaveGeoms, syncPaused]);

  // Handle pointer leaving the frameless WS_EX_NOACTIVATE overlay window directly onto desktop
  useEffect(() => {
    const onDocMouseLeave = () => {
      hoveredRef.current = false;
      syncPaused();
    };
    const onWindowBlur = () => {
      focusedRef.current = false;
      syncPaused();
    };
    document.documentElement.addEventListener("mouseleave", onDocMouseLeave);
    window.addEventListener("blur", onWindowBlur);
    return () => {
      document.documentElement.removeEventListener("mouseleave", onDocMouseLeave);
      window.removeEventListener("blur", onWindowBlur);
    };
  }, [syncPaused]);

  // Tick timers, countdown sweeps, and live relative timestamps while active.
  useEffect(() => {
    if (entries.length === 0) return;
    const hasTimed = entries.some((entry) => !entry.leaving && entry.ttlMs !== null);
    if (!hasTimed) return;
    if (paused) {
      const handle = window.setInterval(() => setTickNow(Date.now()), 1000);
      return () => window.clearInterval(handle);
    }
    const handle = window.setInterval(() => {
      const now = Date.now();
      setTickNow(now);
      for (const entry of entries) {
        if (
          entry.leaving ||
          entry.ttlMs === null ||
          entry.remainingMs === null ||
          entry.startedAt === null
        ) {
          continue;
        }
        if (entry.remainingMs - (now - entry.startedAt) <= 0) {
          requestDismiss(entry.item.id);
        }
      }
    }, 80);
    return () => window.clearInterval(handle);
  }, [paused, entries, requestDismiss]);

  useEffect(() => {
    hasLeavingRef.current = hasLeaving;
    if (entries.length === 0) {
      lastReportedHeightRef.current = null;
      void hideOverlayWindow();
      return;
    }
    const node = listRef.current;
    if (!node) return;
    const measure = () => {
      const height = Math.ceil(node.getBoundingClientRect().height);
      if (height <= 0 || height === lastReportedHeightRef.current) return;
      if (
        lastReportedHeightRef.current !== null &&
        height < lastReportedHeightRef.current &&
        hasLeavingRef.current
      ) {
        return;
      }
      lastReportedHeightRef.current = height;
      void resizeOverlayWindow(height);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [entries.length, hasLeaving]);

  const computeRatio = (entry: OverlayEntry): number | null => {
    if (entry.ttlMs === null || entry.ttlMs <= 0 || entry.remainingMs === null) {
      return null;
    }
    if (entry.leaving) return 0;
    if (paused || entry.startedAt === null) {
      return Math.max(0, Math.min(1, entry.remainingMs / entry.ttlMs));
    }
    const remaining = Math.max(0, entry.remainingMs - Math.max(0, tickNow - entry.startedAt));
    return Math.max(0, Math.min(1, remaining / entry.ttlMs));
  };

  const pressAction = (item: OverlayNotification, index: number) => {
    const action = item.actions?.[index];
    if (!action || dismissingIdsRef.current.has(item.id)) return;
    dismissingIdsRef.current.add(item.id);
    void pressOverlayNotificationAction(item.id, action.id);
  };

  return (
    <div
      ref={containerRef}
      className="fui-toast-overlay-root"
      role="region"
      aria-label="Notifications"
      aria-live="polite"
      data-corner={config.corner}
      data-fui-toast-density={density}
      data-fui-reduced-motion={reducedMotion ? "true" : undefined}
      onMouseEnter={() => {
        hoveredRef.current = true;
        syncPaused();
      }}
      onPointerMove={() => {
        if (!hoveredRef.current && hasActiveRef.current) {
          hoveredRef.current = true;
          syncPaused();
        }
      }}
      onMouseLeave={() => {
        hoveredRef.current = false;
        syncPaused();
      }}
      onFocus={(event) => {
        // A click leaves the focus on the button too, long after the pointer is gone.
        if (!isKeyboardFocus(event.target)) return;
        focusedRef.current = true;
        syncPaused();
      }}
      onBlur={(event) => {
        if (!containerRef.current?.contains(event.relatedTarget as Node | null)) {
          focusedRef.current = false;
          syncPaused();
        }
      }}
    >
      <div ref={listRef} className="fui-toast-overlay-list">
        {waitingCount > 0 && <ToastWaitingCount count={waitingCount} />}
        {entries.map((entry) => {
          const leaveGeom = entry.leaving && !reducedMotion ? leaveGeoms.get(entry.item.id) : undefined;
          return (
            <div
              key={entry.item.id}
              ref={(node) => {
                if (node) slotRefs.current.set(entry.item.id, node);
                else slotRefs.current.delete(entry.item.id);
              }}
              className="fui-toast-slot"
              data-leaving={entry.leaving ? "true" : undefined}
              data-waiting={entry.waiting ? "true" : undefined}
              data-spacer={leaveGeom ? "true" : undefined}
              style={
                leaveGeom
                  ? ({ ["--fui-toast-spacer-h" as string]: `${leaveGeom.slotHeightPx}px` } as CSSProperties)
                  : undefined
              }
            >
              {!leaveGeom && (
                <div className="fui-toast-slot-inner">
                  <div className="fui-toast-slot-card-wrap">
                    <ToastCard
                      variant="desktop"
                      tone={entry.item.tone}
                      title={entry.item.title}
                      message={entry.item.message}
                      detail={entry.item.detail}
                      cardStyle={entry.item.cardStyle}
                      badge={entry.item.badge}
                      chips={entry.item.chips}
                      count={entry.item.count}
                      revision={entry.item.revision}
                      app={entry.item.app ?? config.app ?? defaultApp}
                      target={entry.item.target}
                      {...splitActions(entry.item)}
                      onAction={() => pressAction(entry.item, (entry.item.actions?.length ?? 0) - 1)}
                      onSecondaryAction={(index) => pressAction(entry.item, index)}
                      sticky={entry.ttlMs === null}
                      createdAt={entry.arrivedAt}
                      now={tickNow}
                      showCountdown={config.showCountdown && !reducedMotion}
                      countdownRatio={computeRatio(entry)}
                      onOpen={() => {
                        if (dismissingIdsRef.current.has(entry.item.id)) return;
                        dismissingIdsRef.current.add(entry.item.id);
                        void openOverlayNotification(entry.item.id, entry.item.target);
                      }}
                      onContextDismiss={() => requestDismiss(entry.item.id)}
                      onDismiss={() => requestDismiss(entry.item.id)}
                    />
                  </div>
                </div>
              )}
            </div>
          );
        })}
        {!reducedMotion &&
          entries.map((entry) => {
            const leaveGeom = entry.leaving ? leaveGeoms.get(entry.item.id) : undefined;
            if (!leaveGeom) return null;
            const softMaskClass = leaveGeom.hasNeighbor
              ? leaveGeom.direction === "up"
                ? "fui-toast-fly-bounds--soft-up"
                : "fui-toast-fly-bounds--soft-down"
              : "";
            const boundsPosStyle: CSSProperties =
              leaveGeom.anchor === "top"
                ? { top: `${leaveGeom.boundsOffsetPx}px`, height: `${leaveGeom.boundsHeightPx}px` }
                : { bottom: `${leaveGeom.boundsOffsetPx}px`, height: `${leaveGeom.boundsHeightPx}px` };
            const flyerPosStyle: CSSProperties = {
              ...(leaveGeom.anchor === "top"
                ? { top: `${leaveGeom.flyerOffsetPx}px` }
                : { bottom: `${leaveGeom.flyerOffsetPx}px` }),
              height: `${leaveGeom.cardHeightPx}px`,
              ["--fui-toast-exit-travel" as string]: `${leaveGeom.travelPx}px`,
            };
            return (
              <div
                key={`fly-${entry.item.id}`}
                className={`fui-toast-fly-bounds ${softMaskClass}`.trim()}
                data-direction={leaveGeom.direction}
                style={boundsPosStyle}
                aria-hidden="true"
              >
                <div
                  className="fui-toast-flyer"
                  data-direction={leaveGeom.direction}
                  style={flyerPosStyle}
                >
                  <ToastCard
                    variant="desktop"
                    tone={entry.item.tone}
                    title={entry.item.title}
                    message={entry.item.message}
                    detail={entry.item.detail}
                    cardStyle={entry.item.cardStyle}
                    badge={entry.item.badge}
                    chips={entry.item.chips}
                    count={entry.item.count}
                    revision={entry.item.revision}
                    app={entry.item.app ?? config.app ?? defaultApp}
                    target={entry.item.target}
                    {...splitActions(entry.item)}
                    onAction={() => {}}
                    onSecondaryAction={() => {}}
                    sticky={entry.ttlMs === null}
                    createdAt={entry.arrivedAt}
                    now={tickNow}
                    showCountdown={false}
                    countdownRatio={null}
                    onDismiss={() => {}}
                  />
                </div>
              </div>
            );
          })}
      </div>
    </div>
  );
}
