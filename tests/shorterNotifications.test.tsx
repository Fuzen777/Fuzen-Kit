import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NotificationStore, countWaitingToasts, isCompactToast } from "../src/core/notifications.js";
import { ToastCard } from "../src/react/ToastCard.js";
import { ToastProvider } from "../src/react/ToastProvider.js";
import { pushDesktopNotification } from "../src/tauri/notificationsHost.js";
import { ToastOverlay } from "../src/tauri/react/ToastOverlay.js";
import { mountToastOverlay } from "../src/tauri/vanilla/toastOverlay.js";
import { createToastHost } from "../src/vanilla/notifications.js";

const mockInvoke = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({
  isTauri: () => true,
  invoke: (...args: unknown[]) => mockInvoke(...args),
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {} }));

const noop = () => {};

/** Gives every card this height, in a window whose stack ends at 500 px. */
function useSizes(cardHeight: number) {
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(cardHeight);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ bottom: 500, top: 0, height: 500 } as DOMRect);
}

/** Makes a compact line's text wider than the line. */
function useLongText(textWidth: number, cardWidth: number) {
  vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(textWidth);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(cardWidth);
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(cardWidth);
}

afterEach(() => vi.restoreAllMocks());

describe("Compact notifications", () => {
  it("are only for a short info or success with one button at most", () => {
    const asked = { cardStyle: "compact", tone: "success", buttonCount: 1 } as const;
    expect(isCompactToast(asked)).toBe(true);
    expect(isCompactToast({ ...asked, cardStyle: undefined })).toBe(false);
    expect(isCompactToast({ ...asked, tone: "warning" })).toBe(false);
    expect(isCompactToast({ ...asked, tone: "error" })).toBe(false);
    expect(isCompactToast({ ...asked, buttonCount: 2 })).toBe(false);
    expect(isCompactToast({ ...asked, detail: "D:\\Media" })).toBe(false);
  });

  it("become full when their text doesn't fit", () => {
    const props = { tone: "success", title: "All 12 Downloads Finished", cardStyle: "compact", onDismiss: noop } as const;
    const { container, unmount } = render(<ToastCard {...props} />);
    expect(container.querySelector('[data-layout="compact"] .fui-toast-line')).toBeTruthy();
    unmount();
    useLongText(600, 300);
    const long = render(<ToastCard {...props} />);
    expect(long.container.querySelector('[data-layout="compact"]')).toBeNull();
    expect(long.container.querySelector(".fui-toast-head")).toBeTruthy();
  });

  it("are the same without React", () => {
    const host = createToastHost();
    host.show({ tone: "success", title: "Link Copied", cardStyle: "compact" });
    host.show({ tone: "error", title: "Couldn't Copy", cardStyle: "compact" });
    const cards = host.element.querySelectorAll(".fui-toast-card");
    expect(cards[0].getAttribute("data-layout")).toBe("compact");
    expect(cards[1].getAttribute("data-layout")).toBeNull();
    host.destroy();
  });
});

describe("Several buttons", () => {
  it("run their own action, and only the running one spins", async () => {
    const store = new NotificationStore({ exitMs: 0 });
    let finish = noop;
    const openLog = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const retry = vi.fn();
    render(<ToastProvider store={store}><i /></ToastProvider>);
    act(() => void store.push({ tone: "error", title: "Failed", ttlMs: null, action: { label: "Retry", onClick: retry }, secondaryActions: [{ label: "Open Log", onClick: openLog }] }));
    const buttons = [...document.querySelectorAll<HTMLButtonElement>(".fui-toast-action-btn")];
    expect(buttons.map((button) => button.textContent)).toEqual(["Open Log", "Retry"]);
    await act(async () => void fireEvent.click(buttons[0]));
    expect(openLog).toHaveBeenCalledOnce();
    expect(retry).not.toHaveBeenCalled();
    expect(buttons[0].querySelector(".fui-spin")).toBeTruthy();
    expect(buttons[1].querySelector(".fui-spin")).toBeNull();
    expect(buttons[1].disabled).toBe(true);
    await act(async () => finish());
    expect(store.getSnapshot().toasts).toHaveLength(0);
  });
});

