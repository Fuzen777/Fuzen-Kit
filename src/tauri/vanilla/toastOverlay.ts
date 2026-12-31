import {
  DEFAULT_HOVER_RESUME_FLOOR_MS,
  DEFAULT_TOAST_TTL_MS,
  TOAST_EXIT_MS,
  formatToastRelativeTime,
  getToastCardWrap,
  measureToastLeaveGeometry,
  measureToastOverlayRoom,
  measureWaitingToasts,
  playNotificationSound,
  type NotificationAppIdentity,
  type NotificationDensity,
  type ToastLeaveGeometry,
} from "../../core/notifications.js";
import { isKeyboardFocus } from "../../core/primitives.js";
import { attachTooltipHost } from "../../core/tooltip.js";
import {
  createToastCard,
  createToastWaitingCount,
  type VanillaToastCard,
} from "../../vanilla/toastCard.js";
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

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export interface VanillaToastOverlayOptions {
  defaultApp?: NotificationAppIdentity;
  density?: NotificationDensity;
  reducedMotion?: boolean;
  manageTooltips?: boolean;
}

export interface MountedToastOverlay {
  element: HTMLDivElement;
  destroy: () => void;
}

interface CardTimer {
  revision: number;
  ttlMs: number | null;
  remainingMs: number | null;
  startedAt: number | null;
  arrivedAt: number;
  leaving: boolean;
  /** Out of sight, with its timer stopped, until there is room. */
  waiting: boolean;
}

/**
 * Vanilla DOM counterpart of `<ToastOverlay />` for non-React Tauri overlay WebViews.
 */
