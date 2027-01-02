import { OVERLAY_EXIT_MS } from "../src/core/primitives.js";
import { useRef, useState } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  computeHoverCardPosition,
  computePanelPosition,
  filterPaletteItems,
  cutDrawerPage,
  findCurrentSection,
  groupPaletteItems,
  isCommandPaletteShortcut,
  isLearnedLabelShown,
  isSideDrawerOverlay,
  nextBottomDrawerState,
  renderCalloutHtml,
  resolveCalloutKind,
} from "../src/core/index.js";
import {
  Badge,
  BottomDrawer,
  Callout,
  CollapsibleSection,
  CommandPalette,
  FocusDrawer,
  HoverCardTrigger,
  LearnedButton,
  Modal,
  PopoverPanel,
  SectionJumpNav,
  SideDrawer,
  type CommandPaletteItem,
} from "../src/react/index.js";

const rect = (left: number, top: number, width: number, height: number) => ({ left, top, width, height, right: left + width, bottom: top + height });
const viewport = { width: 1000, height: 600 };

describe("placement", () => {
  it("puts a panel under its button, or over it without room, always inside the window", () => {
    expect(computePanelPosition(rect(100, 100, 80, 26), { width: 268, height: 200 }, viewport)).toMatchObject({ left: 100, top: 130, side: "below" });
    expect(computePanelPosition(rect(100, 500, 80, 26), { width: 268, height: 200 }, viewport)).toMatchObject({ top: 296, side: "above" });
    expect(computePanelPosition(rect(900, 100, 80, 26), { width: 268, height: 200 }, viewport).left).toBe(724);
    expect(computePanelPosition(rect(400, 100, 80, 26), { width: 268, height: 200 }, viewport, { align: "end" }).left).toBe(212);
    expect(computePanelPosition(rect(100, 100, 80, 26), { width: 268, height: 2000 }, viewport).maxHeight).toBe(462);
  });

  it("puts a hover card beside its anchor, on the side with room", () => {
    const card = { width: 320, height: 200 };
    expect(computeHoverCardPosition(rect(100, 100, 80, 20), card, viewport)).toMatchObject({ left: 190, top: 100, side: "right" });
    expect(computeHoverCardPosition(rect(800, 550, 80, 20), card, viewport)).toMatchObject({ left: 470, top: 388, side: "left" });
    expect(computeHoverCardPosition(rect(20, 100, 960, 20), card, viewport).side).toBe("below");
  });
});

describe("Badge", () => {
  it("takes a shared tone or the app's own color, squared by default", () => {
    const { rerender } = render(<Badge tone="error">Bug</Badge>);
    const badge = screen.getByText("Bug").parentElement!;
    expect(badge.dataset).toMatchObject({ tone: "error", shape: "square" });
    rerender(<Badge color="#123456" shape="round">Bug</Badge>);
    expect(badge.dataset.tone).toBeUndefined();
    expect(badge.dataset.shape).toBe("round");
    expect(badge.style.getPropertyValue("--fui-badge-color")).toBe("#123456");
  });
});

describe("CollapsibleSection", () => {
  it("folds without unmounting, and leaves its state to the app when controlled", () => {
    const onOpenChange = vi.fn();
    const { rerender } = render(<CollapsibleSection title="Feature" count={3} onOpenChange={onOpenChange}>Rows</CollapsibleSection>);
    const toggle = screen.getByRole("button", { name: /Feature/ });
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
    expect(screen.getByText("Rows").closest(".fui-section-fold")?.hasAttribute("inert")).toBe(true);

    rerender(<CollapsibleSection title="Feature" open look="bar" onOpenChange={onOpenChange}>Rows</CollapsibleSection>);
    fireEvent.click(toggle);
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
  });
});

describe("LearnedButton", () => {
  it("keeps its label until three clicks, never for a hover", () => {
    expect(isLearnedLabelShown({ uses: 2 })).toBe(true);
    expect(isLearnedLabelShown({ uses: 3 })).toBe(false);
    expect(isLearnedLabelShown({ uses: 3, hoveredOrFocused: true })).toBe(true);
    expect(isLearnedLabelShown({ uses: 9, alwaysShowLabel: true })).toBe(true);

    const onClick = vi.fn();
    function Harness() {
      const [uses, setUses] = useState(0);
      return <LearnedButton icon={<i />} label="Park" uses={uses} onUse={() => setUses((previous) => previous + 1)} onClick={onClick} />;
    }
    render(<Harness />);
    const button = screen.getByRole("button", { name: "Park" });
    fireEvent.pointerEnter(button);
    fireEvent.pointerLeave(button);
    expect(button.dataset.labelShown).toBe("true");
    for (let click = 0; click < 5; click += 1) fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(5);
    expect(button.dataset.labelShown).toBe("false");
    fireEvent.pointerEnter(button);
    expect(button.dataset.labelShown).toBe("true");
  });
});

