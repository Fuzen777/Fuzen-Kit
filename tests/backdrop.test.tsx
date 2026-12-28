import { clearMocks, mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { backdropFlatColors, backdropOptions, clampBackdropStrength, type Backdrop } from "../src/core/index.js";
import { BackdropPicker, setBackdrop } from "../src/tauri/react/index.js";

const SET = "plugin:fuzen-backdrop|set_backdrop";
const ALL = { mica: true, micaAlt: true, acrylic: true };
const root = document.documentElement;

let reduced = false;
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
    fireEvent.change(screen.getByLabelText("Transparency Strength"), { target: { value: "45" } });
    expect(onChange).toHaveBeenLastCalledWith({ backdrop: "micaAlt", strength: 45 });
  });

  it("asks the plugin what Windows supports", async () => {
    fakeWindow();
    await act(async () => {
      render(<BackdropPicker backdrop="solid" strength={80} onChange={() => {}} />);
    });
    expect(await screen.findByText("Acrylic")).toBeTruthy();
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
