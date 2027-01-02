import { OVERLAY_EXIT_MS } from "../src/core/primitives.js";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  attachNativeContextMenuGuard,
  computeContextMenuPosition,
  computeSubmenuPosition,
  createMenuAim,
  computeFieldSubmenuPosition,
  findClosestNames,
  findContextMenuItems,
  findItemByPrefix,
  groupContextMenuEntries,
  isEditableContextTarget,
  rankByMatch,
  splitAtMatch,
  splitShortcutKeys,
  type ContextMenuEntry,
} from "../src/core/contextMenu.js";
import { ContextMenuProvider, useContextMenu, type ReactContextMenuEntry } from "../src/react/ContextMenu.js";

afterEach(() => {
  cleanup();
});

describe("contextMenu positioning", () => {
  it("keeps the pointer anchor when the menu fits inside the viewport", () => {
    expect(
      computeContextMenuPosition({ x: 120, y: 150 }, { width: 220, height: 180 }, { width: 1024, height: 768 }),
    ).toEqual({ left: 120, top: 150 });
  });

  it("slides the menu inside right and bottom edges with minimum inset", () => {
    expect(
      computeContextMenuPosition({ x: 950, y: 720 }, { width: 220, height: 180 }, { width: 1024, height: 768 }),
    ).toEqual({ left: 796, top: 580 });

    expect(
      computeContextMenuPosition({ x: -10, y: -5 }, { width: 220, height: 180 }, { width: 1024, height: 768 }),
    ).toEqual({ left: 8, top: 8 });
  });

  it("opens submenu to the right when room exists and flips left when overflowing", () => {
    const right = computeSubmenuPosition(
      { left: 100, top: 100, right: 320, bottom: 132, width: 220, height: 32 },
      { width: 200, height: 120 },
      { width: 1024, height: 768 },
    );
    expect(right.side).toBe("right");
    expect(right.left).toBe(316);

    const left = computeSubmenuPosition(
      { left: 780, top: 690, right: 1000, bottom: 722, width: 220, height: 32 },
      { width: 200, height: 120 },
      { width: 1024, height: 768 },
    );
    expect(left.side).toBe("left");
    expect(left.left).toBe(584);
    expect(left.top).toBe(640);
  });
});

describe("attachNativeContextMenuGuard", () => {
  it("recognizes editable targets and blocks non-editable controls", () => {
    const textInput = document.createElement("input");
    textInput.type = "text";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    const textarea = document.createElement("textarea");
    const button = document.createElement("button");
    const optIn = document.createElement("div");
    optIn.setAttribute("data-fui-allow-native-context-menu", "");

    document.body.append(textInput, checkbox, textarea, button, optIn);

    expect(isEditableContextTarget(textInput)).toBe(true);
    expect(isEditableContextTarget(textarea)).toBe(true);
    expect(isEditableContextTarget(checkbox)).toBe(false);
    expect(isEditableContextTarget(button)).toBe(false);
    expect(isEditableContextTarget(optIn)).toBe(true);

    const detach = attachNativeContextMenuGuard({ allowEditable: true, allowDevShiftClick: true });

    const onBtn = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    button.dispatchEvent(onBtn);
    expect(onBtn.defaultPrevented).toBe(true);

    const onInput = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    textInput.dispatchEvent(onInput);
    expect(onInput.defaultPrevented).toBe(false);

    const onCheckbox = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    checkbox.dispatchEvent(onCheckbox);
    expect(onCheckbox.defaultPrevented).toBe(true);

    const onShiftBtn = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, shiftKey: true });
    button.dispatchEvent(onShiftBtn);
    expect(onShiftBtn.defaultPrevented).toBe(false);

    detach();
    textInput.remove();
    checkbox.remove();
    textarea.remove();
    button.remove();
    optIn.remove();
  });
});

