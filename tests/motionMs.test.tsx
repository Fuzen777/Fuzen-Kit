import fs from "node:fs";
import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getModalExitMs, MODAL_EXIT_MS, SHEET_EXIT_MS } from "../src/core/modal.js";
import { MOTION_MS } from "../src/core/motionMs.js";
import { CHIP_EXIT_MS, keepLeavingChips } from "../src/core/primitives.js";
import { attachTooltipHost } from "../src/core/tooltip.js";
import { MultiComboBox } from "../src/react/index.js";

const css = fs.readFileSync("src/styles/styles.css", "utf8");

describe("The lengths of animations (APPS-215)", () => {
  it("are the same in the styles and in the code that waits for them", () => {
    const inStyles = Object.fromEntries([...css.matchAll(/^\s*--fui-motion-([a-z-]+): (\d+)ms;/gm)].map((match) => [match[1], Number(match[2])]));
    expect(inStyles).toEqual(MOTION_MS);
  });

  it("only uses lengths that exist", () => {
    const used = new Set([...css.matchAll(/var\(--fui-motion-([a-z-]+)\)/g)].map((match) => match[1]!));
    expect([...used].filter((name) => !(name in MOTION_MS))).toEqual([]);
  });

  it("gives a sheet on a phone the time to slide out", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("max-width: 639px") }));
    expect(getModalExitMs(true)).toBe(SHEET_EXIT_MS);
    expect(getModalExitMs(false)).toBe(MODAL_EXIT_MS);
    vi.unstubAllGlobals();
  });
});

describe("A tooltip that leaves", () => {
  it("fades out, and not before it was ever shown", () => {
    const button = document.createElement("button");
    button.dataset.tooltip = "Show in Folder";
    document.body.append(button);
    const detach = attachTooltipHost();
    const tip = document.querySelector<HTMLElement>(".fui-tooltip")!;
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(tip.dataset.leaving).toBeUndefined();
    vi.useFakeTimers();
    button.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    vi.advanceTimersByTime(600);
    expect(tip.dataset.visible).toBe("true");
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(tip.dataset.visible).toBe("false");
    expect(tip.dataset.leaving).toBe("true");

    document.documentElement.dataset.fuiReducedMotion = "true";
    button.dispatchEvent(new MouseEvent("mouseout", { bubbles: true }));
    button.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    vi.advanceTimersByTime(600);
    expect(tip.dataset.visible).toBe("true");
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(tip.dataset.visible).toBe("false");
    expect(tip.dataset.leaving).toBeUndefined();
    delete document.documentElement.dataset.fuiReducedMotion;
    vi.useRealTimers();
    detach();
    button.remove();
  });
});

describe("A removed chip (APPS-218)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("keeps its place among the others", () => {
    expect(keepLeavingChips(["a", "b", "c", "d"], ["a", "c", "d"])).toEqual(["a", "b", "c", "d"]);
    expect(keepLeavingChips(["a", "b", "c", "d"], ["d"])).toEqual(["a", "b", "c", "d"]);
    expect(keepLeavingChips(["a", "b"], ["b", "new"])).toEqual(["a", "b", "new"]);
    expect(keepLeavingChips(["a", "b"], [])).toEqual(["a", "b"]);
    expect(keepLeavingChips(["a", "b", "c"], ["c", "a"])).toEqual(["c", "a", "b"]);
  });

  it("leaves from there, comes back if it is picked again, and is gone in the end", () => {
    const options = ["Ambient", "Live", "Piano", "Winter"].map((value) => ({ value, label: value }));
    const tags = (values: string[]) => <MultiComboBox options={options} values={values} onChange={() => {}} />;
    const { container, rerender } = render(tags(["Ambient", "Live", "Piano", "Winter"]));
    const shown = () => [...container.querySelectorAll<HTMLElement>(".fui-chip-slot")].map((chip) => (chip.dataset.leaving ? `(${chip.textContent})` : chip.textContent));
    rerender(tags(["Ambient", "Piano", "Winter"]));
    expect(shown()).toEqual(["Ambient", "(Live)", "Piano", "Winter"]);
    act(() => void vi.advanceTimersByTime(100));
    rerender(tags(["Ambient", "Piano"]));
    expect(shown()).toEqual(["Ambient", "(Live)", "Piano", "(Winter)"]);
    rerender(tags(["Ambient", "Piano", "Winter"]));
    act(() => void vi.advanceTimersByTime(CHIP_EXIT_MS));
    expect(shown()).toEqual(["Ambient", "Piano", "Winter"]);
  });
});