describe("PopoverPanel", () => {
  function Harness({ inline = false }: { inline?: boolean }) {
    const [open, setOpen] = useState(false);
    const anchorRef = useRef<HTMLButtonElement | null>(null);
    return (
      <>
        <button ref={anchorRef} type="button" onClick={() => setOpen(!open)}>Filter</button>
        <PopoverPanel open={open} onClose={() => setOpen(false)} anchorRef={anchorRef} label="Sort and Filter" inline={inline}>
          <input aria-label="Name" />
        </PopoverPanel>
        <p>Elsewhere</p>
        <div className="fui-select-menu">Nested List</div>
      </>
    );
  }

  it("focuses its field, ignores the lists it opens, and closes on Escape or a press elsewhere", () => {
    render(<Harness />);
    const anchor = screen.getByRole("button", { name: "Filter" });
    fireEvent.click(anchor);
    expect(document.activeElement).toBe(screen.getByLabelText("Name"));
    fireEvent.pointerDown(screen.getByText("Nested List"));
    expect(screen.getByRole("dialog").dataset.closing).toBeUndefined();
    fireEvent.pointerDown(screen.getByText("Elsewhere"));
    expect(screen.getByRole("dialog").dataset.closing).toBe("true");
    fireEvent.click(anchor);
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.getByRole("dialog").dataset.closing).toBeUndefined();
    screen.getByText("Nested List").dataset.closing = "true";
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.getByRole("dialog").dataset.closing).toBe("true");
    expect(document.activeElement).toBe(anchor);
  });

  it("unfolds in place, and stays open on a press elsewhere", () => {
    const { container } = render(<Harness inline />);
    fireEvent.click(screen.getByRole("button", { name: "Filter" }));
    const fold = container.querySelector<HTMLElement>(".fui-popover-fold")!;
    fireEvent.pointerDown(screen.getByText("Elsewhere"));
    expect(fold.dataset.open).toBe("true");
    screen.getByText("Nested List").dataset.closing = "true";
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(fold.dataset.open).toBe("false");
  });
});

describe("HoverCardTrigger", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("waits before it shows, and stays for a card with buttons", () => {
    const { rerender } = render(<HoverCardTrigger content={{ title: "Persist Offset" }}>KOTO-002</HoverCardTrigger>);
    const trigger = screen.getByText("KOTO-002");
    fireEvent.pointerEnter(trigger);
    act(() => void vi.advanceTimersByTime(250));
    expect(screen.queryByText("Persist Offset")).toBeNull();
    act(() => void vi.advanceTimersByTime(60));
    expect(screen.getByRole("tooltip").textContent).toBe("Persist Offset");
    fireEvent.pointerLeave(trigger);
    expect(screen.getByRole("tooltip").dataset.closing).toBe("true");
    act(() => void vi.advanceTimersByTime(OVERLAY_EXIT_MS));
    expect(screen.queryByRole("tooltip")).toBeNull();

    rerender(<HoverCardTrigger content={{ title: "Persist Offset", actions: <button type="button">Open</button> }}>KOTO-002</HoverCardTrigger>);
    fireEvent.pointerEnter(trigger);
    act(() => void vi.advanceTimersByTime(460));
    fireEvent.pointerLeave(trigger);
    act(() => void vi.advanceTimersByTime(100));
    fireEvent.pointerEnter(screen.getByRole("dialog"));
    act(() => void vi.advanceTimersByTime(1000));
    expect(screen.getByRole("dialog").dataset.closing).toBeUndefined();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.getByRole("dialog").dataset.closing).toBe("true");
  });
});

