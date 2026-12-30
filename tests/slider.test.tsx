import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resetScrollCooldown } from "../src/core/numberStepper.js";
import {
  SLIDER_BUBBLE_LINGER_MS,
  SLIDER_SCROLL_COOLDOWN_MS,
  clampSliderValue,
  computeSliderFillMetrics,
  getSliderPercent,
  stepSliderSpring,
  stepSliderValue,
  valueFromSliderRatio,
} from "../src/core/slider.js";
import { Slider } from "../src/react/Slider.js";
import { createSlider } from "../src/vanilla/slider.js";

describe("Slider core helpers", () => {
  it("snaps, clamps, computes bipolar metrics, and converges spring math", () => {
    expect(clampSliderValue(0.15 + 0.3, 0, 1, 0.05)).toBe(0.45);
    expect(clampSliderValue(-10, 0, 100, 5)).toBe(0);
    expect(clampSliderValue(140, 0, 100, 5)).toBe(100);
    expect(clampSliderValue(Number.NaN, 10, 50, 1)).toBe(10);
    expect(valueFromSliderRatio(0.5, -12, 12, 0.5)).toBe(0);
    expect(valueFromSliderRatio(1.4, 0, 100, 5)).toBe(100);
    expect(getSliderPercent(25, 0, 100)).toBe(25);
    expect(getSliderPercent(5, 10, 10)).toBe(0);

    expect(
      stepSliderValue(20, 1, { min: 0, max: 100, step: 1, enableMultipliers: true, modifiers: { shift: true } }),
    ).toBe(30);
    expect(
      stepSliderValue(10, 1, { min: 0, max: 1000, step: 1, enableMultipliers: true, modifiers: { ctrl: true } }),
    ).toBe(110);
    expect(
      stepSliderValue(50, -1, { min: 0, max: 100, step: 2, customFactor: 10 }),
    ).toBe(30);

    expect(computeSliderFillMetrics(75, -12, 12, 0)).toEqual({
      percent: 75,
      negativePercent: 0,
      positivePercent: 50,
      originPercent: 50,
      isBipolar: true,
    });
    expect(computeSliderFillMetrics(25, -12, 12, 0)).toEqual({
      percent: 25,
      negativePercent: 50,
      positivePercent: 0,
      originPercent: 50,
      isBipolar: true,
    });
    expect(computeSliderFillMetrics(60, 0, 100)).toEqual({
      percent: 60,
      negativePercent: 0,
      positivePercent: 60,
      originPercent: 0,
      isBipolar: false,
    });

    // Spring advances toward target and settles cleanly
    let state = { position: 0, velocity: 0 };
    let settled = false;
    for (let i = 0; i < 120; i += 1) {
      const next = stepSliderSpring(state, 100, 0.016, false);
      state = { position: next.position, velocity: next.velocity };
      if (next.settled) {
        settled = true;
        break;
      }
    }
    expect(settled).toBe(true);
    expect(state.position).toBe(100);
    expect(state.velocity).toBe(0);

    // Drag spring responds faster on frame 1 than discrete spring
    const discreteStep = stepSliderSpring({ position: 0, velocity: 0 }, 100, 0.016, false);
    const dragStep = stepSliderSpring({ position: 0, velocity: 0 }, 100, 0.016, true);
    expect(dragStep.position).toBeGreaterThan(discreteStep.position);
  });
});

