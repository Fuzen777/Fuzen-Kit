import { MOTION_MS } from "../src/core/motionMs.js";
import { describe, expect, it, vi } from "vitest";
import {
  MAX_KEPT_TOASTS,
  DEFAULT_ACTION_TOAST_TTL_MS,
  DEFAULT_TOAST_TTL_MS,
  NOTIF_DRAWER_EXIT_MS,
  NotificationStore,
  TOAST_EXIT_MS,
  computeNotificationFlyoutPosition,
  filterNotificationHistory,
  formatNotificationRelativeTime,
  formatToastRelativeTime,
  measureToastLeaveGeometry,
  resolveToastBaseWash,
  resolveToastHeaderLabel,
  splitNotificationHistoryByRead,
} from "../src/core/notifications.js";

function createFakeClock() {
  let current = 1_000;
  let nextHandle = 1;
  const scheduled = new Map<number, { at: number; cb: () => void }>();

  const now = () => current;
  const setTimeoutFn = (cb: () => void, ms: number) => {
    const handle = nextHandle++;
    scheduled.set(handle, { at: current + ms, cb });
    return handle as unknown as ReturnType<typeof setTimeout>;
  };
  const clearTimeoutFn = (handle: ReturnType<typeof setTimeout>) => {
    scheduled.delete(handle as unknown as number);
  };
  const advance = (ms: number) => {
    const target = current + ms;
    while (true) {
      let nextKey: number | null = null;
      let nextAt = Infinity;
      for (const [key, entry] of scheduled) {
        if (entry.at <= target && entry.at < nextAt) {
          nextAt = entry.at;
          nextKey = key;
        }
      }
      if (nextKey === null) break;
      const entry = scheduled.get(nextKey)!;
      scheduled.delete(nextKey);
      current = entry.at;
      entry.cb();
    }
    current = target;
  };

  return { now, setTimeoutFn, clearTimeoutFn, advance };
}

