import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type FocusEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { isKeyboardFocus } from "../core/primitives.js";
import {
  NotificationStore,
  measureToastLeaveGeometry,
  measureToastStackRoom,
  type NotificationDensity,
  type NotificationHistoryEntry,
  type NotificationInput,
  type NotificationRecord,
  type NotificationSource,
  type ToastLeaveGeometry,
} from "../core/notifications.js";
import { attachTooltipHost } from "../core/tooltip.js";
import { ToastCard } from "./ToastCard.js";
import { useWaitingToasts } from "./useWaitingToasts.js";

export interface ToastContextValue {
  store: NotificationStore;
  show: (input: NotificationInput, source?: NotificationSource) => number;
  dismiss: (id: number) => void;
  clear: () => void;
  recordMissed: (input: NotificationInput) => void;
  history: readonly NotificationHistoryEntry[];
  unreadCount: number;
  markRead: (id: number) => void;
  markAllRead: () => void;
  removeHistory: (id: number) => void;
  clearHistory: () => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export interface ToastProviderProps {
  children: ReactNode;
  /** Optional pre-created store (useful when sharing state outside React). */
  store?: NotificationStore;
  /** Bottom inset override (e.g., `72` for Kotodama's 56 px player bar + 16 px gap). */
  bottomOffset?: number | string;
  density?: NotificationDensity;
  showCountdown?: boolean;
  sound?: boolean;
  reducedMotion?: boolean;
  keepHistory?: boolean;
  maxVisible?: number;
  maxHistory?: number;
  /**
   * Marks a notification read in the history once someone points at it, taps it or reaches it with the keyboard, so the
   * bell only counts the ones that were missed. A card that shows up under a resting mouse doesn't count.
   */
  markSeen?: boolean;
  /** Set true if the host app does not already mount `attachTooltipHost()`. */
  manageTooltips?: boolean;
  /** Optional custom portal target (defaults to `document.body`). */
  portalTarget?: Element | null;
  /** Optional handler invoked when clicking an in-app toast that carries a `target`. */
  onSelect?: (toast: NotificationRecord) => void;
}

function toCssLength(value: number | string): string {
  return typeof value === "number" ? `${value}px` : value;
}

/** Says how many older notifications wait for room. */
export function ToastWaitingCount({ count }: { count: number }) {
  return (
    <div className="fui-toast-earlier" data-tooltip="They come back when there is room">
      {count} Earlier
    </div>
  );
}

/**
 * Single app-wide bottom-right toast stack provider (portaled to `document.body`).
 * Hovering any card pauses every timer and freezes every countdown rail.
 */
export function ToastProvider({
  children,
  store: externalStore,
  bottomOffset = 16,
  density = "compact",
  showCountdown = true,
  sound = false,
  reducedMotion = false,
  keepHistory = true,
  maxVisible = 5,
  maxHistory = 50,
  markSeen = false,
  manageTooltips = false,
  portalTarget,
  onSelect,
}: ToastProviderProps) {
  const [internalStore] = useState<NotificationStore | null>(() =>
    externalStore
      ? null
      : new NotificationStore({
          sound,
          reducedMotion,
          keepHistory,
          maxVisible,
          maxHistory,
        }),
  );
  const store = externalStore ?? internalStore!;

  useEffect(() => {
    store.configure({ sound, reducedMotion, keepHistory, maxVisible, maxHistory });
  }, [store, sound, reducedMotion, keepHistory, maxVisible, maxHistory]);

  useEffect(() => {
    if (externalStore || !internalStore) return;
    return () => {
      internalStore.destroy();
    };
  }, [externalStore, internalStore]);

  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  const stackRef = useRef<HTMLDivElement | null>(null);
  const slotRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const [leaveGeoms, setLeaveGeoms] = useState<ReadonlyMap<number, ToastLeaveGeometry>>(
    () => new Map(),
  );
  const hoveredRef = useRef(false);
  const focusedRef = useRef(false);
  const hasActiveToasts = snapshot.toasts.some((toast) => !toast.leaving);
  const hasActiveToastsRef = useRef(hasActiveToasts);

  useLayoutEffect(() => {
    const aliveIds = new Set(snapshot.toasts.map((toast) => toast.id));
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
      const newlyLeaving = snapshot.toasts.filter((toast) => toast.leaving && !next.has(toast.id));
      if (newlyLeaving.length > 0) {
        // Surviving + newly-leaving cards still hold live DOM positions in this commit
        const liveIds = snapshot.toasts
          .filter((toast) => !toast.leaving || !next.has(toast.id))
          .map((toast) => toast.id);
        for (const toast of newlyLeaving) {
          const geom = measureToastLeaveGeometry({
            itemId: toast.id,
            orderedIds: liveIds,
            getSlotElement: (id) => slotRefs.current.get(id) ?? null,
            stackEl: stackRef.current,
            anchor: "bottom",
          });
          next.set(toast.id, geom);
          changed = true;
        }
      }
    }

    if (changed) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- synchronous pre-paint FLIP/detach geometry capture
      setLeaveGeoms(next);
    }
  }, [snapshot.toasts, reducedMotion, leaveGeoms]);

  const readRoom = useCallback(() => measureToastStackRoom(stackRef.current), []);
  const setWaiting = useCallback((ids: readonly number[]) => store.setWaiting(ids), [store]);
  useWaitingToasts(
    snapshot.toasts.filter((toast) => !toast.leaving).map((toast) => toast.id),
    slotRefs,
    readRoom,
    setWaiting,
    bottomOffset,
  );
  const waitingCount = snapshot.toasts.filter((toast) => toast.waiting).length;

  useEffect(() => {
    hasActiveToastsRef.current = hasActiveToasts;
    if (!hasActiveToasts) {
      hoveredRef.current = false;
      focusedRef.current = false;
    }
  }, [hasActiveToasts]);

  const syncPaused = useCallback(() => {
    const shouldPause = hasActiveToastsRef.current && (hoveredRef.current || focusedRef.current);
    store.setPaused(shouldPause);
  }, [store]);

  // A card that goes with the focus in it sends no blur.
  useEffect(() => {
    if (!focusedRef.current || stackRef.current?.contains(document.activeElement)) return;
    focusedRef.current = false;
    syncPaused();
  }, [snapshot.toasts, leaveGeoms, syncPaused]);

  useEffect(() => {
    if (!manageTooltips || !stackRef.current) return;
    return attachTooltipHost(stackRef.current);
  }, [manageTooltips, snapshot.toasts.length]);

  const hasRunningCountdown =
    showCountdown &&
    !reducedMotion &&
    !snapshot.paused &&
    snapshot.toasts.some((toast) => !toast.leaving && !toast.actionBusy && toast.ttlMs !== null);
  const hasTimedToasts = snapshot.toasts.some((toast) => !toast.leaving && toast.ttlMs !== null);

  const [tickNow, setTickNow] = useState(() => Date.now());
  useEffect(() => {
    if (!hasRunningCountdown && !hasTimedToasts) return;
    const intervalMs = hasRunningCountdown ? 80 : 1000;
    const handle = window.setInterval(() => setTickNow(Date.now()), intervalMs);
    return () => window.clearInterval(handle);
  }, [hasRunningCountdown, hasTimedToasts]);

  useEffect(() => {
    if (snapshot.paused || snapshot.toasts.length === 0) return;
    const id = window.requestAnimationFrame(() => setTickNow(Date.now()));
    return () => window.cancelAnimationFrame(id);
  }, [snapshot.paused, snapshot.toasts.length]);

  const actions = useMemo(
    () => ({
      store,
      show: (input: NotificationInput, source?: NotificationSource) => store.push(input, source),
      dismiss: (id: number) => store.dismiss(id),
      clear: () => store.clear(),
      recordMissed: (input: NotificationInput) => store.recordMissed(input),
      markRead: (id: number) => store.markRead(id),
      markAllRead: () => store.markAllRead(),
      removeHistory: (id: number) => store.removeHistory(id),
      clearHistory: () => store.clearHistory(),
    }),
    [store],
  );

  const value = useMemo<ToastContextValue>(
    () => ({
      ...actions,
      history: snapshot.history,
      unreadCount: snapshot.unreadCount,
    }),
    [actions, snapshot.history, snapshot.unreadCount],
  );

  const stackStyle: CSSProperties = {
    ["--fui-toast-bottom" as string]: toCssLength(bottomOffset),
  };

  const target =
    portalTarget === undefined
      ? typeof document !== "undefined"
        ? document.body
        : null
      : portalTarget;

  const handleStackBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (!stackRef.current?.contains(event.relatedTarget as Node | null)) {
      focusedRef.current = false;
      syncPaused();
    }
  };

  const stackNode = (
    <div
      ref={stackRef}
      className="fui-toast-stack"
      style={stackStyle}
      data-fui-toast-density={density}
      data-fui-reduced-motion={reducedMotion ? "true" : undefined}
      aria-live="polite"
      aria-relevant="additions text"
      onMouseEnter={() => {
        hoveredRef.current = true;
        syncPaused();
      }}
      onPointerMove={() => {
        if (!hoveredRef.current && hasActiveToastsRef.current) {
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
      onBlur={handleStackBlur}
    >
      {waitingCount > 0 && <ToastWaitingCount count={waitingCount} />}
      {snapshot.toasts.map((toast) => {
        const leaveGeom = toast.leaving && !reducedMotion ? leaveGeoms.get(toast.id) : undefined;
        return (
          <div
            key={toast.id}
            ref={(node) => {
              if (node) slotRefs.current.set(toast.id, node);
              else slotRefs.current.delete(toast.id);
            }}
            className="fui-toast-slot"
            data-leaving={toast.leaving ? "true" : undefined}
            data-waiting={toast.waiting ? "true" : undefined}
            data-spacer={leaveGeom ? "true" : undefined}
            style={
              leaveGeom
                ? ({ ["--fui-toast-spacer-h" as string]: `${leaveGeom.slotHeightPx}px` } as CSSProperties)
                : undefined
            }
          >
            {!leaveGeom && (
              <div
                className="fui-toast-slot-inner"
                onPointerMove={markSeen ? () => store.markSeen(toast.id) : undefined}
                onPointerDown={markSeen ? () => store.markSeen(toast.id) : undefined}
                onFocus={
                  markSeen
                    ? (event) => {
                        if (isKeyboardFocus(event.target)) store.markSeen(toast.id);
                      }
                    : undefined
                }
              >
                <div className="fui-toast-slot-card-wrap">
                  <ToastCard
                    tone={toast.tone}
                    title={toast.title}
                    message={toast.message}
                    detail={toast.detail}
                    cardStyle={toast.cardStyle}
                    badge={toast.badge}
                    chips={toast.chips}
                    count={toast.count}
                    revision={toast.revision}
                    action={toast.action}
                    secondaryActions={toast.secondaryActions}
                    actionBusy={toast.actionBusy}
                    busySecondaryIndex={toast.busySecondaryIndex}
                    showCountdown={showCountdown && !reducedMotion}
                    countdownRatio={store.getCountdownRatio(toast, tickNow)}
                    sticky={toast.ttlMs === null}
                    headerLabel={toast.headerLabel}
                    createdAt={toast.createdAt}
                    now={tickNow}
                    app={toast.app}
                    target={toast.target}
                    onDismiss={() => store.dismiss(toast.id)}
                    onAction={toast.action ? () => void store.runAction(toast.id) : undefined}
                    onSecondaryAction={(index) => void store.runAction(toast.id, index)}
                    onOpen={
                      onSelect && toast.target
                        ? () => {
                            store.dismiss(toast.id);
                            onSelect(toast);
                          }
                        : undefined
                    }
                  />
                </div>
              </div>
            )}
          </div>
        );
      })}
      {!reducedMotion &&
        snapshot.toasts.map((toast) => {
          const leaveGeom = toast.leaving ? leaveGeoms.get(toast.id) : undefined;
          if (!leaveGeom) return null;
          return (
            <div
              key={`fly-${toast.id}`}
              className={
                leaveGeom.hasNeighbor
                  ? "fui-toast-fly-bounds fui-toast-fly-bounds--soft-down"
                  : "fui-toast-fly-bounds"
              }
              data-direction={leaveGeom.direction}
              style={{
                bottom: `${leaveGeom.boundsOffsetPx}px`,
                height: `${leaveGeom.boundsHeightPx}px`,
              }}
              aria-hidden="true"
            >
              <div
                className="fui-toast-flyer"
                data-direction={leaveGeom.direction}
                style={
                  {
                    bottom: `${leaveGeom.flyerOffsetPx}px`,
                    height: `${leaveGeom.cardHeightPx}px`,
                    ["--fui-toast-exit-travel" as string]: `${leaveGeom.travelPx}px`,
                  } as CSSProperties
                }
              >
                <ToastCard
                  tone={toast.tone}
                  title={toast.title}
                  message={toast.message}
                  detail={toast.detail}
                  cardStyle={toast.cardStyle}
                  badge={toast.badge}
                  chips={toast.chips}
                  count={toast.count}
                  revision={toast.revision}
                  action={toast.action}
                  secondaryActions={toast.secondaryActions}
                  actionBusy={toast.actionBusy}
                  busySecondaryIndex={toast.busySecondaryIndex}
                  showCountdown={false}
                  countdownRatio={null}
                  sticky={toast.ttlMs === null}
                  headerLabel={toast.headerLabel}
                  createdAt={toast.createdAt}
                  now={tickNow}
                  app={toast.app}
                  target={toast.target}
                  onDismiss={() => {}}
                  onAction={toast.action ? () => {} : undefined}
                  onSecondaryAction={() => {}}
                />
              </div>
            </div>
          );
        })}
    </div>
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      {target ? createPortal(stackNode, target) : null}
    </ToastContext.Provider>
  );
}

/** Accesses the app's single shared `ToastProvider` stack and history. */
export function useToast(): ToastContextValue {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error("useToast must be used within a ToastProvider.");
  }
  return context;
}