function TestHarness({
  firstItems,
  secondItems,
}: {
  firstItems: readonly ReactContextMenuEntry[];
  secondItems: readonly ReactContextMenuEntry[];
}) {
  const { openContextMenu } = useContextMenu();
  return (
    <div>
      <button
        type="button"
        onContextMenu={(e) => openContextMenu(e, firstItems)}
      >
        First Target
      </button>
      <button
        type="button"
        onContextMenu={(e) => openContextMenu(e, secondItems)}
      >
        Second Target
      </button>
    </div>
  );
}

describe("React ContextMenuProvider", () => {
  it("opens, replaces existing menu, navigates via keyboard, stays open on pointer leave, and closes on Escape/outside", () => {
    const onSkip = vi.fn();
    const onDelete = vi.fn();
    const firstItems: ReactContextMenuEntry[] = [
      { type: "heading", label: "This Period" },
      { id: "skip", label: "Skip This Period", onSelect: onSkip },
      { type: "separator" },
      { id: "del", label: "Delete Rule", danger: true, onSelect: onDelete },
    ];
    const secondItems: ReactContextMenuEntry[] = [
      { id: "edit", label: "Edit Entry…" },
    ];

    render(
      <ContextMenuProvider suppressNativeMenu allowEditableNativeMenu>
        <TestHarness firstItems={firstItems} secondItems={secondItems} />
      </ContextMenuProvider>,
    );

    const first = screen.getByText("First Target");
    const second = screen.getByText("Second Target");

    fireEvent.contextMenu(first, { clientX: 80, clientY: 90 });
    const menu = screen.getByRole("menu");
    expect(menu.getAttribute("data-fui-menu-density")).toBe("compact");
    expect(screen.getByText("Skip This Period")).toBeInTheDocument();
    const delBtn = screen.getByRole("menuitem", { name: "Delete Rule" });
    expect(delBtn.getAttribute("data-danger")).toBe("true");

    // On the menu's corner, Edge can say that the pointer left without moving: the keyboard keeps its row (APPS-257).
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    const skipRow = screen.getByRole("menuitem", { name: /^Skip This Period/ });
    expect(skipRow).toHaveAttribute("data-active", "true");
    fireEvent.mouseLeave(menu, { clientX: 80, clientY: 90 });
    expect(skipRow).toHaveAttribute("data-active", "true");
    fireEvent.mouseLeave(menu, { clientX: 40, clientY: 90 });
    expect(skipRow).not.toHaveAttribute("data-active", "true");

    // Pointer leaving the menu must never close it.
    fireEvent.mouseLeave(menu);
    expect(screen.getByRole("menu")).toBeInTheDocument();

    // Keyboard Down -> Skip, Down -> Delete, Enter -> invoke Delete & close
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    fireEvent.keyDown(menu, { key: "Enter" });
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("menu")).toBeNull();

    // Opening a second menu replaces the first cleanly.
    fireEvent.contextMenu(first, { clientX: 80, clientY: 90 });
    expect(screen.getByText("Skip This Period")).toBeInTheDocument();
    fireEvent.contextMenu(second, { clientX: 120, clientY: 140 });
    expect(screen.queryByRole("menuitem", { name: "Skip This Period" })).toBeNull();
    expect(screen.getByText("Edit Entry…")).toBeInTheDocument();

    // Escape closes.
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();

    // Outside pointerdown closes.
    fireEvent.contextMenu(first, { clientX: 80, clientY: 90 });
    expect(screen.getByRole("menu")).toBeInTheDocument();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("menu")).toBeNull();

    // Keyboard Down + Enter invokes first item.
    fireEvent.contextMenu(first, { clientX: 80, clientY: 90 });
    fireEvent.keyDown(screen.getByRole("menu"), { key: "ArrowDown" });
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Enter" });
    expect(onSkip).toHaveBeenCalledTimes(1);
  });
});

