import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ICONS } from "../src/core/icons.js";
import { CheckChip, FilterChip, NotificationHistoryDrawer } from "../src/react/index.js";
import {
  createCheckChip,
  createFilterChip,
  createNotificationHistoryDrawer,
} from "../src/vanilla/index.js";

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("FilterChip & CheckChip (React)", () => {
  it("renders FilterChip sizes, leading dot/icon, count, tooltip, and toggles", () => {
    const onChange = vi.fn();
    render(
      <FilterChip
        pressed={false}
        size="xs"
        label="Issues"
        dotColor="#ff6467"
        icon={<span data-testid="chip-svg">*</span>}
        count={4}
        tooltip="Show warning and error alerts"
        onChange={onChange}
      />,
    );

    const btn = screen.getByRole("button", { name: /Issues/i });
    expect(btn.classList.contains("fui-filter-chip")).toBe(true);
    expect(btn.dataset.size).toBe("xs");
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    expect(btn.dataset.tooltip).toBe("Show warning and error alerts");
    expect(btn.querySelector(".fui-filter-chip-dot")).not.toBeNull();
    expect(screen.getByTestId("chip-svg")).not.toBeNull();
    expect(btn.querySelector(".fui-filter-chip-count")?.textContent).toBe("4");

    fireEvent.click(btn);
    expect(onChange).toHaveBeenCalledWith(true, expect.anything());
  });

  it("renders CheckChip with 1C checkbox box and honors disabled state", () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <CheckChip checked={true} label="Show Hidden" count={2} onChange={onChange} />,
    );

    const btn = screen.getByRole("button", { name: /Show Hidden/i });
    expect(btn.classList.contains("fui-check-chip")).toBe(true);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    expect(btn.querySelector<HTMLElement>(".fui-check-chip-box")?.dataset.checked).toBe("true");

    fireEvent.click(btn);
    expect(onChange).toHaveBeenCalledWith(false, expect.anything());

    onChange.mockClear();
    rerender(<CheckChip checked={true} disabled label="Show Hidden" onChange={onChange} />);
    fireEvent.click(btn);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("uses FilterChip inside NotificationHistoryDrawer filter bar", () => {
    render(
      <NotificationHistoryDrawer
        open
        onClose={vi.fn()}
        entries={[
          {
            id: 1,
            tone: "error",
            title: "Build Failed",
            createdAt: Date.now(),
            updatedAt: Date.now(),
            count: 1,
            read: false,
            source: "in-app",
          },
        ]}
      />,
    );

    const filterButtons = document.querySelectorAll(".fui-notif-drawer-filters .fui-filter-chip");
    expect(filterButtons).toHaveLength(4);
    const unreadBtn = screen.getByRole("button", { name: /Unread/i });
    expect(unreadBtn.querySelector(".fui-filter-chip-count")?.textContent).toBe("1");
  });
});

describe("createFilterChip & createCheckChip (Vanilla)", () => {
  it("renders and updates vanilla FilterChip and CheckChip", () => {
    const onFilter = vi.fn();
    const filterChip = createFilterChip({
      label: "Fixed",
      pressed: false,
      size: "xs",
      icon: ICONS.check,
      count: 3,
      tooltip: "Only fixes",
      onChange: onFilter,
    });
    document.body.appendChild(filterChip.element);

    expect(filterChip.element.dataset.size).toBe("xs");
    expect(filterChip.element.getAttribute("aria-pressed")).toBe("false");
    expect(filterChip.element.querySelector(".fui-filter-chip-icon svg")).not.toBeNull();
    expect(filterChip.element.querySelector(".fui-filter-chip-count")?.textContent).toBe("3");

    filterChip.element.click();
    expect(onFilter).toHaveBeenCalledWith(true, expect.anything());
    filterChip.setPressed(true);
    expect(filterChip.element.getAttribute("aria-pressed")).toBe("true");
    filterChip.destroy();

    const onCheck = vi.fn();
    const checkChip = createCheckChip({
      label: "Reduced Motion",
      checked: false,
      onChange: onCheck,
    });
    document.body.appendChild(checkChip.element);

    expect(checkChip.element.querySelector<HTMLElement>(".fui-check-chip-box")?.dataset.checked).toBe(
      "false",
    );
    checkChip.element.click();
    expect(onCheck).toHaveBeenCalledWith(true, expect.anything());
    checkChip.setChecked(true);
    expect(checkChip.element.querySelector<HTMLElement>(".fui-check-chip-box")?.dataset.checked).toBe(
      "true",
    );
    checkChip.destroy();
  });

  it("uses createFilterChip inside vanilla NotificationHistoryDrawer", () => {
    const drawer = createNotificationHistoryDrawer({
      entries: [
        {
          id: 7,
          tone: "warning",
          title: "Low Disk",
          createdAt: Date.now(),
          updatedAt: Date.now(),
          count: 1,
          read: false,
          source: "in-app",
        },
      ],
    });
    drawer.open();
    const chips = drawer.drawerElement.querySelectorAll(".fui-notif-drawer-filters .fui-filter-chip");
    expect(chips).toHaveLength(4);
    drawer.destroy();
  });
});
