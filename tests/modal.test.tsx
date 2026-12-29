import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Button, ConfirmDialog, Input, Modal } from "../src/react/index.js";
import { createConfirmDialog, createModal } from "../src/vanilla/index.js";

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("Modal & ConfirmDialog (React)", () => {
  it("auto-focuses primary text field on open, traps Tab, closes on Escape/backdrop, and restores opener focus", () => {
    function Harness() {
      const [open, setOpen] = useState(false);
      return (
        <div>
          <button type="button" onClick={() => setOpen(true)}>
            Open Dialog
          </button>
          <Modal
            open={open}
            onClose={() => setOpen(false)}
            title="Rename Folder"
            subtitle="Changes the display name only."
            size="md"
            footer={
              <>
                <Button variant="boxless" onClick={() => setOpen(false)}>
                  Cancel
                </Button>
                <Button variant="primary" onClick={() => setOpen(false)}>
                  Rename
                </Button>
              </>
            }
          >
            <Input aria-label="Folder Name" defaultValue="Archive" />
          </Modal>
        </div>
      );
    }

    render(<Harness />);
    const opener = screen.getByRole("button", { name: "Open Dialog" });
    opener.focus();
    fireEvent.click(opener);

    const dialog = screen.getByRole("dialog", { name: "Rename Folder" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog.dataset.size).toBe("md");
    expect(dialog.dataset.mobileSheet).toBe("true");
    expect(dialog.querySelector(".fui-modal-grab")).not.toBeNull();
    expect(document.querySelectorAll("[title]")).toHaveLength(0);

    // Primary text input auto-focused immediately
    const input = screen.getByLabelText("Folder Name");
    expect(document.activeElement).toBe(input);

    // Tab wraps from last button back to first focusable (Close button)
    const renameBtn = screen.getByRole("button", { name: "Rename" });
    renameBtn.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Close" }));

    // Shift+Tab from first wraps back to Rename button
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(renameBtn);

    // Escape closes and restores focus to opener
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);

    // Backdrop click closes
    fireEvent.click(opener);
    const backdrop = document.body.querySelector(".fui-backdrop") as HTMLElement;
    fireEvent.click(backdrop);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("supports portalTarget, mobileSheet opt-out, and autoFocus=false", () => {
    const scope = document.createElement("div");
    scope.className = "fui-scope";
    document.body.appendChild(scope);
    const onClose = vi.fn();

    render(
      <Modal
        open
        onClose={onClose}
        title="Scoped Notice"
        size="sm"
        mobileSheet={false}
        autoFocus={false}
        portalTarget={scope}
      >
        <input aria-label="Ignored Input" />
      </Modal>,
    );

    const dialog = scope.querySelector<HTMLElement>(".fui-modal");
    expect(dialog).not.toBeNull();
    expect(dialog?.dataset.size).toBe("sm");
    expect(dialog?.dataset.mobileSheet).toBe("false");
    expect(dialog?.querySelector(".fui-modal-grab")).toBeNull();
    expect(document.activeElement).toBe(dialog);
  });

  it("renders ConfirmDialog with boxless Cancel left of danger/primary Confirm right", () => {
    const onClose = vi.fn();
    const onConfirm = vi.fn();
    const { rerender } = render(
      <ConfirmDialog
        open
        onClose={onClose}
        onConfirm={onConfirm}
        title="Delete Backup?"
        message="This permanently removes the backup archive."
        detail={"D:\\Backups\\archive.zip"}
        confirmLabel="Delete Backup"
        danger
      />,
    );

    const cancelBtn = screen.getByRole("button", { name: "Cancel" });
    const confirmBtn = screen.getByRole("button", { name: "Delete Backup" });
    expect(cancelBtn.className).toContain("fui-btn-boxless");
    expect(confirmBtn.className).toContain("fui-btn-danger");
    expect(document.activeElement).toBe(confirmBtn);
    expect(screen.getByText("D:\\Backups\\archive.zip")).toBeInTheDocument();

    fireEvent.click(confirmBtn);
    expect(onConfirm).toHaveBeenCalledTimes(1);

    rerender(
      <ConfirmDialog
        open
        onClose={onClose}
        onConfirm={onConfirm}
        title="Delete Backup?"
        message="This permanently removes the backup archive."
        confirmLabel="Delete Backup"
        danger
        confirming
      />,
    );
    expect(screen.getByRole("button", { name: "Delete Backup" })).toBeDisabled();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("Modal & ConfirmDialog (Vanilla)", () => {
  it("supports createModal auto-focus, Escape close, and createConfirmDialog parity", () => {
    const opener = document.createElement("button");
    opener.textContent = "Launch";
    document.body.appendChild(opener);
    opener.focus();

    const input = document.createElement("input");
    input.setAttribute("aria-label", "Tag Name");
    const onClose = vi.fn();
    const modal = createModal({
      title: "Add Tag",
      body: input,
      onClose,
    });
    modal.open();
    expect(modal.isOpen()).toBe(true);
    expect(document.activeElement).toBe(input);

    fireEvent.keyDown(document, { key: "Escape" });
    expect(modal.isOpen()).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(opener);
    modal.destroy();

    const onConfirm = vi.fn();
    const confirm = createConfirmDialog({
      title: "Clear Cache?",
      message: "Cached thumbnails will be rebuilt.",
      confirmLabel: "Clear Cache",
      danger: true,
      open: true,
      onConfirm,
    });
    const confirmBtn = screen.getByRole("button", { name: "Clear Cache" });
    expect(confirmBtn.className).toContain("fui-btn-danger");
    fireEvent.click(confirmBtn);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    confirm.destroy();
    expect(document.querySelector(".fui-backdrop")).toBeNull();
  });
});
