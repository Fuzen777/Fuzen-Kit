import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  captureGlobalShortcut,
  captureInAppShortcut,
  formatGlobalShortcutKeys,
  formatInAppShortcutKeys,
  validateGlobalShortcut,
  validateInAppShortcut,
  VK_A,
  VK_F1,
} from "../src/core/shortcut.js";
import { ShortcutField } from "../src/react/ShortcutField.js";
import { createShortcutField } from "../src/vanilla/shortcutField.js";

describe("ShortcutField & core shortcut helpers (APPS-042)", () => {
  it("validates global shortcuts matching Rust rules including AltGr and Shift-only refusal", () => {
    expect(validateGlobalShortcut({ ctrl: true, alt: false, shift: true, win: false, keyCode: 75 })).toEqual({ ok: true });
    expect(validateGlobalShortcut({ ctrl: false, alt: false, shift: false, win: false, keyCode: VK_F1 + 8 })).toEqual({ ok: true });
    expect(validateGlobalShortcut({ ctrl: true, alt: true, shift: false, win: false, keyCode: VK_A })).toEqual({ ok: false, error: "altGr" });
    expect(validateGlobalShortcut({ ctrl: false, alt: false, shift: true, win: false, keyCode: VK_A })).toEqual({ ok: false, error: "needsModifier" });
    expect(validateGlobalShortcut({ ctrl: true, alt: false, shift: false, win: false, keyCode: 13 })).toEqual({ ok: false, error: "unsupportedKey" });
    expect(formatGlobalShortcutKeys({ ctrl: true, alt: false, shift: true, win: false, keyCode: 75 })).toEqual(["Ctrl", "Shift", "K"]);
  });

  it("captures in-app chords via Windows virtual key for split layouts and rejects reserved chords", () => {
    // BÉPO azerty-ctrl style: keyCode is 'K' (75) even if event.key is something else.
    const captured = captureInAppShortcut({
      key: "é",
      code: "KeyK",
      keyCode: 75,
      ctrlKey: true,
      altKey: false,
      shiftKey: false,
      metaKey: false,
    });
    expect(captured).toBe("ctrl+k");
    expect(validateInAppShortcut("ctrl+k")).toEqual({ ok: true });
    expect(validateInAppShortcut("ctrl+c")).toEqual({ ok: false, error: "reservedChord" });
    expect(validateInAppShortcut("win+k")).toEqual({ ok: false, error: "winNotAllowed" });
    expect(validateInAppShortcut("ctrl+alt+k")).toEqual({ ok: false, error: "altGr" });
    expect(formatInAppShortcutKeys("ctrl+shift+/")).toEqual(["Ctrl", "Shift", "/"]);

    // Modifier-only event returns null.
    expect(
      captureGlobalShortcut({
        key: "Control",
        keyCode: 17,
        ctrlKey: true,
        altKey: false,
        shiftKey: false,
        metaKey: false,
      }),
    ).toBeNull();
  });

  it("handles React global mode recording, live held modifiers, AltGr refusal, confirm flash, clear & reset", async () => {
    const onRecordingChange = vi.fn();
    const onChange = vi.fn(async () => true);
    const initial = { ctrl: true, alt: false, shift: true, win: false, keyCode: 75 };
    const defaultVal = { ctrl: true, alt: false, shift: false, win: false, keyCode: 75 };

    const { container } = render(
      <ShortcutField
        mode="global"
        label="Toggle Window"
        value={initial}
        defaultValue={defaultVal}
        onChange={onChange}
        onRecordingChange={onRecordingChange}
      />,
    );

    expect(container.querySelectorAll("[title]")).toHaveLength(0);
    const well = screen.getByRole("button", { name: "Toggle Window" });
    expect(well.textContent).toContain("Ctrl");
    expect(well.textContent).toContain("Shift");
    expect(well.textContent).toContain("K");

    fireEvent.click(well);
    expect(onRecordingChange).toHaveBeenCalledWith(true);
    expect(well.dataset.recording).toBe("true");

    // Live held modifier display.
    fireEvent.keyDown(well, { key: "Control", keyCode: 17, ctrlKey: true });
    expect(well.textContent).toContain("Ctrl");

    // AltGr refused inline without calling onChange.
    fireEvent.keyDown(well, { key: "a", keyCode: VK_A, ctrlKey: true, altKey: true });
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain("AltGr");

    // Valid unmodified F9 accepted with confirm check flash.
    fireEvent.keyDown(well, { key: "F9", keyCode: VK_F1 + 8 });
    await waitFor(() => {
      expect(onChange).toHaveBeenCalledWith({
        ctrl: false,
        alt: false,
        shift: false,
        win: false,
        keyCode: VK_F1 + 8,
      });
    });
    await waitFor(() => {
      expect(well.dataset.state).toBe("confirmed");
    });

    // Reset and Clear inline edge controls.
    fireEvent.click(screen.getByRole("button", { name: "Reset to Default" }));
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith(defaultVal));

    fireEvent.click(screen.getByRole("button", { name: "Clear Shortcut" }));
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith(null));
  });

  it("handles React in-app mode with async rejection, Escape cancel, and soft conflict warning", async () => {
    const onChange = vi.fn(async () => false);
    render(
      <ShortcutField
        mode="in-app"
        size="sm"
        label="New Task"
        value="ctrl+n"
        warning={{ tone: "warning", message: "Also used by Focus Search." }}
        onChange={onChange}
      />,
    );

    expect(screen.getByRole("status").textContent).toContain("Focus Search");
    const well = screen.getByRole("button", { name: "New Task" });
    fireEvent.click(well);

    // Escape cancels cleanly without invoking onChange.
    fireEvent.keyDown(well, { key: "Escape", keyCode: 27 });
    expect(well.dataset.recording).toBeUndefined();
    expect(onChange).not.toHaveBeenCalled();

    // Reserved Ctrl+C rejected locally.
    fireEvent.click(well);
    fireEvent.keyDown(well, { key: "c", keyCode: 67, ctrlKey: true });
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain("reserved");

    // Valid key rejected by host callback stays recording / triggers shake.
    fireEvent.keyDown(well, { key: "j", keyCode: 74, ctrlKey: true });
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("ctrl+j"));
  });

  it("supports Vanilla createShortcutField lifecycle", async () => {
    const onChange = vi.fn(() => true);
    const field = createShortcutField({
      mode: "in-app",
      label: "Command Palette",
      value: "ctrl+k",
      defaultValue: "ctrl+p",
      onChange,
    });
    document.body.appendChild(field.el);
    const well = field.el.querySelector(".fui-shortcut-well") as HTMLDivElement;
    expect(well.textContent).toContain("Ctrl");
    expect(well.textContent).toContain("K");

    fireEvent.click(well);
    fireEvent.keyDown(well, { key: "j", keyCode: 74, ctrlKey: true });
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("ctrl+j"));

    field.update({ value: null });
    expect(well.textContent).toContain("None");
    field.destroy();
    expect(field.el.parentNode).toBeNull();
  });
});
