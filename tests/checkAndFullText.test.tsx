import fs from "node:fs";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CopyButton, Input, ShortcutField } from "../src/react/index.js";
import { createCopyButton, createInput } from "../src/vanilla/index.js";

const css = fs.readFileSync("src/styles/styles.css", "utf8").replace(/\r\n/g, "\n");

/** `[length, delay]` of each transition in the rule of exactly this selector. */
function readTimings(selector: string): [number, number][] {
  const start = css.indexOf(`\n${selector} {`);
  expect(start, selector).toBeGreaterThan(-1);
  const rule = css.slice(start, css.indexOf("}", start));
  const transition = /transition:([^;]+);/.exec(rule)![1]!;
  return transition.split(/,\s*(?=[a-z-]+ \d)/).map((part) => {
    const times = [...part.matchAll(/(\d+)ms/g)].map((match) => Number(match[1]));
    return [times[0]!, times[1] ?? 0];
  });
}

describe("The check that comes and goes (APPS-193, APPS-197)", () => {
  // The last part to move ends 330 ms after the start.
  it.each([
    ['.fui-icon-morph-layer[data-shown="true"]', '.fui-icon-morph-layer[data-shown="false"]'],
    ['.fui-icon-morph-layer--ok[data-shown="false"]', '.fui-icon-morph-layer--ok[data-shown="true"]'],
    ['.fui-icon-morph-layer.fui-icon-morph-layer--ok[data-shown="false"] path', '.fui-icon-morph-layer.fui-icon-morph-layer--ok[data-shown="true"] path'],
    ['.fui-copy-btn-label[data-shown="true"]', '.fui-copy-btn-label[data-shown="false"]'],
    ['.fui-copy-btn-label--ok[data-shown="false"]', '.fui-copy-btn-label--ok[data-shown="true"]'],
  ])("plays %s and its way back as mirrors of each other", (toRest, toCheck) => {
    expect(readTimings(toCheck)).toEqual(readTimings(toRest).map(([length, delay]) => [length, 330 - delay - length]));
  });

  it("keeps both texts in the button, and names only the one shown", async () => {
    render(<CopyButton label="Copy Command" onCopy={() => {}} />);
    const button = screen.getByRole("button", { name: "Copy Command" });
    await act(async () => void fireEvent.click(button));
    expect(button).toHaveAccessibleName("Copied");

    const { element } = createCopyButton({ label: "Copy Command", onCopy: () => {} });
    document.body.append(element);
    const label = element.querySelector(".fui-copy-btn-label");
    await act(async () => void fireEvent.click(element));
    expect(element).toHaveAccessibleName("Copied");
    expect(element.querySelector(".fui-copy-btn-label")).toBe(label);
    element.remove();
  });

  it("keeps the shortcut's words and check in place, so they can animate", async () => {
    render(<ShortcutField mode="in-app" value="Ctrl+K" onChange={() => {}} label="Search" />);
    const well = screen.getByRole("button", { name: "Search" });
    const shown = () => [...well.querySelectorAll('.fui-shortcut-trigger-pill > [data-shown="true"]')].map((layer) => layer.textContent || "check");
    expect(shown()).toEqual(["Record"]);
    fireEvent.click(well);
    expect(shown()).toEqual(["Listening…"]);
    await act(async () => void fireEvent.keyDown(well, { key: "j", code: "KeyJ", keyCode: 74, ctrlKey: true, shiftKey: true }));
    expect(shown()).toEqual(["check"]);
  });
});

describe("Full text of a cut field (APPS-195)", () => {
  const widths = { scrollWidth: 400, clientWidth: 200 };
  beforeEach(() => {
    vi.useFakeTimers();
    for (const name of ["scrollWidth", "clientWidth"] as const) {
      vi.spyOn(HTMLInputElement.prototype, name, "get").mockImplementation(() => widths[name]);
    }
  });
  afterEach(() => {
    widths.scrollWidth = 400;
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.querySelectorAll(".fui-input-full").forEach((panel) => panel.remove());
  });
  const rest = (element: Element) => {
    fireEvent.pointerOver(element);
    act(() => void vi.advanceTimersByTime(600));
    return document.querySelector(".fui-input-full:not([data-closing])");
  };

  it("unfolds after a moment, with the field's own hover text under it", () => {
    render(<Input aria-label="Folder" defaultValue="D:/A/Very/Long/Path" tooltip="Where files go" invalid />);
    const input = screen.getByLabelText("Folder");
    expect(input.parentElement).toHaveAttribute("data-cut", "true");
    expect(input).not.toHaveAttribute("data-tooltip");
    const panel = rest(input);
    expect(panel).toHaveTextContent("D:/A/Very/Long/PathWhere files go");
    expect(panel).toHaveAttribute("data-invalid", "true");
    fireEvent.pointerLeave(input.parentElement!);
    expect(document.querySelector(".fui-input-full:not([data-closing])")).toBeNull();
  });

  it("stays away when the text fits, for a password, while typing, and over the clear button", () => {
    widths.scrollWidth = 200;
    const { unmount } = render(<Input aria-label="Name" defaultValue="Short" tooltip="Your name" />);
    expect(rest(screen.getByLabelText("Name"))).toBeNull();
    expect(screen.getByLabelText("Name")).toHaveAttribute("data-tooltip", "Your name");
    unmount();

    widths.scrollWidth = 400;
    const password = render(<Input aria-label="Password" type="password" defaultValue="a very long secret" />);
    expect(rest(screen.getByLabelText("Password"))).toBeNull();
    password.unmount();

    render(<Input aria-label="Path" defaultValue="D:/A/Very/Long/Path" />);
    const input = screen.getByLabelText("Path");
    act(() => input.focus());
    expect(rest(input)).toBeNull();
    act(() => input.blur());
    expect(rest(input)).not.toBeNull();
    fireEvent.pointerOver(screen.getByRole("button", { name: "Clear" }));
    expect(document.querySelector(".fui-input-full:not([data-closing])")).toBeNull();
  });

  it("works without React, and follows a value set by the app", () => {
    widths.scrollWidth = 200;
    const field = createInput({ value: "Short" });
    document.body.append(field.element);
    expect(field.element.dataset.cut).toBeUndefined();
    widths.scrollWidth = 400;
    field.setValue("D:/A/Very/Long/Path");
    expect(field.element.dataset.cut).toBe("true");
    expect(rest(field.input)).toHaveTextContent("D:/A/Very/Long/Path");
    field.destroy();
    expect(document.querySelector(".fui-input-full:not([data-closing])")).toBeNull();
  });
});
