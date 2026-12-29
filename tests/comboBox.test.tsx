import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  addUniqueComboValue,
  canCreateCustomComboValue,
  filterComboBoxOptions,
  findComboBoxGhostMatch,
  resolveComboBoxDisplayLabel,
  type ComboBoxOption,
} from "../src/core/primitives.js";
import { ComboBox, MultiComboBox } from "../src/react/index.js";
import { createComboBox, createMultiComboBox } from "../src/vanilla/index.js";

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

const PROFILE_OPTIONS: readonly ComboBoxOption[] = [
  {
    value: "flac",
    label: "FLAC Lossless",
    description: "48 kHz · 24-bit archive",
    group: "Recent",
  },
  {
    value: "opus",
    label: "Opus 192 kbps",
    description: "Mobile sync",
    group: "Recent",
  },
  {
    value: "mp3",
    label: "MP3 320 kbps",
    description: "Legacy compatibility",
    group: "Presets",
  },
  {
    value: "aac",
    label: "AAC Disabled",
    disabled: true,
    group: "Presets",
  },
];

describe("ComboBox core helpers", () => {
  it("resolves option labels and preserves custom values", () => {
    expect(resolveComboBoxDisplayLabel(PROFILE_OPTIONS, "flac")).toBe("FLAC Lossless");
    expect(resolveComboBoxDisplayLabel(PROFILE_OPTIONS, "WAV 24-bit")).toBe("WAV 24-bit");
    expect(resolveComboBoxDisplayLabel(PROFILE_OPTIONS, null)).toBe("");
  });

  it("shows full options until filterActive is true, then filters across label, description, and group", () => {
    expect(filterComboBoxOptions(PROFILE_OPTIONS, "FLAC Lossless", false)).toHaveLength(4);
    expect(filterComboBoxOptions(PROFILE_OPTIONS, "mobile", true).map((o) => o.value)).toEqual([
      "opus",
    ]);
    expect(filterComboBoxOptions(PROFILE_OPTIONS, "presets", true).map((o) => o.value)).toEqual([
      "mp3",
      "aac",
    ]);
  });

  it("finds 2D inline ghost prefix matches while skipping disabled and excluded options", () => {
    expect(findComboBoxGhostMatch(PROFILE_OPTIONS, "fl", false)).toBeNull();
    const match = findComboBoxGhostMatch(PROFILE_OPTIONS, "fl", true);
    expect(match?.option.value).toBe("flac");
    expect(match?.rest).toBe("AC Lossless");

    expect(findComboBoxGhostMatch(PROFILE_OPTIONS, "aa", true)).toBeNull();
    expect(findComboBoxGhostMatch(PROFILE_OPTIONS, "fl", true, ["flac"])).toBeNull();
  });

  it("guards custom value creation and deduplicates multi-value tags case-insensitively", () => {
    expect(canCreateCustomComboValue(PROFILE_OPTIONS, "WAV 24-bit", false)).toBe(false);
    expect(canCreateCustomComboValue(PROFILE_OPTIONS, "WAV 24-bit", true)).toBe(true);
    expect(canCreateCustomComboValue(PROFILE_OPTIONS, "flac lossless", true)).toBe(false);
    expect(canCreateCustomComboValue(PROFILE_OPTIONS, "custom-tag", true, ["Custom-Tag"])).toBe(
      false,
    );

    expect(addUniqueComboValue(["design"], "  Fuzen-Kit  ")).toEqual(["design", "Fuzen-Kit"]);
    expect(addUniqueComboValue(["design"], "DESIGN")).toEqual(["design"]);
  });
});

