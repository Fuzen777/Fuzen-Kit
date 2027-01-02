import { MODAL_EXIT_MS } from "../src/core/modal.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import {
  captureFlipPositions,
  measureHorizontalOffsetIn,
  playFlipReorder,
} from "../src/core/motion.js";
import { FileDropzone } from "../src/react/FileDropzone.js";
import { Modal } from "../src/react/Modal.js";
import { NotificationBell } from "../src/react/NotificationBell.js";
import { SegmentedControl } from "../src/react/SegmentedControl.js";
import { TabContent, Tabs } from "../src/react/Tabs.js";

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

  it("slides the content in from the side of its tab, without mounting it again", () => {
    const animate = vi.fn(() => ({ cancel: vi.fn(), onfinish: null }));
    HTMLElement.prototype.animate = animate as unknown as typeof HTMLElement.prototype.animate;
    const items = [{ id: "a", label: "First" }, { id: "b", label: "Second", icon: <svg data-testid="icon" /> }];
    const show = (value: string) => (
      <>
        <Tabs items={items} value={value} onChange={vi.fn()} fullWidth />
        <TabContent items={items} value={value}>
          <input aria-label="Kept" />
        </TabContent>
      </>
    );
    const travel = () => (animate.mock.calls.at(-1) as unknown as [{ transform: string }[]])[0][0].transform;
    const { rerender } = render(show("a"));
    const field = screen.getByLabelText("Kept");
    expect(animate).not.toHaveBeenCalled();
    expect(screen.getByRole("tabpanel", { name: "First" })).toBeInTheDocument();
    expect(screen.getByTestId("icon").closest(".fui-tab-icon")).not.toBeNull();
    expect(screen.getByRole("tablist")).toHaveAttribute("data-full-width", "true");

    rerender(show("b"));
    expect(travel()).toBe("translateX(18px)");
    rerender(show("a"));
    expect(travel()).toBe("translateX(-18px)");
    expect(screen.getByLabelText("Kept")).toBe(field);

    document.documentElement.setAttribute("data-fui-reduced-motion", "true");
    rerender(show("b"));
    expect(animate).toHaveBeenCalledTimes(2);
    document.documentElement.removeAttribute("data-fui-reduced-motion");
    Reflect.deleteProperty(HTMLElement.prototype, "animate");
  });

  it("renders Tabs with keyboard navigation", () => {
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

  it("measures horizontal indicator offsets accurately across scaled rects and offsetParent fallback", () => {
    const root = document.createElement("div");
    const item = document.createElement("div");
    const btn = document.createElement("button");
    item.appendChild(btn);
    root.appendChild(item);
    document.body.appendChild(root);

    // Zero rects -> returns null
    expect(measureHorizontalOffsetIn(btn, root)).toBeNull();

    // Scaled rect (e.g. modal at scale 0.9) with clientLeft=1 and scrollLeft=10
    Object.defineProperty(root, "offsetWidth", { configurable: true, value: 200 });
    Object.defineProperty(root, "clientLeft", { configurable: true, value: 1 });
    Object.defineProperty(root, "scrollLeft", { configurable: true, value: 10 });
    root.getBoundingClientRect = () =>
      ({ left: 100, width: 180, top: 0, right: 280, bottom: 30, height: 30 }) as DOMRect;
    btn.getBoundingClientRect = () =>
      ({ left: 145, width: 54, top: 2, right: 199, bottom: 26, height: 24 }) as DOMRect;
    const scaled = measureHorizontalOffsetIn(btn, root);
    expect(scaled).toEqual({ left: 59, width: 60 });

    // offsetParent fallback without doubling when itemEl is NOT a positioned offsetParent
    root.getBoundingClientRect = () =>
      ({ left: 0, width: 0, top: 0, right: 0, bottom: 0, height: 0 }) as DOMRect;
    btn.getBoundingClientRect = () =>
      ({ left: 0, width: 0, top: 0, right: 0, bottom: 0, height: 0 }) as DOMRect;
    Object.defineProperty(btn, "offsetWidth", { configurable: true, value: 48 });
    Object.defineProperty(btn, "offsetLeft", { configurable: true, value: 52 });
    Object.defineProperty(btn, "offsetParent", { configurable: true, value: root });
    Object.defineProperty(item, "offsetLeft", { configurable: true, value: 52 });
    expect(measureHorizontalOffsetIn(btn, root)).toEqual({ left: 52, width: 48 });

    // Nested offsetParent adds parent.clientLeft only for intermediate positioned parents
    const mid = document.createElement("div");
    Object.defineProperty(mid, "offsetLeft", { configurable: true, value: 40 });
    Object.defineProperty(mid, "clientLeft", { configurable: true, value: 2 });
    Object.defineProperty(mid, "offsetParent", { configurable: true, value: root });
    Object.defineProperty(btn, "offsetLeft", { configurable: true, value: 10 });
    Object.defineProperty(btn, "offsetParent", { configurable: true, value: mid });
    expect(measureHorizontalOffsetIn(btn, root)).toEqual({ left: 52, width: 48 });
  });

  it("suppresses SegmentedControl pill animation on option hydration and reduced motion", () => {
    const origGetRect = HTMLElement.prototype.getBoundingClientRect;
    HTMLElement.prototype.getBoundingClientRect = function () {
      if (this.classList.contains("fui-segmented")) {
        return { left: 0, width: 300, top: 0, right: 300, bottom: 30, height: 30 } as DOMRect;
      }
      if (this.classList.contains("fui-segmented-btn")) {
        const text = this.textContent ?? "";
        const left = text === "Mica" ? 60 : text === "Acrylic" ? 130 : 2;
        return { left, width: 58, top: 2, right: left + 58, bottom: 26, height: 24 } as DOMRect;
      }
      return { left: 0, width: 0, top: 0, right: 0, bottom: 0, height: 0 } as DOMRect;
    };

    try {
      const { container, rerender } = render(
        <SegmentedControl
          ariaLabel="Backdrop"
          options={[{ value: "solid", label: "Off" }]}
          value="solid"
          onChange={() => {}}
        />,
      );
      let pill = container.querySelector(".fui-segmented-pill") as HTMLElement;
      expect(pill.dataset.animate).toBe("false");
      expect(pill.dataset.stretch).toBeUndefined();

      // Hydrating more options without changing value must not animate or stretch.
      rerender(
        <SegmentedControl
          ariaLabel="Backdrop"
          options={[
            { value: "solid", label: "Off" },
            { value: "mica", label: "Mica" },
            { value: "acrylic", label: "Acrylic" },
          ]}
          value="solid"
          onChange={() => {}}
        />,
      );
      pill = container.querySelector(".fui-segmented-pill") as HTMLElement;
      expect(pill.dataset.animate).toBe("false");
      expect(pill.dataset.stretch).toBeUndefined();

      // Changing value animates when motion is allowed.
      rerender(
        <SegmentedControl
          ariaLabel="Backdrop"
          options={[
            { value: "solid", label: "Off" },
            { value: "mica", label: "Mica" },
            { value: "acrylic", label: "Acrylic" },
          ]}
          value="mica"
          onChange={() => {}}
        />,
      );
      pill = container.querySelector(".fui-segmented-pill") as HTMLElement;
      expect(pill.dataset.animate).toBe("true");
      expect(pill.dataset.stretch).toBe("true");

      // Reduced motion suppresses stretch and animation.
      document.documentElement.setAttribute("data-fui-reduced-motion", "true");
      rerender(
        <SegmentedControl
          ariaLabel="Backdrop"
          options={[
            { value: "solid", label: "Off" },
            { value: "mica", label: "Mica" },
            { value: "acrylic", label: "Acrylic" },
          ]}
          value="acrylic"
          onChange={() => {}}
        />,
      );
      pill = container.querySelector(".fui-segmented-pill") as HTMLElement;
      expect(pill.dataset.animate).toBe("false");
      expect(pill.dataset.stretch).toBeUndefined();
      document.documentElement.removeAttribute("data-fui-reduced-motion");
    } finally {
      HTMLElement.prototype.getBoundingClientRect = origGetRect;
    }
  });

  it("retains Modal closing DOM until it has left, with data-closing and toggles data-fui-modal-open", () => {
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
      vi.advanceTimersByTime(MODAL_EXIT_MS);
    });
    expect(document.querySelector(".fui-backdrop")).toBeNull();
    vi.useRealTimers();
  });
});
