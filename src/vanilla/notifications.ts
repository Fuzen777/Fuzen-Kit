import { ICONS } from "../core/icons.js";
import {
  NOTIF_ROW_EXIT_MS,
  NotificationStore,
  filterNotificationHistory,
  formatNotificationTime,
  formatToastRelativeTime,
  measureToastLeaveGeometry,
  resolveToastBaseWash,
  resolveToastHeaderLabel,
  type NotificationDensity,
  type NotificationHistoryEntry,
  type NotificationHistoryFilter,
  type NotificationInput,
  type NotificationRecord,
  type NotificationSource,
  type NotificationTone,
  type ToastLeaveGeometry,
} from "../core/notifications.js";
import { attachTooltipHost } from "../core/tooltip.js";
import { createFilterChip, type VanillaFilterChipHandle } from "./chips.js";
import {
  createInlineConfirmButton,
  type VanillaInlineConfirmHandle,
} from "./inlineConfirm.js";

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

function toCssLength(value: number | string): string {
  return typeof value === "number" ? `${value}px` : value;
}

export interface VanillaToastHostOptions {
  store?: NotificationStore;
  container?: HTMLElement;
  bottomOffset?: number | string;
  density?: NotificationDensity;
  showCountdown?: boolean;
  sound?: boolean;
  reducedMotion?: boolean;
  keepHistory?: boolean;
  maxVisible?: number;
  maxHistory?: number;
  manageTooltips?: boolean;
}

export interface VanillaToastHostHandle {
  store: NotificationStore;
  element: HTMLDivElement;
  show: (input: NotificationInput, source?: NotificationSource) => number;
  dismiss: (id: number) => void;
  clear: () => void;
  updateOptions: (partial: Partial<Omit<VanillaToastHostOptions, "store" | "container">>) => void;
  destroy: () => void;
}

/**
 * Framework-agnostic Style A2 toast stack renderer sharing `NotificationStore`
 * and `.fui-toast-*` tokens with `@fuzen/ui/react`.
 */