describe("More notifications than the window can hold", () => {
  it("counts from the newest, which always shows", () => {
    expect(countWaitingToasts([100, 100, 100], 300)).toBe(0);
    expect(countWaitingToasts([100, 100, 100], 299)).toBe(1);
    expect(countWaitingToasts([50, 50, 900], 300)).toBe(2);
    expect(countWaitingToasts([], 300)).toBe(0);
  });

  it("keeps the timer of the oldest, and brings it back when there is room", () => {
    vi.useFakeTimers();
    useSizes(192);
    const store = new NotificationStore({ exitMs: 0 });
    render(<ToastProvider store={store}><i /></ToastProvider>);
    act(() => void store.push({ tone: "info", title: "Oldest" }));
    act(() => void store.push({ tone: "info", title: "Middle", ttlMs: null }));
    act(() => void store.push({ tone: "info", title: "Newest", ttlMs: null }));
    const oldest = () => store.getSnapshot().toasts.find((toast) => toast.title === "Oldest");
    expect(oldest()?.waiting).toBe(true);
    expect(screen.getByText("1 Earlier")).toBeTruthy();
    act(() => void vi.advanceTimersByTime(60_000));
    expect(oldest()).toBeTruthy();
    act(() => store.dismiss(store.getSnapshot().toasts[2].id));
    expect(oldest()?.waiting).toBe(false);
    expect(screen.queryByText("1 Earlier")).toBeNull();
    act(() => void vi.advanceTimersByTime(6_000));
    expect(oldest()).toBeUndefined();
    vi.useRealTimers();
  });

  it("does the same without React", () => {
    useSizes(192);
    const host = createToastHost({ reducedMotion: true });
    for (const title of ["Oldest", "Middle", "Newest"]) host.show({ tone: "info", title, ttlMs: null });
    expect(host.element.querySelectorAll('[data-waiting="true"]')).toHaveLength(1);
    expect(host.element.querySelector(".fui-toast-earlier")?.textContent).toBe("1 Earlier");
    host.dismiss(host.store.getSnapshot().toasts[2].id);
    expect(host.element.querySelectorAll('[data-waiting="true"]')).toHaveLength(0);
    expect(host.element.querySelector(".fui-toast-earlier")).toBeNull();
    host.destroy();
  });
});

describe("Desktop alerts", () => {
  const alert = (id: number) => ({ id, tone: "error", title: `Failed ${id}`, count: 1, revision: 0, ttlMs: null, actions: [{ id: "log", label: "Open Log" }, { id: "retry", label: "Retry" }] });
  let alerts = [alert(1)];
  beforeEach(() => {
    alerts = [alert(1)];
    mockInvoke.mockReset();
    mockInvoke.mockImplementation(async (command: string) => {
      if (command.endsWith("get_overlay_config")) return { corner: "br", showCountdown: true, sound: false, overlayUrl: "" };
      if (command.endsWith("get_notifications")) return alerts;
      return undefined;
    });
  });
  const pressed = ["plugin:fuzen-notifications|press_notification_action", { id: 1, actionId: "log" }];

  it("tell the app which button was pressed", async () => {
    await act(async () => void render(<ToastOverlay />));
    fireEvent.click(screen.getByRole("button", { name: "Open Log" }));
    expect(mockInvoke).toHaveBeenCalledWith(...pressed);
  });

  it("do the same without React", async () => {
    const container = document.createElement("div");
    const overlay = mountToastOverlay(container);
    await act(async () => {});
    const button = [...container.querySelectorAll("button")].find((node) => node.textContent === "Open Log");
    button?.click();
    expect(mockInvoke).toHaveBeenCalledWith(...pressed);
    overlay.destroy();
  });

  it("stay when they are meant to", async () => {
    await pushDesktopNotification({ title: "Failed", ttlMs: null });
    await pushDesktopNotification({ title: "Copied" });
    const sent = mockInvoke.mock.calls.map(([, options]) => (options as { input: { sticky: boolean } }).input.sticky);
    expect(sent).toEqual([true, false]);
  });

  it("wait too when the screen is full", async () => {
    alerts = [1, 2, 3, 4].map(alert);
    useSizes(192);
    await act(async () => void render(<ToastOverlay />));
    expect(document.querySelectorAll('[data-waiting="true"]')).toHaveLength(2);
    const container = document.createElement("div");
    const overlay = mountToastOverlay(container);
    await act(async () => {});
    expect(container.querySelectorAll('[data-waiting="true"]')).toHaveLength(2);
    overlay.destroy();
  });
});
