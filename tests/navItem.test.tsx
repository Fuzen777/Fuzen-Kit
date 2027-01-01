import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ICONS } from "../src/core/icons.js";
import { NavItem } from "../src/react/index.js";

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("NavItem", () => {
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
});