describe("React ComboBox", () => {
  it("opens full preset list on focus/chevron even with a selected value, supports 2D Tab ghost accept, and groups options", () => {
    const onChange = vi.fn();
    render(
      <ComboBox
        ariaLabel="Audio Profile"
        options={PROFILE_OPTIONS}
        value="opus"
        onChange={onChange}
      />,
    );

    const input = screen.getByRole("combobox", { name: "Audio Profile" }) as HTMLInputElement;
    expect(input.value).toBe("Opus 192 kbps");

    // Focus opens full list without filtering by "Opus 192 kbps"
    fireEvent.focus(input);
    expect(screen.getAllByRole("option")).toHaveLength(4);
    expect(screen.getByText("Recent")).toBeInTheDocument();
    expect(screen.getByText("Presets")).toBeInTheDocument();

    // Typing activates filtering + 2D inline ghost completion
    fireEvent.change(input, { target: { value: "fl" } });
    expect(screen.getAllByRole("option")).toHaveLength(1);
    expect(document.querySelector(".fui-combobox-ghost-rest")).toHaveTextContent("AC Lossless");

    // Tab accepts ghost text inline, Enter commits option
    fireEvent.keyDown(input, { key: "Tab" });
    expect(input.value).toBe("FLAC Lossless");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith("flac");
    expect(document.querySelector('.fui-select-menu:not([data-closing="true"])')).toBeNull();
    expect(document.querySelector('[role="listbox"]')).toBeNull();
    expect(document.querySelector("[title]")).toBeNull();
  });

  it("reverts unmatched typed text on Escape and blur in strict mode (allowCustom=false)", () => {
    const onChange = vi.fn();
    render(
      <ComboBox
        ariaLabel="Strict Profile"
        options={PROFILE_OPTIONS}
        value="flac"
        allowCustom={false}
        onChange={onChange}
      />,
    );

    const input = screen.getByRole("combobox", { name: "Strict Profile" }) as HTMLInputElement;
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "does-not-exist" } });
    expect(screen.getByText("No matching options")).toBeInTheDocument();

    fireEvent.keyDown(input, { key: "Escape" });
    expect(input.value).toBe("FLAC Lossless");
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "still-invalid" } });
    fireEvent.blur(input);
    expect(input.value).toBe("FLAC Lossless");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("supports custom value creation via bottom row / Enter and inline clear button", () => {
    const onChange = vi.fn();
    const onClear = vi.fn();
    render(
      <ComboBox
        ariaLabel="Custom Profile"
        options={PROFILE_OPTIONS}
        value="flac"
        allowCustom
        onChange={onChange}
        onClear={onClear}
      />,
    );

    const input = screen.getByRole("combobox", { name: "Custom Profile" }) as HTMLInputElement;
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "WAV 24-bit" } });

    const createBtn = screen.getByRole("button", { name: /Use custom/ });
    expect(createBtn).toHaveTextContent("“WAV 24-bit”");
    fireEvent.click(createBtn);
    expect(onChange).toHaveBeenCalledWith("WAV 24-bit");

    fireEvent.click(screen.getByRole("button", { name: "Clear Value" }));
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(document.querySelector("[title]")).toBeNull();
  });
});

