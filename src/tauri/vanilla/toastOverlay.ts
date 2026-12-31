import { ICONS } from "../../core/icons.js";
import {
  DEFAULT_HOVER_RESUME_FLOOR_MS,
  DEFAULT_TOAST_TTL_MS,
  TOAST_EXIT_MS,
  formatToastRelativeTime,
  measureToastLeaveGeometry,
  playNotificationSound,
  resolveToastBaseWash,
  resolveToastHeaderLabel,
  type NotificationAppIdentity,
  type NotificationDensity,
  type NotificationTone,
  type ToastLeaveGeometry,
} from "../../core/notifications.js";
import { isKeyboardFocus } from "../../core/primitives.js";
import { attachTooltipHost } from "../../core/tooltip.js";
import {
  dismissOverlayNotification,
  getOverlayConfig,
  getOverlayNotifications,
  hideOverlayWindow,
  openOverlayNotification,
  resizeOverlayWindow,
  watchOverlayConfig,
  watchOverlayNotifications,
  type OverlayConfig,
  type OverlayNotification,
} from "../notificationsHost.js";

const TONE_ICONS: Record<NotificationTone, string> = {
  info: ICONS.info,
  success: ICONS.checkCircle,
  warning: ICONS.warning,
  error: ICONS.xCircle,
};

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