export function createToastHost(options: VanillaToastHostOptions = {}): VanillaToastHostHandle {
  const ownsStore = !options.store;
  const store =
    options.store ??
    new NotificationStore({
      sound: options.sound ?? false,
      reducedMotion: options.reducedMotion ?? false,
      keepHistory: options.keepHistory ?? true,
      maxVisible: options.maxVisible ?? 5,
      maxHistory: options.maxHistory ?? 50,
    });

  let showCountdown = options.showCountdown ?? true;
  let reducedMotion = options.reducedMotion ?? false;
  let density: NotificationDensity = options.density ?? "compact";

  const root = el("div", "fui-toast-stack");
  root.setAttribute("aria-live", "polite");
  root.setAttribute("aria-relevant", "additions text");
  root.dataset.fuiToastDensity = density;
  if (reducedMotion) root.dataset.fuiReducedMotion = "true";
  if (options.bottomOffset !== undefined) {
    root.style.setProperty("--fui-toast-bottom", toCssLength(options.bottomOffset));
  }

  const parent = options.container ?? document.body;
  parent.appendChild(root);

  const detachTooltips = options.manageTooltips ? attachTooltipHost(root) : null;

  let countdownTimer: ReturnType<typeof setInterval> | null = null;
  let countdownIntervalMs = 0;
  let hovered = false;
  let focused = false;

  interface RenderedSlot {
    slot: HTMLDivElement;
    card: HTMLDivElement;
    contentKey: string;
    sweep: HTMLDivElement | null;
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

    const bounds = el(
      "div",
      geom.hasNeighbor
        ? "fui-toast-fly-bounds fui-toast-fly-bounds--soft-down"
        : "fui-toast-fly-bounds",
    );
    bounds.dataset.direction = geom.direction;
    bounds.setAttribute("aria-hidden", "true");
    bounds.style.bottom = `${geom.boundsOffsetPx}px`;
    bounds.style.height = `${geom.boundsHeightPx}px`;

    const flyer = el("div", "fui-toast-flyer");
    flyer.dataset.direction = geom.direction;
    flyer.style.bottom = `${geom.flyerOffsetPx}px`;
    flyer.style.height = `${geom.cardHeightPx}px`;
    flyer.style.setProperty("--fui-toast-exit-travel", `${geom.travelPx}px`);
    entry.sweep?.remove();
    entry.sweep = null;
    flyer.appendChild(entry.card);
    bounds.appendChild(flyer);
    root.appendChild(bounds);
    entry.flyBounds = bounds;
  };

  const hasActiveToasts = () => store.getSnapshot().toasts.some((toast) => !toast.leaving);

  const syncPaused = () => {
    if (!hasActiveToasts()) {
      hovered = false;
      focused = false;
      store.setPaused(false);
      return;
    }
    store.setPaused(hovered || focused);
  };

  root.addEventListener("mouseenter", () => {
    hovered = true;
    syncPaused();
  });
  root.addEventListener("pointermove", () => {
    if (!hovered && hasActiveToasts()) {
      hovered = true;
      syncPaused();
    }
  });
  root.addEventListener("mouseleave", () => {
    hovered = false;
    syncPaused();
  });
  root.addEventListener("focusin", () => {
    focused = true;
    syncPaused();
  });
  root.addEventListener("focusout", (event) => {
    if (!root.contains(event.relatedTarget as Node | null)) {
      focused = false;
      syncPaused();
    }
  });

  const stopCountdownLoop = () => {
    if (countdownTimer !== null) {
      clearInterval(countdownTimer);
      countdownTimer = null;
      countdownIntervalMs = 0;
    }
  };

  const updateDynamicToastState = (toasts: readonly NotificationRecord[], now: number) => {
    for (const toast of toasts) {
      const rendered = renderedSlots.get(toast.id);
      if (!rendered) continue;
      rendered.timeEl.textContent = formatToastRelativeTime(
        toast.createdAt,
        now,
        toast.ttlMs === null,
      );
      if (!rendered.sweep) continue;
      const ratio = store.getCountdownRatio(toast, now);
      if (ratio !== null) {
        rendered.sweep.style.setProperty("--fui-toast-ratio", ratio.toFixed(4));
      }
    }
  };

  const syncCountdownLoop = (toasts: readonly NotificationRecord[], paused: boolean) => {
    const needsSweep =
      showCountdown &&
      !reducedMotion &&
      !paused &&
      toasts.some((toast) => !toast.leaving && !toast.actionBusy && toast.ttlMs !== null);
    const hasTimed = toasts.some((toast) => !toast.leaving && toast.ttlMs !== null);
    const targetMs = needsSweep ? 80 : hasTimed ? 1000 : 0;
    if (targetMs === 0) {
      stopCountdownLoop();
      return;
    }
    if (countdownTimer !== null && countdownIntervalMs === targetMs) return;
    stopCountdownLoop();
    countdownIntervalMs = targetMs;
    countdownTimer = setInterval(() => {
      updateDynamicToastState(store.getSnapshot().toasts, Date.now());
    }, targetMs);
  };

  const getContentKey = (toast: NotificationRecord): string =>
    JSON.stringify([
      toast.tone,
      toast.title,
      toast.message ?? "",
      toast.detail ?? "",
      toast.cardStyle ?? "",
      toast.badge ?? "",
      toast.chips ?? null,
      toast.headerLabel ?? "",
      toast.target?.label ?? "",
      toast.count,
      toast.revision,
      toast.action ? toast.action.label : null,
      toast.action ? (toast.action.variant ?? "") : null,
      toast.actionBusy,
      toast.ttlMs === null,
      showCountdown && !reducedMotion && toast.ttlMs !== null,
    ]);

  const buildSlot = (toast: NotificationRecord, now: number): RenderedSlot => {
    const slot = el("div", "fui-toast-slot");
    slot.dataset.toastId = String(toast.id);
    if (toast.leaving) slot.dataset.leaving = "true";

    const isSticky = toast.ttlMs === null;
    const baseWash = resolveToastBaseWash(toast.tone, isSticky);

    const innerSlot = el("div", "fui-toast-slot-inner");
    const card = el("div", "fui-toast-card");
    card.dataset.tone = toast.tone;
    if (baseWash) card.dataset.baseWash = baseWash;
    if (toast.cardStyle === "milestone") card.dataset.cardStyle = "milestone";
    card.dataset.variant = "in-app";
    card.setAttribute("role", toast.tone === "error" ? "alert" : "status");
    card.addEventListener("click", () => store.dismiss(toast.id));
    card.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      event.stopPropagation();
      store.dismiss(toast.id);
    });
    card.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        store.dismiss(toast.id);
      }
    });

    const head = el("div", "fui-toast-head");
    head.appendChild(svgSpan(TONE_ICONS[toast.tone], "fui-toast-head-icon"));
    head.appendChild(
      el(
        "span",
        "fui-toast-dest",
        resolveToastHeaderLabel({
          variant: "in-app",
          tone: toast.tone,
          app: toast.app,
          target: toast.target,
          headerLabel: toast.headerLabel,
        }),
      ),
    );
    const timeEl = el(
      "span",
      "fui-toast-time",
      formatToastRelativeTime(toast.createdAt, now, isSticky),
    );
    head.appendChild(timeEl);

    const closeButton = el("button", "fui-toast-close");
    closeButton.type = "button";
    closeButton.setAttribute("aria-label", "Dismiss");
    closeButton.dataset.tooltip = "Dismiss";
    closeButton.appendChild(svgSpan(ICONS.close));
    closeButton.addEventListener("click", (event) => {
      event.stopPropagation();
      store.dismiss(toast.id);
    });
    head.appendChild(closeButton);
    card.appendChild(head);

    const body = el("div", "fui-toast-body");
    let sweep: HTMLDivElement | null = null;
    const ratio = store.getCountdownRatio(toast, now);
    if (showCountdown && !reducedMotion && !isSticky && ratio !== null) {
      sweep = el("div", "fui-toast-sweep");
      sweep.setAttribute("aria-hidden", "true");
      sweep.style.setProperty("--fui-toast-ratio", ratio.toFixed(4));
      body.appendChild(sweep);
    }

    const bodyInner = el("div", "fui-toast-body-inner");
    const titleRow = el("div", "fui-toast-title-row");
    titleRow.appendChild(el("div", "fui-toast-card-title", toast.title));
    if (toast.badge) {
      titleRow.appendChild(el("span", "fui-toast-badge", toast.badge));
    }
    if (toast.count > 1) {
      const badge = el(
        "span",
        toast.revision > 0 ? "fui-toast-count fui-toast-count-bump" : "fui-toast-count",
        `×${toast.count}`,
      );
      titleRow.appendChild(badge);
    }
    bodyInner.appendChild(titleRow);

    if (toast.message) {
      bodyInner.appendChild(el("div", "fui-toast-message", toast.message));
    }
    if (toast.detail) {
      bodyInner.appendChild(el("div", "fui-toast-detail", toast.detail));
    }
    if (toast.chips && toast.chips.length > 0) {
      const chipsRow = el("div", "fui-toast-chips");
      for (const chip of toast.chips) {
        const chipEl = el("span", "fui-toast-chip");
        if (chip.tone && chip.tone !== "neutral") chipEl.dataset.chipTone = chip.tone;
        chipEl.appendChild(el("span", "fui-toast-chip-value", String(chip.value)));
        chipEl.appendChild(el("span", undefined, chip.label));
        chipsRow.appendChild(chipEl);
      }
      bodyInner.appendChild(chipsRow);
    }
    if (toast.action) {
      const actionRow = el("div", "fui-toast-action-row");
      const isTinted =
        toast.action.variant === "danger" || toast.tone === "warning" || toast.tone === "error";
      const button = el(
        "button",
        toast.action.variant === "danger"
          ? "fui-toast-action-btn fui-toast-action-btn--danger"
          : isTinted
            ? "fui-toast-action-btn fui-toast-action-btn--tinted"
            : "fui-toast-action-btn",
      );
      button.type = "button";
      button.disabled = toast.actionBusy;
      if (toast.actionBusy) {
        button.appendChild(svgSpan(ICONS.loader, "fui-spin"));
      } else if (toast.action.label === "Undo") {
        button.appendChild(svgSpan(ICONS.undo));
      }
      button.appendChild(el("span", undefined, toast.action.label));
      button.addEventListener("click", (event) => {
        event.stopPropagation();
        void store.runAction(toast.id);
      });
      actionRow.appendChild(button);
      bodyInner.appendChild(actionRow);
    }
    body.appendChild(bodyInner);
    card.appendChild(body);

    const cardWrap = el("div", "fui-toast-slot-card-wrap");
    cardWrap.appendChild(card);
    innerSlot.appendChild(cardWrap);
    slot.appendChild(innerSlot);
    return { slot, card, contentKey: getContentKey(toast), sweep, timeEl, flyBounds: null };
  };

  const render = () => {
    const snap = store.getSnapshot();
    const now = Date.now();
    const aliveIds = new Set(snap.toasts.map((toast) => toast.id));

    if (!snap.toasts.some((toast) => !toast.leaving)) {
      hovered = false;
      focused = false;
    }

    for (const [id, entry] of renderedSlots) {
      if (!aliveIds.has(id)) {
        entry.flyBounds?.remove();
        entry.slot.remove();
        renderedSlots.delete(id);
      }
    }

    // Measure newly leaving toasts while their live slot nodes are still at full height
    const liveIds = snap.toasts
      .filter((toast) => !toast.leaving || !renderedSlots.get(toast.id)?.flyBounds)
      .map((toast) => toast.id);
    const pendingDetach = new Map<number, ToastLeaveGeometry>();
    if (!reducedMotion) {
      for (const toast of snap.toasts) {
        const existing = renderedSlots.get(toast.id);
        if (toast.leaving && existing && !existing.flyBounds) {
          pendingDetach.set(
            toast.id,
            measureToastLeaveGeometry({
              itemId: toast.id,
              orderedIds: liveIds,
              getSlotElement: (id) => renderedSlots.get(id)?.slot ?? null,
              stackEl: root,
              anchor: "bottom",
            }),
          );
        }
      }
    }

    for (let index = 0; index < snap.toasts.length; index++) {
      const toast = snap.toasts[index];
      const nextKey = getContentKey(toast);
      let entry = renderedSlots.get(toast.id);

      if (!entry || (!toast.leaving && entry.contentKey !== nextKey)) {
        const replacement = buildSlot(toast, now);
        if (entry) {
          entry.flyBounds?.remove();
          entry.slot.replaceWith(replacement.slot);
        }
        entry = replacement;
        renderedSlots.set(toast.id, entry);
      } else if (toast.leaving) {
        const geom = pendingDetach.get(toast.id);
        if (geom) {
          detachToFlyer(entry, geom);
        } else {
          entry.slot.dataset.leaving = "true";
        }
      } else {
        delete entry.slot.dataset.leaving;
        delete entry.slot.dataset.spacer;
        entry.slot.style.removeProperty("--fui-toast-spacer-h");
      }

      const slotChildren = [...root.children].filter((node) =>
        node.classList.contains("fui-toast-slot"),
      );
      const currentAtIndex = slotChildren[index];
      if (currentAtIndex !== entry.slot) {
        const firstFlyer = root.querySelector(".fui-toast-fly-bounds");
        root.insertBefore(entry.slot, currentAtIndex ?? firstFlyer ?? null);
      }
    }

    updateDynamicToastState(snap.toasts, now);
    syncCountdownLoop(snap.toasts, snap.paused);
  };

  const unsubscribe = store.subscribe(render);
  render();

  return {
    store,
    element: root,
    show: (input, source) => store.push(input, source),
    dismiss: (id) => store.dismiss(id),
    clear: () => store.clear(),
    updateOptions(partial) {
      if (partial.showCountdown !== undefined) showCountdown = partial.showCountdown;
      if (partial.reducedMotion !== undefined) {
        reducedMotion = partial.reducedMotion;
        if (reducedMotion) root.dataset.fuiReducedMotion = "true";
        else delete root.dataset.fuiReducedMotion;
      }
      if (partial.density !== undefined) {
        density = partial.density;
        root.dataset.fuiToastDensity = density;
      }
      if (partial.bottomOffset !== undefined) {
        root.style.setProperty("--fui-toast-bottom", toCssLength(partial.bottomOffset));
      }
      store.configure({
        sound: partial.sound,
        reducedMotion: partial.reducedMotion,
        keepHistory: partial.keepHistory,
        maxVisible: partial.maxVisible,
        maxHistory: partial.maxHistory,
      });
      render();
    },
    destroy() {
      stopCountdownLoop();
      unsubscribe();
      detachTooltips?.();
      root.remove();
      if (ownsStore) store.destroy();
    },
  };
}

