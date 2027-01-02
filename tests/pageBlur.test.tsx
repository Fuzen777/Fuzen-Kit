import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { blurElements } from "../src/core/index.js";
import { CommandPalette, FilePreviewer, FocusDrawer, Lightbox, Modal, NotificationHistoryDrawer, WhatsNewModal } from "../src/react/index.js";

type Overlay = "drawer" | "modal" | "second" | "palette" | "lightbox" | "file" | "history" | "news";
const noop = () => {};

/** An app that marked itself and its page, with every overlay that blurs what is behind it. */
function App({ open, isMarked = true }: { open: readonly Overlay[]; isMarked?: boolean }) {
  const is = (name: Overlay) => open.includes(name);
  return (
    <div data-testid="app" data-fui-recede-root={isMarked ? "true" : undefined}>
      <div data-testid="page" className={isMarked ? "fui-drawer-page" : undefined}>
        <FocusDrawer open={is("drawer")} onClose={noop} label="Drawer" />
        <WhatsNewModal open={is("news")} mode="history" appName="App" currentVersion="1.0.0" releases={[]} onClose={noop} />
      </div>
      <NotificationHistoryDrawer open={is("history")} entries={[]} onClose={noop} />
      <Modal open={is("modal")} onClose={noop} title="First">Body</Modal>
      <Modal open={is("second")} onClose={noop} title="Second">Body</Modal>
      <CommandPalette open={is("palette")} onClose={noop} items={[]} />
      <Lightbox open={is("lightbox")} onClose={noop}>Picture</Lightbox>
      <FilePreviewer files={[{ id: "a", name: "a.txt" }]} currentId={is("file") ? "a" : null} loadContent={() => ({ text: "A" })} onChange={noop} onClose={noop} />
    </div>
  );
}

const SCRIMS: Record<Exclude<Overlay, "second">, string> = {
  drawer: ".fui-drawer-scrim",
  modal: ".fui-backdrop",
  palette: ".fui-palette-backdrop",
  lightbox: ".fui-lightbox-scrim",
  file: ".fui-fp",
  history: ".fui-notif-drawer-backdrop",
  news: ".fui-backdrop",
};
const blurOf = (id: string) => screen.getByTestId(id).dataset.blurred;
const coversPage = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)].map((scrim) => scrim.classList.contains("fui-over-page"));

describe("Blur behind what opens over the page", () => {
  it.each([
    ["modal", "app", "strong"],
    ["news", "app", "strong"],
    ["palette", "app", "strong"],
    ["lightbox", "app", "strong"],
    ["file", "page", "strong"],
    ["drawer", "page", "strong"],
    ["history", "page", "soft"],
  ] as const)("%s blurs the %s itself, and lets go of it", (name, target, strength) => {
    const { rerender, unmount } = render(<App open={[]} />);
    rerender(<App open={[name]} />);
    expect(blurOf(target)).toBe(strength);
    expect(blurOf(target === "app" ? "page" : "app")).toBeUndefined();
    expect(coversPage(SCRIMS[name])).toEqual([true]);
    expect(screen.getByTestId(target).contains(document.querySelector(SCRIMS[name]))).toBe(false);
    rerender(<App open={[]} />);
    expect(blurOf(target)).toBe("off");
    unmount();
  });

  it("keeps the usual blur in an app that marked nothing", () => {
    const { unmount } = render(<App open={["modal", "file", "history", "drawer"]} isMarked={false} />);
    expect([blurOf("app"), blurOf("page")]).toEqual([undefined, undefined]);
    for (const name of ["modal", "file", "history", "drawer"] as const) expect(coversPage(SCRIMS[name])).toEqual([false]);
    unmount();
  });

  it("blurs the drawer too when a file is opened from it", () => {
    const { rerender, unmount } = render(<App open={["drawer"]} />);
    const layer = document.querySelector<HTMLElement>(".fui-drawer-layer")!;
    rerender(<App open={["drawer", "file"]} />);
    expect([blurOf("page"), layer.dataset.blurred]).toEqual(["strong", "strong"]);
    rerender(<App open={["drawer"]} />);
    expect([blurOf("page"), layer.dataset.blurred]).toEqual(["strong", "off"]);
    unmount();
  });

  it("blurs a dialog from the one over it, since the app's blur doesn't reach it", () => {
    const { rerender, unmount } = render(<App open={["modal"]} />);
    rerender(<App open={["modal", "second"]} />);
    expect(coversPage(".fui-backdrop")).toEqual([true, false]);
    rerender(<App open={["second"]} />);
    expect(blurOf("app")).toBe("strong");
    unmount();
  });

  it("has the strongest blur of those open, not their sum", () => {
    const element = document.createElement("div");
    const [soft, strong] = [blurElements([element], "soft"), blurElements([element])];
    expect(element.dataset.blurred).toBe("strong");
    strong();
    strong();
    expect(element.dataset.blurred).toBe("soft");
    soft();
    expect(element.dataset.blurred).toBe("off");
  });
});