describe("CommandPalette", () => {
  it("opens on Ctrl+K by virtual key and on F1", () => {
    const base = { ctrlKey: false, altKey: false, shiftKey: false, metaKey: false };
    expect(isCommandPaletteShortcut({ ...base, ctrlKey: true, keyCode: 75, key: "è" })).toBe(true);
    expect(isCommandPaletteShortcut({ ...base, keyCode: 112 })).toBe(true);
    expect(isCommandPaletteShortcut({ ...base, keyCode: 75 })).toBe(false);
    expect(isCommandPaletteShortcut({ ...base, ctrlKey: true, altKey: true, keyCode: 75 })).toBe(false);
  });

  it("finds words in any order and keeps groups in order", () => {
    const items = [{ searchText: "Go to Settings", group: "A" }, { searchText: "Kotodama", group: "B" }, { searchText: "Settings Sync", group: "A" }];
    expect(filterPaletteItems(items, "sett GO")).toEqual([items[0]]);
    expect(groupPaletteItems(items).map(({ group, entries }) => [group, entries.map(({ index }) => index)])).toEqual([["A", [0, 2]], ["B", [1]]]);
  });

  it("moves with the arrows, says what Enter does, and runs the row's other actions", () => {
    const run = vi.fn();
    const copy = vi.fn();
    const onClose = vi.fn();
    const items: CommandPaletteItem[] = [
      { id: "new", label: "New Task", group: "Actions", runLabel: "Create", shortcut: "ctrl+n", onRun: run },
      { id: "task", label: "Verify Handoff", keywords: "KOTO-001", group: "Tasks", onRun: run, actions: [{ id: "copy", label: "Copy ID", shortcut: "ctrl+c", onRun: copy }] },
    ];
    render(<CommandPalette open onClose={onClose} items={items} />);
    const field = screen.getByRole("combobox") as HTMLInputElement;
    expect(document.activeElement).toBe(field);
    expect(screen.getByRole("button", { name: /Create/ })).toBeTruthy();
    fireEvent.keyDown(field, { key: "ArrowUp" });
    expect(screen.getByRole("option", { selected: true }).textContent).toContain("Verify Handoff");

    const ctrlC = { key: "c", code: "KeyC", keyCode: 67, ctrlKey: true };
    fireEvent.change(field, { target: { value: "koto" } });
    expect(screen.getAllByRole("option")).toHaveLength(1);
    field.setSelectionRange(0, 4);
    fireEvent.keyDown(field, ctrlC);
    expect(copy).not.toHaveBeenCalled();
    field.setSelectionRange(4, 4);
    fireEvent.keyDown(field, ctrlC);
    expect(copy).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(field, { key: "Enter" });
    expect(run).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(2);

    fireEvent.change(field, { target: { value: "nothing like it" } });
    expect(screen.getByText("Nothing matches.")).toBeTruthy();
    fireEvent.keyDown(field, { key: "Enter" });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("shows the app's own results as they come", () => {
    const onQueryChange = vi.fn();
    render(<CommandPalette open onClose={vi.fn()} query="xyz" onQueryChange={onQueryChange} items={[{ id: "a", label: "Alpha", onRun: vi.fn() }]} />);
    expect(screen.getAllByRole("option")).toHaveLength(1);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "al" } });
    expect(onQueryChange).toHaveBeenCalledWith("al");
  });
});

