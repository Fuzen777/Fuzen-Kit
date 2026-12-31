import { describe, expect, it, vi } from "vitest";
import {
  NOTIF_DRAWER_EXIT_MS,
  NotificationStore,
  formatNotificationTime,
} from "../src/core/notifications.js";
import {
  createNotificationHistoryDrawer,
  createToastHost,
  createWhatsNewFallbackToast,
} from "../src/vanilla/index.js";

describe("Notifications (Vanilla)", () => {
  it("renders Framed Header Strip toasts, coalescing badge, body sweep, and zero title=", () => {
    const store = new NotificationStore({ exitMs: 0 });
    const host = createToastHost({ store, showCountdown: true, density: "compact" });

    host.show({
      tone: "warning",
      title: "Rate Limited",
      message: "Waiting 5 s.",
      coalesceKey: "rate",
      count: 2,
    });

    const card = host.element.querySelector(".fui-toast-card") as HTMLElement;
    expect(card).not.toBeNull();
    expect(card.dataset.baseWash).toBe("subtle");
    expect(card.querySelector(".fui-toast-dest")?.textContent).toBe("Warning");
    expect(card.querySelector(".fui-toast-time")?.textContent).toBe("Just now");
    expect(host.element.querySelector(".fui-toast-count")?.textContent).toBe("×2");
    expect(host.element.querySelector(".fui-toast-body > .fui-toast-sweep")).not.toBeNull();
    expect(host.element.querySelectorAll("[title]")).toHaveLength(0);

    host.clear();
    expect(host.element.querySelectorAll(".fui-toast-card")).toHaveLength(0);
    host.destroy();
  });

  it("wires bell badge and flyout history drawer with underline tabs, Missed filter, expandable read rows, close animation, and zero title=", () => {
    vi.useFakeTimers();
    try {
      const store = new NotificationStore({ exitMs: 0 });
      const onSelect = vi.fn();
      const bellBox = document.createElement("div");
      document.body.appendChild(bellBox);

      const drawer = createNotificationHistoryDrawer({
        store,
        bellContainer: bellBox,
        titleBarHeight: 44,
        onSelect,
      });

      const oldId = store.push({
        tone: "success",
        title: "Updated App",
        message: "Backup saved.",
        target: { id: "history", label: "History" },
      });
      store.markRead(oldId);
      store.recordMissed({ tone: "error", title: "Failed Task", message: "Exit 1." });
      expect(bellBox.querySelector(".fui-notif-bell-badge")?.textContent).toBe("1");

      const unreadEntry = store.getSnapshot().history.find((entry) => !entry.read)!;
      const readEntry = store.getSnapshot().history.find((entry) => entry.read)!;
      drawer.open();
      expect(drawer.drawerElement.hidden).toBe(false);
      expect(drawer.drawerElement.querySelector(".fui-notif-drawer-tabs")).not.toBeNull();
      expect(drawer.drawerElement.querySelector(".fui-notif-read-divider")).not.toBeNull();
      expect(drawer.drawerElement.querySelector(".fui-notif-card .fui-notif-unread-dot")).toBeNull();
      const unreadTime = drawer.drawerElement.querySelector(
        ".fui-notif-card .fui-notif-row-time",
      ) as HTMLElement;
      expect(unreadTime.textContent).toBe("Just now");
      expect(unreadTime.dataset.tooltip).toBe(formatNotificationTime(unreadEntry.createdAt));
      expect(drawer.drawerElement.querySelector(".fui-notif-card .fui-notif-tone-chip")).toBeNull();
      expect(drawer.drawerElement.querySelector(".fui-notif-missed-badge")?.textContent).toBe(
        "Missed",
      );

      // Expand compact read row (keeps HH:MM timestamp) and click Open target
      const readRow = drawer.drawerElement.querySelector(".fui-notif-read-row") as HTMLElement;
      expect(readRow.querySelector(".fui-notif-row-time")?.textContent).toBe(
        formatNotificationTime(readEntry.createdAt),
      );
      const summary = readRow.querySelector(".fui-notif-read-summary") as HTMLElement;
      expect(summary.getAttribute("aria-expanded")).toBe("false");
      summary.click();
      expect(summary.getAttribute("aria-expanded")).toBe("true");
      expect(readRow.dataset.expanded).toBe("true");
      const openBtn = readRow.querySelector(".fui-notif-read-open-btn") as HTMLButtonElement;
      openBtn.click();
      expect(onSelect).toHaveBeenCalledTimes(1);

      expect(drawer.drawerElement.querySelectorAll("[title]")).toHaveLength(0);
      expect(bellBox.querySelectorAll("[title]")).toHaveLength(0);

      // Close plays exit animation before hiding
      drawer.close();
      expect(drawer.drawerElement.hidden).toBe(false);
      expect(drawer.drawerElement.dataset.closing).toBe("true");
      vi.advanceTimersByTime(NOTIF_DRAWER_EXIT_MS);
      expect(drawer.drawerElement.hidden).toBe(true);

      drawer.destroy();
      bellBox.remove();
    } finally {
      vi.useRealTimers();
    }
  });

  it("dismisses Vanilla toasts, fallback toast, and drawer rows on right-click with exit animation", () => {
    vi.useFakeTimers();
    try {
      const store = new NotificationStore({ exitMs: 0 });
      const host = createToastHost({ store });
      host.show({ tone: "info", title: "Copied Path" });
      const card = host.element.querySelector(".fui-toast-card") as HTMLElement;
      const ctxEvent = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
      card.dispatchEvent(ctxEvent);
      expect(ctxEvent.defaultPrevented).toBe(true);
      expect(host.element.querySelectorAll(".fui-toast-card")).toHaveLength(0);
      host.destroy();

      const onDismiss = vi.fn();
      const fallback = createWhatsNewFallbackToast({
        currentVersion: "0.9.4",
        onOpenWhatsNew: vi.fn(),
        onDismiss,
      });
      const fallbackCtx = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
      fallback.dispatchEvent(fallbackCtx);
      expect(fallbackCtx.defaultPrevented).toBe(true);
      expect(onDismiss).toHaveBeenCalledTimes(1);

      const drawer = createNotificationHistoryDrawer({ store });
      drawer.open();
      const row = drawer.drawerElement.querySelector(".fui-notif-row") as HTMLElement;
      const slot = drawer.drawerElement.querySelector(".fui-notif-row-slot") as HTMLElement;
      const rowCtx = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
      row.dispatchEvent(rowCtx);
      expect(rowCtx.defaultPrevented).toBe(true);
      expect(slot.dataset.leaving).toBe("true");
      expect(store.getSnapshot().history).toHaveLength(1);
      vi.advanceTimersByTime(220);
      expect(store.getSnapshot().history).toHaveLength(0);
      drawer.destroy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("preserves DOM node identity when pausing and unpausing Vanilla toast host", () => {
    const store = new NotificationStore({ exitMs: 0 });
    const host = createToastHost({ store });
    host.show({ tone: "info", title: "Stable Card" });

    const cardBefore = host.element.querySelector(".fui-toast-card") as HTMLElement;
    host.element.dispatchEvent(new MouseEvent("mouseenter"));
    expect(store.getSnapshot().paused).toBe(true);
    const cardDuring = host.element.querySelector(".fui-toast-card") as HTMLElement;
    expect(cardDuring).toBe(cardBefore);

    host.element.dispatchEvent(new MouseEvent("mouseleave"));
    expect(store.getSnapshot().paused).toBe(false);
    const cardAfter = host.element.querySelector(".fui-toast-card") as HTMLElement;
    expect(cardAfter).toBe(cardBefore);

    host.destroy();
  });

  it("detaches leaving toast into a 2B midpoint flyer + Clear Slot First spacer in Vanilla host", () => {
    vi.useFakeTimers();
    try {
      const store = new NotificationStore();
      const host = createToastHost({ store });
      const firstId = host.show({ tone: "info", title: "Top Card" });
      host.show({ tone: "success", title: "Bottom Card" });

      store.dismiss(firstId);
      const leavingSlot = host.element.querySelector(
        `.fui-toast-slot[data-toast-id="${firstId}"]`,
      ) as HTMLElement;
      expect(leavingSlot.dataset.leaving).toBe("true");
      expect(leavingSlot.dataset.spacer).toBe("true");
      const flyerBounds = host.element.querySelector(".fui-toast-fly-bounds") as HTMLElement;
      expect(flyerBounds).not.toBeNull();
      expect(flyerBounds.classList.contains("fui-toast-fly-bounds--soft-down")).toBe(true);
      expect(flyerBounds.querySelector(".fui-toast-flyer .fui-toast-card")).not.toBeNull();

      vi.advanceTimersByTime(360);
      expect(host.element.querySelector(".fui-toast-fly-bounds")).toBeNull();
      expect(host.element.querySelectorAll(".fui-toast-slot")).toHaveLength(1);
      host.destroy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("marks a notification seen when pointed at, if the app asks for it", () => {
    const store = new NotificationStore({ exitMs: 0 });
    const host = createToastHost({ store });
    host.show({ tone: "error", title: "Couldn't Sync", ttlMs: null });
    const move = () =>
      host.element.querySelector(".fui-toast-card")!.dispatchEvent(new Event("pointermove", { bubbles: true }));
    move();
    expect(store.getUnreadCount()).toBe(1);
    host.updateOptions({ markSeen: true });
    move();
    expect(store.getUnreadCount()).toBe(0);
    host.destroy();
  });
});
