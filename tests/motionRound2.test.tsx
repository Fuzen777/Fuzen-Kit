import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { captureFlipPositions, playFlipReorder } from "../src/core/motion.js";
import { FileDropzone } from "../src/react/FileDropzone.js";
import { Modal } from "../src/react/Modal.js";
import { NotificationBell } from "../src/react/NotificationBell.js";
import { SegmentedControl } from "../src/react/SegmentedControl.js";
import { Tabs } from "../src/react/Tabs.js";
import { createFileDropzone } from "../src/vanilla/fileDropzone.js";
import { createModal } from "../src/vanilla/modal.js";
import { createTabs } from "../src/vanilla/tabs.js";

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  delete document.documentElement.dataset.fuiModalOpen;
});

describe("Motion Round 2 (APPS-103)", () => {
  it("supports captureFlipPositions and playFlipReorder without crashing or moving under reduced motion", () => {
    const a = document.createElement("div");
    const b = document.createElement("div");
    document.body.append(a, b);
    const before = captureFlipPositions([a, b]);
    expect(before.size).toBe(2);
    expect(() => playFlipReorder(before)).not.toThrow();

    document.documentElement.setAttribute("data-fui-reduced-motion", "true");
    expect(() => playFlipReorder(before)).not.toThrow();
    document.documentElement.removeAttribute("data-fui-reduced-motion");
  });

  it("renders React & Vanilla underline Tabs with keyboard navigation", () => {
    const onChange = vi.fn();
    render(
      <Tabs
        items={[
          { id: "general", label: "General" },
          { id: "shortcuts", label: "Shortcuts", badge: 2 },
          { id: "disabled", label: "Disabled", disabled: true },
          { id: "about", label: "About" },
        ]}
        value="general"
        onChange={onChange}
      />,
    );

    const tabs = screen.getAllByRole("tab");
    expect(tabs[0].getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(tabs[0], { key: "ArrowRight" });
    expect(onChange).toHaveBeenCalledWith("shortcuts");
    fireEvent.keyDown(tabs[1], { key: "End" });
    expect(onChange).toHaveBeenLastCalledWith("about");

    const onVanilla = vi.fn();
    const vTabs = createTabs({
      items: [
        { id: "one", label: "One" },
        { id: "two", label: "Two" },
      ],
      value: "one",
      onChange: onVanilla,
    });
    document.body.appendChild(vTabs.el);
    const vButtons = vTabs.el.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    fireEvent.click(vButtons[1]);
    expect(onVanilla).toHaveBeenCalledWith("two");
    const updatedButtons = vTabs.el.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    expect(updatedButtons[1].getAttribute("aria-selected")).toBe("true");
    vTabs.destroy();
  });

  it("supports FileDropzone native drag-drop and controlled Tauri v2 state/fileName", () => {
    const onDrop = vi.fn();
    const { container, rerender } = render(
      <FileDropzone title="Drop Installer" onDropFiles={onDrop} />,
    );
    const dz = container.querySelector(".fui-dropzone") as HTMLElement;
    expect(dz.dataset.state).toBe("idle");

    fireEvent.dragEnter(dz);
    expect(dz.dataset.state).toBe("over");

    const file = new File(["hello"], "setup.exe", { type: "application/octet-stream" });
    fireEvent.drop(dz, { dataTransfer: { files: [file] } });
    expect(onDrop).toHaveBeenCalledWith([file]);
    expect(dz.dataset.state).toBe("done");
    expect(dz.querySelector(".fui-dropzone-pill")?.textContent).toBe("setup.exe");

    rerender(<FileDropzone state="over" fileName={null} title="Tauri Drop" />);
    expect(dz.dataset.state).toBe("over");

    const vdz = createFileDropzone({ state: "done", fileName: "archive.zip" });
    document.body.appendChild(vdz.el);
    expect(vdz.el.dataset.state).toBe("done");
    expect(vdz.el.querySelector(".fui-dropzone-pill")?.textContent).toBe("archive.zip");
    vdz.destroy();
  });

  it("triggers NotificationBell diagonal enter (0→1) and increment bump (1→2)", () => {
    const { rerender, container } = render(
      <NotificationBell unreadCount={0} onClick={() => {}} />,
    );
    expect(container.querySelector(".fui-notif-bell-badge")).toBeNull();

    rerender(<NotificationBell unreadCount={1} onClick={() => {}} />);
    const entered = container.querySelector(".fui-notif-bell-badge") as HTMLElement;
    expect(entered.dataset.pop).toBe("enter");

    rerender(<NotificationBell unreadCount={2} onClick={() => {}} />);
    const bumped = container.querySelector(".fui-notif-bell-badge") as HTMLElement;
    expect(bumped.dataset.pop).toBe("bump");
  });

  it("keeps SegmentedControl aria-checked fallback clean when rects are zero", () => {
    const onChange = vi.fn();
    render(
      <SegmentedControl
        options={[
          { value: "day", label: "Day" },
          { value: "week", label: "Week" },
        ]}
        value="day"
        onChange={onChange}
      />,
    );
    const radios = screen.getAllByRole("radio");
    expect(radios[0].getAttribute("aria-checked")).toBe("true");
    fireEvent.click(radios[1]);
    expect(onChange).toHaveBeenCalledWith("week");
  });

  it("retains Modal closing DOM for 120 ms with data-closing and toggles data-fui-modal-open", () => {
    vi.useFakeTimers();
    const { rerender } = render(
      <Modal open onClose={() => {}} title="Settings">
        <p>Body</p>
      </Modal>,
    );
    expect(document.documentElement.dataset.fuiModalOpen).toBe("true");
    expect(screen.getByRole("dialog", { name: "Settings" })).toBeTruthy();

    rerender(
      <Modal open={false} onClose={() => {}} title="Settings">
        <p>Body</p>
      </Modal>,
    );
    expect(document.documentElement.dataset.fuiModalOpen).toBeUndefined();
    expect(screen.queryByRole("dialog")).toBeNull();
    const closingBackdrop = document.querySelector(".fui-backdrop[data-closing='true']");
    expect(closingBackdrop).not.toBeNull();
    expect(closingBackdrop?.getAttribute("aria-hidden")).toBe("true");

    act(() => {
      vi.advanceTimersByTime(140);
    });
    expect(document.querySelector(".fui-backdrop")).toBeNull();

    // Vanilla destroy removes immediately without waiting for exit timer.
    const vm = createModal({ title: "Quick", open: true });
    expect(document.documentElement.dataset.fuiModalOpen).toBe("true");
    vm.close();
    expect(document.querySelector(".fui-backdrop[data-closing='true']")).not.toBeNull();
    expect(document.documentElement.dataset.fuiModalOpen).toBeUndefined();
    vm.destroy();
    expect(document.querySelector(".fui-backdrop")).toBeNull();
    vi.useRealTimers();
  });
});
