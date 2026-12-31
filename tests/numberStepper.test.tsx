import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  NUMBER_STEPPER_HOLD_ACCEL_AFTER_MS,
  NUMBER_STEPPER_HOLD_DELAY_MS,
  NUMBER_STEPPER_HOLD_INITIAL_MS,
  NUMBER_STEPPER_SCROLL_COOLDOWN_MS,
  clampStepperValue,
  formatStepperButtonTooltip,
  getStepDecimalPlaces,
  getStepMultiplier,
  resetScrollCooldown,
  stepNumberValue,
} from "../src/core/numberStepper.js";
import { NumberStepper } from "../src/react/NumberStepper.js";
import { createNumberStepper } from "../src/vanilla/numberStepper.js";
import { Slider } from "../src/react/Slider.js";
import { createSlider } from "../src/vanilla/slider.js";

describe("NumberStepper core helpers", () => {
  it("computes multipliers, decimal precision, clamping, and 2B tooltips accurately", () => {
    expect(getStepMultiplier({ shift: true, ctrl: true }, false)).toBe(1);
    expect(getStepMultiplier({ shift: true }, true)).toBe(10);
    expect(getStepMultiplier({ ctrl: true }, true)).toBe(100);
    expect(getStepMultiplier({ shift: true, ctrl: true }, true)).toBe(1000);

    expect(getStepDecimalPlaces(1)).toBe(0);
    expect(getStepDecimalPlaces(0.1)).toBe(1);
    expect(getStepDecimalPlaces(0.05)).toBe(2);
    expect(clampStepperValue(0.1 + 0.2, 0, 1, 0.1)).toBe(0.3);
    expect(clampStepperValue(-5, 0, 10, 1)).toBe(0);
    expect(clampStepperValue(99, 0, 10, 1)).toBe(10);
    expect(stepNumberValue(5, 1, { min: 0, max: 1000, step: 1, enableMultipliers: true, modifiers: { shift: true } })).toBe(15);

    expect(formatStepperButtonTooltip("dec", { enableMultipliers: false })).toBe("Decrease");
    expect(formatStepperButtonTooltip("inc", { enableMultipliers: true })).toBe(
      "Increase\nHold Shift or Ctrl for larger steps",
    );
    expect(
      formatStepperButtonTooltip("dec", { enableMultipliers: true, step: 1, modifiers: { ctrl: true } }),
    ).toBe("Decrease by 100");
    expect(
      formatStepperButtonTooltip("inc", { enableMultipliers: true, step: 0.5, modifiers: { shift: true } }),
    ).toBe("Increase by 5");
  });
});