function svgSpan(svg: string, className?: string): HTMLSpanElement {
  const span = el("span", className);
  span.setAttribute("aria-hidden", "true");
  span.style.display = "inline-flex";
  span.innerHTML = svg;
  return span;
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
  sweep?: HTMLDivElement;
  timeEl?: HTMLSpanElement;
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
    card: HTMLDivElement;
    contentKey: string;
    sweep?: HTMLDivElement;
    timeEl: HTMLSpanElement;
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
    entry.sweep?.remove();
    entry.sweep = undefined;
    flyer.appendChild(entry.card);
    bounds.appendChild(flyer);
    list.appendChild(bounds);
    entry.flyBounds = bounds;
  };

  const applyPaused = (nextPaused: boolean) => {
    if (paused === nextPaused) return;
    const now = Date.now();
    paused = nextPaused;
    for (const timer of timers.values()) {
      if (timer.leaving || timer.ttlMs === null || timer.remainingMs === null) continue;
      if (nextPaused) {
        if (timer.startedAt !== null) {
          timer.remainingMs = Math.max(0, timer.remainingMs - Math.max(0, now - timer.startedAt));
          timer.startedAt = null;
        }
      } else if (timer.startedAt === null) {
        const floor = Math.min(timer.ttlMs, DEFAULT_HOVER_RESUME_FLOOR_MS);
        if (timer.remainingMs < floor) timer.remainingMs = floor;
        timer.startedAt = now;
        if (config.showCountdown && !options.reducedMotion && timer.sweep) {
          timer.sweep.style.setProperty(
            "--fui-toast-ratio",
            Math.max(0, Math.min(1, timer.remainingMs / timer.ttlMs)).toFixed(4),
          );
        }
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
    const slotInner = el("div", "fui-toast-slot-inner");
    const isSticky = timer ? timer.ttlMs === null : item.ttlMs === null;
    const baseWash = resolveToastBaseWash(item.tone, isSticky);

    const card = el("div", "fui-toast-card");
    card.dataset.tone = item.tone;
    if (baseWash) card.dataset.baseWash = baseWash;
    if (item.cardStyle === "milestone") card.dataset.cardStyle = "milestone";
    card.dataset.variant = "desktop";
    card.setAttribute("role", item.tone === "error" ? "alert" : "status");
    card.addEventListener("click", () => {
      if (dismissingIds.has(item.id)) return;
      dismissingIds.add(item.id);
      void openOverlayNotification(item.id, item.target);
    });
    card.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      event.stopPropagation();
      requestDismiss(item.id);
    });

    const app = item.app ?? config.app ?? options.defaultApp;
    const head = el("div", "fui-toast-head");
    if (app?.iconSvg) {
      const miniApp = svgSpan(app.iconSvg, "fui-toast-mini-app");
      miniApp.dataset.tooltip = app.name;
      head.appendChild(miniApp);
    } else {
      head.appendChild(svgSpan(TONE_ICONS[item.tone], "fui-toast-head-icon"));
    }
    head.appendChild(
      el(
        "span",
        "fui-toast-dest",
        resolveToastHeaderLabel({
          variant: "desktop",
          tone: item.tone,
          app,
          target: item.target,
        }),
      ),
    );
    const timeEl = el(
      "span",
      "fui-toast-time",
      formatToastRelativeTime(timer?.arrivedAt ?? now, now, isSticky),
    );
    head.appendChild(timeEl);

    const closeBtn = el("button", "fui-toast-close");
    closeBtn.type = "button";
    closeBtn.setAttribute("aria-label", "Dismiss");
    closeBtn.dataset.tooltip = "Dismiss";
    closeBtn.appendChild(svgSpan(ICONS.close));
    closeBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      requestDismiss(item.id);
    });
    head.appendChild(closeBtn);
    card.appendChild(head);

    const body = el("div", "fui-toast-body");
    let sweep: HTMLDivElement | undefined;
    if (
      config.showCountdown &&
      !options.reducedMotion &&
      !isSticky &&
      timer &&
      timer.ttlMs !== null &&
      timer.remainingMs !== null
    ) {
      sweep = el("div", "fui-toast-sweep");
      sweep.setAttribute("aria-hidden", "true");
      body.appendChild(sweep);
    }

    const bodyInner = el("div", "fui-toast-body-inner");
    const titleRow = el("div", "fui-toast-title-row");
    titleRow.appendChild(el("div", "fui-toast-card-title", item.title));
    if (item.badge) {
      titleRow.appendChild(el("span", "fui-toast-badge", item.badge));
    }
    if (item.count > 1) {
      titleRow.appendChild(
        el(
          "span",
          item.revision > 0 ? "fui-toast-count fui-toast-count-bump" : "fui-toast-count",
          `×${item.count}`,
        ),
      );
    }
    bodyInner.appendChild(titleRow);
    if (item.message) bodyInner.appendChild(el("div", "fui-toast-message", item.message));
    if (item.detail) bodyInner.appendChild(el("div", "fui-toast-detail", item.detail));
    if (item.chips && item.chips.length > 0) {
      const chipsRow = el("div", "fui-toast-chips");
      for (const chip of item.chips) {
        const chipEl = el("span", "fui-toast-chip");
        if (chip.tone && chip.tone !== "neutral") chipEl.dataset.chipTone = chip.tone;
        chipEl.appendChild(el("span", "fui-toast-chip-value", String(chip.value)));
        chipEl.appendChild(el("span", undefined, chip.label));
        chipsRow.appendChild(chipEl);
      }
      bodyInner.appendChild(chipsRow);
    }
    body.appendChild(bodyInner);
    card.appendChild(body);

    const cardWrap = el("div", "fui-toast-slot-card-wrap");
    cardWrap.appendChild(card);
    slotInner.appendChild(cardWrap);
    return { slotInner, card, sweep, timeEl };
  };

  const render = () => {
    const now = Date.now();
    const aliveIds = new Set(items.map((item) => item.id));
    for (const [id, entry] of [...renderedSlots.entries()]) {
      if (!aliveIds.has(id)) {
        entry.flyBounds?.remove();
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
        config.showCountdown && !options.reducedMotion,
        timer?.ttlMs ?? null,
      ]);
      let rendered = renderedSlots.get(item.id);
      if (!rendered) {
        const slot = el("div", "fui-toast-slot");
        slot.dataset.toastId = String(item.id);
        const { slotInner, card, sweep, timeEl } = renderSlotInner(item, timer, now);
        slot.appendChild(slotInner);
        rendered = { slot, card, contentKey, sweep, timeEl, flyBounds: null };
        renderedSlots.set(item.id, rendered);
      } else if (!timer?.leaving && rendered.contentKey !== contentKey) {
        rendered.flyBounds?.remove();
        rendered.flyBounds = null;
        delete rendered.slot.dataset.spacer;
        rendered.slot.style.removeProperty("--fui-toast-spacer-h");
        const { slotInner, card, sweep, timeEl } = renderSlotInner(item, timer, now);
        rendered.slot.replaceChildren(slotInner);
        rendered.card = card;
        rendered.contentKey = contentKey;
        rendered.sweep = sweep;
        rendered.timeEl = timeEl;
      }

      if (timer?.leaving) rendered.slot.dataset.leaving = "true";
      else delete rendered.slot.dataset.leaving;

      if (timer) {
        timer.sweep = rendered.sweep;
        timer.timeEl = rendered.timeEl;
        rendered.timeEl.textContent = formatToastRelativeTime(
          timer.arrivedAt,
          now,
          timer.ttlMs === null,
        );
        if (
          config.showCountdown &&
          !options.reducedMotion &&
          rendered.sweep &&
          timer.ttlMs !== null &&
          timer.remainingMs !== null
        ) {
          const remaining = timer.leaving
            ? 0
            : paused || timer.startedAt === null
              ? timer.remainingMs
              : Math.max(0, timer.remainingMs - Math.max(0, now - timer.startedAt));
          rendered.sweep.style.setProperty(
            "--fui-toast-ratio",
            Math.max(0, Math.min(1, remaining / timer.ttlMs)).toFixed(4),
          );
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
  };

  const interval = window.setInterval(() => {
    if (items.length === 0) return;
    const now = Date.now();
    for (const item of items) {
      const timer = timers.get(item.id);
      if (!timer || timer.leaving) continue;
      if (timer.timeEl) {
        timer.timeEl.textContent = formatToastRelativeTime(
          timer.arrivedAt,
          now,
          timer.ttlMs === null,
        );
      }
      if (paused || timer.ttlMs === null || timer.remainingMs === null || timer.startedAt === null) {
        continue;
      }
      const remaining = timer.remainingMs - (now - timer.startedAt);
      if (remaining <= 0) {
        timer.remainingMs = 0;
        timer.startedAt = null;
        requestDismiss(item.id);
      } else if (config.showCountdown && !options.reducedMotion && timer.sweep) {
        timer.sweep.style.setProperty(
          "--fui-toast-ratio",
          Math.max(0, Math.min(1, remaining / timer.ttlMs)).toFixed(4),
        );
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
