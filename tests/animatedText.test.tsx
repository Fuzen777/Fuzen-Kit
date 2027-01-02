import { describe, expect, it } from "vitest";
import { act, render } from "@testing-library/react";
import {
  diffAnimatedNumberChars,
  planDigitRoll,
  resolveNumberDirection,
} from "../src/core/motion.js";
import { AnimatedNumber, StatusTextSwap } from "../src/react/AnimatedText.js";

describe("AnimatedNumber & StatusTextSwap (APPS-101)", () => {
  it("anchors digit diffing at the decimal point and end of integer part", () => {
    const slots = diffAnimatedNumberChars("$9.50", "$10.50");
    const changed = slots.filter((s) => s.changed).map((s) => `${s.columnKey}:${s.char}`);
    // Ones column (9->0) and new tens column (undefined->1) roll; .50 and $ stay calm.
    expect(changed).toEqual(["int-1:1", "int-0:0"]);

    const fracSlots = diffAnimatedNumberChars("12.34", "12.39");
    expect(fracSlots.filter((s) => s.changed).map((s) => s.columnKey)).toEqual(["frac-1"]);

    expect(resolveNumberDirection(10, 12)).toBe("up");
    expect(resolveNumberDirection("$12.00", "$9.50")).toBe("down");
    expect(resolveNumberDirection("idle", "ready")).toBe("up");
    expect(resolveNumberDirection(-2, -7)).toBe("up");
  });

  it("plans a roll through the digits in between", () => {
    const passes = (position: number, digit: number, direction: "up" | "down") => {
      const { digits, from, to } = planDigitRoll(position, digit, direction);
      return { digits, distance: to - from };
    };
    expect(passes(2, 7, "up")).toEqual({ digits: [2, 3, 4, 5, 6, 7], distance: 5 });
    expect(passes(8, 1, "up")).toEqual({ digits: [8, 9, 0, 1], distance: 3 });
    expect(passes(7, 2, "down")).toEqual({ digits: [2, 3, 4, 5, 6, 7], distance: -5 });
    expect(passes(1, 8, "down")).toEqual({ digits: [8, 9, 0, 1], distance: -3 });
    expect(passes(4, 4, "up").distance).toBe(0);
    // Halfway between 4 and 5, then on to 9, or back to 3.
    expect(passes(4.5, 9, "up")).toEqual({ digits: [4, 5, 6, 7, 8, 9], distance: 4.5 });
    expect(passes(4.5, 3, "down")).toEqual({ digits: [3, 4, 5], distance: -1.5 });
    // Past 9 or under 0, as read from a digit that is still rolling.
    expect(passes(12.003, 4, "up")).toEqual({ digits: [2, 3, 4], distance: 2 });
    expect(passes(-1.5, 7, "down")).toEqual({ digits: [7, 8, 9], distance: -1.5 });
  });

  it("is plain text that says its value, spaces included", () => {
    const { container, rerender } = render(<AnimatedNumber value={12.8} format={(n) => `${n} GB`} />);
    const root = container.querySelector(".fui-animated-number") as HTMLElement;
    expect(root.textContent).toBe("12.8 GB");
    rerender(<AnimatedNumber value={13.1} format={(n) => `${n} GB`} />);
    expect(root.textContent).toBe("13.1 GB");
    expect(root.getAttribute("aria-label")).toBe("13.1 GB");
  });

  it("rolls only the digits that change, the last one first, and ends as plain text", () => {
    const animations: { element: Element; delay: number; finish: () => void }[] = [];
    Object.assign(Element.prototype, {
      animate(this: Element, _frames: Keyframe[], options: KeyframeAnimationOptions) {
        const animation = { cancel: () => {}, playState: "running", onfinish: null as (() => void) | null };
        animations.push({ element: this, delay: Number(options.delay), finish: () => animation.onfinish?.() });
        return animation as unknown as Animation;
      },
    });
    try {
      const { container, rerender } = render(<AnimatedNumber value={123} format={(n) => `$${n}.00`} />);
      const root = container.querySelector(".fui-animated-number") as HTMLElement;
      expect(animations).toHaveLength(0);

      rerender(<AnimatedNumber value={149} format={(n) => `$${n}.00`} />);
      expect(root.dataset.dir).toBe("up");
      const rolling = () => [...root.querySelectorAll('[data-rolling="true"]')].map((el) => [...el.querySelectorAll("[data-digit]")].map((each) => each.getAttribute("data-digit")).join(""));
      expect(rolling()).toEqual(["234", "3456789"]);
      expect(animations.map(({ delay }) => delay)).toEqual([60, 0]);
      expect(root.textContent).toBe("$149.00");

      act(() => animations.forEach(({ finish }) => finish()));
      expect(rolling()).toEqual([]);

      rerender(<AnimatedNumber value={119} format={(n) => `$${n}.00`} />);
      expect(root.dataset.dir).toBe("down");
      expect(rolling()).toEqual(["1234"]);
    } finally {
      Reflect.deleteProperty(Element.prototype, "animate");
    }
  });

  it("renders React StatusTextSwap without animating initial mount and swaps on change", () => {
    const { container, rerender } = render(<StatusTextSwap text="Queued" />);
    const initial = container.querySelector(".fui-status-swap-text") as HTMLElement;
    expect(initial.textContent).toBe("Queued");
    expect(initial.classList.contains("fui-status-swap-text--enter")).toBe(false);

    rerender(<StatusTextSwap text="Downloading" />);
    const swapped = container.querySelector(".fui-status-swap-text") as HTMLElement;
    expect(swapped.textContent).toBe("Downloading");
    expect(swapped.classList.contains("fui-status-swap-text--enter")).toBe(true);
  });
});