describe("NumberStepper (React)", () => {
  afterEach(() => {
    resetScrollCooldown();
    vi.useRealTimers();
  });

  function Controlled({
    initial = 0,
    min = 0,
    max = 10000,
    step = 1,
    unit = "KB/s",
    zeroLabel = "Unlimited",
    enableMultipliers = true,
    enableWheel = false,
  }: {
    initial?: number;
    min?: number;
    max?: number;
    step?: number;
    unit?: string;
    zeroLabel?: string;
    enableMultipliers?: boolean;
    enableWheel?: boolean;
  }) {
    const [val, setVal] = useState(initial);
    return (
      <NumberStepper
        ariaLabel="Bandwidth Limit"
        value={val}
        min={min}
        max={max}
        step={step}
        unit={unit}
        zeroLabel={zeroLabel}
        enableMultipliers={enableMultipliers}
        enableWheel={enableWheel}
        onChange={setVal}
      />
    );
  }

  it("supports zeroLabel display, draft editing, Enter commit, Escape revert, and zero title=", () => {
    const { container } = render(<Controlled initial={0} min={10} max={100} />);
    const input = screen.getByRole("spinbutton", { name: "Bandwidth Limit" }) as HTMLInputElement;
    expect(input.value).toBe("Unlimited");
    expect(input.dataset.zeroLabel).toBe("true");
    expect(container.querySelector(".fui-stepper-unit")).toBeNull();
    expect(container.querySelectorAll("[title]")).toHaveLength(0);

    // Focus switches to editable numeric value, partial typing doesn't jump
    fireEvent.focus(input);
    expect(input.value).toBe("0");
    fireEvent.change(input, { target: { value: "5" } });
    expect(input.value).toBe("5");
    // Enter commits and clamps to min (10)
    fireEvent.keyDown(input, { key: "Enter" });
    expect(input.value).toBe("10");
    expect(container.querySelector(".fui-stepper-unit")?.textContent).toBe("KB/s");

    // Escape reverts draft cleanly
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "99" } });
    fireEvent.keyDown(input, { key: "Escape" });
    fireEvent.blur(input);
    expect(input.value).toBe("10");
  });

  it("steps with ArrowUp/ArrowDown, live modifier tooltips, and accelerated hold repeat", () => {
    vi.useFakeTimers();
    const { container } = render(<Controlled initial={100} min={0} max={10000} enableMultipliers />);
    const input = screen.getByRole("spinbutton", { name: "Bandwidth Limit" }) as HTMLInputElement;
    const incBtn = screen.getByRole("button", { name: "Increase" });
    const decBtn = screen.getByRole("button", { name: "Decrease" });

    expect(incBtn.dataset.tooltip).toBe("Increase\nHold Shift or Ctrl for larger steps");
    fireEvent.keyDown(window, { key: "Shift", shiftKey: true });
    expect(incBtn.dataset.tooltip).toBe("Increase by 10");
    expect(decBtn.dataset.tooltip).toBe("Decrease by 10");
    fireEvent.keyUp(window, { key: "Shift", shiftKey: false });
    expect(incBtn.dataset.tooltip).toBe("Increase\nHold Shift or Ctrl for larger steps");

    fireEvent.keyDown(input, { key: "ArrowUp", shiftKey: true });
    expect(input.value).toBe("110");
    fireEvent.keyDown(input, { key: "ArrowDown", ctrlKey: true });
    expect(input.value).toBe("10");

    // Hold repeat: immediate step (+1) -> 400 ms delay -> 90 ms cadence -> accelerates to 35 ms after 1.2 s
    fireEvent.pointerDown(incBtn, { button: 0 });
    expect(input.value).toBe("11");
    act(() => {
      vi.advanceTimersByTime(NUMBER_STEPPER_HOLD_DELAY_MS + NUMBER_STEPPER_HOLD_INITIAL_MS * 2);
    });
    const afterInitial = Number(input.value);
    expect(afterInitial).toBeGreaterThanOrEqual(13);

    act(() => {
      vi.advanceTimersByTime(NUMBER_STEPPER_HOLD_ACCEL_AFTER_MS + 350);
    });
    const afterAccel = Number(input.value);
    expect(afterAccel - afterInitial).toBeGreaterThan(15);

    fireEvent.pointerUp(incBtn);
    const settled = Number(input.value);
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(Number(input.value)).toBe(settled);
    expect(container.querySelectorAll("[title]")).toHaveLength(0);
  });

  it("guards hover wheel stepping during the 250 ms page-scroll cooldown", () => {
    vi.useFakeTimers();
    const { container } = render(<Controlled initial={50} min={0} max={1000} enableWheel enableMultipliers />);
    const box = container.querySelector(".fui-stepper") as HTMLElement;
    const input = screen.getByRole("spinbutton", { name: "Bandwidth Limit" }) as HTMLInputElement;

    // Trigger global scroll -> wheel within cooldown is skipped
    fireEvent.scroll(window);
    const blockedEvent = new WheelEvent("wheel", { deltaY: -100, bubbles: true, cancelable: true });
    box.dispatchEvent(blockedEvent);
    expect(blockedEvent.defaultPrevented).toBe(false);
    expect(input.value).toBe("50");

    // After cooldown settles -> wheel steps cleanly and cancels page scroll
    vi.advanceTimersByTime(NUMBER_STEPPER_SCROLL_COOLDOWN_MS + 10);
    const stepEvent = new WheelEvent("wheel", {
      deltaY: -100,
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      box.dispatchEvent(stepEvent);
    });
    expect(stepEvent.defaultPrevented).toBe(true);
    expect(input.value).toBe("60");
  });

  it("falls back to plain tooltips and ignores multipliers when enableMultipliers is false", () => {
    render(<Controlled initial={3} min={1} max={10} enableMultipliers={false} unit="" zeroLabel="" />);
    const input = screen.getByRole("spinbutton", { name: "Bandwidth Limit" }) as HTMLInputElement;
    const incBtn = screen.getByRole("button", { name: "Increase" });
    expect(incBtn.dataset.tooltip).toBe("Increase");

    fireEvent.keyDown(input, { key: "ArrowUp", shiftKey: true, ctrlKey: true });
    expect(input.value).toBe("4");
  });
});

