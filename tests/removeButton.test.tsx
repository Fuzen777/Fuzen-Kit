import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ComboBox, Input, MultiComboBox, NotificationHistoryDrawer, ToastCard } from "../src/react/index.js";
import { createComboBox, createInput, createMultiComboBox, createToastHost } from "../src/vanilla/index.js";

const noop = () => {};
const OPTIONS = [{ value: "beta", label: "Beta Channel" }];
const ENTRY = { tone: "success" as const, title: "Library Scanned", createdAt: 1, updatedAt: 1, count: 1, source: "in-app" as const };

/** Each × with the class it is placed by, and the item that shows it. */
function readRemoveButtons(root: ParentNode) {
  return [...root.querySelectorAll<HTMLElement>(".fui-remove")].map((button) => {
    expect(button).toHaveAccessibleName();
    expect(button.dataset.tooltip).toBeTruthy();
    expect(button.querySelector("svg")).toBeTruthy();
    return [button.classList[1], button.closest(".fui-remove-host")?.classList[0]];
  });
}

const FIELDS = [
  ["fui-input-clear", "fui-input-wrap"],
  ["fui-combobox-clear", "fui-combobox-well"],
  ["fui-combobox-clear", "fui-combobox-well"],
  ["fui-combobox-chip-remove", "fui-combobox-chip"],
  ["fui-toast-close", "fui-toast-card"],
  ["fui-toast-close", "fui-toast-card"],
];

describe("The shared × (APPS-206)", () => {
  it("is in every item that can be removed or cleared", () => {
    const { container } = render(
      <>
        <Input aria-label="Folder" value="D:\Library" onChange={noop} />
        <ComboBox ariaLabel="Channel" value="beta" onChange={noop} options={OPTIONS} />
        <MultiComboBox ariaLabel="Tags" values={["beta"]} onChange={noop} options={OPTIONS} />
        <ToastCard tone="success" title="Link Copied" cardStyle="compact" onDismiss={noop} />
        <ToastCard tone="error" title="Couldn't Reach GitHub" onDismiss={noop} />
      </>,
    );
    expect(readRemoveButtons(container)).toEqual(FIELDS);
  });

  it("is the same without React", () => {
    const root = document.createElement("div");
    const toasts = createToastHost();
    toasts.show({ tone: "success", title: "Link Copied", cardStyle: "compact" });
    toasts.show({ tone: "error", title: "Couldn't Reach GitHub" });
    root.append(
      createInput({ value: "D:\\Library" }).element,
      createComboBox({ value: "beta", onChange: noop, options: OPTIONS }).element,
      createMultiComboBox({ values: ["beta"], onChange: noop, options: OPTIONS }).element,
      toasts.element,
    );
    expect(readRemoveButtons(root)).toEqual(FIELDS);
    toasts.destroy();
  });

  it("comes before the arrow in the history, whose times stay when nothing can be removed", () => {
    const history = { open: true, onClose: noop, unreadCount: 1, entries: [{ ...ENTRY, id: 1, read: false }, { ...ENTRY, id: 2, read: true }] };
    const onRemove = vi.fn();
    const { rerender } = render(<NotificationHistoryDrawer {...history} onRemove={onRemove} />);
    expect(readRemoveButtons(document)).toEqual([
      ["fui-notif-row-remove", "fui-notif-row"],
      ["fui-notif-row-remove", "fui-notif-row"],
    ]);
    const inRow = document.querySelector(".fui-notif-read-summary > .fui-remove")!;
    expect(inRow.nextElementSibling).toHaveClass("fui-notif-read-chevron");
    fireEvent.click(inRow);
    rerender(<NotificationHistoryDrawer {...history} />);
    expect(document.querySelector(".fui-remove-host")).toBeNull();
  });
});
