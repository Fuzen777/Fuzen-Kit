import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  THEME_TRANSITION_DURATION_MS,
  THEME_TRANSITION_EASING,
  nextTheme,
  resetThemeTransitionState,
  runThemeTransition,
  themeButtonLabel,
} from "../src/core/index.js";
import { ThemeButton, TitleBar } from "../src/tauri/react/index.js";
import { mountThemeButton, mountTitleBar } from "../src/tauri/vanilla/index.js";

const PLACE = "plugin:fuzen-title-bar|place_maximize_button";

interface Call {
  command: string;
  payload: unknown;
}

/** Stands in for the Tauri window, and lists what the title bar asks of it. */
function fakeWindow({ maximized = false, plugin = true } = {}) {
  const state = { maximized };
  const calls: Call[] = [];
  Object.assign(globalThis, { isTauri: true });
  mockWindows("main");
  mockIPC(
    (command, payload) => {
      calls.push({ command, payload });
      if (command === "plugin:window|is_maximized") return state.maximized;
      if (command === "plugin:window|is_focused") return true;
      if (command === PLACE && !plugin) throw new Error("plugin fuzen-title-bar not found");
      return undefined;
    },
    { shouldMockEvents: true },
  );
  return { state, calls, asked: (command: string) => calls.filter((call) => call.command === command) };
}

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
});