describe("NumberStepper (Vanilla)", () => {
  it("matches React parity for keyboard stepping, zeroLabel, unit, tooltips, and zero title=", () => {
    const onChange = vi.fn();
    const stepper = createNumberStepper({
      value: 0,
      min: 0,
      max: 1000,
      size: "sm",
      unit: "MB",
      zeroLabel: "Unlimited",
      enableMultipliers: true,
      ariaLabel: "Cache Size",
      onChange,
    });
    document.body.appendChild(stepper.element);

    const input = stepper.element.querySelector("input") as HTMLInputElement;
    const incBtn = stepper.element.querySelector(".fui-stepper-btn--inc") as HTMLButtonElement;
    expect(input.value).toBe("Unlimited");
    expect(incBtn.dataset.tooltip).toBe("Increase\nHold Shift or Ctrl for larger steps");
    expect(stepper.element.querySelectorAll("[title]")).toHaveLength(0);

    fireEvent.keyDown(input, { key: "ArrowUp", shiftKey: true });
    expect(onChange).toHaveBeenCalledWith(10);
    expect(stepper.getValue()).toBe(10);
    expect(stepper.element.querySelector(".fui-stepper-unit")?.textContent).toBe("MB");

    stepper.setValue(0);
    expect(input.value).toBe("Unlimited");
    expect(stepper.element.querySelector(".fui-stepper-unit")).toBeNull();
    stepper.destroy();
  });
});

describe("Turning the wheel with Shift or Ctrl held", () => {
  // Browsers turn the wheel's movement sideways while Shift is held.
  const turns = [
    [{ deltaY: -100 }, 1],
    [{ deltaX: -100, shiftKey: true }, 10],
    [{ deltaY: -100, ctrlKey: true }, 100],
    [{ deltaX: 100, shiftKey: true }, -10],
    [{ deltaX: -100 }, 0],
  ] as const;
  const createField = (kind: "stepper" | "slider", onChange: (value: number) => void) => {
    const options = { value: 500, min: 0, max: 1000, onChange, enableWheel: true, enableMultipliers: true };
    return kind === "stepper" ? createNumberStepper(options) : createSlider({ ...options, label: "Size" });
  };

  it.each(turns)("steps by the same amounts as the arrow keys: %o", (turn, expected) => {
    resetScrollCooldown();
    const seen: Record<string, number> = { reactStepper: 0, reactSlider: 0, stepper: 0, slider: 0 };
    const note = (name: string) => (value: number) => (seen[name] = value - 500);
    const { container } = render(
      <>
        <NumberStepper value={500} min={0} max={1000} onChange={note("reactStepper")} enableWheel enableMultipliers />
        <Slider label="Size" value={500} min={0} max={1000} onChange={note("reactSlider")} />
      </>,
    );
    const plain = (["stepper", "slider"] as const).map((kind) => createField(kind, note(kind)));
    document.body.append(...plain.map(({ element }) => element));
    const roots = [container.querySelector(".fui-stepper"), container.querySelector(".fui-slider"), plain[0].element.querySelector(".fui-stepper") ?? plain[0].element, plain[1].element];
    for (const root of roots) fireEvent.wheel(root!, turn);
    expect(seen).toEqual({ reactStepper: expected, reactSlider: expected, stepper: expected, slider: expected });
    for (const field of plain) field.destroy();
  });
});