export interface VanillaNotificationHistoryOptions {
  store?: NotificationStore;
  entries?: readonly NotificationHistoryEntry[];
  container?: HTMLElement;
  bellContainer?: HTMLElement;
  titleBarHeight?: number | string;
  reducedMotion?: boolean;
  title?: string;
  emptyTitle?: string;
  emptyDescription?: string;
  onSelect?: (entry: NotificationHistoryEntry) => void;
  onRemove?: (id: number) => void;
  onMarkAllRead?: () => void;
  onClearAll?: () => void;
}

export interface VanillaNotificationHistoryHandle {
  bellElement: HTMLButtonElement | null;
  drawerElement: HTMLElement;
  open: () => void;
  close: () => void;
  toggle: () => void;
  setEntries: (entries: readonly NotificationHistoryEntry[]) => void;
  destroy: () => void;
}

/**
 * Framework-agnostic right slide-over Notification History drawer (and optional title-bar bell).
 */
export function createNotificationHistoryDrawer(
  options: VanillaNotificationHistoryOptions = {},
): VanillaNotificationHistoryHandle {
  const store = options.store ?? null;
  let manualEntries: readonly NotificationHistoryEntry[] = options.entries ?? [];
  let isOpen = false;
  let filter: NotificationHistoryFilter = "all";
  let clearBtnHandle: VanillaInlineConfirmHandle | null = null;
  let filterChipHandles: VanillaFilterChipHandle[] = [];
  const leavingIds = new Set<number>();
  const exitTimers = new Map<number, ReturnType<typeof setTimeout>>();

  const clearExitTimers = () => {
    for (const timer of exitTimers.values()) clearTimeout(timer);
    exitTimers.clear();
    leavingIds.clear();
  };

  const requestRemove = (id: number) => {
    if (leavingIds.has(id)) return;
    if (options.reducedMotion) {
      if (store) store.removeHistory(id);
      options.onRemove?.(id);
      return;
    }
    leavingIds.add(id);
    const slot = drawer.querySelector<HTMLElement>(`.fui-notif-row-slot[data-entry-id="${id}"]`);
    if (slot) slot.dataset.leaving = "true";
    const timer = setTimeout(() => {
      exitTimers.delete(id);
      leavingIds.delete(id);
      if (store) store.removeHistory(id);
      options.onRemove?.(id);
    }, NOTIF_ROW_EXIT_MS);
    exitTimers.set(id, timer);
  };

  const getEntries = (): readonly NotificationHistoryEntry[] =>
    store ? store.getSnapshot().history : manualEntries;

  const parent = options.container ?? document.body;
  const backdrop = el("div", "fui-notif-drawer-backdrop");
  backdrop.hidden = true;
  backdrop.addEventListener("click", () => close());

  const drawer = el("aside", "fui-notif-drawer");
  drawer.hidden = true;
  drawer.setAttribute("role", "dialog");
  drawer.setAttribute("aria-label", options.title ?? "Notifications");
  if (options.reducedMotion) drawer.dataset.fuiReducedMotion = "true";
  if (options.titleBarHeight !== undefined) {
    const h = toCssLength(options.titleBarHeight);
    backdrop.style.setProperty("--fui-title-bar-height", h);
    drawer.style.setProperty("--fui-title-bar-height", h);
  }

  let bellButton: HTMLButtonElement | null = null;
  if (options.bellContainer) {
    bellButton = el("button", "fui-notif-bell");
    bellButton.type = "button";
    bellButton.dataset.tooltip = options.title ?? "Notifications";
    bellButton.setAttribute("aria-expanded", "false");
    bellButton.appendChild(svgSpan(ICONS.bell));
    bellButton.addEventListener("click", () => toggle());
    options.bellContainer.appendChild(bellButton);
  }

  const updateBell = (unread: number) => {
    if (!bellButton) return;
    const label = options.title ?? "Notifications";
    bellButton.setAttribute("aria-expanded", String(isOpen));
    bellButton.setAttribute("aria-label", unread > 0 ? `${label} (${unread} unread)` : label);
    bellButton.querySelector(".fui-notif-bell-badge")?.remove();
    if (unread > 0) {
      const badge = el("span", "fui-notif-bell-badge", unread > 99 ? "99+" : String(unread));
      badge.setAttribute("aria-hidden", "true");
      bellButton.appendChild(badge);
    }
  };

  const renderDrawer = () => {
    const entries = getEntries();
    const unread = entries.reduce((total, item) => total + (item.read ? 0 : 1), 0);
    updateBell(unread);

    backdrop.hidden = !isOpen;
    drawer.hidden = !isOpen;
    clearBtnHandle?.destroy();
    clearBtnHandle = null;
    for (const handle of filterChipHandles) handle.destroy();
    filterChipHandles = [];
    if (!isOpen) return;

    drawer.replaceChildren();

    const head = el("div", "fui-notif-drawer-head");
    const titleGroup = el("div", "fui-notif-drawer-title-group");
    titleGroup.appendChild(el("h2", "fui-notif-drawer-title", options.title ?? "Notifications"));
    if (unread > 0) {
      titleGroup.appendChild(el("span", "fui-notif-drawer-unread-pill", `${unread} unread`));
    }
    head.appendChild(titleGroup);

    const actions = el("div", "fui-notif-drawer-actions");
    const markAllBtn = el("button", "fui-toast-action-btn", "Mark All Read");
    markAllBtn.type = "button";
    markAllBtn.disabled = unread === 0;
    markAllBtn.addEventListener("click", () => {
      if (store) store.markAllRead();
      options.onMarkAllRead?.();
    });
    actions.appendChild(markAllBtn);

    clearBtnHandle = createInlineConfirmButton({
      label: "Clear All",
      confirmLabel: "Confirm Clear",
      variant: "secondary",
      size: "sm",
      autoRevertMs: 3000,
      disabled: entries.length === 0,
      onConfirm: () => {
        if (store) store.clearHistory();
        options.onClearAll?.();
        renderDrawer();
      },
    });
    actions.appendChild(clearBtnHandle.element);
    head.appendChild(actions);
    drawer.appendChild(head);

    const filtersBar = el("div", "fui-notif-drawer-filters");
    filtersBar.setAttribute("role", "group");
    filtersBar.setAttribute("aria-label", "Filter Notifications");
    const chips: readonly { id: NotificationHistoryFilter; label: string; count?: number }[] = [
      { id: "all", label: "All" },
      { id: "unread", label: "Unread", count: unread > 0 ? unread : undefined },
      { id: "issues", label: "Issues" },
      { id: "missed", label: "Missed" },
    ];
    for (const chip of chips) {
      const handle = createFilterChip({
        label: chip.label,
        count: chip.count,
        size: "xs",
        pressed: filter === chip.id,
        onChange: () => {
          filter = chip.id;
          renderDrawer();
        },
      });
      filterChipHandles.push(handle);
      filtersBar.appendChild(handle.element);
    }
    drawer.appendChild(filtersBar);

    const list = el("div", "fui-notif-drawer-list");
    const filtered = filterNotificationHistory(entries, filter);
    if (filtered.length === 0) {
      const empty = el("div", "fui-notif-empty");
      const iconBox = el("div", "fui-notif-empty-icon");
      iconBox.appendChild(svgSpan(ICONS.bell));
      empty.appendChild(iconBox);
      empty.appendChild(el("h3", "fui-notif-empty-title", options.emptyTitle ?? "All Caught Up"));
      empty.appendChild(
        el(
          "p",
          "fui-notif-empty-desc",
          options.emptyDescription ?? "No notifications match this filter.",
        ),
      );
      list.appendChild(empty);
    } else {
      for (const entry of filtered) {
        const slot = el("div", "fui-notif-row-slot");
        slot.dataset.entryId = String(entry.id);
        if (leavingIds.has(entry.id)) slot.dataset.leaving = "true";
        const slotInner = el("div", "fui-notif-row-slot-inner");

        const row = el("div", "fui-notif-row");
        row.dataset.unread = entry.read ? "false" : "true";
        row.addEventListener("click", () => {
          if (leavingIds.has(entry.id)) return;
          if (store) store.markRead(entry.id);
          options.onSelect?.(entry);
        });
        row.addEventListener("contextmenu", (event) => {
          event.preventDefault();
          event.stopPropagation();
          if (store || options.onRemove) {
            requestRemove(entry.id);
          }
        });

        const iconWrap = el("span", "fui-notif-row-icon");
        iconWrap.dataset.tone = entry.tone;
        iconWrap.appendChild(svgSpan(entry.app?.iconSvg ?? TONE_ICONS[entry.tone]));
        row.appendChild(iconWrap);

        const body = el("div", "fui-notif-row-body");
        const top = el("div", "fui-notif-row-top");
        if (!entry.read) {
          const dot = el("span", "fui-notif-unread-dot");
          dot.setAttribute("aria-hidden", "true");
          top.appendChild(dot);
        }
        top.appendChild(el("span", "fui-notif-row-title", entry.title));
        top.appendChild(el("span", "fui-notif-row-time", formatNotificationTime(entry.createdAt)));
        body.appendChild(top);

        if (entry.message) {
          body.appendChild(el("div", "fui-notif-row-msg", entry.message));
        }
        if (entry.chips && entry.chips.length > 0) {
          const chipsRow = el("div", "fui-toast-chips");
          for (const chip of entry.chips) {
            const chipEl = el("span", "fui-toast-chip");
            if (chip.tone && chip.tone !== "neutral") chipEl.dataset.chipTone = chip.tone;
            chipEl.appendChild(el("span", "fui-toast-chip-value", String(chip.value)));
            chipEl.appendChild(el("span", undefined, chip.label));
            chipsRow.appendChild(chipEl);
          }
          body.appendChild(chipsRow);
        }

        const meta = el("div", "fui-notif-row-meta");
        const toneChip = el("span", "fui-notif-tone-chip", entry.badge ?? TONE_LABELS[entry.tone]);
        toneChip.dataset.tone = entry.tone;
        meta.appendChild(toneChip);
        const originParts = [entry.app?.shortName ?? entry.app?.name, entry.target?.label].filter(
          Boolean,
        );
        if (originParts.length > 0) {
          meta.appendChild(el("span", "fui-notif-row-origin", originParts.join(" · ")));
        }
        if (entry.source === "dnd") {
          const missed = el("span", "fui-notif-missed-badge", "Missed");
          missed.dataset.tooltip = "Suppressed during fullscreen or Do Not Disturb";
          meta.appendChild(missed);
        }
        body.appendChild(meta);
        row.appendChild(body);

        const removeBtn = el("button", "fui-toast-close");
        removeBtn.type = "button";
        removeBtn.setAttribute("aria-label", "Remove");
        removeBtn.dataset.tooltip = "Remove";
        removeBtn.appendChild(svgSpan(ICONS.close));
        removeBtn.addEventListener("click", (event) => {
          event.stopPropagation();
          requestRemove(entry.id);
        });
        row.appendChild(removeBtn);

        slotInner.appendChild(row);
        slot.appendChild(slotInner);
        list.appendChild(slot);
      }
    }
    drawer.appendChild(list);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (isOpen && event.key === "Escape") {
      event.preventDefault();
      close();
    }
  };
  document.addEventListener("keydown", onKeyDown);

  const open = () => {
    isOpen = true;
    renderDrawer();
  };
  const close = () => {
    isOpen = false;
    clearExitTimers();
    renderDrawer();
  };
  const toggle = () => {
    isOpen = !isOpen;
    renderDrawer();
  };

  parent.append(backdrop, drawer);
  const unsubscribe = store ? store.subscribe(renderDrawer) : null;
  renderDrawer();

  return {
    bellElement: bellButton,
    drawerElement: drawer,
    open,
    close,
    toggle,
    setEntries(entries) {
      manualEntries = entries;
      renderDrawer();
    },
    destroy() {
      clearBtnHandle?.destroy();
      clearBtnHandle = null;
      for (const handle of filterChipHandles) handle.destroy();
      filterChipHandles = [];
      clearExitTimers();
      document.removeEventListener("keydown", onKeyDown);
      unsubscribe?.();
      bellButton?.remove();
      backdrop.remove();
      drawer.remove();
    },
  };
}
