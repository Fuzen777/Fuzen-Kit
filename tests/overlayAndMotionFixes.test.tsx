import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { trackWindowTop } from "../src/core/titleBar.js";
import { getStreamWordDelay } from "../src/core/motion.js";
import { Badge, ConfirmDialog, FocusDrawer, IconPickerPopover, ListRow, List, Modal, SectionHeading, Skeleton, SkeletonReveal, Slider, StreamingText, ToastProvider, useToast } from "../src/react/index.js";
import { createModal } from "../src/vanilla/modal.js";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Stacked dialogs", () => {
  it("lets Escape close only the top one", () => {
    const closed: string[] = [];
    function Stack() {
      const [open, setOpen] = useState(["drawer", "modal", "confirm"]);
      const close = (name: string) => () => {
        closed.push(name);
        setOpen((names) => names.filter((entry) => entry !== name));
      };
      return (
        <>
          <FocusDrawer open={open.includes("drawer")} onClose={close("drawer")} label="Drawer" />
          <Modal open={open.includes("modal")} onClose={close("modal")} title="Modal">Body</Modal>
          <ConfirmDialog open={open.includes("confirm")} onClose={close("confirm")} onConfirm={() => {}} title="Sure?" message="Body" confirmLabel="Delete" />
        </>
      );
    }
    render(<Stack />);
    for (const expected of [["confirm"], ["confirm", "modal"], ["confirm", "modal", "drawer"]]) {
      fireEvent.keyDown(document.body, { key: "Escape" });
      expect(closed).toEqual(expected);
    }
  });

  it("does the same without React", () => {
    const [first, second] = ["First", "Second"].map((title) => createModal({ title, body: title }));
    first.open();
    second.open();
    fireEvent.keyDown(document, { key: "Escape" });
    expect([first.isOpen(), second.isOpen()]).toEqual([true, false]);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(first.isOpen()).toBe(false);
    first.destroy();
    second.destroy();
  });
});

describe("Notifications", () => {
  function Buttons() {
    const toast = useToast();
    return <button onClick={() => ["One", "Two"].forEach((title) => toast.show({ tone: "info", title, ttlMs: 1000 }))}>Show</button>;
  }

  it.each([
    ["clicked", false],
    ["reached with the keyboard, then removed", true],
  ])("leave after a button in one was %s", (_, fromKeyboard) => {
    vi.useFakeTimers();
    const { matches } = Element.prototype;
    vi.spyOn(Element.prototype, "matches").mockImplementation(function (this: Element, selector: string) {
      return selector === ":focus-visible" ? fromKeyboard : matches.call(this, selector);
    });
    render(<ToastProvider><Buttons /></ToastProvider>);
    fireEvent.click(screen.getByText("Show"));
    const close = screen.getAllByRole("button", { name: /dismiss|close/i })[0];
    act(() => close.focus());
    fireEvent.click(close);
    act(() => void vi.advanceTimersByTime(4000));
    expect(screen.queryByText("Two")).toBeNull();
  });
});

describe("Cut text", () => {
  it("is found by the tooltip in every component that cuts it", () => {
    const { container } = render(
      <>
        <Badge>Badge</Badge>
        <SectionHeading title="Heading" />
        <List aria-label="Rows"><ListRow title="Row" subtitle="Details" /></List>
        <Slider label="Strength" value={1} onChange={() => {}} />
      </>,
    );
    for (const name of ["fui-badge-label", "fui-section-label", "fui-list-row-title", "fui-list-row-sub", "fui-slider-label"]) {
      expect(container.querySelector(`.${name}`)?.classList.contains("fui-truncate"), name).toBe(true);
    }
  });
});

describe("Icon picker", () => {
  it("puts the keyboard in its search, and gives it back", () => {
    const anchor = document.body.appendChild(document.createElement("button"));
    anchor.focus();
    const picker = (open: boolean) => <IconPickerPopover anchor={anchor} open={open} options={[{ id: "a", label: "A" }]} value="a" onSelect={() => {}} onClose={() => {}} renderIcon={() => null} />;
    const { rerender } = render(picker(true));
    expect(document.activeElement?.className).toBe("fui-ip-search-input");
    rerender(picker(false));
    expect(document.activeElement).toBe(anchor);
    anchor.remove();
  });
});

describe("Loading and streaming", () => {
  it("fades the blocks out over the content", () => {
    vi.useFakeTimers();
    const reveal = (loading: boolean) => <SkeletonReveal loading={loading} skeleton={<Skeleton />}>Content</SkeletonReveal>;
    const { container, rerender } = render(reveal(true));
    rerender(reveal(false));
    expect(container.querySelector("[data-leaving='true'] .fui-skeleton")).not.toBeNull();
    expect(container.textContent).toBe("Content");
    act(() => void vi.advanceTimersByTime(300));
    expect(container.querySelector(".fui-skeleton")).toBeNull();
  });

  it("brings words that arrive together in one after the other", () => {
    const { container, rerender } = render(<StreamingText text="One" />);
    rerender(<StreamingText text="One two three four" />);
    const words = () => [...container.querySelectorAll<HTMLElement>(".fui-stream-word--enter")].map((word) => word.style.animationDelay);
    expect(words()).toEqual(["", "40ms", "80ms"]);
    rerender(<StreamingText text="One two three four five" />);
    expect(words()).toEqual(["", "40ms", "80ms", ""]);
    expect(getStreamWordDelay(99, 100)).toBeLessThan(400);
  });
});

describe("The title bar's height", () => {
  it("is there for what opens under it, while the bar is", () => {
    const bar = document.createElement("header");
    Object.defineProperty(bar, "offsetHeight", { value: 42 });
    const stop = trackWindowTop(bar);
    expect(document.documentElement.style.getPropertyValue("--fui-window-top")).toBe("42px");
    stop();
    expect(document.documentElement.style.getPropertyValue("--fui-window-top")).toBe("");
  });
});
