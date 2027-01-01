import fs from "node:fs";
import path from "node:path";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CommandPalette } from "../src/react/CommandPalette.js";
import { ToggleSwitch } from "../src/react/ToggleSwitch.js";
import { createToggleSwitch } from "../src/vanilla/primitives.js";

const css = fs.readFileSync(path.resolve("src/styles/styles.css"), "utf8");

describe("ToggleSwitch", () => {
  it.each(["Sync Folder", "Keeps both copies the same."])("has the keyboard after a click on “%s”", (text) => {
    const onChange = vi.fn();
    render(<ToggleSwitch checked={false} onChange={onChange} label="Sync Folder" description="Keeps both copies the same." />);
    fireEvent.click(screen.getByText(text));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(screen.getByRole("switch"));
  });

  it("does the same without React", () => {
    const { element } = createToggleSwitch({ label: "Dark Mode", checked: false, onChange: vi.fn() });
    document.body.append(element);
    fireEvent.click(element.querySelector(".fui-switch-label")!);
    expect(document.activeElement).toBe(element.querySelector("[role='switch']"));
    element.remove();
  });

  it("leaves the keyboard where it is when it is disabled", () => {
    const onChange = vi.fn();
    render(<ToggleSwitch checked={false} onChange={onChange} label="Sync Folder" disabled />);
    fireEvent.click(screen.getByText("Sync Folder"));
    expect(onChange).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(document.body);
  });
});

describe("CommandPalette with many rows", () => {
  it("draws only the two rows that change when the selection moves", () => {
    const drawn: string[] = [];
    const Meta = ({ id }: { id: string }) => {
      drawn.push(id);
      return <>{id}</>;
    };
    // A new element each time it is asked for, so a row that is drawn again shows up here.
    const items = Array.from({ length: 60 }, (_, index) => {
      const id = `row-${index}`;
      return { id, label: id, group: `Group ${Math.floor(index / 20)}`, onRun: vi.fn(), get meta() { return <Meta id={id} />; } };
    });
    render(<CommandPalette open onClose={vi.fn()} items={items} />);
    drawn.length = 0;
    const field = screen.getByRole("combobox");
    fireEvent.keyDown(field, { key: "ArrowDown" });
    expect([...new Set(drawn)].sort()).toEqual(["row-0", "row-1"]);
    expect(screen.getByRole("option", { selected: true }).getAttribute("data-index")).toBe("1");
    fireEvent.keyDown(field, { key: "Enter" });
    expect(items[1].onRun).toHaveBeenCalledTimes(1);
  });

  it("points at and runs the latest rows after the list changes", () => {
    const [first, second] = [vi.fn(), vi.fn()];
    const onClose = vi.fn();
    const { rerender } = render(<CommandPalette open onClose={vi.fn()} items={[{ id: "a", label: "Alpha", onRun: first }]} />);
    rerender(<CommandPalette open onClose={onClose} items={[{ id: "a", label: "Alpha", onRun: second }]} />);
    fireEvent.click(screen.getByRole("option"));
    expect([first.mock.calls.length, second.mock.calls.length, onClose.mock.calls.length]).toEqual([0, 1, 1]);
  });
});

describe("Frosted glass", () => {
  it("has one spelling of the blur, because a build keeps only the last one and Edge ignores the older", () => {
    expect(css).not.toContain("-webkit-backdrop-filter");
  });

  it.each([".fui-menu {", ".fui-tooltip {", ".fui-hover-card {"])("blurs on a solid page in a see-through window: %s", (selector) => {
    const start = css.search(new RegExp(`^${selector.replace(/[.{]/g, "\\$&")}`, "m"));
    expect(css.slice(start, css.indexOf("}", start))).toMatch(/backdrop-filter: blur[^;]* var\(--fui-glass-base,\);/);
  });
});
