import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { blockBrowserShortcuts, isBrowserShortcut } from "../src/core/browserShortcuts.js";
import { ColorPickerPopover, MultiComboBox } from "../src/react/index.js";

const OPTIONS = ["Alpha", "Beta", "Stable"].map((label) => ({ value: label.toLowerCase(), label }));
const START = "#0f766e";

describe("Removing chips", () => {
  function Chips() {
    const [values, setValues] = useState(["alpha", "beta", "stable"]);
    return <MultiComboBox options={OPTIONS} values={values} onChange={setValues} ariaLabel="Tags" />;
  }
  const isListOpen = () => screen.getByRole("combobox").getAttribute("aria-expanded");

  it("never opens the list, with the × or the middle button", () => {
    render(<Chips />);
    fireEvent.click(screen.getByRole("button", { name: "Remove Alpha" }), { detail: 1 });
    expect(isListOpen()).toBe("false");
    fireEvent(screen.getByText("Beta"), new MouseEvent("auxclick", { bubbles: true, cancelable: true, button: 1 }));
    expect(isListOpen()).toBe("false");
    expect(screen.getAllByRole("button", { name: /^Remove/ })).toHaveLength(1);
    fireEvent(screen.getByText("Stable"), new MouseEvent("auxclick", { bubbles: true, cancelable: true, button: 2 }));
    expect(screen.getAllByRole("button", { name: /^Remove/ })).toHaveLength(1);
  });

  it("keeps the keyboard on the next chip, then on the closed field", () => {
    render(<Chips />);
    for (const [name, next] of [["Alpha", "Remove Beta"], ["Beta", "Remove Stable"], ["Stable", "Tags"]]) {
      const button = screen.getByRole("button", { name: `Remove ${name}` });
      act(() => button.focus());
      fireEvent.click(button, { detail: 0 });
      expect(document.activeElement?.getAttribute("aria-label")).toBe(next);
    }
    expect(isListOpen()).toBe("false");
  });
});

describe("Canceling a color", () => {
  const drag = (area: Element) => {
    area.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100, x: 0, y: 0, toJSON: () => ({}) });
    const send = (type: string, x: number, buttons: number, button = 0) =>
      fireEvent(area, Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: 20, buttons, button }), { pointerId: 1 }));
    return { press: () => send("pointerdown", 10, 1), move: (x: number, buttons = 1) => send("pointermove", x, buttons), release: (x: number) => send("pointerup", x, 0) };
  };
  const pressEscape = () => fireEvent.keyDown(document.body, { key: "Escape" });

  function mountPicker(closeOnPick: boolean) {
    const anchor = document.body.appendChild(document.createElement("button"));
    const seen = { color: START, committed: [] as string[], closed: 0 };
    function Picker() {
      const [color, setColor] = useState(START);
      seen.color = color;
      return (
        <ColorPickerPopover
          anchor={anchor}
          value={color}
          closeOnPick={closeOnPick}
          onPreview={setColor}
          onCommit={(hex) => {
            seen.committed.push(hex);
            setColor(hex);
          }}
          onClose={() => (seen.closed += 1)}
        />
      );
    }
    render(<Picker />);
    return { seen, area: document.querySelector(".fui-cp-sv")! };
  }

  it("puts back the color from the start of a drag, with Escape or the right button, and stays open", () => {
    const { seen, area } = mountPicker(true);
    const { press, move, release } = drag(area);
    press();
    move(90);
    expect(seen.color).not.toBe(START);
    pressEscape();
    expect(seen.color).toBe(START);
    release(90);

    press();
    move(80);
    move(80, 3);
    expect(seen.color).toBe(START);
    const menu = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    document.body.dispatchEvent(menu);
    expect(menu.defaultPrevented).toBe(true);
    release(80);
    expect(seen).toMatchObject({ color: START, committed: [], closed: 0 });
  });

  it("puts back the color it opened with, even after others were committed", () => {
    const { seen, area } = mountPicker(false);
    const { press, move, release } = drag(area);
    for (const x of [60, 90]) {
      press();
      move(x);
      release(x);
    }
    expect(seen.committed).toHaveLength(2);
    expect(seen.closed).toBe(0);
    pressEscape();
    expect(seen).toMatchObject({ color: START, closed: 1 });
    expect(seen.committed.at(-1)).toBe(START);
  });

  it("closes on release only when asked", () => {
    const { seen, area } = mountPicker(true);
    const { press, release } = drag(area);
    press();
    release(50);
    expect(seen).toMatchObject({ closed: 1 });
    expect(seen.committed).toHaveLength(1);
  });
});

describe("Browser shortcuts", () => {
  const press = (keyCode: number, ctrlKey = false, altKey = false) => {
    const event = new KeyboardEvent("keydown", { keyCode, ctrlKey, altKey, bubbles: true, cancelable: true });
    document.body.dispatchEvent(event);
    return event.defaultPrevented;
  };

  it("are stopped, and only those", () => {
    const stop = blockBrowserShortcuts();
    for (const letter of "FGHJOPRSU") expect(press(letter.charCodeAt(0), true), letter).toBe(true);
    for (const key of [114, 116, 118]) expect(press(key)).toBe(true);
    for (const letter of "ACKVXZ") expect(press(letter.charCodeAt(0), true), letter).toBe(false);
    expect(press("F".charCodeAt(0))).toBe(false);
    expect(press("P".charCodeAt(0), true, true)).toBe(false);
    stop();
    expect(press("F".charCodeAt(0), true)).toBe(false);
  });

  it("go by the key, not by the letter of the layout", () => {
    expect(isBrowserShortcut({ keyCode: 70, ctrlKey: true, altKey: false, metaKey: false })).toBe(true);
  });
});
