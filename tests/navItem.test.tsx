import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ICONS } from "../src/core/icons.js";
import { NavItem } from "../src/react/index.js";
import { createNavItem } from "../src/vanilla/index.js";

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("NavItem (React & Vanilla)", () => {
  it("renders all four layouts, aria-current='page', polymorphic links, badges, and rail auto-tooltip", () => {
    const onClick = vi.fn();
    render(
      <nav>
        <NavItem label="Inbox" icon={ICONS.bell} active badge={12} onClick={onClick} />
        <NavItem label="Library" icon={ICONS.package} collapsed />
        <NavItem label="Queue" icon={ICONS.download} layout="topbar" href="#queue" active />
        <NavItem label="Settings" icon={ICONS.globe} layout="bottom-tab" />
      </nav>,
    );

    const inbox = screen.getByRole("button", { name: /Inbox/ });
    expect(inbox.dataset.layout).toBe("sidebar");
    expect(inbox).toHaveAttribute("aria-current", "page");
    expect(inbox.querySelector(".fui-nav-item-badge")?.textContent).toBe("12");
    fireEvent.click(inbox);
    expect(onClick).toHaveBeenCalledTimes(1);

    const railItem = screen.getByRole("button", { name: "Library" });
    expect(railItem.dataset.layout).toBe("rail");
    expect(railItem.dataset.tooltip).toBe("Library");
    expect(railItem.querySelector(".fui-nav-item-label")).toBeNull();

    const topbarLink = screen.getByRole("link", { name: "Queue" });
    expect(topbarLink.dataset.layout).toBe("topbar");
    expect(topbarLink).toHaveAttribute("aria-current", "page");
    expect(topbarLink.getAttribute("href")).toBe("#queue");

    const bottomTab = screen.getByRole("button", { name: "Settings" });
    expect(bottomTab.dataset.layout).toBe("bottom-tab");
    expect(document.querySelectorAll("[title]")).toHaveLength(0);
  });

  it("supports vanilla createNavItem parity including dynamic collapse and active toggling", () => {
    const onClick = vi.fn();
    const item = createNavItem({
      label: "Projects",
      iconSvg: ICONS.package,
      badge: 4,
      active: true,
      onClick,
    });
    document.body.appendChild(item.element);

    expect(item.element.getAttribute("aria-current")).toBe("page");
    expect(item.element.dataset.layout).toBe("sidebar");
    expect(item.element.querySelector(".fui-nav-item-badge")?.textContent).toBe("4");
    fireEvent.click(item.element);
    expect(onClick).toHaveBeenCalledTimes(1);

    item.update({ collapsed: true, active: false });
    expect(item.element.dataset.layout).toBe("rail");
    expect(item.element.dataset.tooltip).toBe("Projects");
    expect(item.element.getAttribute("aria-label")).toBe("Projects");
    expect(item.element.getAttribute("aria-current")).toBeNull();
    item.destroy();
  });
});