export function mountToastOverlay(
  container: HTMLElement,
  options: VanillaToastOverlayOptions = {},
): MountedToastOverlay {
  let items: OverlayNotification[] = [];
  let config: OverlayConfig = {
    corner: "br",
    showCountdown: true,
    sound: false,
    overlayUrl: "index.html?window=fuzen-toasts",
  };
  let paused = false;
  let hovered = false;
  let focused = false;
  let lastSoundKey = "";
  let lastReportedHeight: number | null = null;
  const timers = new Map<number, CardTimer>();
  const dismissingIds = new Set<number>();
  const exitTimers = new Map<number, number>();

  const hasActiveEntries = () =>
    items.some((item) => !timers.get(item.id)?.leaving);
  const hasLeaving = () =>
    items.some((item) => Boolean(timers.get(item.id)?.leaving));

  interface RenderedSlot {
    slot: HTMLDivElement;
    card: VanillaToastCard;
    contentKey: string;
    flyBounds: HTMLDivElement | null;
  }
  const renderedSlots = new Map<number, RenderedSlot>();

  const detachToFlyer = (entry: RenderedSlot, geom: ToastLeaveGeometry) => {
    if (entry.flyBounds) return;
    entry.slot.dataset.leaving = "true";
    entry.slot.dataset.spacer = "true";
    entry.slot.style.setProperty("--fui-toast-spacer-h", `${geom.slotHeightPx}px`);
    entry.slot.replaceChildren();

    const softClass = geom.hasNeighbor
      ? geom.direction === "up"
        ? "fui-toast-fly-bounds--soft-up"
        : "fui-toast-fly-bounds--soft-down"
      : "";
    const bounds = el("div", `fui-toast-fly-bounds ${softClass}`.trim());
    bounds.dataset.direction = geom.direction;
    bounds.setAttribute("aria-hidden", "true");
    if (geom.anchor === "top") {
      bounds.style.top = `${geom.boundsOffsetPx}px`;
    } else {
      bounds.style.bottom = `${geom.boundsOffsetPx}px`;
    }
    bounds.style.height = `${geom.boundsHeightPx}px`;

    const flyer = el("div", "fui-toast-flyer");
    flyer.dataset.direction = geom.direction;
    if (geom.anchor === "top") {
      flyer.style.top = `${geom.flyerOffsetPx}px`;
    } else {
      flyer.style.bottom = `${geom.flyerOffsetPx}px`;
    }
    flyer.style.height = `${geom.cardHeightPx}px`;
    flyer.style.setProperty("--fui-toast-exit-travel", `${geom.travelPx}px`);
    entry.card.removeCountdown();
    flyer.appendChild(entry.card.element);
    bounds.appendChild(flyer);
    list.appendChild(bounds);
    entry.flyBounds = bounds;
  };

  const stopClock = (timer: CardTimer, now: number) => {
    if (timer.remainingMs === null || timer.startedAt === null) return;
    timer.remainingMs = Math.max(0, timer.remainingMs - Math.max(0, now - timer.startedAt));
    timer.startedAt = null;
  };

  /** Restarts a stopped timer, leaving enough time to read. */
  const resumeClock = (timer: CardTimer, now: number) => {
    if (timer.ttlMs === null || timer.remainingMs === null || timer.startedAt !== null) return;
    const floor = Math.min(timer.ttlMs, DEFAULT_HOVER_RESUME_FLOOR_MS);
    timer.remainingMs = Math.max(timer.remainingMs, floor);
    timer.startedAt = now;
  };

  const applyPaused = (nextPaused: boolean) => {
    if (paused === nextPaused) return;
    const now = Date.now();
    paused = nextPaused;
    for (const [id, timer] of timers) {
      if (timer.leaving || timer.waiting) continue;
      if (nextPaused) {
        stopClock(timer, now);
        continue;
      }
      resumeClock(timer, now);
      if (timer.ttlMs !== null && timer.remainingMs !== null) {
        renderedSlots.get(id)?.card.setCountdownRatio(Math.min(1, timer.remainingMs / timer.ttlMs));
      }
    }
  };

  const syncPaused = () => {
    // A card that goes with the focus in it sends no blur.
    if (focused && !root.contains(document.activeElement)) focused = false;
    applyPaused(hasActiveEntries() && (hovered || focused));
  };

  const requestDismiss = (id: number) => {
    if (dismissingIds.has(id)) return;
    dismissingIds.add(id);
    const timer = timers.get(id);
    if (timer) {
      timer.leaving = true;
      timer.startedAt = null;
    }
    syncWaiting();
    if (options.reducedMotion) {
      void dismissOverlayNotification(id);
      return;
    }
    const rendered = renderedSlots.get(id);
    if (rendered && !rendered.flyBounds) {
      const liveIds = items
        .filter((entry) => !renderedSlots.get(entry.id)?.flyBounds)
        .map((entry) => entry.id);
      const isTopCorner = config.corner === "tl" || config.corner === "tr";
      const geom = measureToastLeaveGeometry({
        itemId: id,
        orderedIds: liveIds,
        getSlotElement: (itemId) => renderedSlots.get(itemId)?.slot ?? null,
        stackEl: list,
        viewportEl: root,
        anchor: isTopCorner ? "top" : "bottom",
      });
      detachToFlyer(rendered, geom);
    } else {
      const slot = root.querySelector<HTMLElement>(`.fui-toast-slot[data-toast-id="${id}"]`);
      if (slot) slot.dataset.leaving = "true";
    }
    const exitHandle = window.setTimeout(() => {
      exitTimers.delete(id);
      void dismissOverlayNotification(id);
    }, TOAST_EXIT_MS);
    exitTimers.set(id, exitHandle);
  };

  const root = el("div", "fui-toast-overlay-root");
  root.setAttribute("role", "region");
  root.setAttribute("aria-label", "Notifications");
  root.setAttribute("aria-live", "polite");
  root.dataset.corner = config.corner;
  root.dataset.fuiToastDensity = options.density ?? "compact";
  if (options.reducedMotion) root.dataset.fuiReducedMotion = "true";
  const list = el("div", "fui-toast-overlay-list");
  root.appendChild(list);
  container.appendChild(root);

  const detachTooltips = options.manageTooltips !== false ? attachTooltipHost(root) : null;

  root.addEventListener("mouseenter", () => {
    hovered = true;
    syncPaused();
  });
  root.addEventListener("pointermove", () => {
    if (!hovered && hasActiveEntries()) {
      hovered = true;
      syncPaused();
    }
  });
  root.addEventListener("mouseleave", () => {
    hovered = false;
    syncPaused();
  });
  root.addEventListener("focusin", (event) => {
    if (!isKeyboardFocus(event.target as Element)) return;
    focused = true;
    syncPaused();
  });
  root.addEventListener("focusout", (event) => {
    if (!root.contains(event.relatedTarget as Node | null)) {
      focused = false;
      syncPaused();
    }
  });
  const onDocMouseLeave = () => {
    hovered = false;
    syncPaused();
  };
  const onWindowBlur = () => {
    focused = false;
    syncPaused();
  };
  document.documentElement.addEventListener("mouseleave", onDocMouseLeave);
  window.addEventListener("blur", onWindowBlur);

  const reportHeight = () => {
    if (items.length === 0) return;
    const height = Math.ceil(list.getBoundingClientRect().height);
    if (height <= 0 || height === lastReportedHeight) return;
    if (lastReportedHeight !== null && height < lastReportedHeight && hasLeaving()) {
      return;
    }
    lastReportedHeight = height;
    void resizeOverlayWindow(height);
  };

  const resizeObserver =
    typeof ResizeObserver !== "undefined" ? new ResizeObserver(reportHeight) : null;
  resizeObserver?.observe(list);

  const syncTimers = (incoming: readonly OverlayNotification[], playSound: boolean) => {
    const now = Date.now();
    const alive = new Set(incoming.map((item) => item.id));
    for (const id of [...timers.keys()]) {
      if (!alive.has(id)) timers.delete(id);
    }
    for (const id of [...dismissingIds]) {
      if (!alive.has(id)) dismissingIds.delete(id);
    }
    for (const [id, handle] of [...exitTimers.entries()]) {
      if (!alive.has(id)) {
        window.clearTimeout(handle);
        exitTimers.delete(id);
      }
    }
    const newest = incoming[incoming.length - 1];
    for (const item of incoming) {
      const ttl = item.ttlMs === undefined ? DEFAULT_TOAST_TTL_MS : item.ttlMs;
      const existing = timers.get(item.id);
      if (!existing || existing.revision !== item.revision) {
        dismissingIds.delete(item.id);
        const exitHandle = exitTimers.get(item.id);
        if (exitHandle !== undefined) {
          window.clearTimeout(exitHandle);
          exitTimers.delete(item.id);
        }
        timers.set(item.id, {
          revision: item.revision,
          ttlMs: ttl,
          remainingMs: ttl,
          startedAt: ttl !== null && !paused ? now : null,
          arrivedAt: now,
          leaving: false,
          waiting: false,
        });
        const shouldPlaySound =
          item.sound === "completion" ||
          item.sound === "default" ||
          (item.sound === undefined && playSound);
        if (shouldPlaySound && newest && newest.id === item.id) {
          const soundKey = `${item.id}:${item.revision}`;
          if (lastSoundKey !== soundKey) {
            lastSoundKey = soundKey;
            playNotificationSound(item.tone, item.sound, playSound);
          }
        }
      }
    }
    items = [...incoming];
    render();
    if (items.length === 0) {
      hovered = false;
      focused = false;
      paused = false;
      lastReportedHeight = null;
      void hideOverlayWindow();
    } else {
      reportHeight();
    }
  };

  const renderSlotInner = (
    item: OverlayNotification,
    timer: CardTimer | undefined,
    now: number,
  ) => {
    const isSticky = timer ? timer.ttlMs === null : item.ttlMs === null;
    const actions = item.actions ?? [];
    const closeOnce = (close: () => Promise<void>) => {
      if (dismissingIds.has(item.id)) return;
      dismissingIds.add(item.id);
      void close();
    };
    const card = createToastCard({
      ...item,
      variant: "desktop",
      app: item.app ?? config.app ?? options.defaultApp,
      sticky: isSticky,
      countdownRatio: config.showCountdown && !options.reducedMotion && !isSticky && timer ? 1 : null,
      timeLabel: formatToastRelativeTime(timer?.arrivedAt ?? now, now, isSticky),
      buttons: actions.map((action) => ({
        label: action.label,
        variant: action.variant,
        onClick: () => closeOnce(() => pressOverlayNotificationAction(item.id, action.id)),
      })),
      hasMainButton: actions.length > 0,
      onOpen: () => closeOnce(() => openOverlayNotification(item.id, item.target)),
      onDismiss: () => requestDismiss(item.id),
    });

    const slotInner = el("div", "fui-toast-slot-inner");
    const cardWrap = el("div", "fui-toast-slot-card-wrap");
    cardWrap.appendChild(card.element);
    slotInner.appendChild(cardWrap);
    waitingObserver?.observe(cardWrap);
    return { slotInner, card };
  };

  const stopObserving = (slot: HTMLElement) => {
    const cardWrap = getToastCardWrap(slot);
    if (cardWrap) waitingObserver?.unobserve(cardWrap);
  };

  let waitingCount: HTMLDivElement | null = null;
  // What doesn't fit waits, and comes back when there is room.
  const syncWaiting = () => {
    const now = Date.now();
    const activeIds = items.filter((item) => !timers.get(item.id)?.leaving).map((item) => item.id);
    const waitingIds = measureWaitingToasts(
      activeIds,
      (id) => renderedSlots.get(id)?.slot ?? null,
      measureToastOverlayRoom(),
    );
    for (const id of activeIds) {
      const timer = timers.get(id);
      const slot = renderedSlots.get(id)?.slot;
      const waiting = waitingIds.includes(id);
      if (!timer || !slot || timer.waiting === waiting) continue;
      timer.waiting = waiting;
      if (waiting) {
        slot.dataset.waiting = "true";
        stopClock(timer, now);
      } else {
        delete slot.dataset.waiting;
        if (!paused) resumeClock(timer, now);
      }
    }
    if ((waitingCount?.textContent ?? "") === (waitingIds.length ? `${waitingIds.length} Earlier` : "")) return;
    waitingCount?.remove();
    waitingCount = waitingIds.length > 0 ? createToastWaitingCount(waitingIds.length) : null;
    if (waitingCount) list.prepend(waitingCount);
  };
  const waitingObserver =
    typeof ResizeObserver === "undefined" ? null : new ResizeObserver(syncWaiting);
  window.addEventListener("resize", syncWaiting);

  const render = () => {
    const now = Date.now();
    const aliveIds = new Set(items.map((item) => item.id));
    for (const [id, entry] of [...renderedSlots.entries()]) {
      if (!aliveIds.has(id)) {
        entry.flyBounds?.remove();
        stopObserving(entry.slot);
        entry.slot.remove();
        renderedSlots.delete(id);
      }
    }
    for (let index = 0; index < items.length; index += 1) {
      const item = items[index];
      const timer = timers.get(item.id);
      const app = item.app ?? config.app ?? options.defaultApp;
      const contentKey = JSON.stringify([
        item.revision,
        item.tone,
        item.title,
        item.message ?? "",
        item.detail ?? "",
        item.cardStyle ?? "",
        item.badge ?? "",
        item.chips ?? [],
        item.count,
        app ?? null,
        item.target ?? null,
        item.actions ?? [],
        config.showCountdown && !options.reducedMotion,
        timer?.ttlMs ?? null,
      ]);
      let rendered = renderedSlots.get(item.id);
      if (!rendered) {
        const slot = el("div", "fui-toast-slot");
        slot.dataset.toastId = String(item.id);
        const { slotInner, card } = renderSlotInner(item, timer, now);
        slot.appendChild(slotInner);
        rendered = { slot, card, contentKey, flyBounds: null };
        renderedSlots.set(item.id, rendered);
      } else if (!timer?.leaving && rendered.contentKey !== contentKey) {
        rendered.flyBounds?.remove();
        rendered.flyBounds = null;
        delete rendered.slot.dataset.spacer;
        rendered.slot.style.removeProperty("--fui-toast-spacer-h");
        stopObserving(rendered.slot);
        delete rendered.slot.dataset.waiting;
        const { slotInner, card } = renderSlotInner(item, timer, now);
        rendered.slot.replaceChildren(slotInner);
        rendered.card = card;
        rendered.contentKey = contentKey;
      }

      if (timer?.leaving) rendered.slot.dataset.leaving = "true";
      else delete rendered.slot.dataset.leaving;

      if (timer) {
        rendered.card.setTime(formatToastRelativeTime(timer.arrivedAt, now, timer.ttlMs === null));
        if (timer.ttlMs !== null && timer.remainingMs !== null) {
          const remaining = timer.leaving
            ? 0
            : paused || timer.startedAt === null
              ? timer.remainingMs
              : Math.max(0, timer.remainingMs - Math.max(0, now - timer.startedAt));
          rendered.card.setCountdownRatio(Math.max(0, Math.min(1, remaining / timer.ttlMs)));
        }
      }

      const slotChildren = [...list.children].filter((node) =>
        node.classList.contains("fui-toast-slot"),
      );
      const currentAtIndex = slotChildren[index];
      if (currentAtIndex !== rendered.slot) {
        const firstFlyer = list.querySelector(".fui-toast-fly-bounds");
        list.insertBefore(rendered.slot, currentAtIndex ?? firstFlyer ?? null);
      }
    }
    syncWaiting();
  };

  const interval = window.setInterval(() => {
    if (items.length === 0) return;
    const now = Date.now();
    for (const item of items) {
      const timer = timers.get(item.id);
      if (!timer || timer.leaving) continue;
      const card = renderedSlots.get(item.id)?.card;
      card?.setTime(formatToastRelativeTime(timer.arrivedAt, now, timer.ttlMs === null));
      if (paused || timer.ttlMs === null || timer.remainingMs === null || timer.startedAt === null) {
        continue;
      }
      const remaining = timer.remainingMs - (now - timer.startedAt);
      if (remaining <= 0) {
        timer.remainingMs = 0;
        timer.startedAt = null;
        requestDismiss(item.id);
      } else {
        card?.setCountdownRatio(Math.max(0, Math.min(1, remaining / timer.ttlMs)));
      }
    }
  }, 80);

  let active = true;
  void Promise.all([getOverlayConfig(), getOverlayNotifications()]).then(([cfg, initial]) => {
    if (!active) return;
    config = cfg;
    root.dataset.corner = cfg.corner;
    syncTimers(initial, cfg.sound);
  });
  const stopList = watchOverlayNotifications((next) => {
    if (active) syncTimers(next, config.sound);
  });
  const stopCfg = watchOverlayConfig((next) => {
    if (!active) return;
    config = next;
    root.dataset.corner = next.corner;
    render();
  });

  return {
    element: root,
    destroy() {
      active = false;
      window.clearInterval(interval);
      document.documentElement.removeEventListener("mouseleave", onDocMouseLeave);
      window.removeEventListener("blur", onWindowBlur);
      window.removeEventListener("resize", syncWaiting);
      waitingObserver?.disconnect();
      for (const handle of exitTimers.values()) window.clearTimeout(handle);
      exitTimers.clear();
      renderedSlots.clear();
      resizeObserver?.disconnect();
      stopList();
      stopCfg();
      detachTooltips?.();
      root.remove();
    },
  };
}