describe("Slider (React)", () => {
  afterEach(() => {
    resetScrollCooldown();
    vi.useRealTimers();
  });

  function Controlled({
    initial = 50,
    min = 0,
    max = 100,
    step = 5,
    defaultValue = 80,
    origin,
    variant = "field",
    tone = "neutral",
    showReadout = false,
    bubbleOnHover = true,
    enableWheel = true,
    enableMultipliers = true,
    disabled = false,
    onCommit,
  }: {
    initial?: number;
    min?: number;
    max?: number;
    step?: number;
    defaultValue?: number;
    origin?: number;
    variant?: "field" | "ring";
    tone?: "neutral" | "signature";
    showReadout?: boolean;
    bubbleOnHover?: boolean;
    enableWheel?: boolean;
    enableMultipliers?: boolean;
    disabled?: boolean;
    onCommit?: (v: number) => void;
  }) {
    const [val, setVal] = useState(initial);
    return (
      <Slider
        label="Transparency Strength"
        value={val}
        min={min}
        max={max}
        step={step}
        defaultValue={defaultValue}
        origin={origin}
        variant={variant}
        tone={tone}
        showReadout={showReadout}
        bubbleOnHover={bubbleOnHover}
        enableWheel={enableWheel}
        enableMultipliers={enableMultipliers}
        disabled={disabled}
        formatValue={(v) => `${v}%`}
        onChange={setVal}
        onCommit={onCommit}
      />
    );
  }

  it("renders Scrub Bar Field with inline label/value, zero bubble, and zero title=", () => {
    const { container } = render(<Controlled variant="field" initial={65} />);
    const root = container.querySelector(".fui-slider") as HTMLElement;
    expect(root.dataset.variant).toBe("field");
    expect(root.dataset.tone).toBe("neutral");
    expect(container.querySelector(".fui-slider-label")?.textContent).toBe("Transparency Strength");
    expect(container.querySelector(".fui-slider-value")?.textContent).toBe("65%");
    expect(container.querySelector(".fui-slider-bubble")).toBeNull();
    expect(container.querySelector(".fui-slider-default-pip")).not.toBeNull();
    expect(container.querySelectorAll("[title]")).toHaveLength(0);
  });

  it("renders Fluent Ring Track with floating bubble, hover toggle, and optional readout", () => {
    vi.useFakeTimers();
    const { container, rerender } = render(
      <Controlled variant="ring" initial={40} showReadout bubbleOnHover />,
    );
    const control = screen.getByRole("slider", { name: "Transparency Strength" });
    const bubble = container.querySelector(".fui-slider-bubble") as HTMLElement;
    expect(bubble.dataset.open).toBe("false");
    expect(container.querySelector(".fui-slider-output")?.textContent).toBe("40%");

    fireEvent.pointerEnter(control);
    expect(bubble.dataset.open).toBe("true");
    fireEvent.pointerLeave(control);
    expect(bubble.dataset.open).toBe("false");

    // Disable bubbleOnHover: stays closed on hover, opens on keyboard step then lingers
    rerender(<Controlled variant="ring" initial={40} showReadout={false} bubbleOnHover={false} />);
    expect(container.querySelector(".fui-slider-output")).toBeNull();
    fireEvent.pointerEnter(control);
    expect(bubble.dataset.open).toBe("false");

    fireEvent.keyDown(control, { key: "ArrowRight" });
    expect(bubble.dataset.open).toBe("true");
    expect(bubble.textContent).toBe("45%");
    act(() => {
      vi.advanceTimersByTime(SLIDER_BUBBLE_LINGER_MS + 10);
    });
    expect(bubble.dataset.open).toBe("false");
  });

  it("handles keyboard arrows, Shift/Ctrl multipliers, PageUp/Down, Home/End, and double-click reset", () => {
    const onCommit = vi.fn();
    render(<Controlled initial={20} min={0} max={1000} step={1} defaultValue={80} onCommit={onCommit} />);
    const slider = screen.getByRole("slider", { name: "Transparency Strength" });

    fireEvent.keyDown(slider, { key: "ArrowRight" });
    expect(slider.getAttribute("aria-valuenow")).toBe("21");
    fireEvent.keyDown(slider, { key: "ArrowRight", shiftKey: true });
    expect(slider.getAttribute("aria-valuenow")).toBe("31");
    fireEvent.keyDown(slider, { key: "ArrowUp", ctrlKey: true });
    expect(slider.getAttribute("aria-valuenow")).toBe("131");
    fireEvent.keyDown(slider, { key: "PageUp" });
    expect(slider.getAttribute("aria-valuenow")).toBe("141");
    fireEvent.keyDown(slider, { key: "PageDown" });
    expect(slider.getAttribute("aria-valuenow")).toBe("131");
    fireEvent.keyDown(slider, { key: "Home" });
    expect(slider.getAttribute("aria-valuenow")).toBe("0");
    fireEvent.keyDown(slider, { key: "End" });
    expect(slider.getAttribute("aria-valuenow")).toBe("1000");

    fireEvent.doubleClick(slider);
    expect(slider.getAttribute("aria-valuenow")).toBe("80");
    expect(onCommit).toHaveBeenLastCalledWith(80);
  });

  it("steps on wheel by default and skips wheel events within the 250 ms page-scroll cooldown", () => {
    vi.useFakeTimers();
    const { container } = render(<Controlled initial={50} step={5} />);
    const root = container.querySelector(".fui-slider") as HTMLElement;
    const slider = screen.getByRole("slider");

    // Immediate wheel steps +5
    const upEvent = new WheelEvent("wheel", { deltaY: -100, bubbles: true, cancelable: true });
    act(() => {
      root.dispatchEvent(upEvent);
    });
    expect(upEvent.defaultPrevented).toBe(true);
    expect(slider.getAttribute("aria-valuenow")).toBe("55");

    // Scroll triggers cooldown: wheel is ignored so page scroll continues
    const blockedEvent = new WheelEvent("wheel", { deltaY: -100, bubbles: true, cancelable: true });
    act(() => {
      window.dispatchEvent(new Event("scroll"));
      root.dispatchEvent(blockedEvent);
    });
    expect(blockedEvent.defaultPrevented).toBe(false);
    expect(slider.getAttribute("aria-valuenow")).toBe("55");

    // After cooldown expires, Shift+wheel steps ×10 (-50)
    const shiftDown = new WheelEvent("wheel", {
      deltaY: 100,
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      vi.advanceTimersByTime(SLIDER_SCROLL_COOLDOWN_MS + 10);
      root.dispatchEvent(shiftDown);
    });
    expect(shiftDown.defaultPrevented).toBe(true);
    expect(slider.getAttribute("aria-valuenow")).toBe("5");
  });

  it("renders bipolar origin clips and commits pointer drags on release", () => {
    const onCommit = vi.fn();
    const { container } = render(
      <Controlled min={-12} max={12} step={0.5} initial={0} defaultValue={0} origin={0} onCommit={onCommit} />,
    );
    expect(container.querySelector(".fui-slider-origin-tick")).not.toBeNull();
    expect(container.querySelector(".fui-slider-fill--neg")).not.toBeNull();
    expect(container.querySelector(".fui-slider-fill--pos")).not.toBeNull();

    const track = container.querySelector(".fui-slider-track") as HTMLElement;
    vi.spyOn(track, "getBoundingClientRect").mockReturnValue({
      left: 0,
      top: 0,
      right: 200,
      bottom: 30,
      width: 200,
      height: 30,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    const slider = screen.getByRole("slider");
    fireEvent.pointerDown(slider, { clientX: 150, button: 0, pointerId: 1 });
    expect(slider.getAttribute("aria-valuenow")).toBe("6");
    expect(onCommit).not.toHaveBeenCalled();

    fireEvent.pointerMove(slider, { clientX: 50, button: 0, pointerId: 1 });
    expect(slider.getAttribute("aria-valuenow")).toBe("-6");

    fireEvent.pointerUp(slider, { clientX: 50, button: 0, pointerId: 1 });
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenLastCalledWith(-6);
  });

  it("respects disabled state", () => {
    const onCommit = vi.fn();
    render(<Controlled initial={50} disabled onCommit={onCommit} />);
    const slider = screen.getByRole("slider");
    expect(slider.getAttribute("tabindex")).toBe("-1");
    expect(slider.getAttribute("aria-disabled")).toBe("true");
    fireEvent.keyDown(slider, { key: "ArrowRight" });
    expect(slider.getAttribute("aria-valuenow")).toBe("50");
    expect(onCommit).not.toHaveBeenCalled();
  });
});

describe("createSlider (Vanilla)", () => {
  afterEach(() => {
    resetScrollCooldown();
    vi.useRealTimers();
  });

  it("mirrors React Slider interactions, updates, and destroys cleanly", () => {
    const onChange = vi.fn();
    const onCommit = vi.fn();
    const handle = createSlider({
      label: "Volume",
      variant: "ring",
      tone: "signature",
      showReadout: true,
      min: 0,
      max: 100,
      step: 5,
      value: 40,
      defaultValue: 75,
      formatValue: (v) => `${v}%`,
      onChange,
      onCommit,
    });
    document.body.appendChild(handle.element);

    const slider = handle.element.querySelector('[role="slider"]') as HTMLElement;
    expect(handle.element.dataset.variant).toBe("ring");
    expect(handle.element.dataset.tone).toBe("signature");
    expect(handle.element.querySelector(".fui-slider-output")?.textContent).toBe("40%");

    fireEvent.keyDown(slider, { key: "ArrowRight", shiftKey: true });
    expect(handle.getValue()).toBe(90);
    expect(onChange).toHaveBeenLastCalledWith(90);
    expect(onCommit).toHaveBeenLastCalledWith(90);

    fireEvent.doubleClick(slider);
    expect(handle.getValue()).toBe(75);

    handle.setValue(25);
    expect(handle.getValue()).toBe(25);
    handle.updateOptions({ variant: "field", label: "Brightness" });
    expect(handle.element.dataset.variant).toBe("field");
    expect(handle.element.querySelector(".fui-slider-label")?.textContent).toBe("Brightness");

    handle.destroy();
    fireEvent.keyDown(slider, { key: "ArrowRight" });
    expect(handle.getValue()).toBe(25);
    handle.element.remove();
  });
});
