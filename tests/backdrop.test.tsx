import fs from "node:fs";
import path from "node:path";
import { clearMocks, mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BACKDROP_STORAGE_KEY,
  adoptBackdropChoice,
  backdropFlatColors,
  backdropOptions,
  clampBackdropStrength,
  getBackdropChoices,
  resetBackdropChoices,
  saveBackdropChoice,
  upcomingBackdropFlatColors,
  type Backdrop,
  type BackdropTheme,
} from "../src/core/index.js";
import { BackdropPicker, setBackdrop, useBackdropChoice } from "../src/tauri/react/index.js";

const SET = "plugin:fuzen-backdrop|set_backdrop";
const ALL = { mica: true, micaAlt: true, acrylic: true };
const root = document.documentElement;

let reduced = false;
const stored = new Map<string, string>();
let tellTransparencyChanged = () => {};
const query = {
  get matches() {
    return reduced;
  },
  addEventListener: (_type: string, listener: () => void) => {
    tellTransparencyChanged = listener;
  },
  removeEventListener: () => {},
};

/** Stands in for the window, and lists the effects asked for with what the page showed at that moment. */
function fakeWindow(answer: (backdrop: Backdrop) => Backdrop = (backdrop) => backdrop) {
  const asked: { backdrop: Backdrop; page: string | undefined }[] = [];
  Object.assign(globalThis, { isTauri: true });
  mockWindows("main");
  mockIPC((command, payload) => {
    if (command !== SET) return ALL;
    const { backdrop } = payload as { backdrop: Backdrop };
    asked.push({ backdrop, page: root.dataset.fuiBackdrop });
    return answer(backdrop);
  });
  return asked;
}

beforeEach(() => {
  reduced = false;
  stored.clear();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
  });
  resetBackdropChoices();
  vi.stubGlobal("matchMedia", () => query);
});

afterEach(async () => {
  cleanup();
  if ("isTauri" in globalThis) {
    await setBackdrop("solid");
    clearMocks();
    delete (globalThis as { isTauri?: boolean }).isTauri;
  }
  root.removeAttribute("style");
  vi.unstubAllGlobals();
});

describe("setBackdrop", () => {
  it("draws the layers after the effect shows, and removes them before it goes", async () => {
    const asked = fakeWindow();
    expect(await setBackdrop("mica", 60)).toBe("mica");
    expect(root.dataset.fuiBackdrop).toBe("mica");
    expect(root.style.getPropertyValue("--fui-backdrop-strength")).toBe("0.6");
    await setBackdrop("solid");
    expect(root.dataset.fuiBackdrop).toBeUndefined();
    expect(asked).toEqual([
      { backdrop: "mica", page: undefined },
      { backdrop: "solid", page: undefined },
    ]);
  });

  it("stays solid when Windows can't show the effect, without the plugin, and in a browser", async () => {
    expect(await setBackdrop("acrylic")).toBe("solid");
    fakeWindow(() => "solid");
    expect(await setBackdrop("micaAlt")).toBe("solid");
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    fakeWindow(() => {
      throw new Error("plugin fuzen-backdrop not found");
    });
    expect(await setBackdrop("mica")).toBe("solid");
    expect(root.dataset.fuiBackdrop).toBeUndefined();
    expect(error).toHaveBeenCalledOnce();
    error.mockRestore();
    fakeWindow();
  });

  it("goes solid while Windows' Transparency Effects are off, and comes back", async () => {
    fakeWindow();
    await setBackdrop("acrylic");
    reduced = true;
    tellTransparencyChanged();
    await vi.waitFor(() => expect(root.dataset.fuiBackdrop).toBeUndefined());
    reduced = false;
    tellTransparencyChanged();
    await vi.waitFor(() => expect(root.dataset.fuiBackdrop).toBe("acrylic"));
  });
});

describe("BackdropPicker", () => {
  it("shows the slider only while an effect is on", async () => {
    const onChange = vi.fn();
    const view = render(<BackdropPicker backdrop="solid" strength={80} support={ALL} onChange={onChange} />);
    expect(screen.queryByRole("slider")).toBeNull();
    fireEvent.click(screen.getByText("Mica Alt"));
    expect(onChange).toHaveBeenLastCalledWith({ backdrop: "micaAlt", strength: 80 });
    view.rerender(<BackdropPicker backdrop="micaAlt" strength={80} support={ALL} onChange={onChange} />);
    const slider = screen.getByRole("slider", { name: "Transparency Strength" });
    expect(slider.getAttribute("aria-valuenow")).toBe("80");
    fireEvent.keyDown(slider, { key: "ArrowLeft" });
    expect(onChange).toHaveBeenLastCalledWith({ backdrop: "micaAlt", strength: 75 });
    fireEvent.keyDown(slider, { key: "Home" });
    expect(onChange).toHaveBeenLastCalledWith({ backdrop: "micaAlt", strength: 0 });
    view.rerender(<BackdropPicker backdrop="micaAlt" strength={45} support={ALL} onChange={onChange} />);
    fireEvent.doubleClick(screen.getByRole("slider", { name: "Transparency Strength" }));
    expect(onChange).toHaveBeenLastCalledWith({ backdrop: "micaAlt", strength: 80 });
  });

  it("asks the plugin what Windows supports", async () => {
    fakeWindow();
    await act(async () => {
      render(<BackdropPicker backdrop="solid" strength={80} onChange={() => {}} />);
    });
    expect(await screen.findByText("Acrylic")).toBeTruthy();
  });

  it("shows Mica as picked where Windows has no Mica Alt", () => {
    render(<BackdropPicker backdrop="micaAlt" strength={80} support={{ ...ALL, micaAlt: false }} onChange={() => {}} />);
    expect(screen.getByRole("radio", { checked: true }).textContent).toBe("Mica");
  });
});

