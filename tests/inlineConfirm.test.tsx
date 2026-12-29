import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { InlineConfirmButton } from "../src/react/index.js";
import { createInlineConfirmButton } from "../src/vanilla/index.js";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  document.body.innerHTML = "";
});

describe("InlineConfirmButton (React & Vanilla)", () => {
  it("arms into danger Confirm on first click, confirms on second, and disarms on outside click, Escape, or blur", () => {
    const onConfirm = vi.fn();
    const onParentEsc = vi.fn();
    document.addEventListener("keydown", onParentEsc);

    try {
      render(
        <div>
          <button type="button">Outside</button>
          <InlineConfirmButton
            label="Remove Item"
            confirmLabel="Confirm Remove"
            variant="ghost"
            onConfirm={onConfirm}
          />
        </div>,
      );

      const btn = screen.getByRole("button", { name: "Remove Item" });
      expect(btn.className).toContain("fui-btn-ghost");

      // First click arms
      fireEvent.click(btn);
      expect(onConfirm).not.toHaveBeenCalled();
      expect(btn.textContent).toBe("Confirm Remove");
      expect(btn.className).toContain("fui-btn-danger");
      expect(btn.dataset.armed).toBe("true");

      // Outside pointerdown disarms
      fireEvent.pointerDown(screen.getByRole("button", { name: "Outside" }));
      expect(btn.textContent).toBe("Remove Item");
      expect(btn.dataset.armed).toBeUndefined();

      // Escape disarms and stops propagation
      fireEvent.click(btn);
      expect(btn.dataset.armed).toBe("true");
      fireEvent.keyDown(document, { key: "Escape" });
      expect(btn.dataset.armed).toBeUndefined();
      expect(onParentEsc).not.toHaveBeenCalled();

      // Blur disarms
      fireEvent.click(btn);
      expect(btn.dataset.armed).toBe("true");
      fireEvent.blur(btn, { relatedTarget: screen.getByRole("button", { name: "Outside" }) });
      expect(btn.dataset.armed).toBeUndefined();

      // Two clicks confirm
      fireEvent.click(btn);
      fireEvent.click(btn);
      expect(onConfirm).toHaveBeenCalledTimes(1);
      expect(btn.dataset.armed).toBeUndefined();
    } finally {
      document.removeEventListener("keydown", onParentEsc);
    }
  });

  it("supports optional autoRevertMs and vanilla createInlineConfirmButton parity", () => {
    vi.useFakeTimers();
    const onConfirm = vi.fn();
    render(
      <InlineConfirmButton
        label="Clear"
        confirmLabel="Confirm Clear"
        autoRevertMs={2000}
        onConfirm={onConfirm}
      />,
    );

    const btn = screen.getByRole("button", { name: "Clear" });
    fireEvent.click(btn);
    expect(btn.textContent).toBe("Confirm Clear");
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(btn.textContent).toBe("Clear");

    const onVanillaConfirm = vi.fn();
    const vBtn = createInlineConfirmButton({
      label: "Delete Entry",
      confirmLabel: "Confirm Delete",
      onConfirm: onVanillaConfirm,
    });
    document.body.appendChild(vBtn.element);
    fireEvent.click(vBtn.element);
    expect(vBtn.isArmed()).toBe(true);
    expect(vBtn.element.className).toContain("fui-btn-danger");
    fireEvent.pointerDown(document.body);
    expect(vBtn.isArmed()).toBe(false);

    fireEvent.click(vBtn.element);
    fireEvent.click(vBtn.element);
    expect(onVanillaConfirm).toHaveBeenCalledTimes(1);
    expect(vBtn.isArmed()).toBe(false);
    vBtn.destroy();
  });
});
