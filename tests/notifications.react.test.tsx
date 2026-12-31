import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  NOTIF_DRAWER_EXIT_MS,
  NotificationStore,
  formatNotificationTime,
} from "../src/core/notifications.js";
import {
  NotificationBell,
  NotificationHistoryDrawer,
  ToastCard,
  ToastProvider,
  WhatsNewFallbackToast,
  useToast,
} from "../src/react/index.js";

function Trigger() {
  const { show } = useToast();
  return (
    <button
      type="button"
      onClick={() =>
        show({
          tone: "warning",
          title: "VeryLongUnbrokenFilename_WithoutSpaces_2026_FLAC",
          message: "Check required before download.",
          count: 3,
          ttlMs: 5000,
        })
      }
    >
      Fire Toast
    </button>
  );
}

describe("Notifications (React)", () => {
  it("renders Framed Header Strip stack in ToastProvider with body sweep, custom offset, and zero title=", () => {
    const store = new NotificationStore({ exitMs: 0 });
    const { container } = render(
      <ToastProvider store={store} bottomOffset={72} density="compact" showCountdown>
        <Trigger />
      </ToastProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Fire Toast" }));
    const stack = document.body.querySelector(".fui-toast-stack") as HTMLElement;
    expect(stack).not.toBeNull();
    expect(stack.style.getPropertyValue("--fui-toast-bottom")).toBe("72px");
    expect(stack.dataset.fuiToastDensity).toBe("compact");
    expect(screen.getByText("×3")).toBeInTheDocument();
    const card = stack.querySelector(".fui-toast-card") as HTMLElement;
    expect(card.dataset.baseWash).toBe("subtle");
    expect(card.querySelector(".fui-toast-head .fui-toast-dest")?.textContent).toBe("Warning");
    expect(card.querySelector(".fui-toast-head .fui-toast-time")?.textContent).toBe("Just now");
    expect(card.querySelector(".fui-toast-body > .fui-toast-sweep")).not.toBeNull();
    expect(stack.querySelectorAll("[title]")).toHaveLength(0);
    expect(container.querySelectorAll("[title]")).toHaveLength(0);

    act(() => store.clear());
  });

  it("renders desktop Framed Header card with destination header, fallback tone icon, sticky wash, and right-click dismiss", () => {
    const onOpen = vi.fn();
    const onContextDismiss = vi.fn();
    const onDismiss = vi.fn();
    const { container } = render(
      <ToastCard
        variant="desktop"
        tone="error"
        title="Build Failed"
        message="Exit code 2."
        app={{ id: "tcc", name: "Terminal Control Center", shortName: "TCC" }}
        target={{ id: "runs", label: "Runs" }}
        countdownRatio={null}
        sticky
        onOpen={onOpen}
        onContextDismiss={onContextDismiss}
        onDismiss={onDismiss}
      />,
    );

    const card = screen.getByRole("alert");
    expect(card.dataset.baseWash).toBe("full");
    expect(card.querySelector(".fui-toast-head-icon")).not.toBeNull();
    expect(card.querySelector(".fui-toast-dest")?.textContent).toBe("TCC › Runs");
    expect(card.querySelector(".fui-toast-time")?.textContent).toBe("Sticky");
    expect(card.querySelector(".fui-toast-sweep")).toBeNull();
    expect(card.querySelector(".fui-toast-open-cue")).toBeNull();
    expect(container.querySelectorAll("[title]")).toHaveLength(0);

    fireEvent.click(card);
    expect(onOpen).toHaveBeenCalledTimes(1);

    fireEvent.contextMenu(card);
    expect(onContextDismiss).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("keeps WhatsNewFallbackToast API compatible on top of ToastCard", () => {
    const onOpen = vi.fn();
    const onDismiss = vi.fn();
    const { container } = render(
      <WhatsNewFallbackToast
        currentVersion="0.4.1"
        previousVersion="0.4.0"
        onOpenWhatsNew={onOpen}
        onDismiss={onDismiss}
      />,
    );

    expect(screen.getByText("Updated to v0.4.1")).toBeInTheDocument();
    expect(screen.getByText("See what changed since v0.4.0.")).toBeInTheDocument();
    expect(container.querySelectorAll("[title]")).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "What's New" }));
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onDismiss).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("renders NotificationBell 99+ cap and NotificationHistoryDrawer underline tabs, framed unread cards, expandable read rows, confirm clear, and Escape", () => {
    const onToggle = vi.fn();
    const onClose = vi.fn();
    const onSelect = vi.fn();
    const onClearAll = vi.fn();
    const onMarkAllRead = vi.fn();
    const unreadCreatedAt = Date.now() - 5 * 60_000;
    const readCreatedAt = Date.now() - 2 * 3_600_000;
    const { container } = render(
      <>
        <NotificationBell unreadCount={120} open onClick={onToggle} />
        <NotificationHistoryDrawer
          open
          titleBarHeight={56}
          entries={[
            {
              id: 1,
              tone: "warning",
              title: "DND Alert",
              message: "Suppressed in fullscreen.",
              count: 1,
              read: false,
              source: "dnd",
              app: { id: "tsundoku", name: "Tsundoku", shortName: "Tsundoku" },
              target: { id: "pending", label: "Pending" },
              createdAt: unreadCreatedAt,
              updatedAt: unreadCreatedAt,
            },
            {
              id: 2,
              tone: "success",
              title: "Sync Complete",
              message: "All files match remote.",
              detail: "Checked 48 works in 1.2 s.",
              count: 1,
              read: true,
              source: "in-app",
              target: { id: "library", label: "Library" },
              createdAt: readCreatedAt,
              updatedAt: readCreatedAt,
            },
          ]}
          onClose={onClose}
          onSelect={onSelect}
          onClearAll={onClearAll}
          onMarkAllRead={onMarkAllRead}
        />
      </>,
    );

    expect(screen.getByText("99+")).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Notifications" })).toBeInTheDocument();
    expect(container.querySelectorAll("[title]")).toHaveLength(0);

    // Unread card drops dot, uses relative time with HH:MM tooltip, suppresses redundant default tone pill, preserves Missed badge
    const unreadCard = document.body.querySelector(".fui-notif-card") as HTMLElement;
    expect(unreadCard).not.toBeNull();
    expect(unreadCard.dataset.tone).toBe("warning");
    expect(unreadCard.querySelector(".fui-notif-unread-dot")).toBeNull();
    const unreadTime = unreadCard.querySelector(".fui-notif-row-time") as HTMLElement;
    expect(unreadTime.textContent).toBe("5m ago");
    expect(unreadTime.dataset.tooltip).toBe(formatNotificationTime(unreadCreatedAt));
    expect(unreadCard.querySelector(".fui-notif-tone-chip")).toBeNull();
    expect(unreadCard.querySelector(".fui-notif-missed-badge")?.textContent).toBe("Missed");

    // Read divider appears when both unread and read entries are visible
    expect(document.body.querySelector(".fui-notif-read-divider")).not.toBeNull();

    // Compact read row keeps HH:MM timestamp, starts collapsed, expands on click, and opens target from expanded view
    const readRow = document.body.querySelector(".fui-notif-read-row") as HTMLElement;
    expect(readRow.querySelector(".fui-notif-row-time")?.textContent).toBe(
      formatNotificationTime(readCreatedAt),
    );
    const summary = readRow.querySelector(".fui-notif-read-summary") as HTMLElement;
    expect(summary.getAttribute("aria-expanded")).toBe("false");
    expect(readRow.dataset.expanded).toBe("false");
    fireEvent.click(summary);
    expect(summary.getAttribute("aria-expanded")).toBe("true");
    expect(readRow.dataset.expanded).toBe("true");
    expect(screen.getByText("All files match remote.")).toBeInTheDocument();
    expect(screen.getByText("Checked 48 works in 1.2 s.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Open Library" }));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.calls[0][0].id).toBe(2);
    fireEvent.click(summary);
    expect(summary.getAttribute("aria-expanded")).toBe("false");

    // Filter to Missed tab (shows only DND entry and hides Read divider)
    fireEvent.click(screen.getByRole("button", { name: "Missed" }));
    expect(screen.getByText("DND Alert")).toBeInTheDocument();
    expect(screen.queryByText("Sync Complete")).not.toBeInTheDocument();
    expect(document.body.querySelector(".fui-notif-read-divider")).toBeNull();

    // Icon-only Mark All Read
    fireEvent.click(screen.getByRole("button", { name: "Mark All Read" }));
    expect(onMarkAllRead).toHaveBeenCalledTimes(1);

    // Inline 2-step Clear All
    fireEvent.click(screen.getByRole("button", { name: "Clear All" }));
    expect(onClearAll).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Confirm Clear" }));
    expect(onClearAll).toHaveBeenCalledTimes(1);

    // Close button and Escape close flyout
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("retains NotificationHistoryDrawer during exit animation and unmounts immediately under reducedMotion", () => {
    vi.useFakeTimers();
    try {
      const { rerender } = render(
        <NotificationHistoryDrawer open entries={[]} onClose={() => {}} />,
      );
      expect(screen.getByRole("dialog", { name: "Notifications" })).toBeInTheDocument();

      rerender(<NotificationHistoryDrawer open={false} entries={[]} onClose={() => {}} />);
      const closingDrawer = document.body.querySelector(".fui-notif-drawer") as HTMLElement;
      expect(closingDrawer).not.toBeNull();
      expect(closingDrawer.dataset.closing).toBe("true");

      act(() => {
        vi.advanceTimersByTime(NOTIF_DRAWER_EXIT_MS);
      });
      expect(document.body.querySelector(".fui-notif-drawer")).toBeNull();

      rerender(<NotificationHistoryDrawer open reducedMotion entries={[]} onClose={() => {}} />);
      expect(document.body.querySelector(".fui-notif-drawer")).not.toBeNull();
      rerender(
        <NotificationHistoryDrawer open={false} reducedMotion entries={[]} onClose={() => {}} />,
      );
      expect(document.body.querySelector(".fui-notif-drawer")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("renders milestone ToastCard, ToastProvider onSelect routing, and drawer badge/chips", () => {
    const onSelect = vi.fn();
    const store = new NotificationStore({ exitMs: 0 });
    function MilestoneTrigger() {
      const { show } = useToast();
      return (
        <button
          type="button"
          onClick={() =>
            show({
              tone: "warning",
              title: "Koma Work Cycle",
              message: "One task deferred for review.",
              cardStyle: "milestone",
              badge: "Needs Attention",
              chips: [
                { label: "Done", value: 1, tone: "success" },
                { label: "Deferred", value: 1, tone: "warning" },
              ],
              ttlMs: null,
              target: { id: "project:koma", label: "Koma" },
            })
          }
        >
          Trigger Milestone
        </button>
      );
    }

    const { container } = render(
      <ToastProvider store={store} onSelect={onSelect}>
        <MilestoneTrigger />
        <NotificationHistoryDrawer
          open
          entries={[
            {
              id: 1,
              tone: "warning",
              title: "Koma Work Cycle",
              cardStyle: "milestone",
              badge: "Needs Attention",
              chips: [{ label: "Deferred", value: 1, tone: "warning" }],
              count: 1,
              read: false,
              source: "dnd",
              createdAt: Date.now(),
              updatedAt: Date.now(),
            },
          ]}
          onClose={() => {}}
        />
      </ToastProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Trigger Milestone" }));
    const card = document.body.querySelector(".fui-toast-card") as HTMLElement;
    expect(card.dataset.cardStyle).toBe("milestone");
    expect(card.dataset.tone).toBe("warning");
    expect(card.querySelector(".fui-toast-badge")?.textContent).toBe("Needs Attention");
    expect(card.querySelectorAll(".fui-toast-chip")).toHaveLength(2);
    expect(card.querySelector(".fui-toast-sweep")).toBeNull();
    expect(card.querySelector(".fui-toast-dest")?.textContent).toBe("Koma");
    expect(card.querySelector(".fui-toast-time")?.textContent).toBe("Sticky");
    expect(container.querySelectorAll("[title]")).toHaveLength(0);
    expect(document.body.querySelector(".fui-notif-tone-chip")?.textContent).toBe(
      "Needs Attention",
    );

    fireEvent.click(card);
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.calls[0][0].target).toEqual({ id: "project:koma", label: "Koma" });
    expect(store.getSnapshot().toasts).toHaveLength(0);
  });

  it("dismisses in-app toasts and WhatsNewFallbackToast silently on right-click", () => {
    const onAction = vi.fn();
    const onOpen = vi.fn();
    const onDismiss = vi.fn();
    const { unmount } = render(
      <ToastCard
        tone="info"
        title="Item Removed"
        action={{ label: "Undo" }}
        onAction={onAction}
        onOpen={onOpen}
        onDismiss={onDismiss}
      />,
    );

    const undoBtn = screen.getByRole("button", { name: "Undo" });
    const prevented = fireEvent.contextMenu(undoBtn);
    expect(prevented).toBe(false);
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onAction).not.toHaveBeenCalled();
    expect(onOpen).not.toHaveBeenCalled();
    unmount();

    const onFallbackDismiss = vi.fn();
    const onFallbackOpen = vi.fn();
    render(
      <WhatsNewFallbackToast
        currentVersion="0.9.4"
        onOpenWhatsNew={onFallbackOpen}
        onDismiss={onFallbackDismiss}
      />,
    );
    const fallbackCard = screen.getByRole("status");
    expect(fireEvent.contextMenu(fallbackCard)).toBe(false);
    expect(onFallbackDismiss).toHaveBeenCalledTimes(1);
    expect(onFallbackOpen).not.toHaveBeenCalled();
  });

  it("removes NotificationHistoryDrawer rows on right-click with exit animation and honors reducedMotion", () => {
    vi.useFakeTimers();
    try {
      const onRemove = vi.fn();
      const onSelect = vi.fn();
      const entry = {
        id: 7,
        tone: "info" as const,
        title: "Saved File",
        count: 1,
        read: false,
        source: "in-app" as const,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };

      const { rerender } = render(
        <NotificationHistoryDrawer
          open
          entries={[entry]}
          onClose={() => {}}
          onSelect={onSelect}
          onRemove={onRemove}
        />,
      );

      const row = document.body.querySelector(".fui-notif-row") as HTMLElement;
      const slot = document.body.querySelector(".fui-notif-row-slot") as HTMLElement;
      expect(fireEvent.contextMenu(row)).toBe(false);
      expect(slot.dataset.leaving).toBe("true");
      expect(onRemove).not.toHaveBeenCalled();
      expect(onSelect).not.toHaveBeenCalled();

      act(() => {
        vi.advanceTimersByTime(220);
      });
      expect(onRemove).toHaveBeenCalledWith(7);

      const onImmediateRemove = vi.fn();
      rerender(
        <NotificationHistoryDrawer
          open
          reducedMotion
          entries={[{ ...entry, id: 8 }]}
          onClose={() => {}}
          onRemove={onImmediateRemove}
        />,
      );
      const row2 = document.body.querySelector(".fui-notif-row") as HTMLElement;
      expect(fireEvent.contextMenu(row2)).toBe(false);
      expect(onImmediateRemove).toHaveBeenCalledWith(8);
    } finally {
      vi.useRealTimers();
    }
  });

  it("pauses whole ToastProvider stack on hover and keyboard focus", () => {
    const store = new NotificationStore({ exitMs: 0 });
    render(
      <ToastProvider store={store}>
        <div />
      </ToastProvider>,
    );

    act(() => {
      store.push({ tone: "info", title: "First" });
      store.push({ tone: "info", title: "Second" });
    });

    const stack = document.body.querySelector(".fui-toast-stack") as HTMLElement;
    const closeBtn = document.body.querySelector(".fui-toast-close") as HTMLElement;
    fireEvent.mouseEnter(stack);
    expect(store.getSnapshot().paused).toBe(true);

    // Dismissing one toast while stack stays hovered keeps the remaining stack paused
    fireEvent.click(closeBtn);
    expect(store.getSnapshot().toasts).toHaveLength(1);
    expect(store.getSnapshot().paused).toBe(true);

    fireEvent.mouseLeave(stack);
    expect(store.getSnapshot().paused).toBe(false);

    const remainingClose = document.body.querySelector(".fui-toast-close") as HTMLElement;
    const { matches } = remainingClose;
    vi.spyOn(remainingClose, "matches").mockImplementation((selector) => selector === ":focus-visible" || matches.call(remainingClose, selector));
    act(() => remainingClose.focus());
    expect(store.getSnapshot().paused).toBe(true);
    fireEvent.blur(remainingClose, { relatedTarget: document.body });
    expect(store.getSnapshot().paused).toBe(false);
  });

  it("keeps useToast action function identities stable across history and toast changes", () => {
    const store = new NotificationStore({ exitMs: 0 });
    const captured: ReturnType<typeof useToast>[] = [];

    function Inspector() {
      const ctx = useToast();
      captured.push(ctx);
      return null;
    }

    render(
      <ToastProvider store={store}>
        <Inspector />
      </ToastProvider>,
    );

    expect(captured.length).toBeGreaterThanOrEqual(1);
    const first = captured[0];

    let id = 0;
    act(() => {
      id = first.show({ tone: "info", title: "Alpha" });
    });
    act(() => {
      first.markRead(id);
    });
    act(() => {
      first.dismiss(id);
    });
    act(() => {
      first.clearHistory();
    });

    const latest = captured[captured.length - 1];
    expect(captured.length).toBeGreaterThan(1);
    expect(latest.store).toBe(first.store);
    expect(latest.show).toBe(first.show);
    expect(latest.dismiss).toBe(first.dismiss);
    expect(latest.clear).toBe(first.clear);
    expect(latest.recordMissed).toBe(first.recordMissed);
    expect(latest.markRead).toBe(first.markRead);
    expect(latest.markAllRead).toBe(first.markAllRead);
    expect(latest.removeHistory).toBe(first.removeHistory);
    expect(latest.clearHistory).toBe(first.clearHistory);
  });

  it("detaches leaving toast into 2B flyer + spacer on imperative store.dismiss and skips under reducedMotion", () => {
    vi.useFakeTimers();
    try {
      const store = new NotificationStore();
      const { unmount } = render(
        <ToastProvider store={store}>
          <div />
        </ToastProvider>,
      );

      let firstId = 0;
      act(() => {
        firstId = store.push({ tone: "info", title: "First" });
        store.push({ tone: "success", title: "Second" });
      });

      act(() => {
        store.dismiss(firstId);
      });

      const spacer = document.body.querySelector('.fui-toast-slot[data-spacer="true"]');
      expect(spacer).not.toBeNull();
      const bounds = document.body.querySelector(".fui-toast-fly-bounds") as HTMLElement;
      expect(bounds).not.toBeNull();
      expect(bounds.dataset.direction).toBe("down");
      expect(bounds.classList.contains("fui-toast-fly-bounds--soft-down")).toBe(true);

      act(() => {
        vi.advanceTimersByTime(360);
      });
      expect(document.body.querySelector(".fui-toast-fly-bounds")).toBeNull();
      unmount();

      const reducedStore = new NotificationStore({ reducedMotion: true });
      render(
        <ToastProvider store={reducedStore} reducedMotion>
          <div />
        </ToastProvider>,
      );
      let reducedId = 0;
      act(() => {
        reducedId = reducedStore.push({ tone: "info", title: "Instant" });
      });
      act(() => {
        reducedStore.dismiss(reducedId);
      });
      expect(document.body.querySelector(".fui-toast-fly-bounds")).toBeNull();
      expect(document.body.querySelectorAll(".fui-toast-slot")).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("counts a notification as seen once it is pointed at, tapped or read already, one at a time", () => {
    const store = new NotificationStore({ exitMs: 0 });
    render(
      <ToastProvider store={store} markSeen>
        <span />
      </ToastProvider>,
    );
    act(() => {
      store.push({ tone: "error", title: "Couldn't Sync", ttlMs: null });
      store.push({ tone: "warning", title: "Low Balance", ttlMs: null });
      store.push({ tone: "success", title: "Saved", seen: true });
    });
    expect(store.getUnreadCount()).toBe(2);

    // It showed up under a resting mouse: nobody looked at it yet.
    fireEvent.mouseOver(screen.getByText("Low Balance"));
    expect(store.getUnreadCount()).toBe(2);
    fireEvent.pointerMove(screen.getByText("Low Balance"));
    expect(store.getUnreadCount()).toBe(1);
    fireEvent.pointerDown(screen.getByText("Couldn't Sync"));
    expect(store.getUnreadCount()).toBe(0);
    expect(store.getSnapshot().history).toHaveLength(3);
  });

  it("leaves the count alone without markSeen, and counts a burst that goes on unseen", () => {
    const store = new NotificationStore({ exitMs: 0 });
    render(
      <ToastProvider store={store}>
        <span />
      </ToastProvider>,
    );
    act(() => void store.push({ tone: "info", title: "Synced", coalesceKey: "sync" }));
    fireEvent.pointerMove(screen.getByText("Synced"));
    expect(store.getUnreadCount()).toBe(1);
    act(() => store.markAllRead());
    act(() => void store.push({ tone: "info", title: "Synced", coalesceKey: "sync", seen: false }));
    expect(store.getUnreadCount()).toBe(1);
  });
});
