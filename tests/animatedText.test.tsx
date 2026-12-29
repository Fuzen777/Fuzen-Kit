import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import {
  diffAnimatedNumberChars,
  resolveNumberDirection,
} from "../src/core/motion.js";
import { AnimatedNumber, StatusTextSwap } from "../src/react/AnimatedText.js";
import {
  createAnimatedNumber,
  createStatusTextSwap,
} from "../src/vanilla/animatedText.js";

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
  });

  it("renders React AnimatedNumber with readable aria-label, aria-hidden spans, and direction", () => {
    const { container, rerender } = render(
      <AnimatedNumber value={123} format={(n) => `$${n}.00`} />,
    );
    const root = container.querySelector(".fui-animated-number") as HTMLElement;
    expect(root.getAttribute("aria-label")).toBe("$123.00");
    expect(root.querySelectorAll('[aria-hidden="true"]').length).toBe("$123.00".length);
    expect(root.querySelectorAll(".fui-animated-digit--roll")).toHaveLength(0);

    rerender(<AnimatedNumber value={129} format={(n) => `$${n}.00`} />);
    expect(root.getAttribute("aria-label")).toBe("$129.00");
    expect(root.dataset.dir).toBe("up");
    const rolledUp = Array.from(root.querySelectorAll(".fui-animated-digit--roll")).map(
      (el) => el.textContent,
    );
    expect(rolledUp).toEqual(["9"]);

    rerender(<AnimatedNumber value={119} format={(n) => `$${n}.00`} />);
    expect(root.dataset.dir).toBe("down");
    const rolledDown = Array.from(root.querySelectorAll(".fui-animated-digit--roll")).map(
      (el) => `${el.getAttribute("data-column")}:${el.textContent}`,
    );
    expect(rolledDown).toEqual(["int-1:1"]);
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

  it("supports Vanilla createAnimatedNumber and createStatusTextSwap", () => {
    const num = createAnimatedNumber({ value: 100 });
    document.body.appendChild(num.el);
    expect(num.el.getAttribute("aria-label")).toBe("100");
    expect(num.el.querySelectorAll(".fui-animated-digit--roll")).toHaveLength(0);

    num.update(95);
    expect(num.el.getAttribute("aria-label")).toBe("95");
    expect(num.el.dataset.dir).toBe("down");
    expect(num.el.querySelectorAll(".fui-animated-digit--roll").length).toBe(2);
    num.destroy();

    const status = createStatusTextSwap({ text: "Idle" });
    document.body.appendChild(status.el);
    status.setText("Saved");
    expect(status.el.textContent).toBe("Saved");
    expect(
      status.el.querySelector(".fui-status-swap-text--enter")?.textContent,
    ).toBe("Saved");
    status.destroy();
  });
});
