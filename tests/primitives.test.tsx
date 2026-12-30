import fs from "node:fs";
import path from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  computeSelectMenuPosition,
  filterSelectOptions,
  findTypeaheadMatch,
  getButtonClassName,
  getEdgeEnabledIndex,
  getNextEnabledIndex,
} from "../src/core/primitives.js";
import {
  Button,
  Field,
  Input,
  RadioCardGroup,
  SegmentedControl,
  Select,
  StickySaveBar,
  Textarea,
  ToggleSwitch,
} from "../src/react/index.js";
import {
  createButton,
  createInput,
  createRadioCardGroup,
  createSegmentedControl,
  createSelect,
  createStickySaveBar,
  createToggleSwitch,
} from "../src/vanilla/index.js";

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("primitives core helpers", () => {
  it("builds Button class names for variants, sizes, and active state", () => {
    expect(getButtonClassName({ variant: "primary", size: "md" })).toBe("fui-btn fui-btn-primary");
    expect(getButtonClassName({ variant: "boxless", size: "sm", active: true })).toBe(
      "fui-btn fui-btn-boxless fui-btn-sm fui-btn-active",
    );
    expect(getButtonClassName({ variant: "success", size: "sm" })).toBe("fui-btn fui-btn-success fui-btn-sm");
    expect(getButtonClassName({ variant: "danger", size: "icon-md", className: "custom" })).toBe(
      "fui-btn fui-btn-danger fui-btn-icon-md custom",
    );
    expect(getButtonClassName({ variant: "ghost", size: "icon-bare" })).toBe(
      "fui-btn fui-btn-ghost fui-btn-icon-bare",
    );
  });

  it("navigates enabled options circularly and finds edge indexes", () => {
    const opts = [
      { value: "a", disabled: true },
      { value: "b" },
      { value: "c", disabled: true },
      { value: "d" },
    ];
    expect(getEdgeEnabledIndex(opts, "first")).toBe(1);
    expect(getEdgeEnabledIndex(opts, "last")).toBe(3);
    expect(getNextEnabledIndex(opts, 1, 1)).toBe(3);
    expect(getNextEnabledIndex(opts, 3, 1)).toBe(1);
    expect(getNextEnabledIndex(opts, 1, -1)).toBe(3);
    expect(getNextEnabledIndex([{ disabled: true }], 0, 1)).toBe(-1);
  });

  it("filters Select options across label and description and matches typeahead", () => {
    const opts = [
      { value: "def", label: "System Default", description: "Realtek USB" },
      { value: "pro", label: "Focusrite Scarlett", description: "ASIO studio" },
      { value: "bt", label: "Sony WH-1000XM5", description: "Bluetooth", disabled: true },
    ];
    expect(filterSelectOptions(opts, "asio").map((o) => o.value)).toEqual(["pro"]);
    expect(filterSelectOptions(opts, "system").map((o) => o.value)).toEqual(["def"]);
    expect(filterSelectOptions(opts, "  ").length).toBe(3);
    expect(findTypeaheadMatch(opts, "fo", -1)).toBe(1);
    expect(findTypeaheadMatch(opts, "so", -1)).toBe(-1);
  });

  it("positions Select menu below when space fits and flips above near viewport bottom", () => {
    const below = computeSelectMenuPosition(
      { left: 100, top: 80, right: 320, bottom: 110, width: 220, height: 30 },
      180,
      { width: 1024, height: 768 },
    );
    expect(below.side).toBe("below");
    expect(below.top).toBe(114);
    expect(below.width).toBe(220);

    const above = computeSelectMenuPosition(
      { left: 900, top: 680, right: 1010, bottom: 710, width: 110, height: 30 },
      200,
      { width: 1024, height: 768 },
    );
    expect(above.side).toBe("above");
    expect(above.top).toBe(476);
    expect(above.width).toBe(160);
    expect(above.left).toBe(856);
  });

  it("exposes DESIGN.md type-scale CSS tokens and utility classes in styles.css", () => {
    const css = fs.readFileSync(path.resolve("src/styles/styles.css"), "utf8");
    for (const token of [
      "--fui-text-view: 22px;",
      "--fui-text-section: 15px;",
      "--fui-text-body: 14px;",
      "--fui-text-chrome: 13px;",
      "--fui-text-chrome-sm: 12px;",
      "--fui-text-supporting: 12px;",
      "--fui-text-badge: 11px;",
    ]) {
      expect(css).toContain(token);
    }
    for (const cls of [
      ".fui-text-view",
      ".fui-text-section",
      ".fui-text-body",
      ".fui-text-chrome",
      ".fui-text-chrome-sm",
      ".fui-text-supporting",
      ".fui-text-badge",
    ]) {
      expect(css).toContain(cls);
    }
  });
});