describe("NotificationStore", () => {
  it("coalesces matching keys within the 1s window and supports key-and-title scope", () => {
    const clock = createFakeClock();
    const store = new NotificationStore({
      now: clock.now,
      setTimeoutFn: clock.setTimeoutFn,
      clearTimeoutFn: clock.clearTimeoutFn,
      exitMs: 0,
    });

    const id1 = store.push({
      tone: "info",
      title: "Added to Pending",
      message: "1 link added.",
      coalesceKey: "pending",
      coalescedCopy: (count) => ({
        title: "Added to Pending",
        message: `${count} links added.`,
      }),
    });
    clock.advance(400);
    const id2 = store.push({
      tone: "info",
      title: "Added to Pending",
      message: "ignored",
      coalesceKey: "pending",
      count: 3,
    });
    expect(id2).toBe(id1);
    expect(store.getSnapshot().toasts).toHaveLength(1);
    expect(store.getSnapshot().toasts[0].count).toBe(4);
    expect(store.getSnapshot().toasts[0].revision).toBe(1);
    expect(store.getSnapshot().toasts[0].message).toBe("4 links added.");

    // key-and-title scope keeps distinct titles separate.
    store.push({
      tone: "warning",
      title: "DRM Protected",
      coalesceKey: "ext",
      coalesceScope: "key-and-title",
    });
    clock.advance(200);
    store.push({
      tone: "warning",
      title: "Left to Browser",
      coalesceKey: "ext",
      coalesceScope: "key-and-title",
    });
    expect(store.getSnapshot().toasts).toHaveLength(3);

    // After the 1s window expires, matching key opens a new card.
    clock.advance(1200);
    const id3 = store.push({
      tone: "info",
      title: "Added to Pending",
      coalesceKey: "pending",
    });
    expect(id3).not.toBe(id1);
    expect(store.getSnapshot().toasts).toHaveLength(4);
  });

  it("keeps 20, then drops the oldest that isn't sticky", () => {
    const clock = createFakeClock();
    const store = new NotificationStore({
      now: clock.now,
      setTimeoutFn: clock.setTimeoutFn,
      clearTimeoutFn: clock.clearTimeoutFn,
      maxVisible: 5,
      exitMs: 0,
    });

    store.push({ tone: "error", title: "Sticky Error", ttlMs: null });
    for (let i = 1; i <= MAX_KEPT_TOASTS; i++) {
      store.push({ tone: "info", title: `Item ${i}` });
    }
    const titles = store.getSnapshot().toasts.map((t) => t.title);
    expect(titles).toHaveLength(MAX_KEPT_TOASTS);
    expect(titles.slice(0, 2)).toEqual(["Sticky Error", "Item 2"]);
  });

  it("pauses all timers on hover, tracks countdown ratios, and clears pause on dismiss", () => {
    const clock = createFakeClock();
    const store = new NotificationStore({
      now: clock.now,
      setTimeoutFn: clock.setTimeoutFn,
      clearTimeoutFn: clock.clearTimeoutFn,
      exitMs: 0,
    });

    const id = store.push({ tone: "info", title: "Saved" });
    expect(DEFAULT_TOAST_TTL_MS).toBe(5000);
    clock.advance(2000);
    const midRatio = store.getCountdownRatio(store.getSnapshot().toasts[0], clock.now());
    expect(midRatio).toBeCloseTo(0.6, 2);

    store.setPaused(true);
    clock.advance(10_000);
    expect(store.getSnapshot().toasts).toHaveLength(1);
    expect(store.getCountdownRatio(store.getSnapshot().toasts[0], clock.now())).toBeCloseTo(0.6, 2);

    // Dismissing the hovered toast immediately clears pause so future toasts don't stall.
    store.dismiss(id);
    expect(store.getSnapshot().paused).toBe(false);

    store.push({ tone: "success", title: "Next" });
    clock.advance(5000);
    expect(store.getSnapshot().toasts).toHaveLength(0);
  });

  it("applies a 1.5s minimum resume floor on unpause and keeps new arrivals paused", () => {
    const clock = createFakeClock();
    const store = new NotificationStore({
      now: clock.now,
      setTimeoutFn: clock.setTimeoutFn,
      clearTimeoutFn: clock.clearTimeoutFn,
      exitMs: 0,
    });

    // Near-zero toast gets lifted to 1500 ms on unpause
    store.push({ tone: "info", title: "Near Zero", ttlMs: 5000 });
    store.push({ tone: "info", title: "Short TTL", ttlMs: 800 });
    clock.advance(4600); // Near Zero has 400 ms left; Short TTL already gone
    store.setPaused(true);

    // Arriving toast while paused starts paused with full TTL
    store.push({ tone: "success", title: "Arrived Paused", ttlMs: 5000 });
    clock.advance(10_000);
    expect(store.getSnapshot().toasts).toHaveLength(2);

    store.setPaused(false);
    // Near Zero must stay alive past 400 ms, until 1500 ms
    clock.advance(1000);
    expect(store.getSnapshot().toasts.map((t) => t.title)).toContain("Near Zero");
    clock.advance(600);
    expect(store.getSnapshot().toasts.map((t) => t.title)).not.toContain("Near Zero");
    // Arrived Paused still has ~3400 ms left
    expect(store.getSnapshot().toasts.map((t) => t.title)).toContain("Arrived Paused");
    clock.advance(3500);
    expect(store.getSnapshot().toasts).toHaveLength(0);

    // Short TTL (< 1500 ms) clamps floor to its own ttlMs
    store.push({ tone: "warning", title: "Mini", ttlMs: 600 });
    clock.advance(500);
    store.setPaused(true);
    store.setPaused(false);
    clock.advance(550);
    expect(store.getSnapshot().toasts).toHaveLength(1);
    clock.advance(100);
    expect(store.getSnapshot().toasts).toHaveLength(0);
  });

  it("runs async actions with busy spinner, dismisses on resolve, and morphs to sticky error on reject", async () => {
    const clock = createFakeClock();
    const store = new NotificationStore({
      now: clock.now,
      setTimeoutFn: clock.setTimeoutFn,
      clearTimeoutFn: clock.clearTimeoutFn,
      exitMs: 0,
    });

    let resolveOk!: () => void;
    const okId = store.push({
      tone: "info",
      title: "Removed Item",
      action: {
        label: "Undo",
        onClick: () =>
          new Promise<void>((resolve) => {
            resolveOk = resolve;
          }),
      },
    });
    expect(store.getSnapshot().toasts[0].ttlMs).toBe(DEFAULT_ACTION_TOAST_TTL_MS);

    const runOk = store.runAction(okId);
    expect(store.getSnapshot().toasts[0].actionBusy).toBe(true);
    clock.advance(30_000);
    expect(store.getSnapshot().toasts).toHaveLength(1);
    resolveOk();
    await runOk;
    expect(store.getSnapshot().toasts).toHaveLength(0);

    let attempt = 0;
    const failId = store.push({
      tone: "info",
      title: "Moved Work",
      action: {
        label: "Undo",
        onClick: async () => {
          attempt += 1;
          if (attempt === 1) throw new Error("Locked");
        },
        describeError: () => ({
          title: "Undo Failed",
          message: "File is open elsewhere.",
          detail: "Close preview pane and retry.",
        }),
      },
    });
    await store.runAction(failId);
    const failed = store.getSnapshot().toasts[0];
    expect(failed.tone).toBe("error");
    expect(failed.title).toBe("Undo Failed");
    expect(failed.ttlMs).toBeNull();
    expect(failed.action?.label).toBe("Retry");
    expect(failed.action?.variant).toBe("danger");

    await store.runAction(failId);
    expect(store.getSnapshot().toasts).toHaveLength(0);
  });

  it("tracks history buffer, missed DND alerts, unread count, and plays sound only when enabled", () => {
    const clock = createFakeClock();
    const chime = vi.fn();
    const store = new NotificationStore({
      now: clock.now,
      setTimeoutFn: clock.setTimeoutFn,
      clearTimeoutFn: clock.clearTimeoutFn,
      playSoundFn: chime,
      maxHistory: 3,
      exitMs: 0,
    });

    store.push({ tone: "info", title: "One" });
    expect(chime).not.toHaveBeenCalled();

    store.configure({ sound: true });
    store.push({ tone: "warning", title: "Two" });
    expect(chime).toHaveBeenCalledWith("warning");

    store.recordMissed({ tone: "error", title: "Three" });
    store.recordMissed({ tone: "success", title: "Four" });
    expect(store.getSnapshot().history).toHaveLength(3);
    expect(store.getUnreadCount()).toBe(3);
    expect(filterNotificationHistory(store.getSnapshot().history, "missed")).toHaveLength(2);
    expect(filterNotificationHistory(store.getSnapshot().history, "issues")).toHaveLength(2);

    store.markAllRead();
    expect(store.getUnreadCount()).toBe(0);
    store.clearHistory();
    expect(store.getSnapshot().history).toHaveLength(0);
  });

  it("preserves milestone metadata and honors per-notification sound presets", () => {
    const clock = createFakeClock();
    const chime = vi.fn();
    const completionChime = vi.fn();
    const store = new NotificationStore({
      now: clock.now,
      setTimeoutFn: clock.setTimeoutFn,
      clearTimeoutFn: clock.clearTimeoutFn,
      playSoundFn: chime,
      playCompletionSoundFn: completionChime,
      sound: false,
      exitMs: 0,
    });

    store.push({
      tone: "success",
      title: "Koma Work Cycle",
      cardStyle: "milestone",
      badge: "Cycle Done",
      chips: [
        { label: "Done", value: 2, tone: "success" },
        { label: "Deferred", value: 1, tone: "warning" },
      ],
      sound: "completion",
      ttlMs: null,
    });
    expect(completionChime).toHaveBeenCalledTimes(1);
    expect(chime).not.toHaveBeenCalled();

    const snap = store.getSnapshot();
    expect(snap.toasts[0].cardStyle).toBe("milestone");
    expect(snap.toasts[0].badge).toBe("Cycle Done");
    expect(snap.toasts[0].chips).toHaveLength(2);
    expect(snap.history[0].cardStyle).toBe("milestone");
    expect(snap.history[0].badge).toBe("Cycle Done");
    expect(snap.history[0].chips).toHaveLength(2);

    store.configure({ sound: true });
    store.push({
      tone: "info",
      title: "Muted Milestone",
      sound: "none",
    });
    expect(chime).not.toHaveBeenCalled();
    expect(completionChime).toHaveBeenCalledTimes(1);
  });

  it("formats live relative timestamps, header destination fallbacks, and Whisper Base Wash tiers", () => {
    expect(formatToastRelativeTime(1000, 1000, true)).toBe("Sticky");
    expect(formatToastRelativeTime(1000, 3500, false)).toBe("Just now");
    expect(formatToastRelativeTime(1000, 6000, false)).toBe("5s ago");
    expect(formatToastRelativeTime(1000, 126000, false)).toBe("2m ago");

    expect(formatNotificationRelativeTime(10_000, 10_000)).toBe("Just now");
    expect(formatNotificationRelativeTime(20_000, 10_000)).toBe("Just now");
    expect(formatNotificationRelativeTime(10_000, 69_000)).toBe("Just now");
    expect(formatNotificationRelativeTime(0, 5 * 60_000)).toBe("5m ago");
    expect(formatNotificationRelativeTime(0, 2 * 3_600_000)).toBe("2h ago");
    expect(formatNotificationRelativeTime(0, 3 * 86_400_000)).toBe("3d ago");

    expect(
      resolveToastHeaderLabel({
        variant: "in-app",
        tone: "warning",
      }),
    ).toBe("Warning");
    expect(
      resolveToastHeaderLabel({
        variant: "in-app",
        tone: "warning",
        headerLabel: "Queue",
      }),
    ).toBe("Queue");
    expect(
      resolveToastHeaderLabel({
        variant: "desktop",
        tone: "info",
        app: { id: "tsundoku", name: "Tsundoku" },
      }),
    ).toBe("Tsundoku");
    expect(
      resolveToastHeaderLabel({
        variant: "desktop",
        tone: "info",
        app: { id: "tsundoku", name: "Tsundoku" },
        target: { id: "lib", label: "Library" },
      }),
    ).toBe("Tsundoku › Library");

    expect(resolveToastBaseWash("info", false)).toBeUndefined();
    expect(resolveToastBaseWash("info", true)).toBeUndefined();
    expect(resolveToastBaseWash("success", false)).toBe("subtle");
    expect(resolveToastBaseWash("success", true)).toBe("full");
    expect(resolveToastBaseWash("warning", false)).toBe("subtle");
    expect(resolveToastBaseWash("warning", true)).toBe("full");
    expect(resolveToastBaseWash("error", false)).toBe("full");
  });

  it("waits for the emptied slot to close and computes midpoint-bounded 2B leave geometry for bottom and top anchors", () => {
    expect(TOAST_EXIT_MS).toBeGreaterThanOrEqual(MOTION_MS.toast / 2 + MOTION_MS.move);

    const makeBox = (top: number, height: number): HTMLElement => {
      const node = document.createElement("div");
      node.getBoundingClientRect = () =>
        ({
          top,
          bottom: top + height,
          left: 0,
          right: 360,
          width: 360,
          height,
          x: 0,
          y: top,
          toJSON: () => ({}),
        }) as DOMRect;
      return node;
    };

    const stack = makeBox(200, 160);
    const viewport = makeBox(0, 400);
    const slot1 = makeBox(208, 72);
    const slot2 = makeBox(288, 72);
    const map = new Map<number, HTMLElement>([
      [1, slot1],
      [2, slot2],
    ]);

    const downWithNeighbor = measureToastLeaveGeometry({
      itemId: 1,
      orderedIds: [1, 2],
      getSlotElement: (id) => map.get(id) ?? null,
      stackEl: stack,
      viewportEl: viewport,
      anchor: "bottom",
    });
    expect(downWithNeighbor.direction).toBe("down");
    expect(downWithNeighbor.hasNeighbor).toBe(true);
    // slot2 midpoint = 288 + 36 = 324; stack bottom = 360 -> boundsOffsetPx = 36
    expect(downWithNeighbor.boundsOffsetPx).toBe(36);

    const downBottomMost = measureToastLeaveGeometry({
      itemId: 2,
      orderedIds: [1, 2],
      getSlotElement: (id) => map.get(id) ?? null,
      stackEl: stack,
      viewportEl: viewport,
      anchor: "bottom",
    });
    expect(downBottomMost.hasNeighbor).toBe(false);

    const upWithNeighbor = measureToastLeaveGeometry({
      itemId: 2,
      orderedIds: [1, 2],
      getSlotElement: (id) => map.get(id) ?? null,
      stackEl: stack,
      viewportEl: viewport,
      anchor: "top",
    });
    expect(upWithNeighbor.direction).toBe("up");
    expect(upWithNeighbor.anchor).toBe("top");
    expect(upWithNeighbor.hasNeighbor).toBe(true);
    // slot1 midpoint = 208 + 36 = 244; stack top = 200 -> boundsOffsetPx = 44
    expect(upWithNeighbor.boundsOffsetPx).toBe(44);
  });

  it("computes Bell-anchored flyout coordinates strictly below the title bar and splits read/unread entries", () => {
    expect(NOTIF_DRAWER_EXIT_MS).toBeGreaterThanOrEqual(MOTION_MS.exit);

    // Fallback with no anchor
    expect(
      computeNotificationFlyoutPosition({
        viewportWidth: 1280,
        viewportHeight: 800,
        titleBarHeightPx: 44,
        flyoutWidth: 390,
        anchorRect: null,
      }),
    ).toEqual({
      rightPx: 12,
      topPx: 52,
      maxHeightPx: 736,
      caretRightPx: null,
      hasAnchor: false,
    });

    // Right-cluster title-bar bell (Karakuri geometry)
    const rightBell = computeNotificationFlyoutPosition({
      viewportWidth: 1280,
      viewportHeight: 800,
      titleBarHeightPx: 44,
      flyoutWidth: 390,
      anchorRect: { left: 1064, right: 1092, bottom: 36, width: 28 },
    });
    expect(rightBell.hasAnchor).toBe(true);
    expect(rightBell.rightPx).toBe(12);
    expect(rightBell.topPx).toBe(52);
    // flyoutRight = 1268, bellCenter = 1078 -> caretRight = 190
    expect(rightBell.caretRightPx).toBe(190);

    // Left-mounted bell (e.g., Fuzen-Lab Reference demo) clamps cleanly inside viewport
    const leftBell = computeNotificationFlyoutPosition({
      viewportWidth: 1024,
      viewportHeight: 720,
      titleBarHeightPx: 44,
      flyoutWidth: 390,
      anchorRect: { left: 20, right: 48, bottom: 180, width: 28 },
    });
    expect(leftBell.hasAnchor).toBe(true);
    expect(leftBell.topPx).toBe(188);
    expect(leftBell.rightPx).toBe(1024 - (12 + 390));
    expect(leftBell.caretRightPx).toBeGreaterThanOrEqual(18);
    expect(leftBell.caretRightPx).toBeLessThanOrEqual(372);

    // Narrow viewport with bottom anchor falls back below title bar
    const narrow = computeNotificationFlyoutPosition({
      viewportWidth: 320,
      viewportHeight: 500,
      titleBarHeightPx: 44,
      flyoutWidth: 390,
      anchorRect: { left: 250, right: 278, bottom: 420, width: 28 },
    });
    expect(narrow.topPx).toBe(52);
    expect(narrow.rightPx).toBe(12);

    const sample = [
      { id: 1, tone: "info" as const, title: "A", count: 1, read: false, source: "in-app" as const, createdAt: 1, updatedAt: 1 },
      { id: 2, tone: "success" as const, title: "B", count: 1, read: true, source: "in-app" as const, createdAt: 2, updatedAt: 2 },
    ];
    const mixed = splitNotificationHistoryByRead(sample);
    expect(mixed.unread).toHaveLength(1);
    expect(mixed.read).toHaveLength(1);
    expect(mixed.showReadDivider).toBe(true);
    expect(splitNotificationHistoryByRead([sample[0]]).showReadDivider).toBe(false);
    expect(splitNotificationHistoryByRead([sample[1]]).showReadDivider).toBe(false);
  });
});