afterEach(async () => {
  resetThemeTransitionState();
  cleanup();
  // Lets the last placement go out before its stand-in goes away.
  await new Promise((resolve) => setTimeout(resolve, 0));
  document.body.innerHTML = "";
  if ("isTauri" in globalThis) {
    clearMocks();
    delete (globalThis as { isTauri?: boolean }).isTauri;
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** The same bar from both renderers, so both keep the same behavior. */
const renderers = {
  react: () => {
    const { unmount } = render(<TitleBar left="Name" center="Search" right="Extra" height={56} />);
    return unmount;
  },
  vanilla: () => {
    const bar = document.createElement("header");
    document.body.append(bar);
    const text = (content: string) => document.createTextNode(content);
    return mountTitleBar(bar, { left: text("Name"), center: text("Search"), right: text("Extra"), height: 56 }).destroy;
  },
};

describe.each(Object.entries(renderers))("title bar (%s)", (_name, mount) => {
  it("holds the slots and the window buttons, and moves the window", () => {
    mount();
    const bar = document.querySelector<HTMLElement>(".fui-title-bar")!;
    expect(bar.getAttribute("data-tauri-drag-region")).toBe("deep");
    expect(bar.style.getPropertyValue("--fui-title-bar-height")).toBe("56px");
    expect([...bar.children].map((slot) => slot.className)).toEqual([
      "fui-title-bar-left",
      "fui-title-bar-center",
      "fui-title-bar-right",
    ]);
    expect(bar.querySelector(".fui-title-bar-right")).toHaveTextContent("Extra");
    const buttons = [...bar.querySelectorAll("button")];
    expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual(["Minimize", "Maximize", "Close"]);
    for (const button of buttons) {
      expect(button.tabIndex).toBe(-1);
      expect(button.dataset.tooltip).toBe(button.getAttribute("aria-label"));
    }
    expect(document.querySelector("[title]")).toBeNull();
  });

  it("does nothing in a browser", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    mount();
    for (const name of ["Minimize", "Maximize", "Close"]) fireEvent.click(screen.getByLabelText(name));
    expect(error).not.toHaveBeenCalled();
  });

  it("asks the window to minimize, maximize and close", async () => {
    const appWindow = fakeWindow();
    mount();
    for (const name of ["Minimize", "Maximize", "Close"]) fireEvent.click(screen.getByLabelText(name));
    await waitFor(() => expect(appWindow.asked("plugin:window|close")).toHaveLength(1));
    expect(appWindow.asked("plugin:window|minimize")).toHaveLength(1);
    expect(appWindow.asked("plugin:window|toggle_maximize")).toHaveLength(1);
  });

  it("follows the window: maximized, out of focus, pointer on Maximize", async () => {
    const appWindow = fakeWindow({ maximized: true });
    mount();
    const maximize = await screen.findByLabelText("Restore Down");
    expect(maximize).toHaveTextContent("\uE923");

    appWindow.state.maximized = false;
    await act(() => emit("tauri://resize", { width: 1100, height: 680 }));
    expect(await screen.findByLabelText("Maximize")).toHaveTextContent("\uE922");

    await act(() => emit("tauri://blur"));
    expect(document.querySelector(".fui-window-controls")).toHaveAttribute("data-inactive", "true");

    await act(() => emit("fuzen-title-bar://maximize-button", "hovered"));
    expect(maximize).toHaveAttribute("data-pointer", "hovered");
  });

  it("places the plugin's window over Maximize, and hides it with the bar", async () => {
    const appWindow = fakeWindow();
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
      new DOMRect(window.innerWidth - 92, 0, 46, 56),
    );
    const unmount = mount();
    await waitFor(() => expect(appWindow.asked(PLACE)).toHaveLength(1));
    expect(appWindow.asked(PLACE)[0].payload).toEqual({ place: { right: 46, top: 0, width: 46, height: 56 } });
    unmount();
    await waitFor(() => expect(appWindow.asked(PLACE)).toHaveLength(2));
    expect(appWindow.asked(PLACE)[1].payload).toEqual({ place: { right: 0, top: 0, width: 0, height: 0 } });
  });
});

describe("a piece of a title bar", () => {
  it("has no window buttons", () => {
    const { container } = render(<TitleBar left="Name" windowControls={false} />);
    expect(container.querySelector("div.fui-title-bar")).not.toBeNull();
    expect(container.querySelector("button")).toBeNull();
  });

  it("keeps what a bar already holds (vanilla)", () => {
    const bar = document.createElement("header");
    bar.innerHTML = "<nav>Files</nav>";
    document.body.append(bar);
    const mounted = mountTitleBar(bar, { height: "auto", themeButton: { theme: "dark", onChange: () => {} } });
    expect([...bar.children].map((child) => child.className || child.tagName)).toEqual(["NAV", "fui-title-bar-right"]);
    expect(bar.querySelectorAll("button")).toHaveLength(4);
    mounted.destroy();
    expect(bar.outerHTML).toContain("<nav>Files</nav></header>");
    expect(bar.classList.contains("fui-title-bar")).toBe(false);
  });
});

describe("theme choice", () => {
  it("switches from the theme on screen", () => {
    expect(nextTheme("auto", true)).toBe("light");
    expect(nextTheme("auto", false)).toBe("dark");
    expect(nextTheme("dark", false)).toBe("light");
    expect(nextTheme("light", true)).toBe("dark");
  });

  it("says what a click does and how Auto works", () => {
    expect(themeButtonLabel("auto", true)).toBe("Switch to Light Theme\nFollowing Windows");
    expect(themeButtonLabel("light", true)).toBe("Switch to Dark Theme\nRight-Click to Follow Windows");
  });
});

const themeButtons = {
  react: (theme: "auto" | "dark", onChange: (theme: string) => void, icon?: string) => {
    render(<ThemeButton theme={theme} onChange={onChange} icons={icon ? { [theme]: <i>{icon}</i> } : undefined} />);
  },
  vanilla: (theme: "auto" | "dark", onChange: (theme: string) => void, icon?: string) => {
    mountThemeButton(document.body, { theme, onChange, icons: icon ? { [theme]: `<i>${icon}</i>` } : undefined });
  },
};

describe.each(Object.entries(themeButtons))("theme button (%s)", (_name, mount) => {
  it("switches on a click and goes back to Auto on a right-click", () => {
    const onChange = vi.fn();
    mount("dark", onChange);
    const button = screen.getByRole("button");
    expect(button.querySelector("svg")).not.toBeNull();
    fireEvent.contextMenu(button);
    expect(onChange).toHaveBeenLastCalledWith("auto");
    cleanup();
    document.body.innerHTML = "";
    mount("dark", onChange);
    fireEvent.click(screen.getByRole("button"));
    expect(onChange).toHaveBeenLastCalledWith("light");
  });

  it("stays on Auto on a right-click", () => {
    const onChange = vi.fn();
    mount("auto", onChange);
    fireEvent.contextMenu(screen.getByRole("button"));
    expect(onChange).not.toHaveBeenCalled();
  });

  it("shows the app's own icon", () => {
    mount("dark", () => {}, "own");
    expect(screen.getByRole("button")).toHaveTextContent("own");
    expect(screen.getByRole("button").querySelector("svg")).toBeNull();
  });

  it("renders the compositor-safe morph SVG with left and right ray groups", () => {
    mount("dark", () => {});
    const button = screen.getByRole("button");
    expect(button.querySelector(".fui-theme-morph-svg")).not.toBeNull();
    expect(button.querySelector(".fui-theme-morph-rays-left")).not.toBeNull();
    expect(button.querySelector(".fui-theme-morph-rays-right")).not.toBeNull();
  });
});

describe("runThemeTransition", () => {
  it("expands to Light, shrinks to Dark, reverses mid-flight without mutating live DOM early, cancels animations on teardown, and handles Auto polarity", async () => {
    let resolveReady!: () => void;
    let resolveFinished!: () => void;
    const ready = new Promise<void>((r) => {
      resolveReady = r;
    });
    const finished = new Promise<void>((r) => {
      resolveFinished = r;
    });

    const reverseSpy = vi.fn();
    const cancelSpy = vi.fn();
    const fakeAnim = {
      playState: "running",
      reverse: reverseSpy,
      cancel: cancelSpy,
      onfinish: null as (() => void) | null,
    } as unknown as Animation;
    const animateSpy = vi.fn(() => fakeAnim);
    Object.defineProperty(document.documentElement, "animate", {
      value: animateSpy,
      configurable: true,
    });
    Object.defineProperty(HTMLElement.prototype, "animate", {
      value: animateSpy,
      configurable: true,
    });
    Object.defineProperty(SVGElement.prototype, "animate", {
      value: animateSpy,
      configurable: true,
    });

    const startViewTransition = vi.fn((cb: () => void | Promise<void>) => {
      void cb();
      return { ready, finished, skipTransition: vi.fn() };
    });
    Object.defineProperty(document, "startViewTransition", {
      value: startViewTransition,
      configurable: true,
    });

    const trigger = document.createElement("button");
    trigger.getBoundingClientRect = () => new DOMRect(900, 10, 30, 30);
    document.body.append(trigger);

    const apply1 = vi.fn();
    runThemeTransition(trigger, apply1, { toDark: false });
    expect(apply1).toHaveBeenCalledTimes(1);
    expect(document.documentElement.dataset.fuiThemeTransition).toBeUndefined();
    expect(document.querySelector(".fui-theme-transition-rim-svg")).not.toBeNull();
    expect(document.querySelector(".fui-theme-transition-rim-circle")).not.toBeNull();

    resolveReady();
    await Promise.resolve();
    await Promise.resolve();

    expect(animateSpy).toHaveBeenCalled();
    const clipCall = animateSpy.mock.calls[0] as unknown as [Keyframe[], KeyframeAnimationOptions];
    expect(clipCall[1].duration).toBe(THEME_TRANSITION_DURATION_MS);
    expect(clipCall[1].easing).toBe(THEME_TRANSITION_EASING);
    expect(clipCall[1].pseudoElement).toBe("::view-transition-new(root)");
    expect(clipCall[1].fill).toBe("both");

    // Rapid 2nd click hitting <html> at trigger coords forwards to trigger and reverses mid-flight.
    const apply2 = vi.fn();
    const clickForwardSpy = vi.fn((e: MouseEvent) => {
      if (e.target === trigger) {
        runThemeTransition(trigger, apply2, { toDark: true });
      }
    });
    trigger.addEventListener("click", clickForwardSpy);
    document.documentElement.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true, clientX: 915, clientY: 25 }),
    );
    expect(clickForwardSpy).toHaveBeenCalledTimes(1);
    expect(apply2).not.toHaveBeenCalled();
    expect(startViewTransition).toHaveBeenCalledTimes(1);
    expect(reverseSpy).toHaveBeenCalled();
    trigger.removeEventListener("click", clickForwardSpy);

    // Rapid 3rd click reverses back forward and cancels pending apply2.
    const apply3 = vi.fn();
    runThemeTransition(trigger, apply3, { toDark: false });
    expect(apply2).not.toHaveBeenCalled();
    expect(apply3).not.toHaveBeenCalled();
    expect(startViewTransition).toHaveBeenCalledTimes(1);

    // 4th click reverses again -> commits apply4 when finished.
    const apply4 = vi.fn();
    runThemeTransition(trigger, apply4, { toDark: true });
    expect(apply4).not.toHaveBeenCalled();

    (fakeAnim as unknown as { onfinish: (() => void) | null }).onfinish?.();
    expect(apply4).toHaveBeenCalledTimes(1);

    resolveFinished();
    await Promise.resolve();
    await Promise.resolve();
    expect(cancelSpy).toHaveBeenCalled();
    expect(document.querySelector(".fui-theme-transition-rim")).toBeNull();

    // Shrink direction (toDark: true) sets dataset and animates old root on top.
    let resolveReady2!: () => void;
    let resolveFinished2!: () => void;
    startViewTransition.mockImplementationOnce((cb: () => void | Promise<void>) => {
      void cb();
      return {
        ready: new Promise<void>((r) => {
          resolveReady2 = r;
        }),
        finished: new Promise<void>((r) => {
          resolveFinished2 = r;
        }),
        skipTransition: vi.fn(),
      };
    });
    animateSpy.mockClear();
    runThemeTransition(trigger, vi.fn(), { toDark: true });
    expect(document.documentElement.dataset.fuiThemeTransition).toBe("shrink");
    resolveReady2();
    await Promise.resolve();
    await Promise.resolve();
    const shrinkCall = animateSpy.mock.calls[0] as unknown as [Keyframe[], KeyframeAnimationOptions];
    expect(shrinkCall[1].pseudoElement).toBe("::view-transition-old(root)");
    resolveFinished2();
    await Promise.resolve();
    await Promise.resolve();

    // Auto polarity unchanged skips transition cleanly without rim element.
    document.documentElement.style.colorScheme = "light";
    const skipSpy = vi.fn();
    let resolveReady3!: () => void;
    let resolveFinished3!: () => void;
    startViewTransition.mockImplementationOnce((cb: () => void | Promise<void>) => {
      void cb();
      return {
        ready: new Promise<void>((r) => {
          resolveReady3 = r;
        }),
        finished: new Promise<void>((r) => {
          resolveFinished3 = r;
        }),
        skipTransition: skipSpy,
      };
    });
    runThemeTransition(trigger, () => {
      document.documentElement.style.colorScheme = "light";
    });
    expect(document.querySelector(".fui-theme-transition-rim")).toBeNull();
    resolveReady3();
    await Promise.resolve();
    await Promise.resolve();
    expect(skipSpy).toHaveBeenCalledTimes(1);
    resolveFinished3();
    await Promise.resolve();
    await Promise.resolve();
    document.documentElement.style.colorScheme = "";
  });

  it("ThemeButton triggers runThemeTransition on Light to Auto with async onChange (React & Vanilla)", async () => {
    const started: Array<{ done: boolean }> = [];
    Object.defineProperty(document, "startViewTransition", {
      value: vi.fn((cb: () => void | Promise<void>) => {
        const entry = { done: false };
        started.push(entry);
        const ready = Promise.resolve(cb()).then(() => {
          entry.done = true;
        });
        return {
          ready,
          finished: ready,
          skipTransition: vi.fn(),
        };
      }),
      configurable: true,
    });

    const onReactChange = vi.fn(async (next: string) => {
      await Promise.resolve();
      document.documentElement.style.colorScheme = next === "auto" ? "dark" : next;
    });
    document.documentElement.style.colorScheme = "light";
    render(<ThemeButton theme="light" onChange={onReactChange} />);
    fireEvent.contextMenu(screen.getByRole("button"));
    await waitFor(() => expect(onReactChange).toHaveBeenCalledWith("auto"));
    expect(started).toHaveLength(1);
    cleanup();
    resetThemeTransitionState();

    const onVanillaChange = vi.fn(async (next: string) => {
      await Promise.resolve();
      document.documentElement.style.colorScheme = next === "auto" ? "dark" : next;
    });
    document.documentElement.style.colorScheme = "light";
    mountThemeButton(document.body, { theme: "light", onChange: onVanillaChange });
    fireEvent.contextMenu(screen.getByRole("button"));
    await waitFor(() => expect(onVanillaChange).toHaveBeenCalledWith("auto"));
    expect(started).toHaveLength(2);
    document.documentElement.style.colorScheme = "";
  });

  it("bypasses animation when reducedMotion is enabled", () => {
    const startViewTransition = vi.fn();
    Object.defineProperty(document, "startViewTransition", {
      value: startViewTransition,
      configurable: true,
    });
    const apply = vi.fn();
    runThemeTransition(null, apply, { toDark: false, reducedMotion: true });
    expect(apply).toHaveBeenCalledTimes(1);
    expect(startViewTransition).not.toHaveBeenCalled();
  });
});

// Last: once the plugin didn't answer, the page doesn't ask it again.
describe("without the plugin", () => {
  it("says so once, and Maximize still works", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const appWindow = fakeWindow({ plugin: false });
    render(<TitleBar />);
    await waitFor(() => expect(warn).toHaveBeenCalledTimes(1));
    fireEvent(window, new Event("resize"));
    fireEvent.click(screen.getByLabelText("Maximize"));
    await waitFor(() => expect(appWindow.asked("plugin:window|toggle_maximize")).toHaveLength(1));
    expect(appWindow.asked(PLACE)).toHaveLength(1);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