const TASK_MENU: ContextMenuEntry<never>[] = [
  { id: "open", label: "Open Task", shortcut: "Enter" },
  { type: "separator" },
  {
    id: "move",
    label: "Move To",
    value: "In Progress",
    submenu: [
      { id: "triage", label: "Triage", checked: false },
      { id: "progress", label: "In Progress", checked: true },
      { id: "review", label: "Review", checked: false },
    ],
  },
  { type: "heading", label: "Danger" },
  { id: "delete", label: "Delete Task", danger: true },
];

describe("contextMenu logic", () => {
  it("splits entries into groups at separators and headings, without empty ones", () => {
    const groups = groupContextMenuEntries([{ type: "separator" }, ...TASK_MENU, { type: "separator" }]);
    expect(groups.map((group) => [group.heading, group.items.map((item) => item.id)])).toEqual([
      [undefined, ["open"]],
      [undefined, ["move"]],
      ["Danger", ["delete"]],
    ]);
  });

  it("finds actions inside submenus and names where they are", () => {
    expect(findContextMenuItems(TASK_MENU, "rev").map((match) => match.label)).toEqual(["Move To › Review"]);
    expect(findContextMenuItems(TASK_MENU, "move").map((match) => match.item.id)).toEqual(["triage", "progress", "review"]);
  });

  it("splits shortcuts into keys and keeps a plus key", () => {
    expect(splitShortcutKeys("Ctrl+Shift+C")).toEqual(["Ctrl", "Shift", "C"]);
    expect(splitShortcutKeys("Ctrl++")).toEqual(["Ctrl", "+"]);
  });

  it("jumps by letter, around the end and over disabled items", () => {
    const items = [{ label: "Copy" }, { label: "Cut", disabled: true }, { label: "Close" }];
    expect(findItemByPrefix(items, "c", 1)).toBe(2);
    expect(findItemByPrefix(items, "c", 3)).toBe(0);
    expect(findItemByPrefix(items, "x", 0)).toBe(-1);
  });

  it("tells a diagonal move toward the submenu from a move down the menu, on both sides", () => {
    const right = { left: 200, right: 400, top: 100, bottom: 260 };
    const aim = createMenuAim();
    aim.track({ x: 100, y: 110 }, 0);
    expect(aim.isHeadingFor({ x: 120, y: 125 }, right)).toBe(true);
    expect(aim.isHeadingFor({ x: 101, y: 140 }, right)).toBe(false);
    const left = { left: -200, right: 0, top: 100, bottom: 260 };
    expect(aim.isHeadingFor({ x: 80, y: 125 }, left)).toBe(true);
    expect(aim.isHeadingFor({ x: 120, y: 125 }, left)).toBe(false);
  });
});

function OpenOnClick({
  items,
  find,
}: {
  items: readonly ReactContextMenuEntry[];
  find?: boolean;
}) {
  const { openContextMenu } = useContextMenu();
  return (
    <button type="button" onClick={() => openContextMenu({ x: 20, y: 20 }, items, { find })}>
      Open
    </button>
  );
}

function openReactMenu(items: readonly ReactContextMenuEntry[], find?: boolean) {
  render(
    <ContextMenuProvider>
      <OpenOnClick items={items} find={find} />
    </ContextMenuProvider>,
  );
  fireEvent.click(screen.getByText("Open"));
}

const press = (key: string) => fireEvent.keyDown(document.activeElement ?? document.body, { key });
const activeLabels = () =>
  [...document.querySelectorAll('.fui-menu-item[data-active="true"] .fui-menu-label')].map((node) => node.textContent);