describe("React MultiComboBox", () => {
  it("renders 3C chip tray below by default, toggles while keeping popover open, and adds custom tags without duplicates", () => {
    const onChange = vi.fn();
    render(
      <MultiComboBox
        ariaLabel="Tags"
        options={PROFILE_OPTIONS}
        values={["flac"]}
        allowCustom
        onChange={onChange}
      />,
    );

    // 3C default: chips sit in tray below the single-line well
    const tray = document.querySelector(".fui-combobox-chip-tray");
    expect(tray).not.toBeNull();
    expect(tray?.textContent).toContain("FLAC Lossless");

    const input = screen.getByRole("combobox", { name: "Tags" });
    fireEvent.focus(input);
    fireEvent.click(screen.getByRole("option", { name: /Opus 192 kbps/ }));
    expect(onChange).toHaveBeenCalledWith(["flac", "opus"]);
    // Popover stays open for rapid multi-tagging
    expect(document.querySelector(".fui-select-menu")).not.toBeNull();

    fireEvent.change(input, { target: { value: "ambient" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith(["flac", "ambient"]);
    expect(document.querySelector("[title]")).toBeNull();
  });

  it("supports 3A inline chipPlacement with Backspace removal", () => {
    const onChange = vi.fn();
    render(
      <MultiComboBox
        ariaLabel="Inline Tags"
        options={PROFILE_OPTIONS}
        values={["flac", "opus"]}
        chipPlacement="inline"
        onChange={onChange}
      />,
    );

    expect(document.querySelector(".fui-combobox-chip-tray")).toBeNull();
    const chipWell = document.querySelector(".fui-combobox-chip-well");
    expect(chipWell?.querySelectorAll(".fui-combobox-chip")).toHaveLength(2);

    const input = screen.getByRole("combobox", { name: "Inline Tags" });
    fireEvent.keyDown(input, { key: "Backspace" });
    expect(onChange).toHaveBeenCalledWith(["flac"]);
  });
});

describe("Vanilla createComboBox & createMultiComboBox", () => {
  it("handles full-list open, 2D ghost Tab accept, strict revert, custom create, and destroy", () => {
    const onChange = vi.fn();
    const combo = createComboBox({
      ariaLabel: "Vanilla Profile",
      options: PROFILE_OPTIONS,
      value: "opus",
      allowCustom: false,
      onChange,
    });
    document.body.appendChild(combo.element);

    const input = combo.element.querySelector("input") as HTMLInputElement;
    expect(input.value).toBe("Opus 192 kbps");

    fireEvent.focus(input);
    expect(document.querySelectorAll('[role="option"]')).toHaveLength(4);

    // Ghost Tab + Enter
    input.value = "fl";
    fireEvent.input(input);
    expect(combo.element.querySelector(".fui-combobox-ghost-rest")?.textContent).toBe(
      "AC Lossless",
    );
    fireEvent.keyDown(input, { key: "Tab" });
    expect(input.value).toBe("FLAC Lossless");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith("flac");
    expect(combo.getValue()).toBe("flac");

    // Strict revert on Escape
    fireEvent.focus(input);
    input.value = "nope";
    fireEvent.input(input);
    fireEvent.keyDown(input, { key: "Escape" });
    expect(input.value).toBe("FLAC Lossless");

    // Enable allowCustom and commit custom value
    combo.update({ allowCustom: true });
    fireEvent.focus(input);
    input.value = "DSD 64";
    fireEvent.input(input);
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith("DSD 64");
    expect(combo.getValue()).toBe("DSD 64");
    expect(document.querySelector("[title]")).toBeNull();

    combo.destroy();
    expect(document.querySelector(".fui-select-menu")).toBeNull();
  });

  it("handles MultiComboBox 3C below tray, switching to 3A inline, Backspace, and custom tags", () => {
    const onChange = vi.fn();
    const multi = createMultiComboBox({
      ariaLabel: "Vanilla Tags",
      options: PROFILE_OPTIONS,
      values: ["flac"],
      allowCustom: true,
      onChange,
    });
    document.body.appendChild(multi.element);

    expect(multi.element.querySelectorAll(".fui-combobox-chip-tray .fui-combobox-chip")).toHaveLength(
      1,
    );

    const input = multi.element.querySelector("input") as HTMLInputElement;
    fireEvent.focus(input);
    const opusOpt = Array.from(document.querySelectorAll('[role="option"]')).find((el) =>
      el.textContent?.includes("Opus 192 kbps"),
    ) as HTMLButtonElement;
    fireEvent.click(opusOpt);
    expect(multi.getValues()).toEqual(["flac", "opus"]);
    expect(document.querySelector(".fui-select-menu")).not.toBeNull();

    // Switch to 3A inline and remove last chip via Backspace
    multi.update({ chipPlacement: "inline" });
    expect(multi.element.querySelectorAll(".fui-combobox-chip-well .fui-combobox-chip")).toHaveLength(
      2,
    );
    fireEvent.keyDown(input, { key: "Backspace" });
    expect(multi.getValues()).toEqual(["flac"]);

    // Add custom tag via Enter
    input.value = "retro";
    fireEvent.input(input);
    fireEvent.keyDown(input, { key: "Enter" });
    expect(multi.getValues()).toEqual(["flac", "retro"]);
    expect(document.querySelector("[title]")).toBeNull();

    multi.destroy();
    expect(document.querySelector(".fui-select-menu")).toBeNull();
  });
});