describe("choices per theme", () => {
  it("keeps each theme's effect and strength, also after a restart", () => {
    expect(getBackdropChoices().dark).toEqual({ backdrop: "solid", strength: 80 });
    saveBackdropChoice("dark", { backdrop: "mica", strength: 60 });
    saveBackdropChoice("light", { backdrop: "micaAlt", strength: 140 });
    resetBackdropChoices();
    expect(getBackdropChoices()).toEqual({
      dark: { backdrop: "mica", strength: 60 },
      light: { backdrop: "micaAlt", strength: 100 },
    });
  });

  it("gives an app's older choice to both themes, once", () => {
    adoptBackdropChoice({ backdrop: "mica", strength: 0 });
    expect(getBackdropChoices().light).toEqual({ backdrop: "mica", strength: 0 });
    saveBackdropChoice("light", { backdrop: "micaAlt", strength: 80 });
    resetBackdropChoices();
    adoptBackdropChoice({ backdrop: "acrylic", strength: 10 });
    expect(getBackdropChoices().light.backdrop).toBe("micaAlt");
    expect(getBackdropChoices().dark.backdrop).toBe("mica");
  });

  it("reads damaged or unknown values as off", () => {
    localStorage.setItem(BACKDROP_STORAGE_KEY, "{");
    expect(getBackdropChoices().dark.backdrop).toBe("solid");
    resetBackdropChoices();
    localStorage.setItem(BACKDROP_STORAGE_KEY, JSON.stringify({ dark: { backdrop: "glass", strength: "x" } }));
    expect(getBackdropChoices().dark).toEqual({ backdrop: "solid", strength: 80 });
  });

  it("follows the theme in React, and saves for that theme only", () => {
    function Setting({ theme }: { theme: BackdropTheme }) {
      const [choice, save] = useBackdropChoice(theme);
      return <BackdropPicker {...choice} support={ALL} onChange={save} />;
    }
    const picked = () => screen.getByRole("radio", { checked: true }).textContent;
    const view = render(<Setting theme="dark" />);
    fireEvent.click(screen.getByText("Mica"));
    expect(picked()).toBe("Mica");
    view.rerender(<Setting theme="light" />);
    expect(picked()).toBe("Off");
    fireEvent.click(screen.getByText("Mica Alt"));
    view.rerender(<Setting theme="dark" />);
    expect(picked()).toBe("Mica");
  });

  it("knows the flat color of the theme about to show", () => {
    root.dataset.fuiBackdrop = "mica";
    expect(upcomingBackdropFlatColors("light")?.light).toBe("#f3f3f3");
    saveBackdropChoice("light", { backdrop: "micaAlt", strength: 80 });
    expect(upcomingBackdropFlatColors("light")?.light).toBe("#e8e8e8");
    expect(upcomingBackdropFlatColors("dark")).toBeNull();
    reduced = true;
    expect(upcomingBackdropFlatColors("light")).toBeNull();
    delete root.dataset.fuiBackdrop;
  });
});

it("offers only the supported effects, and keeps the strength in range", () => {
  expect(backdropOptions({ mica: false, micaAlt: false, acrylic: true }).map((option) => option.label)).toEqual(["Off", "Acrylic"]);
  expect([clampBackdropStrength(-5), clampBackdropStrength(140), clampBackdropStrength(Number.NaN)]).toEqual([0, 100, 80]);
});

it("knows the flat color of the effect shown, also for apps with their own layers", () => {
  expect(backdropFlatColors()).toBeNull();
  root.dataset.backdrop = "solid";
  expect(backdropFlatColors()).toBeNull();
  root.dataset.backdrop = "mica";
  expect(backdropFlatColors()?.dark).toBe("#202020");
  delete root.dataset.backdrop;
});

it("sets the 34% Light Mica floor and Balanced Mid-Deep Light translucent ink while keeping Acrylic at 60% (APPS-111)", () => {
  const css = fs.readFileSync(path.resolve("src/styles/styles.css"), "utf8");
  expect(css).toContain("--fui-veil-clearest-light: 0.34;");
  expect(css).toContain("--fui-veil-clearest-light: 0.6;");
  expect(css).toContain("--fui-fg: light-dark(#141414, #f5f5f5);");
  expect(css).toContain("--fui-fg-secondary: light-dark(#383838, #a1a1a1);");
  expect(css).toContain("--fui-fg-muted: light-dark(#525252, #949494);");
});

it("waits two animation frames before clearing DWM backdrop when leaving transparency for solid (APPS-110)", async () => {
  const pendingFrames: FrameRequestCallback[] = [];
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    pendingFrames.push(cb);
    return pendingFrames.length;
  });

  const asked = fakeWindow();
  await setBackdrop("mica", 80);
  expect(root.dataset.fuiBackdrop).toBe("mica");
  expect(pendingFrames).toHaveLength(0);

  const solidPromise = setBackdrop("solid");
  await Promise.resolve();
  await Promise.resolve();
  // CSS turns solid immediately, while IPC waits until two frames commit.
  expect(root.dataset.fuiBackdrop).toBeUndefined();
  expect(asked).toHaveLength(1);
  expect(pendingFrames).toHaveLength(1);

  pendingFrames.shift()!(16);
  await Promise.resolve();
  expect(asked).toHaveLength(1);
  expect(pendingFrames).toHaveLength(1);

  pendingFrames.shift()!(32);
  await solidPromise;
  expect(asked).toEqual([
    { backdrop: "mica", page: undefined },
    { backdrop: "solid", page: undefined },
  ]);

  // Redundant solid -> solid does not wait on animation frames.
  await setBackdrop("solid");
  expect(pendingFrames).toHaveLength(0);
  expect(asked).toHaveLength(3);
});
