import { act, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TOAST_EXIT_MS } from "../src/core/notifications.js";
import { ToastOverlay } from "../src/tauri/react/ToastOverlay.js";
import { mountToastOverlay } from "../src/tauri/vanilla/toastOverlay.js";

const mockInvoke = vi.fn();
const mockListen = vi.fn();

vi.mock("@tauri-apps/api/core", () => ({
  isTauri: () => true,
  invoke: (...args: unknown[]) => mockInvoke(...args),
}));

vi.mock("@tauri-apps/api/event", () => ({
  listen: (...args: unknown[]) => mockListen(...args),
}));

describe("ToastOverlay IPC hygiene", () => {
  let resizeCallback: ResizeObserverCallback | null = null;
  let observedHeight = 96;
  const originalResizeObserver = globalThis.ResizeObserver;
  const originalGetBoundingClientRect = HTMLElement.prototype.getBoundingClientRect;

  beforeEach(() => {
    vi.useFakeTimers();
    mockInvoke.mockReset();
    mockListen.mockReset();
    resizeCallback = null;
    observedHeight = 96;

    mockListen.mockResolvedValue(() => {});
    mockInvoke.mockImplementation(async (cmd: string) => {
      if (cmd === "plugin:fuzen-notifications|get_overlay_config") {
        return {
          corner: "br",
          showCountdown: true,
          sound: false,
          overlayUrl: "index.html?window=fuzen-toasts",
        };
      }
      if (cmd === "plugin:fuzen-notifications|get_notifications") {
        return [
          {
            id: 7,
            tone: "info",
            title: "Build Ready",
            message: "Finished.",
            count: 1,
            revision: 0,
            ttlMs: 160,
          },
        ];
      }
      return undefined;
    });

    globalThis.ResizeObserver = class MockResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        resizeCallback = cb;
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    };

    HTMLElement.prototype.getBoundingClientRect = function mockRect() {
      return {
        x: 0,
        y: 0,
        top: 0,
        left: 0,
        bottom: observedHeight,
        right: 360,
        width: 360,
        height: observedHeight,
        toJSON: () => ({}),
      } as DOMRect;
    };
  });

  afterEach(() => {
    vi.useRealTimers();
    globalThis.ResizeObserver = originalResizeObserver;
    HTMLElement.prototype.getBoundingClientRect = originalGetBoundingClientRect;
  });

  it("invokes dismiss_notification only once when TTL expires without backend echo", async () => {
    render(<ToastOverlay manageTooltips={false} />);

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    await act(async () => {
      vi.advanceTimersByTime(800);
    });

    const dismissCalls = mockInvoke.mock.calls.filter(
      ([cmd]) => cmd === "plugin:fuzen-notifications|dismiss_notification",
    );
    expect(dismissCalls).toHaveLength(1);
    expect(dismissCalls[0]).toEqual([
      "plugin:fuzen-notifications|dismiss_notification",
      { id: 7 },
    ]);
  });

  it("leaves after a button in it was clicked, since only the keyboard's focus holds it", async () => {
    const { container } = render(<ToastOverlay manageTooltips={false} />);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    const button = container.querySelector(".fui-toast-card button") as HTMLElement;
    vi.spyOn(button, "matches").mockReturnValue(false);
    await act(async () => button.focus());
    await act(async () => {
      vi.advanceTimersByTime(800);
    });
    expect(mockInvoke.mock.calls.some(([cmd]) => cmd === "plugin:fuzen-notifications|dismiss_notification")).toBe(true);
  });

  it("animates right-click dismiss on desktop overlay and dismisses immediately under reducedMotion", async () => {
    const { container, unmount } = render(<ToastOverlay manageTooltips={false} />);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const card = container.querySelector(".fui-toast-card") as HTMLElement;
    const slot = container.querySelector(".fui-toast-slot") as HTMLElement;
    expect(fireEvent.contextMenu(card)).toBe(false);
    expect(slot.dataset.leaving).toBe("true");
    expect(
      mockInvoke.mock.calls.filter(
        ([cmd]) => cmd === "plugin:fuzen-notifications|dismiss_notification",
      ),
    ).toHaveLength(0);

    await act(async () => {
      vi.advanceTimersByTime(TOAST_EXIT_MS);
    });
    expect(
      mockInvoke.mock.calls.filter(
        ([cmd]) => cmd === "plugin:fuzen-notifications|dismiss_notification",
      ),
    ).toHaveLength(1);
    unmount();

    mockInvoke.mockClear();
    const reduced = render(<ToastOverlay manageTooltips={false} reducedMotion />);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    const reducedCard = reduced.container.querySelector(".fui-toast-card") as HTMLElement;
    expect(fireEvent.contextMenu(reducedCard)).toBe(false);
    expect(
      mockInvoke.mock.calls.filter(
        ([cmd]) => cmd === "plugin:fuzen-notifications|dismiss_notification",
      ),
    ).toHaveLength(1);
  });

  it("deduplicates resize_overlay IPC calls for unchanged heights", async () => {
    render(<ToastOverlay manageTooltips={false} />);

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(resizeCallback).not.toBeNull();
    act(() => {
      resizeCallback!([], {} as ResizeObserver);
      resizeCallback!([], {} as ResizeObserver);
    });

    observedHeight = 148;
    act(() => {
      resizeCallback!([], {} as ResizeObserver);
      resizeCallback!([], {} as ResizeObserver);
    });

    const resizeCalls = mockInvoke.mock.calls.filter(
      ([cmd]) => cmd === "plugin:fuzen-notifications|resize_overlay",
    );
    expect(resizeCalls).toEqual([
      ["plugin:fuzen-notifications|resize_overlay", { height: 96 }],
      ["plugin:fuzen-notifications|resize_overlay", { height: 148 }],
    ]);
  });

  it("renders milestone card metadata and plays completion chime once even when config.sound is false", async () => {
    const startMock = vi.fn();
    const stopMock = vi.fn();
    const connectMock = vi.fn();
    const originalAudioContext = globalThis.AudioContext;
    globalThis.AudioContext = class MockAudioContext {
      currentTime = 0;
      state = "running";
      destination = {};
      createOscillator() {
        return {
          type: "sine",
          frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
          connect: connectMock,
          start: startMock,
          stop: stopMock,
        };
      }
      createGain() {
        return {
          gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
          connect: connectMock,
        };
      }
      resume() {
        return Promise.resolve();
      }
    } as unknown as typeof AudioContext;

    let changedHandler: ((event: { payload: unknown }) => void) | null = null;
    mockListen.mockImplementation(async (eventName: string, handler: (event: { payload: unknown }) => void) => {
      if (eventName === "fuzen-notifications://changed") {
        changedHandler = handler;
      }
      return () => {};
    });

    const milestoneItem = {
      id: 42,
      tone: "success",
      title: "Koma Work Cycle",
      message: "Completed 2 tasks.",
      cardStyle: "milestone",
      badge: "Cycle Done",
      chips: [
        { label: "Done", value: 2, tone: "success" },
        { label: "Left", value: 0, tone: "neutral" },
      ],
      sound: "completion",
      count: 1,
      revision: 0,
      ttlMs: null,
    };

    mockInvoke.mockImplementation(async (cmd: string) => {
      if (cmd === "plugin:fuzen-notifications|get_overlay_config") {
        return {
          corner: "br",
          showCountdown: true,
          sound: false,
          overlayUrl: "index.html?window=fuzen-toasts",
        };
      }
      if (cmd === "plugin:fuzen-notifications|get_notifications") {
        return [milestoneItem];
      }
      return undefined;
    });

    try {
      const { container } = render(<ToastOverlay manageTooltips={false} />);
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });

      const card = container.querySelector(".fui-toast-card") as HTMLElement;
      expect(card).not.toBeNull();
      expect(card.dataset.cardStyle).toBe("milestone");
      expect(card.querySelector(".fui-toast-badge")?.textContent).toBe("Cycle Done");
      expect(card.querySelectorAll(".fui-toast-chip")).toHaveLength(2);
      expect(card.querySelector(".fui-toast-sweep")).toBeNull();
      expect(card.querySelector(".fui-toast-time")?.textContent).toBe("Sticky");
      expect(startMock).toHaveBeenCalledTimes(3);

      // Re-emitting the same id:revision snapshot must not replay the chime.
      act(() => {
        changedHandler?.({ payload: [milestoneItem] });
      });
      expect(startMock).toHaveBeenCalledTimes(3);
    } finally {
      globalThis.AudioContext = originalAudioContext;
    }
  });

  it("pauses overlay on pointermove when spawned under cursor and resumes on document mouseleave with 1.5s floor", async () => {
    let changedHandler: ((event: { payload: unknown }) => void) | null = null;
    mockListen.mockImplementation(
      async (eventName: string, handler: (event: { payload: unknown }) => void) => {
        if (eventName === "fuzen-notifications://changed") {
          changedHandler = handler;
        }
        return () => {};
      },
    );
    mockInvoke.mockImplementation(async (cmd: string) => {
      if (cmd === "plugin:fuzen-notifications|get_overlay_config") {
        return {
          corner: "br",
          showCountdown: true,
          sound: false,
          overlayUrl: "index.html?window=fuzen-toasts",
        };
      }
      if (cmd === "plugin:fuzen-notifications|get_notifications") {
        return [
          {
            id: 11,
            tone: "info",
            title: "Long Toast",
            count: 1,
            revision: 0,
            ttlMs: 5000,
          },
        ];
      }
      return undefined;
    });

    const { container } = render(<ToastOverlay manageTooltips={false} reducedMotion />);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const root = container.querySelector(".fui-toast-overlay-root") as HTMLElement;
    await act(async () => {
      vi.advanceTimersByTime(4700);
    });
    // Pointer was already inside window when overlay appeared -> pointermove pauses
    fireEvent.pointerMove(root);

    // New toast arriving while hovered stays paused
    act(() => {
      changedHandler?.({
        payload: [
          { id: 11, tone: "info", title: "Long Toast", count: 1, revision: 0, ttlMs: 5000 },
          { id: 12, tone: "success", title: "Second", count: 1, revision: 0, ttlMs: 5000 },
        ],
      });
    });

    await act(async () => {
      vi.advanceTimersByTime(10_000);
    });
    expect(
      mockInvoke.mock.calls.filter(
        ([cmd]) => cmd === "plugin:fuzen-notifications|dismiss_notification",
      ),
    ).toHaveLength(0);

    // Leaving the frameless overlay window directly resumes with 1.5 s floor
    fireEvent.mouseLeave(document.documentElement);
    await act(async () => {
      vi.advanceTimersByTime(1200);
    });
    expect(
      mockInvoke.mock.calls.filter(
        ([cmd]) => cmd === "plugin:fuzen-notifications|dismiss_notification",
      ),
    ).toHaveLength(0);
    await act(async () => {
      vi.advanceTimersByTime(400);
    });
    expect(
      mockInvoke.mock.calls.filter(
        ([cmd]) => cmd === "plugin:fuzen-notifications|dismiss_notification",
      ),
    ).toEqual([["plugin:fuzen-notifications|dismiss_notification", { id: 11 }]]);
  });

  it("sets data-corner, suppresses resize shrinks while a card is leaving, allows growth, and shrinks once removed", async () => {
    let changedHandler: ((event: { payload: unknown }) => void) | null = null;
    mockListen.mockImplementation(
      async (eventName: string, handler: (event: { payload: unknown }) => void) => {
        if (eventName === "fuzen-notifications://changed") {
          changedHandler = handler;
        }
        return () => {};
      },
    );
    const toastA = {
      id: 21,
      tone: "info",
      title: "First Toast",
      count: 1,
      revision: 0,
      ttlMs: 5000,
    };
    const toastB = {
      id: 22,
      tone: "error",
      title: "Second Toast",
      count: 1,
      revision: 0,
      ttlMs: 5000,
    };
    mockInvoke.mockImplementation(async (cmd: string) => {
      if (cmd === "plugin:fuzen-notifications|get_overlay_config") {
        return {
          corner: "tr",
          showCountdown: true,
          sound: false,
          overlayUrl: "index.html?window=fuzen-toasts",
        };
      }
      if (cmd === "plugin:fuzen-notifications|get_notifications") {
        return [toastA, toastB];
      }
      return undefined;
    });

    observedHeight = 160;
    const { container } = render(<ToastOverlay manageTooltips={false} />);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const root = container.querySelector(".fui-toast-overlay-root") as HTMLElement;
    expect(root.dataset.corner).toBe("tr");
    expect(container.querySelector(".fui-toast-overlay-list")).not.toBeNull();

    // Start dismissing first card -> shrinking while leaving must be suppressed.
    const firstClose = container.querySelectorAll(".fui-toast-close")[0] as HTMLElement;
    fireEvent.click(firstClose);
    observedHeight = 110;
    act(() => {
      resizeCallback!([], {} as ResizeObserver);
    });

    // Growth while a card is still leaving must still be reported immediately.
    observedHeight = 200;
    act(() => {
      resizeCallback!([], {} as ResizeObserver);
    });
    observedHeight = 120;
    act(() => {
      resizeCallback!([], {} as ResizeObserver);
    });

    const resizeBeforeRemove = mockInvoke.mock.calls.filter(
      ([cmd]) => cmd === "plugin:fuzen-notifications|resize_overlay",
    );
    expect(resizeBeforeRemove).toEqual([
      ["plugin:fuzen-notifications|resize_overlay", { height: 160 }],
      ["plugin:fuzen-notifications|resize_overlay", { height: 200 }],
    ]);

    // Backend removes leaving card -> single shrink resize runs.
    observedHeight = 88;
    act(() => {
      changedHandler?.({ payload: [toastB] });
    });
    const resizeAfterRemove = mockInvoke.mock.calls.filter(
      ([cmd]) => cmd === "plugin:fuzen-notifications|resize_overlay",
    );
    expect(resizeAfterRemove).toEqual([
      ["plugin:fuzen-notifications|resize_overlay", { height: 160 }],
      ["plugin:fuzen-notifications|resize_overlay", { height: 200 }],
      ["plugin:fuzen-notifications|resize_overlay", { height: 88 }],
    ]);
  });

  it("vanilla mountToastOverlay preserves surviving slot DOM nodes and defers shrinks while leaving", async () => {
    let changedHandler: ((event: { payload: unknown }) => void) | null = null;
    mockListen.mockImplementation(
      async (eventName: string, handler: (event: { payload: unknown }) => void) => {
        if (eventName === "fuzen-notifications://changed") {
          changedHandler = handler;
        }
        return () => {};
      },
    );
    const toast1 = { id: 31, tone: "info", title: "One", count: 1, revision: 0, ttlMs: 5000 };
    const toast2 = { id: 32, tone: "success", title: "Two", count: 1, revision: 0, ttlMs: 5000 };
    const toast3 = { id: 33, tone: "warning", title: "Three", count: 1, revision: 0, ttlMs: 5000 };

    mockInvoke.mockImplementation(async (cmd: string) => {
      if (cmd === "plugin:fuzen-notifications|get_overlay_config") {
        return {
          corner: "br",
          showCountdown: true,
          sound: false,
          overlayUrl: "index.html?window=fuzen-toasts",
        };
      }
      if (cmd === "plugin:fuzen-notifications|get_notifications") {
        return [toast1, toast2];
      }
      return undefined;
    });

    const host = document.createElement("div");
    document.body.appendChild(host);
    observedHeight = 160;
    const mounted = mountToastOverlay(host, { manageTooltips: false });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mounted.element.dataset.corner).toBe("br");
    const slot2Before = mounted.element.querySelector('.fui-toast-slot[data-toast-id="32"]');
    expect(slot2Before).not.toBeNull();

    // Adding a third toast keeps toast2's DOM node intact (no replay of entrance animation).
    observedHeight = 230;
    const emitChanged = changedHandler as ((event: { payload: unknown }) => void) | null;
    expect(emitChanged).not.toBeNull();
    emitChanged!({ payload: [toast1, toast2, toast3] });
    const slot2AfterAdd = mounted.element.querySelector('.fui-toast-slot[data-toast-id="32"]');
    expect(slot2AfterAdd).toBe(slot2Before);

    // Dismissing toast1 marks it leaving and suppresses resize shrink until backend removes it.
    const close1 = mounted.element.querySelector(
      '.fui-toast-slot[data-toast-id="31"] .fui-toast-close',
    ) as HTMLElement;
    fireEvent.click(close1);
    observedHeight = 170;
    resizeCallback!([], {} as ResizeObserver);

    const resizeBeforeRemove = mockInvoke.mock.calls.filter(
      ([cmd]) => cmd === "plugin:fuzen-notifications|resize_overlay",
    );
    expect(resizeBeforeRemove).toEqual([
      ["plugin:fuzen-notifications|resize_overlay", { height: 160 }],
      ["plugin:fuzen-notifications|resize_overlay", { height: 230 }],
    ]);

    observedHeight = 160;
    emitChanged!({ payload: [toast2, toast3] });
    expect(mounted.element.querySelector('.fui-toast-slot[data-toast-id="32"]')).toBe(slot2Before);
    const resizeAfterRemove = mockInvoke.mock.calls.filter(
      ([cmd]) => cmd === "plugin:fuzen-notifications|resize_overlay",
    );
    expect(resizeAfterRemove).toEqual([
      ["plugin:fuzen-notifications|resize_overlay", { height: 160 }],
      ["plugin:fuzen-notifications|resize_overlay", { height: 230 }],
      ["plugin:fuzen-notifications|resize_overlay", { height: 160 }],
    ]);

    mounted.destroy();
    host.remove();
  });

  it("mirrors 2B exit flyer direction upward on top-corner desktop overlays", async () => {
    mockInvoke.mockImplementation(async (cmd: string) => {
      if (cmd === "plugin:fuzen-notifications|get_overlay_config") {
        return {
          corner: "tr",
          showCountdown: true,
          sound: false,
          overlayUrl: "index.html?window=fuzen-toasts",
        };
      }
      if (cmd === "plugin:fuzen-notifications|get_notifications") {
        return [
          { id: 81, tone: "info", title: "Top", count: 1, revision: 0, ttlMs: 5000 },
          { id: 82, tone: "success", title: "Second", count: 1, revision: 0, ttlMs: 5000 },
        ];
      }
      return undefined;
    });

    const { container } = render(<ToastOverlay manageTooltips={false} />);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const cards = container.querySelectorAll(".fui-toast-card");
    expect(cards).toHaveLength(2);
    fireEvent.contextMenu(cards[1]);

    const bounds = container.querySelector(".fui-toast-fly-bounds") as HTMLElement;
    expect(bounds).not.toBeNull();
    expect(bounds.dataset.direction).toBe("up");
    expect(bounds.classList.contains("fui-toast-fly-bounds--soft-up")).toBe(true);
    expect(bounds.querySelector(".fui-toast-flyer")?.getAttribute("data-direction")).toBe("up");
  });
});
