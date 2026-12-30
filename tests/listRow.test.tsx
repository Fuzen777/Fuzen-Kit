import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { List, ListRow } from "../src/react/ListRow.js";
import { createList, createListRow } from "../src/vanilla/listRow.js";

describe("List & ListRow density + Option E selection (APPS-058)", () => {
  it("renders React List and ListRow with density, inactive dimming, slots, and keyboard select", () => {
    const onSelect = vi.fn();
    const { container, rerender } = render(
      <List density="comfortable" aria-label="Items">
        <ListRow
          title="Build Script"
          subtitle="scripts/build.mjs"
          meta="2 min"
          leading={<span>#</span>}
          actions={<button type="button">Run</button>}
          selected
          onClick={onSelect}
        />
        <ListRow title="Lint Check" />
      </List>,
    );

    const list = screen.getByRole("listbox", { name: "Items" });
    expect(list.dataset.fuiDensity).toBe("comfortable");
    expect(list.dataset.fuiListInactive).toBeUndefined();

    const rows = screen.getAllByRole("option");
    expect(rows[0].getAttribute("aria-selected")).toBe("true");
    expect(rows[0].dataset.selected).toBe("true");
    expect(rows[1].getAttribute("aria-selected")).toBe("false");

    fireEvent.keyDown(rows[0], { key: "Enter" });
    expect(onSelect).toHaveBeenCalledTimes(1);

    rerender(
      <List density="compact" inactive aria-label="Items">
        <ListRow title="Build Script" selected />
      </List>,
    );
    expect(list.dataset.fuiDensity).toBe("compact");
    expect(list.dataset.fuiListInactive).toBe("true");
    expect(container.querySelector(".fui-list-row-title")?.textContent).toBe("Build Script");
  });

  it("shows a grip on reorderable rows and still selects on a click", () => {
    const onSelect = vi.fn();
    const { container, rerender } = render(<ListRow title="Bug Report" selected reorderable onClick={onSelect} />);
    const row = container.querySelector<HTMLElement>(".fui-list-row")!;
    expect(row.dataset.reorderable).toBe("true");
    expect(row.dataset.dragging).toBeUndefined();
    expect(row.querySelector(".fui-list-row-grip")?.getAttribute("aria-hidden")).toBe("true");
    fireEvent.click(row);
    expect(onSelect).toHaveBeenCalledTimes(1);

    rerender(<ListRow title="Bug Report" reorderable dragging />);
    expect(row.dataset.dragging).toBe("true");
    rerender(<ListRow title="Bug Report" />);
    expect(row.querySelector(".fui-list-row-grip")).toBeNull();

    const plain = createListRow({ title: "Alpha", reorderable: true, dragging: true });
    expect(plain.el.dataset.reorderable).toBe("true");
    expect(plain.el.querySelector(".fui-list-row-grip svg")).not.toBeNull();
    plain.update({ reorderable: false, dragging: false });
    expect(plain.el.dataset.dragging).toBeUndefined();
    expect(plain.el.querySelector(".fui-list-row-grip")).toBeNull();
  });

  it("supports Vanilla createList and createListRow", () => {
    const onClick = vi.fn();
    const list = createList({ density: "compact" });
    const row = createListRow({
      title: "Alpha",
      subtitle: "sub",
      meta: "12 KB",
      selected: true,
      onClick,
    });
    list.el.appendChild(row.el);
    document.body.appendChild(list.el);

    expect(list.el.dataset.fuiDensity).toBe("compact");
    expect(row.el.getAttribute("aria-selected")).toBe("true");
    fireEvent.click(row.el);
    expect(onClick).toHaveBeenCalledTimes(1);

    list.update({ inactive: true });
    expect(list.el.dataset.fuiListInactive).toBe("true");
    row.update({ selected: false, title: "Beta" });
    expect(row.el.getAttribute("aria-selected")).toBe("false");
    expect(row.el.querySelector(".fui-list-row-title")?.textContent).toBe("Beta");

    row.destroy();
    list.destroy();
  });
});
