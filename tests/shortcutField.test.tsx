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

describe("ShortcutField & core shortcut helpers (APPS-042)", () => {
  it("validates global shortcuts matching Rust rules including Shift-only refusal", () => {
    expect(validateGlobalShortcut({ ctrl: true, alt: false, shift: true, win: false, keyCode: 75 })).toEqual({ ok: true });
    expect(validateGlobalShortcut({ ctrl: false, alt: false, shift: false, win: false, keyCode: VK_F1 + 8 })).toEqual({ ok: true });
    expect(validateGlobalShortcut({ ctrl: true, alt: true, shift: false, win: false, keyCode: VK_A })).toEqual({ ok: true });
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
    expect(validateInAppShortcut("ctrl+alt+k")).toEqual({ ok: true });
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

  it("takes AltGr as Ctrl+Alt instead of saving the key alone", async () => {
    // As Edge reports it on BÉPO: AltGraph on, Ctrl and Alt off, and an accent or a symbol as the key.
    const altGr = { ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, getModifierState: (key: string) => key === "AltGraph" };
    expect(captureInAppShortcut({ ...altGr, key: "Dead", code: "KeyL", keyCode: 76 })).toBe("ctrl+alt+l");
    expect(captureInAppShortcut({ ...altGr, key: "|", code: "KeyQ", keyCode: VK_A })).toBe("ctrl+alt+a");
    expect(captureGlobalShortcut({ ...altGr, key: "|", keyCode: VK_A })).toEqual({ ctrl: true, alt: true, shift: false, win: false, keyCode: VK_A });
    expect(captureInAppShortcut({ ...altGr, key: "AltGraph", code: "AltRight", keyCode: 18 })).toBeNull();
    // Left Ctrl and Left Alt, when a browser keeps them on.
    expect(captureInAppShortcut({ ...altGr, getModifierState: undefined, ctrlKey: true, altKey: true, key: "l", code: "KeyO", keyCode: 79 })).toBe("ctrl+alt+o");

    const onChange = vi.fn(() => true);
    render(<ShortcutField mode="in-app" label="Open Notes" value={null} onChange={onChange} />);
    const well = screen.getByRole("button", { name: "Open Notes" });
    fireEvent.click(well);
    fireEvent.keyDown(well, { key: "AltGraph", code: "AltRight", keyCode: 18, modifierAltGraph: true });
    expect([...well.querySelectorAll("kbd")].map((cap) => cap.textContent)).toEqual(["Ctrl", "Alt"]);
    fireEvent.keyDown(well, { key: "Dead", code: "KeyL", keyCode: 76, modifierAltGraph: true });
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("ctrl+alt+l"));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("handles React global mode recording, live held modifiers, a refused key, confirm flash, clear & reset", async () => {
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

    // A letter alone is refused inline without calling onChange.
    fireEvent.keyDown(well, { key: "a", keyCode: VK_A });
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain("Add Ctrl, Alt, or Win");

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
});