describe("drawers", () => {
  it("decides when to cover the list, what a row click does, and which part is read", () => {
    expect(isSideDrawerOverlay(1000, 340, 420)).toBe(false);
    expect(isSideDrawerOverlay(700, 340, 420)).toBe(true);
    expect(isSideDrawerOverlay(0, 340, 420)).toBe(false);
    expect(nextBottomDrawerState({ selectedId: 1, open: true }, 1)).toEqual({ selectedId: 1, open: false });
    expect(nextBottomDrawerState({ selectedId: 1, open: false }, 1)).toEqual({ selectedId: 1, open: true });
    expect(nextBottomDrawerState({ selectedId: 1, open: false }, 2)).toEqual({ selectedId: 2, open: true });
    expect(findCurrentSection([10, 300, 700], 50, false)).toBe(0);
    expect(findCurrentSection([-400, 20, 700], 50, false)).toBe(1);
    expect(findCurrentSection([-400, 20, 700], 50, true)).toBe(2);
    expect(findCurrentSection([], 50, false)).toBe(-1);
  });

  it("closes the focus drawer on Escape, its scrim and its button, unless Escape was already used", () => {
    const onClose = vi.fn();
    const { container } = render(<FocusDrawer open onClose={onClose} label="Task" color="#b8147a">Body</FocusDrawer>);
    const drawer = screen.getByRole("dialog", { name: "Task" });
    expect(document.activeElement).toBe(drawer);
    expect(drawer.style.getPropertyValue("--fui-drawer-line")).toBe("#b8147a");
    const used = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    used.preventDefault();
    drawer.dispatchEvent(used);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(drawer, { key: "Escape" });
    fireEvent.click(container.querySelector(".fui-drawer-scrim")!);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it("cuts the page for a transparent drawer, which opens beside it, and gives it back", () => {
    vi.useFakeTimers();
    const App = ({ open, hasPage = true }: { open: boolean; hasPage?: boolean }) => (
      <main data-testid="shell">
        <div data-testid="page" className={hasPage ? "fui-drawer-page" : undefined}>
          <button>Opener</button>
          <FocusDrawer transparent open={open} onClose={vi.fn()} label="Task">Body</FocusDrawer>
        </div>
      </main>
    );
    const { rerender, unmount } = render(<App open={false} />);
    const page = screen.getByTestId("page");
    screen.getByText("Opener").focus();
    rerender(<App open />);
    const drawer = screen.getByRole("dialog", { name: "Task" });
    expect(page.contains(drawer)).toBe(false);
    expect(screen.getByTestId("shell").contains(drawer)).toBe(true);
    expect(drawer.classList.contains("fui-drawer-clear")).toBe(true);
    expect(document.activeElement).toBe(drawer);
    expect(page.dataset.cut).toBe("open");
    rerender(<App open={false} />);
    expect(page.dataset.cut).toBe("closing");
    expect(document.activeElement).toBe(screen.getByText("Opener"));
    act(() => void vi.advanceTimersByTime(1000));
    expect(page.hasAttribute("data-cut")).toBe(false);
    expect(page.style.getPropertyValue("--fui-drawer-cut")).toBe("");
    unmount();

    render(<App open hasPage={false} />);
    const solid = screen.getByRole("dialog", { name: "Task" });
    expect(screen.getByTestId("page").contains(solid)).toBe(true);
    expect(solid.classList.contains("fui-drawer-clear")).toBe(false);
    vi.useRealTimers();
  });

  it("blurs the page for a solid drawer without cutting it, and opens beside it too", () => {
    const App = ({ open }: { open: boolean }) => (
      <div data-testid="page" className="fui-drawer-page">
        <FocusDrawer open={open} onClose={vi.fn()} label="Task">Body</FocusDrawer>
      </div>
    );
    const { rerender, unmount } = render(<App open />);
    const page = screen.getByTestId("page");
    const drawer = screen.getByRole("dialog", { name: "Task" });
    expect(page.contains(drawer)).toBe(false);
    expect(drawer.classList.contains("fui-drawer-clear")).toBe(false);
    expect(page.dataset.blurred).toBe("strong");
    expect(page.hasAttribute("data-cut")).toBe(false);
    rerender(<App open={false} />);
    expect(page.dataset.blurred).toBe("off");
    unmount();
  });

  it("keeps the page cut for the next drawer while the last one closes", () => {
    const page = document.createElement("div");
    const [first, next] = [cutDrawerPage(page), cutDrawerPage(page)];
    next.setClosing(false);
    first.setClosing(true);
    first.release();
    expect(page.dataset.cut).toBe("open");
    next.release();
    expect(page.hasAttribute("data-cut")).toBe(false);
  });

  it("closes the side drawer on Escape from the list, and only once nothing is over it", () => {
    const closed: string[] = [];
    function App() {
      const [open, setOpen] = useState(["side"]);
      const show = (name: string) => () => setOpen((names) => [...names, name]);
      const close = (name: string) => () => {
        closed.push(name);
        setOpen((names) => names.filter((entry) => entry !== name));
      };
      return (
        <div>
          <button>Row</button>
          <input aria-label="Editing" onKeyDown={(event) => event.key === "Escape" && event.preventDefault()} />
          <SideDrawer open={open.includes("side")} onClose={close("side")} label="Script">
            <button onClick={show("focus")}>Open Focus</button>
          </SideDrawer>
          <FocusDrawer open={open.includes("focus")} onClose={close("focus")} label="Focus">
            <button onClick={show("modal")}>Open Modal</button>
          </FocusDrawer>
          <Modal open={open.includes("modal")} onClose={close("modal")} title="Modal">Body</Modal>
        </div>
      );
    }
    render(<App />);
    const pressEscape = () => fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    fireEvent.click(screen.getByText("Open Focus"));
    fireEvent.click(screen.getByText("Open Modal"));
    pressEscape();
    pressEscape();
    expect(closed).toEqual(["modal", "focus"]);
    screen.getByLabelText("Editing").focus();
    pressEscape();
    expect(closed).toEqual(["modal", "focus"]);
    screen.getByText("Row").focus();
    pressEscape();
    pressEscape();
    expect(closed).toEqual(["modal", "focus", "side"]);
  });

  it("leaves Escape to the app when the side drawer's is turned off", () => {
    const onClose = vi.fn();
    render(<div><SideDrawer open closeOnEscape={false} onClose={onClose} label="Script">Body</SideDrawer></div>);
    fireEvent.keyDown(screen.getByText("Body"), { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("resizes the side drawer with the keyboard, within its limits", () => {
    const onWidthChange = vi.fn();
    render(<div><SideDrawer open onClose={vi.fn()} label="Script" width={290} onWidthChange={onWidthChange}>Body</SideDrawer></div>);
    const handle = screen.getByRole("separator", { name: "Resize" });
    fireEvent.keyDown(handle, { key: "ArrowLeft" });
    fireEvent.keyDown(handle, { key: "ArrowRight" });
    expect(onWidthChange.mock.calls).toEqual([[306], [280]]);
  });

  it("opens the bottom drawer from its whole strip", () => {
    const onOpenChange = vi.fn();
    render(<BottomDrawer open={false} onOpenChange={onOpenChange} title="debian.iso" summary="62%">Files</BottomDrawer>);
    const strip = screen.getByRole("button", { name: /debian\.iso.*62%/ });
    fireEvent.click(strip);
    expect(onOpenChange).toHaveBeenCalledWith(true);
    expect(screen.getByText("Files").hasAttribute("inert")).toBe(true);
  });

  it("collapses the bottom drawer on Escape from the list, but not under a dialog, nor once collapsed", () => {
    const onOpenChange = vi.fn();
    const App = ({ open = true, covered = false }) => (
      <>
        <button>Row</button>
        <BottomDrawer open={open} onOpenChange={onOpenChange} title="debian.iso">Files</BottomDrawer>
        <Modal open={covered} onClose={vi.fn()} closeOnEscape={false} title="Modal">Body</Modal>
      </>
    );
    const { rerender } = render(<App covered />);
    const row = screen.getByText("Row");
    fireEvent.keyDown(row, { key: "Escape" });
    rerender(<App open={false} />);
    fireEvent.keyDown(row, { key: "Escape" });
    expect(onOpenChange).not.toHaveBeenCalled();
    rerender(<App />);
    fireEvent.keyDown(row, { key: "Escape" });
    expect(onOpenChange.mock.calls).toEqual([[false]]);
  });

  it("marks the part a click scrolls to", () => {
    function Harness() {
      const scrollRef = useRef<HTMLDivElement | null>(null);
      return (
        <div ref={scrollRef}>
          <SectionJumpNav scrollRef={scrollRef} sections={[{ id: "a:1", label: "Checks", count: 2 }, { id: "b", label: "Files" }]} />
          <section id="a:1" />
          <section id="b" />
        </div>
      );
    }
    const scrollTo = vi.fn();
    Element.prototype.scrollTo = scrollTo as typeof Element.prototype.scrollTo;
    render(<Harness />);
    const files = screen.getByRole("button", { name: "Files" });
    fireEvent.click(files);
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(files.getAttribute("aria-current")).toBe("true");
    expect(screen.getByRole("button", { name: /Checks/ }).getAttribute("aria-current")).toBeNull();
  });
});

describe("callouts", () => {
  it("knows Obsidian's names and aliases, and treats others as notes", () => {
    expect(resolveCalloutKind("TLDR")).toMatchObject({ tone: "violet", title: "Abstract" });
    expect(resolveCalloutKind("caution").tone).toBe("warning");
    expect(resolveCalloutKind("whatever").title).toBe("Note");
    expect(resolveCalloutKind("constructor").title).toBe("Note");
  });

  it("renders the same markup as HTML and in React", () => {
    const host = document.createElement("div");
    host.innerHTML = renderCalloutHtml({ kind: "tip", bodyHtml: "<p>Body</p>", folded: true });
    const details = host.querySelector("details")!;
    expect(details.open).toBe(false);
    expect(details.querySelector("summary")?.textContent).toBe("Tip");
    host.innerHTML = renderCalloutHtml({ kind: "warning", titleHtml: "<strong>Now:</strong> blocked" });
    expect(host.querySelector<HTMLElement>(".fui-callout")!.dataset).toMatchObject({ tone: "warning", inline: "true" });

    const { container } = render(<Callout kind="note" title="Details" foldable defaultFolded>Body</Callout>);
    expect(container.querySelector("details")!.open).toBe(false);
  });
});