describe("React stock primitives", () => {
  it("renders Button variants, loading spinner without native title, and icon aria-label", () => {
    const onClick = vi.fn();
    const { rerender } = render(
      <Button variant="primary" size="icon-md" tooltip={"Save Now\nCtrl+S"} onClick={onClick} />,
    );
    const btn = screen.getByRole("button", { name: "Save Now" });
    expect(btn.dataset.tooltip).toBe("Save Now\nCtrl+S");
    expect(btn.getAttribute("title")).toBeNull();
    fireEvent.click(btn);
    expect(onClick).toHaveBeenCalledTimes(1);

    rerender(
      <Button variant="boxless" size="sm" active loading onClick={onClick}>
        Saving
      </Button>,
    );
    const loadingBtn = screen.getByRole("button", { name: "Saving" });
    expect(loadingBtn).toBeDisabled();
    expect(loadingBtn).toHaveAttribute("aria-busy", "true");
    expect(loadingBtn).toHaveAttribute("aria-pressed", "true");
    expect(loadingBtn.querySelector(".fui-btn-spinner")).not.toBeNull();
    expect(loadingBtn.querySelector(".fui-btn-content > .fui-truncate")).toHaveTextContent("Saving");

    rerender(<Button>Pass <kbd>F8</kbd></Button>);
    expect(screen.getByRole("button", { name: "Pass F8" })).toBeInTheDocument();
  });

  it("renders SegmentedControl with hidden dividers beside active segment and arrow navigation", () => {
    const onChange = vi.fn();
    render(
      <SegmentedControl
        ariaLabel="Theme"
        options={[
          { value: "system", label: "System" },
          { value: "light", label: "Light" },
          { value: "dark", label: "Dark" },
        ]}
        value="light"
        onChange={onChange}
      />,
    );
    const dividers = document.querySelectorAll(".fui-segmented-divider");
    expect(dividers).toHaveLength(2);
    expect(dividers[0]).toHaveAttribute("data-hidden", "true");
    expect(dividers[1]).toHaveAttribute("data-hidden", "true");

    const light = screen.getByRole("radio", { name: "Light" });
    fireEvent.keyDown(light, { key: "ArrowRight" });
    expect(onChange).toHaveBeenCalledWith("dark");
    fireEvent.keyDown(light, { key: "ArrowLeft" });
    expect(onChange).toHaveBeenCalledWith("system");
    expect(document.querySelector("[title]")).toBeNull();
  });

  it("renders ToggleSwitch bare and with clickable label/description", () => {
    const onChange = vi.fn();
    render(
      <ToggleSwitch
        checked={false}
        onChange={onChange}
        label="Auto Sync"
        description="Synchronizes changes in the background."
      />,
    );
    const sw = screen.getByRole("switch");
    expect(sw).toHaveAttribute("aria-checked", "false");
    fireEvent.click(screen.getByText("Auto Sync"));
    expect(onChange).toHaveBeenCalledWith(true);
    expect(document.querySelector("[title]")).toBeNull();
  });

  it("renders RadioCardGroup with native radio inputs and checked state", () => {
    const onChange = vi.fn();
    render(
      <RadioCardGroup
        ariaLabel="Mode"
        options={[
          { value: "fast", label: "Fast", description: "Prioritize speed." },
          { value: "safe", label: "Safe", description: "Verify every file." },
        ]}
        value="fast"
        onChange={onChange}
      />,
    );
    const cards = document.querySelectorAll(".fui-radio-card");
    expect(cards[0]).toHaveAttribute("data-checked", "true");
    expect(cards[1]).not.toHaveAttribute("data-checked");
    fireEvent.click(screen.getByLabelText(/Safe/));
    expect(onChange).toHaveBeenCalledWith("safe");
  });

  it("renders Input and Textarea with Sunken Well, inline clear defaults, auto-grow, custom grip, and invalid attributes", () => {
    const onClear = vi.fn();
    const onControlledChange = vi.fn();
    render(
      <>
        <Input aria-label="Name" invalid placeholder="Enter name" tooltip="Display name" />
        <Input aria-label="Controlled" value="hello" onChange={onControlledChange} />
        <Input aria-label="CustomClear" value="world" onClear={onClear} onChange={() => {}} />
        <Input aria-label="OptOut" defaultValue="keep" clearable={false} />
        <Input aria-label="Secret" type="password" defaultValue="hunter2" />
        <Textarea aria-label="Notes" invalid placeholder="Write notes" style={{ width: 280 }} size="sm" />
      </>,
    );
    const input = screen.getByLabelText("Name");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input.closest(".fui-input-wrap")).toHaveAttribute("data-invalid", "true");
    expect(input.getAttribute("data-tooltip")).toBe("Display name");
    expect(input.closest(".fui-input-wrap")?.querySelector(".fui-input-clear")).toBeNull();

    // Controlled Input clear fires onChange with empty string and keeps focus
    const controlled = screen.getByLabelText("Controlled") as HTMLInputElement;
    const controlledClear = controlled.closest(".fui-input-wrap")?.querySelector<HTMLButtonElement>(".fui-input-clear");
    expect(controlledClear).not.toBeNull();
    expect(controlledClear?.dataset.tooltip).toBe("Clear");
    fireEvent.click(controlledClear!);
    expect(onControlledChange).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(controlled);

    // Custom onClear prop takes precedence
    const custom = screen.getByLabelText("CustomClear");
    const customClear = custom.closest(".fui-input-wrap")?.querySelector<HTMLButtonElement>(".fui-input-clear");
    fireEvent.click(customClear!);
    expect(onClear).toHaveBeenCalledTimes(1);

    // Opt-out and password inputs hide clear button
    expect(screen.getByLabelText("OptOut").closest(".fui-input-wrap")?.querySelector(".fui-input-clear")).toBeNull();
    expect(screen.getByLabelText("Secret").closest(".fui-input-wrap")?.querySelector(".fui-input-clear")).toBeNull();

    // Uncontrolled typing reveals clear button, clicking clears and hides it
    fireEvent.change(input, { target: { value: "abc" } });
    const uncClear = input.closest(".fui-input-wrap")?.querySelector<HTMLButtonElement>(".fui-input-clear");
    expect(uncClear).not.toBeNull();
    fireEvent.click(uncClear!);
    expect((input as HTMLInputElement).value).toBe("");
    expect(input.closest(".fui-input-wrap")?.querySelector(".fui-input-clear")).toBeNull();

    // Textarea wrapper, hoisted width, size, invalid, autoGrow, custom resize grip
    const notes = screen.getByLabelText("Notes");
    const wrap = notes.closest<HTMLDivElement>(".fui-textarea-wrap");
    expect(wrap).not.toBeNull();
    expect(wrap).toHaveAttribute("data-size", "sm");
    expect(wrap).toHaveAttribute("data-invalid", "true");
    expect(wrap).toHaveAttribute("data-auto-grow", "true");
    expect(wrap).toHaveAttribute("data-resizable", "true");
    expect(wrap?.style.width).toBe("280px");
    expect(notes).toHaveAttribute("data-invalid", "true");
    expect(wrap?.querySelector(".fui-textarea-grip")).not.toBeNull();
    expect(document.querySelector("[title]")).toBeNull();
  });

  it("supports Textarea autoGrow maxAutoGrowHeight, manual resize grip drag, and resizable={false}", () => {
    const { rerender } = render(
      <Textarea aria-label="Body" value="line 1" onChange={() => {}} maxAutoGrowHeight={140} />,
    );
    const area = screen.getByLabelText("Body") as HTMLTextAreaElement;
    const grip = area.closest(".fui-textarea-wrap")?.querySelector<HTMLSpanElement>(".fui-textarea-grip");
    expect(grip).not.toBeNull();

    // Simulate pointer drag down by 60px from a 100px textarea -> manual floor 160px, capped at 140px
    area.getBoundingClientRect = () =>
      ({ top: 0, left: 0, right: 200, bottom: 100, width: 200, height: 100, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    fireEvent.pointerDown(grip!, { clientY: 100 });
    fireEvent.pointerMove(window, { clientY: 160 });
    fireEvent.pointerUp(window);
    expect(area.style.height).toBe("140px");
    expect(area.style.overflowY).toBe("auto");

    rerender(<Textarea aria-label="Body" value="line 1" onChange={() => {}} autoGrow={false} resizable={false} />);
    const wrap = area.closest(".fui-textarea-wrap");
    expect(wrap).toHaveAttribute("data-auto-grow", "false");
    expect(wrap).toHaveAttribute("data-resizable", "false");
    expect(wrap?.querySelector(".fui-textarea-grip")).toBeNull();
  });

  it("renders Field with Inline Label Error Badge hiding labelTag while keeping hint", () => {
    const { rerender } = render(
      <Field label="Library Name" htmlFor="lib-name" hint="Shown in backups." labelTag="Optional">
        <Input id="lib-name" placeholder="Enter name" />
      </Field>,
    );
    expect(screen.getByText("Library Name").tagName).toBe("LABEL");
    expect(screen.getByText("Library Name")).toHaveAttribute("for", "lib-name");
    expect(screen.getByText("Optional")).toBeInTheDocument();
    expect(screen.getByText("Shown in backups.")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();

    rerender(
      <Field label="Library Name" htmlFor="lib-name" hint="Shown in backups." labelTag="Optional" error="Required">
        <Input id="lib-name" invalid placeholder="Enter name" />
      </Field>,
    );
    const badge = screen.getByRole("alert");
    expect(badge).toHaveClass("fui-field-error-badge");
    expect(badge).toHaveTextContent("Required");
    expect(screen.queryByText("Optional")).toBeNull();
    expect(screen.getByText("Shown in backups.")).toBeInTheDocument();
    expect(document.querySelector("[title]")).toBeNull();
  });

  it("renders custom 1B popover Select with subtitles, search filter, keyboard, and outside close", () => {
    const onChange = vi.fn();
    render(
      <Select
        ariaLabel="Output"
        searchable
        options={[
          { value: "sys", label: "System Default", description: "Realtek USB" },
          { value: "pro", label: "Focusrite Scarlett", description: "ASIO interface" },
        ]}
        value="sys"
        onChange={onChange}
      />,
    );
    const trigger = screen.getByRole("combobox", { name: "Output" });
    expect(trigger).toHaveTextContent("System Default");
    expect(document.querySelector(".fui-select-menu")).toBeNull();

    fireEvent.click(trigger);
    expect(document.querySelector(".fui-select-menu")).not.toBeNull();
    expect(screen.getByText("ASIO interface")).toBeInTheDocument();

    const search = screen.getByPlaceholderText("Filter options…");
    fireEvent.change(search, { target: { value: "scarlett" } });
    expect(screen.getAllByRole("option")).toHaveLength(1);

    fireEvent.click(screen.getByRole("option", { name: /Focusrite Scarlett/ }));
    expect(onChange).toHaveBeenCalledWith("pro");
    expect(document.querySelector('.fui-select-menu:not([data-closing="true"])')).toBeNull();
    expect(document.querySelector('[role="listbox"]')).toBeNull();

    fireEvent.click(trigger);
    expect(document.querySelector('.fui-select-menu:not([data-closing="true"])')).not.toBeNull();
    fireEvent.pointerDown(document.body);
    expect(document.querySelector('.fui-select-menu:not([data-closing="true"])')).toBeNull();
    expect(document.querySelector("[title]")).toBeNull();
  });

  it("portals Select menu into a custom portalTarget and accounts for transformed containing blocks", () => {
    const scope = document.createElement("div");
    scope.className = "fui-scope";
    scope.style.transform = "translate(0px, 0px)";
    scope.getBoundingClientRect = () =>
      ({ left: 100, top: 50, right: 500, bottom: 450, width: 400, height: 400, x: 100, y: 50, toJSON: () => ({}) }) as DOMRect;
    document.body.appendChild(scope);

    const onChange = vi.fn();
    render(
      <Select
        ariaLabel="Scoped Output"
        portalTarget={scope}
        options={[
          { value: "a", label: "Alpha" },
          { value: "b", label: "Beta" },
        ]}
        value="a"
        onChange={onChange}
      />,
    );
    const trigger = screen.getByRole("combobox", { name: "Scoped Output" });
    trigger.getBoundingClientRect = () =>
      ({ left: 120, top: 90, right: 320, bottom: 120, width: 200, height: 30, x: 120, y: 90, toJSON: () => ({}) }) as DOMRect;

    fireEvent.click(trigger);
    const menu = scope.querySelector<HTMLDivElement>(".fui-select-menu");
    expect(menu).not.toBeNull();
    expect(menu?.parentElement).toBe(scope);
    expect(menu?.style.left).toBe("20px");
    expect(menu?.style.top).toBe("74px");
    expect(menu?.dataset.side).toBe("below");

    fireEvent.click(screen.getByRole("option", { name: "Beta" }));
    expect(onChange).toHaveBeenCalledWith("b");
    expect(scope.querySelector('.fui-select-menu:not([data-closing="true"])')).toBeNull();
  });

  it("renders StickySaveBar only when dirty or saving", () => {
    const onSave = vi.fn();
    const onDiscard = vi.fn();
    const { rerender } = render(
      <StickySaveBar dirty={false} onSave={onSave} onDiscard={onDiscard} />,
    );
    expect(screen.queryByRole("region", { name: "Unsaved Changes" })).toBeNull();

    rerender(<StickySaveBar dirty onSave={onSave} onDiscard={onDiscard} />);
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    expect(onDiscard).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Discard" }).className).toContain("fui-btn-boxless");
    expect(screen.getByRole("button", { name: "Save Changes" }).className).toContain("fui-btn-primary");
  });
});

describe("Vanilla stock primitives", () => {
  it("supports parity for Button, SegmentedControl, ToggleSwitch, RadioCardGroup, Input, Select, and StickySaveBar", () => {
    const btn = createButton({ variant: "secondary", size: "sm", label: "Run", tooltip: "Run Task" });
    expect(btn.element.querySelector(".fui-truncate")).toHaveTextContent("Run");
    document.body.appendChild(btn.element);
    expect(btn.element.className).toContain("fui-btn-secondary");
    btn.update({ loading: true });
    expect(btn.element.disabled).toBe(true);
    expect(btn.element.querySelector(".fui-btn-spinner")).not.toBeNull();

    const onSeg = vi.fn();
    const seg = createSegmentedControl({
      ariaLabel: "View",
      options: [
        { value: "list", label: "List" },
        { value: "grid", label: "Grid" },
      ],
      value: "list",
      onChange: onSeg,
    });
    document.body.appendChild(seg.element);
    fireEvent.click(screen.getByRole("radio", { name: "Grid" }));
    expect(onSeg).toHaveBeenCalledWith("grid");
    expect(seg.getValue()).toBe("grid");

    const onSw = vi.fn();
    const sw = createToggleSwitch({ label: "Dark Mode", checked: false, onChange: onSw });
    document.body.appendChild(sw.element);
    fireEvent.click(screen.getByRole("switch"));
    expect(onSw).toHaveBeenCalledWith(true);

    const onRadio = vi.fn();
    const rg = createRadioCardGroup({
      options: [
        { value: "a", label: "Alpha", description: "First" },
        { value: "b", label: "Beta", description: "Second" },
      ],
      value: "a",
      onChange: onRadio,
    });
    document.body.appendChild(rg.element);
    fireEvent.click(screen.getByLabelText(/Beta/));
    expect(onRadio).toHaveBeenCalledWith("b");

    const onInput = vi.fn();
    const input = createInput({ value: "hello", onInput, ariaLabel: "Field" });
    document.body.appendChild(input.element);
    fireEvent.input(input.input, { target: { value: "world" } });
    expect(onInput).toHaveBeenCalledWith("world", expect.any(Event));

    const onSel = vi.fn();
    const sel = createSelect({
      ariaLabel: "Device",
      searchable: true,
      options: [
        { value: "x", label: "Speaker", description: "Built-in" },
        { value: "y", label: "Headphones", description: "USB DAC" },
      ],
      value: "x",
      onChange: onSel,
    });
    document.body.appendChild(sel.element);
    sel.open();
    expect(document.querySelector(".fui-select-menu")).not.toBeNull();
    fireEvent.click(screen.getByRole("option", { name: /Headphones/ }));
    expect(onSel).toHaveBeenCalledWith("y");
    expect(document.querySelector('.fui-select-menu:not([data-closing="true"])')).toBeNull();
    sel.open();
    sel.destroy();
    expect(document.querySelector(".fui-select-menu")).toBeNull();

    const scopedHost = document.createElement("div");
    scopedHost.className = "fui-scope";
    document.body.appendChild(scopedHost);
    const scopedSel = createSelect({
      ariaLabel: "Scoped Device",
      portalTarget: scopedHost,
      options: [{ value: "x", label: "Speaker" }],
      value: "x",
      onChange: onSel,
    });
    document.body.appendChild(scopedSel.element);
    scopedSel.open();
    expect(scopedHost.querySelector(".fui-select-menu")).not.toBeNull();
    scopedSel.destroy();
    expect(scopedHost.querySelector(".fui-select-menu")).toBeNull();

    const onSave = vi.fn();
    const onDiscard = vi.fn();
    const saveBar = createStickySaveBar({ dirty: false, onSave, onDiscard });
    document.body.appendChild(saveBar.element);
    expect(saveBar.element.hidden).toBe(true);
    saveBar.update({ dirty: true });
    expect(saveBar.element.hidden).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    expect(onSave).toHaveBeenCalledTimes(1);

    const onVanillaClear = vi.fn();
    const clearableInput = createInput({ value: "seed", ariaLabel: "Seed", onClear: onVanillaClear });
    document.body.appendChild(clearableInput.element);
    const vClear = clearableInput.element.querySelector<HTMLButtonElement>(".fui-input-clear");
    expect(vClear).not.toBeNull();
    fireEvent.click(vClear!);
    expect(clearableInput.getValue()).toBe("");
    expect(onVanillaClear).toHaveBeenCalledTimes(1);
    expect(clearableInput.element.querySelector(".fui-input-clear")).toBeNull();
    clearableInput.destroy();

    expect(document.querySelector("[title]")).toBeNull();

    btn.destroy();
    seg.destroy();
    sw.destroy();
    rg.destroy();
    input.destroy();
    saveBar.destroy();
  });
});