describe("React context menu, keyboard and choices", () => {
  it("goes into a submenu with the arrow keys and back", () => {
    const onReview = vi.fn();
    openReactMenu([
      { id: "open", label: "Open" },
      { id: "move", label: "Move To", submenu: [{ id: "triage", label: "Triage" }, { id: "review", label: "Review", onSelect: onReview }] },
    ]);
    press("ArrowDown");
    press("ArrowDown");
    press("ArrowRight");
    expect(screen.getAllByRole("menu")).toHaveLength(2);
    expect(activeLabels()).toEqual(["Move To", "Triage"]);

    press("ArrowLeft");
    expect(screen.getAllByRole("menu")).toHaveLength(1);
    expect(activeLabels()).toEqual(["Move To"]);

    press("Enter");
    press("ArrowDown");
    press("Enter");
    expect(onReview).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("closes one submenu at a time with Escape", () => {
    openReactMenu([{ id: "a", label: "A", submenu: [{ id: "b", label: "B", submenu: [{ id: "c", label: "C" }] }] }]);
    press("ArrowDown");
    press("ArrowRight");
    press("ArrowRight");
    expect(screen.getAllByRole("menu")).toHaveLength(3);
    press("Escape");
    expect(screen.getAllByRole("menu")).toHaveLength(2);
    press("Escape");
    press("Escape");
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("marks the current choice, and only an item that can be one", () => {
    openReactMenu(TASK_MENU);
    fireEvent.mouseEnter(screen.getByRole("menuitem", { name: /Move To/ }));
    const current = screen.getByRole("menuitemradio", { name: "In Progress" });
    expect(current).toHaveAttribute("aria-checked", "true");
    expect(current.querySelector(".fui-menu-check")).not.toBeNull();
    expect(screen.getByRole("menuitemradio", { name: "Review" }).querySelector(".fui-menu-check")).toBeNull();
    expect(screen.getByText("In Progress", { selector: ".fui-menu-value" })).toBeInTheDocument();
  });

  it("stays open for on/off choices and flips them", () => {
    const onDesign = vi.fn();
    openReactMenu([{ id: "design", label: "design", keepOpen: true, checked: true, onSelect: onDesign }]);
    const choice = screen.getByRole("menuitemcheckbox", { name: "design" });
    fireEvent.click(choice);
    expect(choice).toHaveAttribute("aria-checked", "false");
    fireEvent.click(choice);
    expect(choice).toHaveAttribute("aria-checked", "true");
    expect(onDesign).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("menu")).toBeInTheDocument();
  });

  it("plays its closing animation before it goes", () => {
    vi.useFakeTimers();
    try {
      openReactMenu([{ id: "a", label: "A" }]);
      press("Escape");
      expect(document.querySelector('.fui-menu[data-closing="true"]')).not.toBeNull();
      expect(screen.queryByRole("menu")).toBeNull();
      act(() => {
        vi.advanceTimersByTime(OVERLAY_EXIT_MS);
      });
      expect(document.querySelector(".fui-menu")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("jumps to an item by its first letters", () => {
    openReactMenu([{ id: "a", label: "Open" }, { id: "b", label: "Copy ID" }, { id: "c", label: "Copy Title" }]);
    press("c");
    expect(activeLabels()).toEqual(["Copy ID"]);
  });

  it("shows no find field and no quick actions unless asked", () => {
    openReactMenu(TASK_MENU);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(document.querySelector(".fui-menu-quick")).toBeNull();
  });

  it("finds an action of a submenu from the main field", () => {
    const onReview = vi.fn();
    openReactMenu([{ id: "move", label: "Move To", submenu: [{ id: "review", label: "Review", onSelect: onReview }] }], true);
    const field = screen.getByRole("textbox", { name: "Find an Action" });
    expect(field).toHaveFocus();
    fireEvent.change(field, { target: { value: "rev" } });
    expect(screen.getByRole("menuitem", { name: "Move To › Review" })).toBeInTheDocument();
    press("Enter");
    expect(onReview).toHaveBeenCalledTimes(1);
  });

  it("clears the field with Escape first, then closes, and says when nothing matches", () => {
    openReactMenu([{ id: "a", label: "Open" }], true);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "zzz" } });
    expect(screen.getByText("No Match")).toBeInTheDocument();
    press("Escape");
    expect(screen.getByRole("textbox")).toHaveValue("");
    press("Escape");
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("narrows a submenu with its own field", () => {
    openReactMenu([
      { id: "labels", label: "Labels", submenuFind: true, submenu: [{ id: "x", label: "design", keepOpen: true }, { id: "y", label: "quick-win", keepOpen: true }] },
    ]);
    press("ArrowDown");
    press("ArrowRight");
    const field = screen.getByRole("textbox", { name: "Find in Labels" });
    expect(field).toHaveFocus();
    fireEvent.change(field, { target: { value: "quick" } });
    const submenu = screen.getByRole("menu", { name: "Labels" });
    expect(within(submenu).getAllByRole("menuitemcheckbox").map((node) => node.textContent)).toEqual(["quick-win"]);
  });

  it("moves quick actions into a row of icons the arrow keys reach", () => {
    const onPin = vi.fn();
    openReactMenu([
      { id: "open", label: "Open" },
      { id: "copy", label: "Copy", icon: <i />, quick: true },
      { id: "pin", label: "Pin", icon: <i />, quick: true, onSelect: onPin },
      { id: "plain", label: "No Icon", quick: true },
    ]);
    expect(document.querySelectorAll(".fui-menu-quick-item")).toHaveLength(2);
    expect(screen.getByRole("menuitem", { name: "No Icon" })).toHaveClass("fui-menu-item");
    press("ArrowDown");
    press("ArrowUp");
    press("ArrowRight");
    press("Enter");
    expect(onPin).toHaveBeenCalledTimes(1);
  });
});

const named = (...labels: string[]) => labels.map((label) => ({ label }));
const labelsOf = (rows: readonly { label: string }[]) => rows.map(({ label }) => label);

describe("finding in long lists", () => {
  it("puts the exact name first, then names starting with the text, in the list's own order", () => {
    expect(labelsOf(rankByMatch(named("build", "quick-win", "ui-kit", "UI"), "ui"))).toEqual(["UI", "ui-kit", "build", "quick-win"]);
  });

  it("suggests the closest names for a mistake, and none for something else", () => {
    const labels = named("design", "docs", "tests", "release-notes", "good-first-task");
    expect(labelsOf(findClosestNames(labels, "desgin"))).toEqual(["design"]);
    expect(labelsOf(findClosestNames(labels, "relase-notes"))[0]).toBe("release-notes");
    expect(findClosestNames(labels, "foo")).toEqual([]);
  });

  it("splits a name around what was typed, in its last part first", () => {
    expect(splitAtMatch("Move To › Review", "re")).toEqual(["Move To › ", "Re", "view"]);
    expect(splitAtMatch("design", "x")).toBeNull();
    expect(splitAtMatch("design", " ")).toBeNull();
  });

  it("keeps the field level with its row, with the results on the side that has the room", () => {
    const viewport = { width: 1024, height: 768 };
    const row = (top: number) => ({ left: 100, right: 340, width: 240, top, bottom: top + 30, height: 30 });
    const size = { width: 220, height: 310 };
    expect(computeFieldSubmenuPosition(row(200), size, viewport)).toMatchObject({ top: 194, flipped: false });
    expect(computeFieldSubmenuPosition(row(650), size, viewport)).toMatchObject({ bottom: 82, flipped: true });
    // Neither side has room for all of it: the larger one, and the list takes what there is.
    const low = computeFieldSubmenuPosition(row(150), size, { width: 1024, height: 300 });
    expect(low).toMatchObject({ flipped: true, maxHeight: 178 });
  });
});

describe("React context menu, long lists", () => {
  const LABELS = ["api", "build", "design", "docs", "quick-win", "ui"];
  const openLabels = (item: Partial<ReactContextMenuEntry> = {}) => {
    openReactMenu([
      {
        id: "labels",
        label: "Labels",
        submenuFind: true,
        submenu: LABELS.map((label) => ({ id: label, label, keepOpen: true, checked: label === "docs" })),
        ...item,
      } as ReactContextMenuEntry,
    ]);
    press("ArrowDown");
    press("ArrowRight");
    return screen.getByRole("menu", { name: "Labels" });
  };
  const names = (menu: HTMLElement) => [...menu.querySelectorAll(".fui-menu-label")].map((node) => node.textContent);
  const type = (value: string) => fireEvent.change(screen.getByRole("textbox"), { target: { value } });

  it("starts with what was on, and keeps that order after a click", () => {
    const menu = openLabels();
    expect(names(menu)).toEqual(["docs", "api", "build", "design", "quick-win", "ui"]);
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "ui" }));
    expect(names(menu)[0]).toBe("docs");
  });

  it("highlights the best match, marks its letters, and empties the field after a pick", () => {
    const menu = openLabels();
    type("ui");
    expect(names(menu)).toEqual(["ui", "build", "quick-win"]);
    expect(menu.querySelector('[data-active="true"] .fui-menu-match')?.textContent).toBe("ui");
    press("Enter");
    expect(screen.getByRole("textbox")).toHaveValue("");
    expect(screen.getByRole("menuitemcheckbox", { name: "ui" })).toHaveAttribute("aria-checked", "true");
  });

  it("offers the closest names when nothing matches", () => {
    const menu = openLabels();
    type("desgin");
    expect(screen.getByText("No match. Closest:")).toBeInTheDocument();
    expect(names(menu)).toEqual(["design"]);
    type("zzz");
    expect(screen.getByText("No Match")).toBeInTheDocument();
  });

  it("offers Create last, unless that exact name exists or the list can't be added to", () => {
    const create = vi.fn((label: string) => ({ id: label, label, keepOpen: true, checked: true }));
    const menu = openLabels({ submenuCreate: create } as Partial<ReactContextMenuEntry>);
    type("d");
    expect(names(menu).at(-1)).toBe("Create “d”");
    type("Docs");
    expect(names(menu)).toEqual(["docs"]);
    // Close to "design", which is only a guess: Enter creates what was typed.
    type("desgin");
    expect(names(menu)).toEqual(["design", "Create “desgin”"]);
    expect(menu.querySelector('[data-active="true"]')?.textContent).toBe("Create “desgin”");
    type("new one");
    press("Enter");
    expect(create).toHaveBeenCalledWith("new one");
    expect(screen.getByRole("menuitemcheckbox", { name: "new one" })).toHaveAttribute("aria-checked", "true");
  });

  it("closes after creating when the new item doesn't keep the menu open", () => {
    openLabels({ submenuCreate: () => undefined } as Partial<ReactContextMenuEntry>);
    type("new one");
    press("Enter");
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("opens an empty list that can be added to", () => {
    openLabels({ submenu: [], submenuCreate: () => undefined } as Partial<ReactContextMenuEntry>);
    expect(screen.getByText("Nothing Here Yet")).toBeInTheDocument();
    type("first");
    expect(screen.getByRole("menuitem", { name: "Create “first”" })).toBeInTheDocument();
  });

  it("gives the keyboard to a submenu's field when the pointer opens it, and back when it leaves", () => {
    openReactMenu(
      [
        { id: "labels", label: "Labels", submenuFind: true, submenu: LABELS.map((label) => ({ id: label, label })) },
        { id: "copy", label: "Copy" },
      ],
      true,
    );
    fireEvent.mouseEnter(screen.getByRole("menuitem", { name: "Labels" }));
    expect(screen.getByRole("textbox", { name: "Find in Labels" })).toHaveFocus();
    fireEvent.mouseEnter(screen.getByRole("menuitem", { name: "Copy" }));
    expect(screen.getByRole("textbox", { name: "Find an Action" })).toHaveFocus();
  });
});
