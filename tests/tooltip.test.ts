import { afterEach, describe, expect, it, vi } from "vitest";
import { attachTooltipHost, parseTooltipShortcut, resolveTooltipIconSvg } from "../src/core/index.js";

describe("attachTooltipHost", () => {
  let detach = () => {};

  afterEach(() => {
    detach();
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  /** Rests the pointer on a button whose tooltip says `text`, and returns the tooltip. */
  function hover(text: string, rect: Partial<DOMRect> = {}): HTMLElement {
    vi.useFakeTimers();
    const button = document.createElement("button");
    button.dataset.tooltip = text;
    document.body.append(button);
    button.getBoundingClientRect = () => ({ left: 100, top: 0, bottom: 44, width: 46, height: 44, ...rect }) as DOMRect;
    detach = attachTooltipHost();
    const tip = document.querySelector<HTMLElement>(".fui-tooltip")!;
    tip.getBoundingClientRect = () => ({ width: 120, height: 30 }) as DOMRect;
    button.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    vi.advanceTimersByTime(500);
    return tip;
  }

  it("shows one line as plain text", () => {
    const tip = hover("Minimize");
    expect(tip.dataset.visible).toBe("true");
    expect(tip.textContent).toBe("Minimize");
    expect(tip.children).toHaveLength(0);
  });

  it("sets the first of several lines apart from its details", () => {
    const tip = hover("Switch to Light Theme\nRight-Click to Follow Windows\nMore");
    expect(tip.querySelector(".fui-tooltip-title")?.textContent).toBe("Switch to Light Theme");
    expect(tip.querySelector(".fui-tooltip-details")?.textContent).toBe("Right-Click to Follow Windows\nMore");
  });

  it("never reads the text as markup", () => {
    const tip = hover("<b>Bold</b>\n<i>Italic</i>");
    expect(tip.querySelector("b, i")).toBeNull();
  });

  it("points its arrow at the middle of the element", () => {
    const tip = hover("Minimize");
    expect(tip.style.left).toBe("63px");
    expect(tip.style.getPropertyValue("--fui-tooltip-arrow-x")).toBe("60px");
    expect(tip.dataset.side).toBe("below");
  });

  it("keeps the arrow off the corners when the window's edge pushes the tooltip aside", () => {
    vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(1000);
    const tip = hover("Close", { left: 992, width: 8 });
    expect(tip.style.left).toBe("872px");
    expect(tip.style.getPropertyValue("--fui-tooltip-arrow-x")).toBe("108px");
  });

  /** Rests the pointer on a button whose label is `width` px wide in 100 px. */
  function hoverLabel(width: number, tooltip?: string): HTMLElement {
    vi.useFakeTimers();
    document.body.innerHTML = `<button><svg></svg><span class="fui-truncate">Choose Another Folder</span></button>`;
    const button = document.querySelector("button")!;
    if (tooltip) button.dataset.tooltip = tooltip;
    const label = button.querySelector("span")!;
    vi.spyOn(label, "scrollWidth", "get").mockReturnValue(width);
    vi.spyOn(label, "clientWidth", "get").mockReturnValue(100);
    detach = attachTooltipHost();
    button.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    vi.advanceTimersByTime(500);
    return document.querySelector<HTMLElement>(".fui-tooltip")!;
  }

  it("shows a label in full only while it is cut", () => {
    expect(hoverLabel(180).textContent).toBe("Choose Another Folder");
    detach();
    expect(hoverLabel(100).dataset.visible).toBe("false");
  });

  it("puts a cut label before the control's own tooltip, unless that says it already", () => {
    expect(hoverLabel(180, "Opens a Window").querySelector(".fui-tooltip-title")?.textContent).toBe("Choose Another Folder");
    detach();
    expect(hoverLabel(180, "Choose Another Folder").children).toHaveLength(0);
  });

  it("refreshes visible tooltip text live when data-tooltip mutates", async () => {
    const tip = hover("Decrease\nHold Shift or Ctrl for larger steps");
    const button = document.querySelector("button")!;
    expect(tip.querySelector(".fui-tooltip-title")?.textContent).toBe("Decrease");

    button.dataset.tooltip = "Decrease by 10";
    await Promise.resolve();
    expect(tip.textContent).toBe("Decrease by 10");
  });

  it("mirrors data-tooltip-imagery onto the tooltip and clears it on hide", () => {
    vi.useFakeTimers();
    const img = document.createElement("div");
    img.dataset.tooltip = "Cover Preview";
    img.setAttribute("data-tooltip-imagery", "");
    document.body.append(img);
    img.getBoundingClientRect = () => ({ left: 100, top: 0, bottom: 44, width: 46, height: 44 }) as DOMRect;
    detach = attachTooltipHost();
    const tip = document.querySelector<HTMLElement>(".fui-tooltip")!;
    tip.getBoundingClientRect = () => ({ width: 120, height: 30 }) as DOMRect;
    img.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    vi.advanceTimersByTime(500);
    expect(tip.dataset.imagery).toBe("true");
    expect(tip.children).toHaveLength(0);

    img.dispatchEvent(new MouseEvent("mouseout", { bubbles: true }));
    expect(tip.dataset.imagery).toBeUndefined();
  });

  it("renders shortcut key caps and preserves trailing literal '+' in Ctrl++", () => {
    expect(parseTooltipShortcut("Ctrl+1")).toEqual(["Ctrl", "1"]);
    expect(parseTooltipShortcut("Ctrl++")).toEqual(["Ctrl", "+"]);
    expect(parseTooltipShortcut("Ctrl + +")).toEqual(["Ctrl", "+"]);
    expect(parseTooltipShortcut("+")).toEqual(["+"]);
    expect(parseTooltipShortcut("  ")).toEqual([]);

    vi.useFakeTimers();
    const btn = document.createElement("button");
    btn.dataset.tooltip = "Zoom In";
    btn.dataset.tooltipShortcut = "Ctrl++";
    document.body.append(btn);
    btn.getBoundingClientRect = () => ({ left: 100, top: 0, bottom: 44, width: 46, height: 44 }) as DOMRect;
    detach = attachTooltipHost();
    const tip = document.querySelector<HTMLElement>(".fui-tooltip")!;
    tip.getBoundingClientRect = () => ({ width: 140, height: 30 }) as DOMRect;

    btn.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    vi.advanceTimersByTime(500);

    const caps = [...tip.querySelectorAll("kbd.fui-tooltip-key")].map((k) => k.textContent);
    expect(caps).toEqual(["Ctrl", "+"]);
    expect(tip.querySelector(".fui-tooltip-title")?.textContent).toBe("Zoom In");
  });

  it("renders 3B inline icon with semantic tone, ignores raw HTML injection, and updates live via MutationObserver", async () => {
    expect(resolveTooltipIconSvg("<img src=x onerror=alert(1)>")).toBeNull();
    expect(resolveTooltipIconSvg("warning")).toContain("<svg");

    vi.useFakeTimers();
    const btn = document.createElement("button");
    btn.dataset.tooltip = "Read-Only Folder\nSwitch folder in Settings";
    btn.dataset.tooltipIcon = "warning";
    btn.dataset.tooltipTone = "warning";
    btn.dataset.tooltipShortcut = "Ctrl+S";
    document.body.append(btn);
    btn.getBoundingClientRect = () => ({ left: 100, top: 0, bottom: 44, width: 46, height: 44 }) as DOMRect;
    detach = attachTooltipHost();
    const tip = document.querySelector<HTMLElement>(".fui-tooltip")!;
    tip.getBoundingClientRect = () => ({ width: 200, height: 46 }) as DOMRect;

    btn.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    vi.advanceTimersByTime(500);

    const icon = tip.querySelector<HTMLElement>(".fui-tooltip-head > .fui-tooltip-icon");
    expect(icon).not.toBeNull();
    expect(icon?.dataset.tone).toBe("warning");
    expect(icon?.querySelector("svg")).not.toBeNull();
    expect(tip.querySelector(".fui-tooltip-details")?.textContent).toBe("Switch folder in Settings");

    // Mutate tone, icon, and shortcut live
    btn.dataset.tooltipIcon = "<svg><script>bad()</script></svg>";
    btn.dataset.tooltipTone = "success";
    btn.dataset.tooltipShortcut = "Alt+Enter";
    await Promise.resolve();
    expect(tip.querySelector(".fui-tooltip-icon")).toBeNull();
    expect([...tip.querySelectorAll("kbd.fui-tooltip-key")].map((k) => k.textContent)).toEqual([
      "Alt",
      "Enter",
    ]);
  });

  it("stays away after a tap, and comes back for the mouse", () => {
    const tip = hover("Expand Sidebar");
    const button = document.querySelector("button")!;
    const touch = (type: string) => {
      const event = new MouseEvent(type, { bubbles: true });
      Object.defineProperty(event, "pointerType", { value: "touch" });
      button.dispatchEvent(event);
    };
    touch("pointerdown");
    expect(tip.dataset.visible).toBe("false");
    // Held for a while, then the mouse browsers report once the finger is gone.
    vi.advanceTimersByTime(3000);
    touch("pointerup");
    button.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    vi.advanceTimersByTime(900);
    expect(tip.dataset.visible).toBe("false");

    vi.advanceTimersByTime(200);
    button.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    vi.advanceTimersByTime(500);
    expect(tip.dataset.visible).toBe("true");
  });
});
