import fs from "node:fs";
import path from "node:path";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { attachTooltipHost } from "../src/core/tooltip.js";
import { CHIP_EXIT_MS, OVERLAY_EXIT_MS } from "../src/core/primitives.js";
import {
  Button,
  ColorPickerPopover,
  CopyButton,
  Input,
  MultiComboBox,
  Select,
  Textarea,
} from "../src/react/index.js";
import {
  createButton,
  createCopyButton,
  createInput,
  createMultiComboBox,
  createSelect,
} from "../src/vanilla/index.js";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  document.body.innerHTML = "";
});

describe("Motion Round 1 micro-interactions (APPS-100)", () => {
  it("retains Select portal with data-closing for 110 ms and removes immediately on destroy", () => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    render(
      <Select
        ariaLabel="Format"
        options={[
          { value: "flac", label: "FLAC" },
          { value: "mp3", label: "MP3" },
        ]}
        value="flac"
        onChange={onChange}
      />,
    );

    fireEvent.click(screen.getByRole("combobox", { name: "Format" }));
    expect(document.querySelector(".fui-select-menu")).not.toBeNull();
    fireEvent.pointerDown(document.body);

    const closing = document.querySelector<HTMLElement>(".fui-select-menu");
    expect(closing?.dataset.closing).toBe("true");
    expect(closing?.getAttribute("aria-hidden")).toBe("true");
    expect(screen.queryByRole("listbox")).toBeNull();

    act(() => {
      vi.advanceTimersByTime(OVERLAY_EXIT_MS);
    });
    expect(document.querySelector(".fui-select-menu")).toBeNull();

    const vanillaSel = createSelect({
      ariaLabel: "Mode",
      options: [{ value: "a", label: "Alpha" }],
      value: "a",
      onChange: vi.fn(),
    });
    document.body.appendChild(vanillaSel.element);
    vanillaSel.open();
    vanillaSel.close();
    expect(document.querySelector<HTMLElement>(".fui-select-menu")?.dataset.closing).toBe("true");
    vanillaSel.destroy();
    expect(document.querySelector(".fui-select-menu")).toBeNull();
  });

  it("supports optional controlled open exit animation on ColorPickerPopover", () => {
    vi.useFakeTimers();
    const anchor = document.createElement("button");
    document.body.appendChild(anchor);
    const { rerender } = render(
      <ColorPickerPopover
        open
        anchor={anchor}
        value="#155dfc"
        onPreview={vi.fn()}
        onCommit={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    rerender(
      <ColorPickerPopover
        open={false}
        anchor={anchor}
        value="#155dfc"
        onPreview={vi.fn()}
        onCommit={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.querySelector<HTMLElement>(".fui-color-picker")?.dataset.closing).toBe("true");

    act(() => {
      vi.advanceTimersByTime(OVERLAY_EXIT_MS);
    });
    expect(document.querySelector(".fui-color-picker")).toBeNull();
  });

  it("glides tooltip across nearby siblings and pops fresh on distant jumps", () => {
    vi.useFakeTimers();
    const toolbar = document.createElement("div");
    toolbar.setAttribute("role", "toolbar");
    const btnA = document.createElement("button");
    btnA.dataset.tooltip = "Bold";
    const btnB = document.createElement("button");
    btnB.dataset.tooltip = "Italic";
    toolbar.append(btnA, btnB);
    const farBtn = document.createElement("button");
    farBtn.dataset.tooltip = "Settings";
    document.body.append(toolbar, farBtn);

    btnA.getBoundingClientRect = () => ({ left: 40, top: 20, bottom: 50, width: 30, height: 30 }) as DOMRect;
    btnB.getBoundingClientRect = () => ({ left: 80, top: 20, bottom: 50, width: 30, height: 30 }) as DOMRect;
    farBtn.getBoundingClientRect = () => ({ left: 900, top: 600, bottom: 630, width: 30, height: 30 }) as DOMRect;

    const detach = attachTooltipHost();
    const tip = document.querySelector<HTMLElement>(".fui-tooltip")!;
    tip.getBoundingClientRect = () => ({ width: 80, height: 28 }) as DOMRect;

    btnA.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    vi.advanceTimersByTime(500);
    expect(tip.dataset.pop).toBe("true");
    expect(tip.dataset.glide).toBeUndefined();

    btnA.dispatchEvent(new MouseEvent("mouseout", { bubbles: true }));
    btnB.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    expect(tip.dataset.glide).toBe("true");

    btnB.dispatchEvent(new MouseEvent("mouseout", { bubbles: true }));
    farBtn.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    expect(tip.dataset.glide).toBeUndefined();
    expect(tip.dataset.pop).toBe("true");

    detach();
  });

  it("retains leaving MultiComboBox tags for 175 ms with .fui-chip-slot dissolve", () => {
    vi.useFakeTimers();
    const options = [
      { value: "rock", label: "Rock" },
      { value: "jazz", label: "Jazz" },
    ];
    const { rerender } = render(
      <MultiComboBox options={options} values={["rock", "jazz"]} onChange={vi.fn()} />,
    );
    expect(document.querySelectorAll(".fui-chip-slot")).toHaveLength(2);

    rerender(<MultiComboBox options={options} values={["rock"]} onChange={vi.fn()} />);
    expect(document.querySelectorAll('.fui-chip-slot[data-leaving="true"]')).toHaveLength(1);

    act(() => {
      vi.advanceTimersByTime(CHIP_EXIT_MS);
    });
    expect(document.querySelectorAll(".fui-chip-slot")).toHaveLength(1);

    const vanilla = createMultiComboBox({
      options,
      values: ["rock", "jazz"],
      onChange: vi.fn(),
    });
    document.body.appendChild(vanilla.element);
    vanilla.setValues(["rock"]);
    expect(vanilla.element.querySelectorAll('.fui-chip-slot[data-leaving="true"]')).toHaveLength(1);
    act(() => {
      vi.advanceTimersByTime(CHIP_EXIT_MS);
    });
    expect(vanilla.element.querySelectorAll(".fui-chip-slot")).toHaveLength(1);
    vanilla.destroy();
  });

  it("keeps pre-selected MultiComboBox chips static on mount and animates only newly added/removed chips (APPS-138)", () => {
    vi.useFakeTimers();
    const css = fs.readFileSync(path.resolve("src/styles/styles.css"), "utf8");
    expect(css).toContain("animation: fui-chip-slot-grow 185ms var(--fui-ease-surface) backwards;");
    expect(css).toContain("animation: fui-chip-blur-in 195ms var(--fui-ease-surface) backwards;");
    expect(css).toContain('.fui-chip-slot[data-initial="true"]');
    expect(css).toMatch(/@keyframes fui-chip-blur-in\s*\{[\s\S]*?filter:\s*none;/);

    const options = [
      { value: "rock", label: "Rock" },
      { value: "jazz", label: "Jazz" },
      { value: "ambient", label: "Ambient" },
    ];
    const { rerender } = render(
      <MultiComboBox options={options} values={["rock", "jazz"]} onChange={vi.fn()} />,
    );
    const getSlots = () => Array.from(document.querySelectorAll<HTMLElement>(".fui-chip-slot"));
    expect(getSlots().map((el) => el.dataset.initial)).toEqual(["true", "true"]);

    // Adding a tag animates only the new tag
    rerender(<MultiComboBox options={options} values={["rock", "jazz", "ambient"]} onChange={vi.fn()} />);
    expect(getSlots().map((el) => el.dataset.initial)).toEqual(["true", "true", undefined]);

    // Removing an initial tag animates it out; re-adding it later animates it in
    rerender(<MultiComboBox options={options} values={["rock", "ambient"]} onChange={vi.fn()} />);
    const leaving = document.querySelector<HTMLElement>('.fui-chip-slot[data-leaving="true"]');
    expect(leaving?.dataset.initial).toBeUndefined();
    act(() => {
      vi.advanceTimersByTime(CHIP_EXIT_MS);
    });
    rerender(<MultiComboBox options={options} values={["rock", "ambient", "jazz"]} onChange={vi.fn()} />);
    expect(getSlots().map((el) => el.dataset.initial)).toEqual(["true", undefined, undefined]);

    // Vanilla parity
    const vanilla = createMultiComboBox({
      options,
      values: ["rock", "jazz"],
      onChange: vi.fn(),
    });
    document.body.appendChild(vanilla.element);
    const vSlots = () => Array.from(vanilla.element.querySelectorAll<HTMLElement>(".fui-chip-slot"));
    expect(vSlots().map((el) => el.dataset.initial)).toEqual(["true", "true"]);
    vanilla.setValues(["rock", "jazz", "ambient"]);
    expect(vSlots().map((el) => el.dataset.initial)).toEqual(["true", "true", undefined]);
    // Subsequent re-render keeps already-displayed chip static
    vanilla.update({ placeholder: "Search…" });
    expect(vSlots().map((el) => el.dataset.initial)).toEqual(["true", "true", "true"]);
    // Removing and re-adding animates again
    vanilla.setValues(["rock", "ambient"]);
    act(() => {
      vi.advanceTimersByTime(CHIP_EXIT_MS);
    });
    vanilla.setValues(["rock", "ambient", "jazz"]);
    expect(vSlots().map((el) => el.dataset.initial)).toEqual(["true", "true", undefined]);
    vanilla.destroy();
  });

  it("supports Button confirmed state and CopyButton blur-rotate check without flashing on failure", async () => {
    vi.useFakeTimers();
    const { rerender } = render(
      <Button variant="primary" status="loading" confirmedLabel="Saved">
        Save Changes
      </Button>,
    );
    const saveBtn = screen.getByRole("button", { name: "Save Changes" });
    expect(saveBtn.dataset.status).toBe("loading");
    expect(saveBtn.querySelector(".fui-btn-spinner")).not.toBeNull();

    rerender(
      <Button variant="primary" status="confirmed" confirmedLabel="Saved">
        Save Changes
      </Button>,
    );
    expect(saveBtn.dataset.status).toBe("confirmed");
    expect(saveBtn.querySelector(".fui-btn-confirmed .fui-draw-check-path")).not.toBeNull();

    const vBtn = createButton({ label: "Apply", status: "confirmed", confirmedLabel: "Applied" });
    expect(vBtn.element.dataset.status).toBe("confirmed");
    vBtn.destroy();

    const failCopy = vi.fn().mockReturnValue(false);
    render(<CopyButton label="Copy ID" onCopy={failCopy} />);
    const copyBtn = screen.getByRole("button", { name: "Copy ID" });
    await act(async () => {
      fireEvent.click(copyBtn);
      await Promise.resolve();
    });
    expect(copyBtn.dataset.copied).toBeUndefined();

    const vCopy = createCopyButton({ onCopy: () => true, resetMs: 500 });
    document.body.appendChild(vCopy.element);
    await act(async () => {
      vCopy.element.click();
      await Promise.resolve();
    });
    expect(vCopy.element.dataset.copied).toBe("true");
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(vCopy.element.dataset.copied).toBeUndefined();
    vCopy.destroy();
  });

  it("triggers tight micro-shake via React shakeKey and Vanilla .shake()", () => {
    vi.useFakeTimers();
    const { rerender } = render(<Input aria-label="Name" invalid shakeKey={0} />);
    const wrap = document.querySelector<HTMLElement>(".fui-input-wrap")!;
    expect(wrap.classList.contains("fui-shake")).toBe(false);

    rerender(<Input aria-label="Name" invalid shakeKey={1} />);
    expect(wrap.classList.contains("fui-shake")).toBe(true);
    act(() => {
      vi.advanceTimersByTime(280);
    });
    expect(wrap.classList.contains("fui-shake")).toBe(false);

    const { rerender: rerenderArea } = render(<Textarea aria-label="Bio" shakeKey={0} />);
    const areaWrap = screen.getByRole("textbox", { name: "Bio" }).closest<HTMLElement>(".fui-textarea-wrap")!;
    rerenderArea(<Textarea aria-label="Bio" shakeKey={1} />);
    expect(areaWrap.classList.contains("fui-shake")).toBe(true);

    const vInput = createInput({ ariaLabel: "Code" });
    document.body.appendChild(vInput.element);
    vInput.shake();
    expect(vInput.element.classList.contains("fui-shake")).toBe(true);
    vInput.destroy();
  });
});
